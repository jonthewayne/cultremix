import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { CHAIN_ENVIRONMENTS, MONAD_MAINNET, MONAD_TESTNET, explorerTxUrl } from "../shared/config/chains";
import { ADDRESS_HOLD_MS, USDC_BY_CHAIN, checkPayoutAddress, matchTransfer, usdcText } from "./lib/payoutRules";
import { chainDeps } from "./lib/chain/deps";
import { notifyOpsAlert, notifyPayout } from "./lib/notifications";
import { staff } from "./opsAlerts";
import { sendEmail } from "./email";
import { requireMember } from "./studio";
import type { Address, Hex } from "viem";
import type { MutationCtx } from "./_generated/server";
import { getViewerUser, isOwner } from "./identity";
import { openDisputeCheck } from "./lib/openDisputes";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";

// Paying creators (from mid-November 2026). A creator's payable balance is the sum of their
// Available earnings, real orders only: matured sales plus any refunds taken after a sale matured
// (negative rows). The owner sends the money however it's decided (USDC on Monad to the creator's
// wallet, or a bank transfer), then records it here: the payout notes the amount, method, and
// reference, and exactly the rows it covered become Paid. A refund after that comes off the next
// payout. Test earnings (dev and staging orders) are never paid, and earnings on an order with an
// open payment dispute wait until it's over (lib/openDisputes.ts): a chargeback the buyer wins takes
// them back.

export const MIN_PAYOUT_CENTS = 5000;
const SCAN = 5000;

const methodValidator = v.union(v.literal("usdc"), v.literal("bank"), v.literal("other"));

async function requireOwner(ctx: QueryCtx) {
  const viewer = await getViewerUser(ctx);
  if (!viewer || !isOwner(viewer)) throw new ConvexError({ code: "FORBIDDEN", message: "Owner only." });
  return viewer;
}

async function payableRows(ctx: QueryCtx, recipientId: Id<"users">) {
  const rows = await ctx.db
    .query("earnings")
    .withIndex("by_recipient_state", (q) => q.eq("recipientId", recipientId).eq("state", "available"))
    .take(SCAN);
  const disputed = openDisputeCheck(ctx);
  const payable = [];
  // A row an open withdrawal already covers isn't payable again.
  for (const row of rows) if (!row.simulated && !row.payoutRequestId && !(await disputed(row.orderId))) payable.push(row);
  return payable;
}

const balanceValidator = v.object({
  recipientId: v.id("users"),
  username: v.optional(v.string()),
  email: v.optional(v.string()),
  creatorNumber: v.optional(v.number()),
  walletAddress: v.optional(v.string()),
  // Payable now (not in a withdrawal).
  availableCents: v.number(),
  // Available, but locked in the creator's open withdrawal (Withdrawals above).
  requestedCents: v.number(),
  // Matured, but on orders with an open payment dispute.
  disputedCents: v.number(),
  pendingCents: v.number(),
  paidCents: v.number(),
  rows: v.number(),
});

// Everyone with real earnings, largest payable balance first.
export const balances = query({
  args: {},
  returns: v.object({ minimumCents: v.number(), creators: v.array(balanceValidator) }),
  handler: async (ctx) => {
    await requireOwner(ctx);
    const byRecipient = new Map<Id<"users">, { available: number; requested: number; disputed: number; pending: number; paid: number; rows: number }>();
    const disputed = openDisputeCheck(ctx);
    for (const state of ["available", "pending", "held", "paid"] as const) {
      const rows = await ctx.db
        .query("earnings")
        .withIndex("by_state_maturesAt", (q) => q.eq("state", state))
        .take(SCAN);
      for (const row of rows) {
        if (row.simulated) continue;
        const entry = byRecipient.get(row.recipientId) ?? { available: 0, requested: 0, disputed: 0, pending: 0, paid: 0, rows: 0 };
        if (state === "available" && row.payoutRequestId) entry.requested += row.amountCents;
        else if (state === "available" && (await disputed(row.orderId))) entry.disputed += row.amountCents;
        else if (state === "available") {
          entry.available += row.amountCents;
          entry.rows += 1;
        } else if (state === "paid") entry.paid += row.amountCents;
        else entry.pending += row.amountCents;
        byRecipient.set(row.recipientId, entry);
      }
    }
    const creators = [];
    for (const [recipientId, entry] of byRecipient) {
      const user: Doc<"users"> | null = await ctx.db.get("users", recipientId);
      creators.push({
        recipientId,
        ...(user?.username ? { username: user.username } : {}),
        ...(user?.email ? { email: user.email } : {}),
        ...(user?.creatorNumber !== undefined ? { creatorNumber: user.creatorNumber } : {}),
        ...(user?.walletAddress ? { walletAddress: user.walletAddress } : {}),
        availableCents: entry.available,
        requestedCents: entry.requested,
        disputedCents: entry.disputed,
        pendingCents: entry.pending,
        paidCents: entry.paid,
        rows: entry.rows,
      });
    }
    creators.sort((a, b) => b.availableCents + b.requestedCents - (a.availableCents + a.requestedCents) || b.disputedCents - a.disputedCents || b.pendingCents - a.pendingCents);
    return { minimumCents: MIN_PAYOUT_CENTS, creators };
  },
});

// Records money sent. expectedCents is the balance the owner saw: if it changed since (a sale
// matured, a refund came in), nothing is recorded and the page shows the new balance.
export const markPaid = mutation({
  args: { recipientId: v.id("users"), expectedCents: v.number(), method: methodValidator, reference: v.string() },
  returns: v.object({ payoutId: v.id("payouts"), amountCents: v.number(), rows: v.number() }),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    let reference = args.reference.trim().slice(0, 200);
    if (!reference) throw new ConvexError({ code: "INVALID_INPUT", message: "Add the transaction hash or transfer reference." });
    const rows = await payableRows(ctx, args.recipientId);
    const amountCents = rows.reduce((sum, row) => sum + row.amountCents, 0);
    if (amountCents !== args.expectedCents) {
      throw new ConvexError({ code: "CHANGED", message: "This balance changed since the page loaded. Check the new amount." });
    }
    if (amountCents <= 0) throw new ConvexError({ code: "NOTHING_DUE", message: "Nothing is payable to this creator." });
    if (args.method === "usdc") {
      // A USDC payment is recorded by its transaction hash, as withdrawals are, so one transfer can't
      // count twice (a pasted Monadscan link works too).
      const hash = /0x[0-9a-fA-F]{64}/u.exec(reference)?.[0]?.toLowerCase();
      if (!hash) throw new ConvexError({ code: "INVALID_INPUT", message: "For USDC, paste the transaction hash (0x and 64 letters and numbers) or its Monadscan link." });
      reference = hash;
      const used =
        (await ctx.db.query("payouts").withIndex("by_reference", (q) => q.eq("reference", hash)).first()) ??
        (await ctx.db.query("payoutRequests").withIndex("by_txHash", (q) => q.eq("txHash", hash)).first());
      if (used) throw new ConvexError({ code: "USED", message: "That transaction was already recorded for a payout." });
    }

    const now = Date.now();
    const payoutId = await ctx.db.insert("payouts", {
      recipientId: args.recipientId,
      amountCents,
      rows: rows.length,
      method: args.method,
      reference,
      paidBy: owner._id,
      paidAt: now,
    });
    for (const row of rows) await ctx.db.patch("earnings", row._id, { state: "paid", payoutId, updatedAt: now });
    return { payoutId, amountCents, rows: rows.length };
  },
});

const payoutView = v.object({
  id: v.id("payouts"),
  username: v.optional(v.string()),
  amountCents: v.number(),
  method: methodValidator,
  reference: v.string(),
  paidAt: v.number(),
});

// The latest payouts, for the owner.
export const history = query({
  args: {},
  returns: v.array(payoutView),
  handler: async (ctx) => {
    await requireOwner(ctx);
    const payouts = await ctx.db.query("payouts").withIndex("by_paidAt").order("desc").take(50);
    const out = [];
    for (const payout of payouts) {
      const user = await ctx.db.get("users", payout.recipientId);
      out.push({
        id: payout._id,
        ...(user?.username ? { username: user.username } : {}),
        amountCents: payout.amountCents,
        method: payout.method,
        reference: payout.reference,
        paidAt: payout.paidAt,
      });
    }
    return out;
  },
});

// A member's own payouts, for /me/earnings.
export const mine = query({
  args: {},
  returns: v.array(v.object({ amountCents: v.number(), method: methodValidator, reference: v.string(), paidAt: v.number() })),
  handler: async (ctx) => {
    const viewer = await getViewerUser(ctx);
    if (!viewer) return [];
    const payouts = await ctx.db
      .query("payouts")
      .withIndex("by_recipient_paidAt", (q) => q.eq("recipientId", viewer._id))
      .order("desc")
      .take(24);
    return payouts.map(({ amountCents, method, reference, paidAt }) => ({ amountCents, method, reference, paidAt }));
  },
});


// ---- Withdrawals (docs/plans/2026-10-13-feat-creator-payouts.md) ----
// A creator saves a USDC address they own and presses Withdraw; that locks their payable earnings
// in a request. The owner sends the USDC from CultRemix's treasury (whose key is on no server) and
// pastes the transaction hash; CultRemix finds the transfer on Monad and only then marks the rows
// Paid. Bank and card payouts come later, through a provider.

// The network payouts use here, its USDC, and addresses that must never receive a payout.
function payoutChain(env: Record<string, string | undefined> = process.env) {
  const name = env.DEPLOYMENT_ENV?.trim().toLowerCase() === "prod" ? "prod" : env.DEPLOYMENT_ENV?.trim().toLowerCase() === "staging" ? "staging" : "dev";
  const settings = CHAIN_ENVIRONMENTS[name];
  const network = name === "prod" ? MONAD_MAINNET : MONAD_TESTNET;
  return {
    network,
    rpcUrl: env.MONAD_RPC_URL?.trim() || network.rpcUrl,
    usdc: USDC_BY_CHAIN[network.chainId],
    forbidden: [settings.registryAddress, settings.relayerAddress, env.PAYOUT_TREASURY_ADDRESS?.trim()],
    // The wallet payouts are sent from. When set, a transfer only counts if it came from it.
    treasury: env.PAYOUT_TREASURY_ADDRESS?.trim() || null,
  };
}

const OPEN = ["requested", "sending", "sent"] as const;

async function openRequest(ctx: QueryCtx, userId: Id<"users">) {
  const recent = await ctx.db
    .query("payoutRequests")
    .withIndex("by_user_requested", (q) => q.eq("userId", userId))
    .order("desc")
    .take(10);
  return recent.find((row) => (OPEN as ReadonlyArray<string>).includes(row.status)) ?? null;
}

async function accountOf(ctx: QueryCtx, userId: Id<"users">) {
  return await ctx.db.query("payoutAccounts").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
}

const requestView = v.object({
  id: v.id("payoutRequests"),
  amountCents: v.number(),
  address: v.string(),
  status: v.union(v.literal("requested"), v.literal("sending"), v.literal("sent"), v.literal("paid"), v.literal("canceled")),
  requestedAt: v.number(),
  txUrl: v.union(v.string(), v.null()),
  cancelReason: v.union(v.string(), v.null()),
});

function viewOf(row: Doc<"payoutRequests">) {
  const network = row.chainId === MONAD_MAINNET.chainId ? MONAD_MAINNET : MONAD_TESTNET;
  return {
    id: row._id,
    amountCents: row.amountCents,
    address: row.address,
    status: row.status,
    requestedAt: row.requestedAt,
    txUrl: row.txHash && row.status === "paid" ? explorerTxUrl(network, row.txHash) : null,
    cancelReason: row.cancelReason ?? null,
  };
}

// /me/earnings, How you get paid: the member's address and its hold, whether their tax form is on
// file, what they could withdraw now, and their open and past requests.
export const myPayouts = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      network: v.string(),
      address: v.union(v.string(), v.null()),
      holdUntil: v.union(v.number(), v.null()),
      taxForm: v.boolean(),
      payableCents: v.number(),
      minimumCents: v.number(),
      // Why Withdraw isn't open, or null when it is.
      blocked: v.union(v.null(), v.literal("no_address"), v.literal("hold"), v.literal("tax_form"), v.literal("minimum"), v.literal("open")),
      open: v.union(v.null(), requestView),
      past: v.array(requestView),
    }),
  ),
  handler: async (ctx) => {
    const viewer = await getViewerUser(ctx);
    if (!viewer) return null;
    const account = await accountOf(ctx, viewer._id);
    const open = await openRequest(ctx, viewer._id);
    const payableCents = (await payableRows(ctx, viewer._id)).reduce((sum, row) => sum + row.amountCents, 0);
    const now = Date.now();
    const blocked = open
      ? ("open" as const)
      : !account
        ? ("no_address" as const)
        : account.holdUntil > now
          ? ("hold" as const)
          : !account.taxForm
            ? ("tax_form" as const)
            : payableCents < MIN_PAYOUT_CENTS
              ? ("minimum" as const)
              : null;
    const past = await ctx.db
      .query("payoutRequests")
      .withIndex("by_user_requested", (q) => q.eq("userId", viewer._id))
      .order("desc")
      .take(12);
    return {
      network: payoutChain().network.testnet ? "Monad Testnet" : "Monad",
      address: account?.usdcAddress ?? null,
      holdUntil: account && account.holdUntil > now ? account.holdUntil : null,
      taxForm: Boolean(account?.taxForm),
      payableCents,
      minimumCents: MIN_PAYOUT_CENTS,
      blocked,
      open: open ? viewOf(open) : null,
      past: past.filter((row) => row._id !== open?._id).map(viewOf),
    };
  },
});

// Saves where the member is paid. Any new or changed address waits ADDRESS_HOLD_MS, and the member
// gets a notification and an email, so a takeover is noticed before money can go anywhere.
export const setAddress = mutation({
  args: { address: v.string() },
  returns: v.object({ holdUntil: v.number() }),
  handler: async (ctx, args) => {
    const user = await requireMember(ctx);
    if (!user.email) throw new ConvexError({ code: "NO_EMAIL", message: "Add an email to your account first, so we can tell you about payouts." });
    const chain = payoutChain();
    const check = checkPayoutAddress(args.address, [...chain.forbidden, user.walletAddress]);
    if (!check.ok) throw new ConvexError({ code: "INVALID_ADDRESS", message: check.message });
    if (await openRequest(ctx, user._id)) {
      throw new ConvexError({ code: "OPEN_REQUEST", message: "A withdrawal is on its way to your current address. Change it once that's done, or cancel the withdrawal first." });
    }
    const now = Date.now();
    const account = await accountOf(ctx, user._id);
    if (account?.usdcAddress === check.address) return { holdUntil: account.holdUntil };
    const holdUntil = now + ADDRESS_HOLD_MS;
    if (account) {
      await ctx.db.patch("payoutAccounts", account._id, { usdcAddress: check.address, addressSetAt: now, holdUntil, updatedAt: now });
    } else {
      await ctx.db.insert("payoutAccounts", { userId: user._id, usdcAddress: check.address, addressSetAt: now, holdUntil, updatedAt: now });
    }
    const short = `${check.address.slice(0, 6)}…${check.address.slice(-4)}`;
    const message = account
      ? `Your payout address changed to ${short}. Payouts can go to it in 48 hours. If you didn't change it, write to hey@cultremix.com now.`
      : `Your payout address is ${short}. Payouts can go to it in 48 hours.`;
    await notifyPayout(ctx, { recipientId: user._id, message });
    if (user.email) await ctx.scheduler.runAfter(0, internal.payouts.email, { to: user.email, subject: account ? "Your CultRemix payout address changed" : "Your CultRemix payout address", body: message });
    return { holdUntil };
  },
});

// Withdraw: the member's whole payable balance, locked into one request for the owner to send.
export const withdraw = mutation({
  args: {},
  returns: v.object({ requestId: v.id("payoutRequests"), amountCents: v.number() }),
  handler: async (ctx) => {
    const user = await requireMember(ctx);
    const account = await accountOf(ctx, user._id);
    const now = Date.now();
    if (await openRequest(ctx, user._id)) throw new ConvexError({ code: "OPEN_REQUEST", message: "You already have a withdrawal on its way." });
    if (!account) throw new ConvexError({ code: "NO_ADDRESS", message: "Add the address you want to be paid at first." });
    if (account.holdUntil > now) throw new ConvexError({ code: "HOLD", message: "Your payout address is new, so it waits 48 hours before money can go to it." });
    if (!account.taxForm) throw new ConvexError({ code: "TAX_FORM", message: "We need your tax form before the first payout. Write to hey@cultremix.com and we'll send it." });
    const rows = await payableRows(ctx, user._id);
    const amountCents = rows.reduce((sum, row) => sum + row.amountCents, 0);
    if (amountCents < MIN_PAYOUT_CENTS) {
      throw new ConvexError({ code: "MINIMUM", message: `Withdrawals start at ${usdcText(MIN_PAYOUT_CENTS)} USDC. Smaller balances carry over.` });
    }
    const requestId = await ctx.db.insert("payoutRequests", {
      userId: user._id,
      amountCents,
      rows: rows.length,
      method: "usdc",
      address: account.usdcAddress,
      chainId: payoutChain().network.chainId,
      status: "requested",
      requestedAt: now,
    });
    for (const row of rows) await ctx.db.patch("earnings", row._id, { payoutRequestId: requestId, updatedAt: now });
    const message = `@${user.username} asked to withdraw ${usdcText(amountCents)} USDC. Send it from Admin, Payouts.`;
    for (const person of (await staff(ctx)).owners) await notifyOpsAlert(ctx, { recipientId: person._id, message });
    return { requestId, amountCents };
  },
});

// Releases a request's earnings so they're payable again.
async function release(ctx: MutationCtx, request: Doc<"payoutRequests">) {
  const rows = await ctx.db.query("earnings").withIndex("by_payoutRequest", (q) => q.eq("payoutRequestId", request._id)).take(5000);
  const now = Date.now();
  for (const row of rows) await ctx.db.patch("earnings", row._id, { payoutRequestId: undefined, updatedAt: now });
}

// The member calls off a withdrawal the owner hasn't sent yet.
export const cancelMine = mutation({
  args: { requestId: v.id("payoutRequests") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireMember(ctx);
    const request = await ctx.db.get("payoutRequests", args.requestId);
    if (!request || request.userId !== user._id) throw new ConvexError({ code: "NOT_FOUND", message: "That withdrawal isn't yours." });
    if (request.status !== "requested" || request.txHash || request.sentAt) {
      throw new ConvexError({ code: "NOT_OPEN", message: "We've started sending that withdrawal, so it can't be canceled here. Write to hey@cultremix.com." });
    }
    await release(ctx, request);
    await ctx.db.patch("payoutRequests", request._id, { status: "canceled", cancelReason: "You canceled it.", decidedAt: Date.now(), decidedBy: user._id });
    return null;
  },
});

// ---- The owner's side (Admin, Payouts) ----

const adminRequest = v.object({
  id: v.id("payoutRequests"),
  username: v.union(v.string(), v.null()),
  email: v.union(v.string(), v.null()),
  amountCents: v.number(),
  usdc: v.string(),
  address: v.string(),
  status: v.union(v.literal("requested"), v.literal("sending"), v.literal("sent")),
  txHash: v.union(v.string(), v.null()),
  checkError: v.union(v.string(), v.null()),
  // Of its locked earnings, how much is on orders with a payment dispute opened since: it can't be
  // started until that's settled (or it's canceled and asked for again without them).
  disputedCents: v.number(),
  requestedAt: v.number(),
});

async function disputedIn(ctx: QueryCtx, requestId: Id<"payoutRequests">, limit = 5000) {
  const rows = await ctx.db.query("earnings").withIndex("by_payoutRequest", (q) => q.eq("payoutRequestId", requestId)).take(limit);
  const disputed = openDisputeCheck(ctx);
  let cents = 0;
  for (const row of rows) if (await disputed(row.orderId)) cents += row.amountCents;
  return cents;
}

// Open withdrawals, oldest first, and what sending them all takes.
export const openRequests = query({
  args: {},
  returns: v.object({ network: v.string(), usdcContract: v.string(), treasury: v.union(v.string(), v.null()), totalCents: v.number(), requests: v.array(adminRequest) }),
  handler: async (ctx) => {
    await requireOwner(ctx);
    const chain = payoutChain();
    const requests = [];
    for (const status of OPEN) {
      for (const row of await ctx.db.query("payoutRequests").withIndex("by_status_requested", (q) => q.eq("status", status)).take(50)) {
        const user = await ctx.db.get("users", row.userId);
        requests.push({
          id: row._id,
          username: user?.username ?? null,
          email: user?.email ?? null,
          amountCents: row.amountCents,
          usdc: usdcText(row.amountCents),
          address: row.address,
          status: row.status as "requested" | "sending" | "sent",
          txHash: row.txHash ?? null,
          checkError: row.checkError ?? null,
          // A short look per row keeps the list within Convex's read limits; starting and recording
          // check every locked row.
          disputedCents: await disputedIn(ctx, row._id, 200),
          requestedAt: row.requestedAt,
        });
      }
    }
    requests.sort((a, b) => a.requestedAt - b.requestedAt);
    return {
      network: chain.network.testnet ? "Monad Testnet" : "Monad mainnet",
      usdcContract: chain.usdc,
      treasury: chain.treasury,
      totalCents: requests.filter((r) => r.status !== "sent").reduce((sum, r) => sum + r.amountCents, 0),
      requests,
    };
  },
});

// Before sending anything, the owner starts a withdrawal: from then on the creator can't cancel it,
// so money can't be sent to a withdrawal that's gone. Refused while any of its earnings is on an
// order with an open payment dispute.
export const startSending = mutation({
  args: { requestId: v.id("payoutRequests") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const request = await ctx.db.get("payoutRequests", args.requestId);
    if (!request || request.status !== "requested") throw new ConvexError({ code: "NOT_OPEN", message: "That withdrawal isn't waiting to be started." });
    const disputed = await disputedIn(ctx, request._id);
    if (disputed !== 0) {
      throw new ConvexError({ code: "DISPUTED", message: `${usdcText(disputed)} USDC of it is from an order with an open payment dispute. Wait for it to settle, or cancel this one so they can ask again without it.` });
    }
    await ctx.db.patch("payoutRequests", request._id, { status: "sending", decidedBy: owner._id });
    return null;
  },
});

// The owner sent a started withdrawal's USDC: record the hash, and CultRemix checks it on Monad.
export const recordSent = mutation({
  args: { requestId: v.id("payoutRequests"), txHash: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const txHash = args.txHash.trim().toLowerCase();
    if (!/^0x[0-9a-f]{64}$/u.test(txHash)) throw new ConvexError({ code: "INVALID_INPUT", message: "Paste the transaction hash: 0x and 64 letters and numbers." });
    const request = await ctx.db.get("payoutRequests", args.requestId);
    if (!request || request.status !== "sending") throw new ConvexError({ code: "NOT_STARTED", message: "Start sending that withdrawal first." });
    // The money has left by now, so the hash is always recorded (a dispute opened since shows as a
    // warning on the row; startSending refused it before anything moved).
    const run = Date.now();
    await ctx.db.patch("payoutRequests", request._id, { checkRun: run, status: "sent", txHash, sentAt: Date.now(), decidedBy: owner._id, checkError: undefined, checks: 0 });
    await ctx.scheduler.runAfter(0, internal.payouts.check, { requestId: request._id, run });
    return null;
  },
});

// The owner calls off a withdrawal: its earnings are payable again, and the member hears why. Not
// while a transaction is being checked; and once a transaction hash was recorded for it, only with
// notPaid (the owner is sure that transaction didn't pay them). The hash stays on the record.
export const cancelRequest = mutation({
  args: { requestId: v.id("payoutRequests"), reason: v.string(), notPaid: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const request = await ctx.db.get("payoutRequests", args.requestId);
    if (!request || (request.status !== "requested" && request.status !== "sending")) {
      throw new ConvexError({ code: "NOT_OPEN", message: request?.status === "sent" ? "Its transaction is being checked. Wait for the check to finish." : "That withdrawal isn't open." });
    }
    // Once sending started, the USDC may have gone out even before a hash was pasted.
    if (request.status === "sending" && !args.notPaid) {
      throw new ConvexError({ code: "CONFIRM", message: "You started sending this one. Cancel only if you're sure no USDC went to them for it." });
    }
    const reason = args.reason.trim().slice(0, 300) || "We couldn't send it this time.";
    await release(ctx, request);
    await ctx.db.patch("payoutRequests", request._id, { status: "canceled", cancelReason: reason, decidedAt: Date.now(), decidedBy: owner._id });
    await notifyPayout(ctx, { recipientId: request.userId, message: `Your withdrawal of ${usdcText(request.amountCents)} USDC was canceled: ${reason} Your earnings are available again.` });
    return null;
  },
});

// A sent withdrawal whose check never finished (an action that died, a deploy mid-check): after its
// checks would have ended, the owner checks it again. Its hash stays.
const STALE_SENT_MS = 10 * 30_000 + 5 * 60_000;
export const checkAgain = mutation({
  args: { requestId: v.id("payoutRequests") },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireOwner(ctx);
    const request = await ctx.db.get("payoutRequests", args.requestId);
    if (!request || request.status !== "sent") throw new ConvexError({ code: "NOT_SENT", message: "That withdrawal isn't being checked." });
    if (Date.now() - (request.sentAt ?? 0) < STALE_SENT_MS) throw new ConvexError({ code: "TOO_SOON", message: "Its check is still running. Give it a few minutes." });
    // A new run: anything the old one still reports is ignored.
    const run = Date.now();
    await ctx.db.patch("payoutRequests", request._id, { checks: 0, sentAt: run, checkRun: run });
    await ctx.scheduler.runAfter(0, internal.payouts.check, { requestId: request._id, run });
    return null;
  },
});

// The owner has the member's tax form (W-9 or W-8BEN, by email), or takes that back.
export const setTaxForm = mutation({
  args: { userId: v.id("users"), onFile: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const account = await accountOf(ctx, args.userId);
    if (!account) throw new ConvexError({ code: "NO_ADDRESS", message: "This creator hasn't added a payout address yet." });
    await ctx.db.patch("payoutAccounts", account._id, { taxForm: args.onFile ? { at: Date.now(), by: owner._id } : undefined, updatedAt: Date.now() });
    return null;
  },
});

const accountView = v.object({
  userId: v.id("users"),
  username: v.union(v.string(), v.null()),
  address: v.string(),
  holdUntil: v.union(v.number(), v.null()),
  taxForm: v.boolean(),
});

// Creators who've added a payout address, for the tax-form switch.
export const accounts = query({
  args: {},
  returns: v.array(accountView),
  handler: async (ctx) => {
    await requireOwner(ctx);
    const now = Date.now();
    const rows = await ctx.db.query("payoutAccounts").order("desc").take(200);
    const out = [];
    for (const row of rows) {
      const user = await ctx.db.get("users", row.userId);
      out.push({ userId: row.userId, username: user?.username ?? null, address: row.usdcAddress, holdUntil: row.holdUntil > now ? row.holdUntil : null, taxForm: Boolean(row.taxForm) });
    }
    return out;
  },
});

// ---- Checking a sent payout on Monad ----

const MAX_CHECKS = 10;
const CHECK_EVERY_MS = 30_000;

// A transfer log already used: by another paid withdrawal in the same transaction, or a hash an
// earlier payout recorded by hand.
async function logTaken(ctx: QueryCtx, request: Doc<"payoutRequests">, txHash: string, logIndex: number) {
  const others = await ctx.db.query("payoutRequests").withIndex("by_txHash", (q) => q.eq("txHash", txHash)).take(200);
  if (others.some((row) => row._id !== request._id && row.status === "paid" && row.logIndex === logIndex)) return true;
  const recorded = await ctx.db.query("payouts").withIndex("by_reference", (q) => q.eq("reference", txHash)).take(50);
  return recorded.some((payout) => payout._id !== request.payoutId && payout.method === "usdc" && !others.some((row) => row.payoutId === payout._id));
}

export const checkJob = internalQuery({
  args: { requestId: v.id("payoutRequests") },
  returns: v.union(
    v.null(),
    v.object({ txHash: v.string(), address: v.string(), amountCents: v.number(), chainId: v.number(), claimed: v.array(v.number()), checks: v.number() }),
  ),
  handler: async (ctx, args) => {
    const request = await ctx.db.get("payoutRequests", args.requestId);
    if (!request || request.status !== "sent" || !request.txHash) return null;
    const txHash = request.txHash;
    const others = await ctx.db.query("payoutRequests").withIndex("by_txHash", (q) => q.eq("txHash", txHash)).take(200);
    const claimed = others.filter((row) => row._id !== request._id && row.status === "paid" && row.logIndex !== undefined).map((row) => row.logIndex!);
    return { txHash, address: request.address, amountCents: request.amountCents, chainId: request.chainId, claimed, checks: request.checks ?? 0 };
  },
});

// Reads the transaction's receipt and looks for the request's USDC transfer (from the treasury,
// when PAYOUT_TREASURY_ADDRESS is set). A transaction not on Monad yet, or Monad not answering, is
// checked again every 30 seconds, ten times; anything else that doesn't match goes back to the owner
// (status sending) with the reason. The creator can't cancel it then.
export const check = internalAction({
  args: { requestId: v.id("payoutRequests"), run: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const job = await ctx.runQuery(internal.payouts.checkJob, { requestId: args.requestId });
    if (!job) return null;
    const chain = payoutChain();
    const usdc = USDC_BY_CHAIN[job.chainId];
    let receipt = null;
    let unreachable: string | null = null;
    try {
      const rpc = chainDeps().rpc(chain.rpcUrl);
      const chainId = await rpc.getChainId();
      if (chainId !== job.chainId) {
        await ctx.runMutation(internal.payouts.checked, { run: args.run, requestId: args.requestId, error: `MONAD_RPC_URL answers for chain ${chainId}, not ${job.chainId}.` });
        return null;
      }
      receipt = await rpc.getTransactionReceipt(job.txHash as Hex);
    } catch (error) {
      unreachable = error instanceof Error ? error.message : String(error);
      console.error("payouts.check", unreachable);
    }
    if ((!receipt || unreachable) && job.checks + 1 < MAX_CHECKS) {
      await ctx.runMutation(internal.payouts.checked, { run: args.run, requestId: args.requestId, retry: true });
      return null;
    }
    if (unreachable) {
      await ctx.runMutation(internal.payouts.checked, { run: args.run, requestId: args.requestId, error: "Monad didn't answer, so the transfer couldn't be checked. Check it again in a few minutes." });
      return null;
    }
    const match = usdc
      ? matchTransfer({ receipt, usdc, to: job.address as Address, from: (chain.treasury ?? undefined) as Address | undefined, cents: job.amountCents, claimed: job.claimed })
      : { ok: false as const, message: "Payouts don't run on this network." };
    await ctx.runMutation(internal.payouts.checked, match.ok ? { run: args.run, requestId: args.requestId, logIndex: match.logIndex } : { run: args.run, requestId: args.requestId, error: match.message });
    return null;
  },
});

export const checked = internalMutation({
  args: { requestId: v.id("payoutRequests"), run: v.optional(v.number()), logIndex: v.optional(v.number()), error: v.optional(v.string()), retry: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const request = await ctx.db.get("payoutRequests", args.requestId);
    if (!request || request.status !== "sent" || !request.txHash) return null;
    // Only the latest check run counts (checkAgain starts a new one).
    if (request.checkRun !== undefined && args.run !== request.checkRun) return null;
    const checks = (request.checks ?? 0) + 1;
    if (args.retry) {
      await ctx.db.patch("payoutRequests", request._id, { checks });
      await ctx.scheduler.runAfter(CHECK_EVERY_MS, internal.payouts.check, { requestId: request._id, run: args.run });
      return null;
    }
    // Checked again here, in the same transaction as marking it paid, so two checks of one
    // transaction can't both take the same transfer.
    const taken = args.logIndex !== undefined && (await logTaken(ctx, request, request.txHash, args.logIndex));
    const error = taken ? "That transfer already paid another withdrawal or a recorded payout." : args.error;
    if (error !== undefined || args.logIndex === undefined) {
      // Back to the owner: fix the hash, or cancel if it really didn't pay them. Rows stay locked.
      await ctx.db.patch("payoutRequests", request._id, { status: "sending", checks, checkError: error ?? "The transfer wasn't found." });
      for (const person of (await staff(ctx)).owners) {
        await notifyOpsAlert(ctx, { recipientId: person._id, message: `A payout's transaction didn't check out: ${error ?? "the transfer wasn't found"}. See Admin, Payouts.` });
      }
      return null;
    }
    // Found: the locked rows are Paid under one payout, the record of what was sent.
    const rows = await ctx.db.query("earnings").withIndex("by_payoutRequest", (q) => q.eq("payoutRequestId", request._id)).take(5000);
    const now = Date.now();
    const payoutId = await ctx.db.insert("payouts", {
      recipientId: request.userId,
      amountCents: request.amountCents,
      rows: rows.length,
      method: "usdc",
      reference: request.txHash!,
      paidBy: request.decidedBy ?? request.userId,
      paidAt: now,
    });
    for (const row of rows) await ctx.db.patch("earnings", row._id, { state: "paid", payoutId, updatedAt: now });
    await ctx.db.patch("payoutRequests", request._id, { status: "paid", logIndex: args.logIndex, checks, checkError: undefined, payoutId, decidedAt: now });
    const message = `${usdcText(request.amountCents)} USDC is on its way to ${request.address.slice(0, 6)}…${request.address.slice(-4)}. It's confirmed on Monad.`;
    await notifyPayout(ctx, { recipientId: request.userId, message });
    const user = await ctx.db.get("users", request.userId);
    if (user?.email) await ctx.scheduler.runAfter(0, internal.payouts.email, { to: user.email, subject: "Your CultRemix payout was sent", body: message });
    return null;
  },
});

export const email = internalAction({
  args: { to: v.string(), subject: v.string(), body: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const siteUrl = process.env.SITE_URL ?? "https://cultremix.com";
    const escape = (text: string) => text.replace(/[&<>"]/gu, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    const html =
      '<!doctype html><html><body style="margin:0;padding:0;background:#ffffff;"><div style="max-width:520px;margin:0 auto;padding:32px 24px;font-family:Inter,Helvetica,Arial,sans-serif;color:#000000;">' +
      '<p style="margin:0 0 24px;font-size:13px;font-weight:900;letter-spacing:0.2em;">CULTREMIX</p>' +
      '<p style="margin:0 0 24px;font-size:18px;line-height:1.4;font-weight:700;">' + escape(args.body) + "</p>" +
      '<p style="margin:0;"><a href="' + escape(siteUrl + "/me/earnings") + '" style="display:inline-block;background:#000000;color:#ffffff;text-decoration:none;font-weight:900;padding:12px 20px;border-radius:12px;">Your earnings</a></p>' +
      "</div></body></html>";
    await sendEmail(ctx, { to: args.to, subject: args.subject, html });
    return null;
  },
});
