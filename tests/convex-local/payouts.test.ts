import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeAbiParameters, pad } from "viem";
import { api, internal } from "../../convex/_generated/api";
import { setChainDepsForTests } from "../../convex/lib/chain/deps";
import { USDC_BY_CHAIN } from "../../convex/lib/payoutRules";
import type { ChainReceipt, ChainRpc } from "../../convex/lib/chain/rpc";
import { newTest } from "./setup";
import type { Id } from "../../convex/_generated/dataModel";

type T = ReturnType<typeof newTest>;

const OWNER = { subject: "test|owner", issuer: "test" };
const CREATOR = { subject: "test|creator", issuer: "test" };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  setChainDepsForTests(null);
});

// A creator with matured earnings from real orders (two sales and a refund taken after one
// matured), a pending sale, a paid sale from before, and test earnings that are never paid.
async function ledger(t: T) {
  return await t.run(async (ctx) => {
    await ctx.db.insert("users", { name: "Owner", authId: OWNER.subject, platformRole: "super_admin_owner" });
    const creator = await ctx.db.insert("users", { name: "Maker", email: "maker@example.com", authId: CREATOR.subject, username: "maker", usernameLower: "maker", creatorNumber: 2, walletAddress: "0x00000000000000000000000000000000000000aa" });
    const now = Date.now();
    const orderId = await ctx.db.insert("orders", {
      shopifyOrderId: "9001",
      shopDomain: "s.myshopify.com",
      isTest: false,
      simulated: false,
      financialState: "PAID",
      cancelled: false,
      currency: "USD",
      totalCents: 7200,
      fulfillmentState: "shipped",
      createdAt: now,
      updatedAt: now,
    });
    const orderItemId = await ctx.db.insert("orderItems", {
      orderId,
      shopifyLineItemId: "1",
      quantity: 2,
      unitPriceCents: 3600,
      discountCents: 0,
      configVersion: 1,
      recipients: [],
      baseCents: 7200,
      poolCents: 1080,
      unitPoolCents: [540, 540],
      createdAt: now,
    });
    const row = (fields: { amountCents: number; state: "available" | "pending" | "paid"; kind?: "sale" | "reversal"; simulated?: boolean; unit?: number }) =>
      ctx.db.insert("earnings", {
        recipientId: creator,
        orderId,
        orderItemId,
        unit: fields.unit ?? 1,
        kind: fields.kind ?? "sale",
        roles: ["creator"],
        amountCents: fields.amountCents,
        state: fields.state,
        simulated: fields.simulated ?? false,
        createdAt: now,
        updatedAt: now,
      });
    await row({ amountCents: 4000, state: "available" });
    await row({ amountCents: 2500, state: "available", unit: 2 });
    await row({ amountCents: -500, state: "available", kind: "reversal" });
    await row({ amountCents: 900, state: "pending" });
    await row({ amountCents: 1200, state: "paid" });
    await row({ amountCents: 7700, state: "available", simulated: true });
    return { creator: creator };
  });
}

describe("payouts", () => {
  it("shows each creator's payable balance from real orders, refunds after maturity included", async () => {
    const t = newTest();
    const { creator } = await ledger(t);
    const { creators, minimumCents } = await t.withIdentity(OWNER).query(api.payouts.balances, {});
    expect(minimumCents).toBe(5000);
    expect(creators).toEqual([
      {
        recipientId: creator,
        username: "maker",
        creatorNumber: 2,
        walletAddress: "0x00000000000000000000000000000000000000aa",
        email: "maker@example.com",
        availableCents: 6000,
        requestedCents: 0,
        disputedCents: 0,
        pendingCents: 900,
        paidCents: 1200,
        rows: 3,
      },
    ]);
    await expect(t.withIdentity(CREATOR).query(api.payouts.balances, {})).rejects.toThrow(/Owner only/u);
  });

  it("records a payout for exactly the balance shown, and the creator sees it", async () => {
    const t = newTest();
    const { creator } = await ledger(t);
    const owner = t.withIdentity(OWNER);
    // A balance that changed since the page loaded isn't recorded.
    await expect(owner.mutation(api.payouts.markPaid, { recipientId: creator, expectedCents: 6500, method: "usdc", reference: "0x" + "a".repeat(64) })).rejects.toThrow(/changed/u);
    await expect(owner.mutation(api.payouts.markPaid, { recipientId: creator, expectedCents: 6000, method: "usdc", reference: "  " })).rejects.toThrow(/reference/u);

    const done = await owner.mutation(api.payouts.markPaid, { recipientId: creator, expectedCents: 6000, method: "usdc", reference: "0x" + "a".repeat(64) });
    // The same transfer can't be recorded again, pasted any way.
    await t.run(async (ctx) => {
      const row = (await ctx.db.query("earnings").filter((q) => q.eq(q.field("state"), "pending")).first())!;
      await ctx.db.patch("earnings", row._id, { state: "available" });
    });
    await expect(owner.mutation(api.payouts.markPaid, { recipientId: creator, expectedCents: 900, method: "usdc", reference: "https://monadscan.com/tx/0x" + "A".repeat(64) })).rejects.toThrow(/already recorded/u);
    await t.run(async (ctx) => {
      const row = (await ctx.db.query("earnings").filter((q) => q.and(q.eq(q.field("state"), "available"), q.eq(q.field("amountCents"), 900))).first())!;
      await ctx.db.patch("earnings", row._id, { state: "pending" });
    });
    expect(done).toMatchObject({ amountCents: 6000, rows: 3 });
    const after = (await owner.query(api.payouts.balances, {})).creators[0];
    expect(after).toMatchObject({ availableCents: 0, paidCents: 7200, pendingCents: 900 });
    // Test earnings stay unpaid.
    const test = await t.run((ctx) => ctx.db.query("earnings").filter((q) => q.eq(q.field("simulated"), true)).first());
    expect(test?.state).toBe("available");
    expect(await owner.query(api.payouts.history, {})).toMatchObject([{ username: "maker", amountCents: 6000, method: "usdc", reference: "0x" + "a".repeat(64) }]);
    expect(await t.withIdentity(CREATOR).query(api.payouts.mine, {})).toMatchObject([{ amountCents: 6000, method: "usdc", reference: "0x" + "a".repeat(64) }]);
    await expect(owner.mutation(api.payouts.markPaid, { recipientId: creator, expectedCents: 0, method: "usdc", reference: "again" })).rejects.toThrow(/Nothing is payable/u);
  });
});


const PAYOUT_ADDRESS = "0x1111111111111111111111111111111111111111";
const TX = "0x" + "ab".repeat(32);
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef" as const;

// A Monad whose only transaction is a USDC transfer of these units to this address.
function fakeMonad(receipt: () => ChainReceipt | null) {
  const rpc = { getChainId: async () => 10143, getTransactionReceipt: async () => receipt() } as unknown as ChainRpc;
  setChainDepsForTests({ rpc: () => rpc });
}
function usdcReceipt(to: string, units: bigint): ChainReceipt {
  return {
    transactionHash: TX as `0x${string}`,
    status: "success",
    blockNumber: 1n,
    blockHash: ("0x" + "cd".repeat(32)) as `0x${string}`,
    logs: [
      {
        address: USDC_BY_CHAIN[10143],
        topics: [TRANSFER, pad("0x2222222222222222222222222222222222222222"), pad(to as `0x${string}`)],
        data: encodeAbiParameters([{ type: "uint256" }], [units]),
        logIndex: 0,
      } as never,
    ],
  };
}

describe("withdrawals", () => {
  it("takes an address, waits out its hold and the tax form, locks the balance, and pays only once Monad shows the transfer", async () => {
    const t = newTest();
    vi.stubEnv("DEPLOYMENT_ENV", "dev");
    const { creator } = await ledger(t);
    const me = t.withIdentity(CREATOR);
    const owner = t.withIdentity(OWNER);

    // Refused: the member's own signing wallet. Accepted: their own wallet, then a 48-hour hold.
    await expect(me.mutation(api.payouts.setAddress, { address: "0x00000000000000000000000000000000000000aa" })).rejects.toThrow(/belongs to CultRemix/u);
    await me.mutation(api.payouts.setAddress, { address: PAYOUT_ADDRESS });
    expect(await me.query(api.payouts.myPayouts, {})).toMatchObject({ payableCents: 6000, blocked: "hold" });
    await expect(me.mutation(api.payouts.withdraw, {})).rejects.toThrow(/48 hours/u);
    vi.advanceTimersByTime(48 * 60 * 60 * 1000 + 1);
    expect(await me.query(api.payouts.myPayouts, {})).toMatchObject({ blocked: "tax_form" });
    await owner.mutation(api.payouts.setTaxForm, { userId: creator, onFile: true });
    expect(await me.query(api.payouts.myPayouts, {})).toMatchObject({ blocked: null });

    // Withdraw locks exactly the payable rows; nothing can be asked for or recorded twice.
    const { amountCents } = await me.mutation(api.payouts.withdraw, {});
    expect(amountCents).toBe(6000);
    await expect(me.mutation(api.payouts.withdraw, {})).rejects.toThrow(/already/u);
    await expect(owner.mutation(api.payouts.markPaid, { recipientId: creator, expectedCents: 6000, method: "usdc", reference: "x" })).rejects.toThrow(/changed/u);
    await expect(me.mutation(api.payouts.setAddress, { address: "0x3333333333333333333333333333333333333333" })).rejects.toThrow(/on its way/u);
    const [request] = (await owner.query(api.payouts.openRequests, {})).requests;
    expect(request).toMatchObject({ usdc: "60.00", address: PAYOUT_ADDRESS, status: "requested" });

    // A hash needs the withdrawal started first; once started, the creator can't cancel it.
    await expect(owner.mutation(api.payouts.recordSent, { requestId: request.id, txHash: TX })).rejects.toThrow(/Start sending/u);
    await owner.mutation(api.payouts.startSending, { requestId: request.id });
    await expect(me.mutation(api.payouts.cancelMine, { requestId: request.id })).rejects.toThrow(/started sending/u);
    // A transaction that sent the wrong amount goes back to the owner, with the reason; still not cancelable by the creator.
    fakeMonad(() => usdcReceipt(PAYOUT_ADDRESS, 50_000_000n));
    await owner.mutation(api.payouts.recordSent, { requestId: request.id, txHash: TX });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const retry = (await owner.query(api.payouts.openRequests, {})).requests[0];
    expect(retry).toMatchObject({ status: "sending", checkError: expect.stringMatching(/not 60.00 USDC/u) });
    await expect(me.mutation(api.payouts.cancelMine, { requestId: request.id })).rejects.toThrow();
    await expect(owner.mutation(api.payouts.cancelRequest, { requestId: request.id, reason: "x" })).rejects.toThrow(/sure/u);
    // Record paid takes a USDC hash only once, whichever way it's pasted.
    // (Record paid only covers unlocked rows, so the hash check is exercised once a payout is recorded.)
    // While locked, the balance shows as in a withdrawal, not available.
    expect((await owner.query(api.payouts.balances, {})).creators[0]).toMatchObject({ availableCents: 0, requestedCents: 6000 });

    // The right one: paid, the rows are Paid, and the member hears.
    fakeMonad(() => usdcReceipt(PAYOUT_ADDRESS, 60_000_000n));
    await owner.mutation(api.payouts.recordSent, { requestId: request.id, txHash: TX });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await owner.query(api.payouts.openRequests, {})).requests).toHaveLength(0);
    const mine = await me.query(api.payouts.myPayouts, {});
    expect(mine).toMatchObject({ payableCents: 0, open: null, past: [{ status: "paid", amountCents: 6000 }] });
    expect(await me.query(api.payouts.mine, {})).toMatchObject([{ amountCents: 6000, method: "usdc", reference: TX }]);
    const paid = await t.run((ctx) => ctx.db.query("earnings").filter((q) => q.eq(q.field("state"), "paid")).collect());
    expect(paid.reduce((sum, row) => sum + row.amountCents, 0)).toBe(1200 + 6000);
    const notes = await t.run((ctx) => ctx.db.query("notifications").filter((q) => q.eq(q.field("recipientId"), creator)).collect());
    expect(notes.at(-1)).toMatchObject({ kind: "payout", note: expect.stringMatching(/60.00 USDC is on its way/u) });
  });

  it("releases a canceled withdrawal's earnings, and waits for a transaction not on Monad yet", async () => {
    const t = newTest();
    vi.stubEnv("DEPLOYMENT_ENV", "dev");
    const { creator } = await ledger(t);
    const me = t.withIdentity(CREATOR);
    const owner = t.withIdentity(OWNER);
    await me.mutation(api.payouts.setAddress, { address: PAYOUT_ADDRESS });
    vi.advanceTimersByTime(48 * 60 * 60 * 1000 + 1);
    await owner.mutation(api.payouts.setTaxForm, { userId: creator, onFile: true });
    const first = await me.mutation(api.payouts.withdraw, {});
    await me.mutation(api.payouts.cancelMine, { requestId: first.requestId });
    expect(await me.query(api.payouts.myPayouts, {})).toMatchObject({ payableCents: 6000, open: null });

    const second = await me.mutation(api.payouts.withdraw, {});
    let mined = false;
    fakeMonad(() => (mined ? usdcReceipt(PAYOUT_ADDRESS, 60_000_000n) : null));
    await owner.mutation(api.payouts.startSending, { requestId: second.requestId });
    await owner.mutation(api.payouts.recordSent, { requestId: second.requestId, txHash: TX });
    // Not on Monad yet: it checks again in 30 seconds.
    const run = (await t.run((ctx) => ctx.db.get("payoutRequests", second.requestId)))!.checkRun;
    await t.action(internal.payouts.check, { requestId: second.requestId, run });
    expect((await t.run((ctx) => ctx.db.get("payoutRequests", second.requestId)))).toMatchObject({ status: "sent", checks: 1 });
    mined = true;
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await t.run((ctx) => ctx.db.get("payoutRequests", second.requestId)))?.status).toBe("paid");
    // Only the member can cancel their own, and only before it's sent; only the owner sends.
    await expect(t.withIdentity(CREATOR).mutation(api.payouts.recordSent, { requestId: second.requestId, txHash: TX })).rejects.toThrow();
  });
});

describe("a transfer pays one withdrawal", () => {
  it("won't let a second withdrawal, or a hash recorded by hand, take a transfer already used", async () => {
    const t = newTest();
    vi.stubEnv("DEPLOYMENT_ENV", "dev");
    const { creator } = await ledger(t);
    const me = t.withIdentity(CREATOR);
    const owner = t.withIdentity(OWNER);
    await me.mutation(api.payouts.setAddress, { address: PAYOUT_ADDRESS });
    vi.advanceTimersByTime(48 * 60 * 60 * 1000 + 1);
    await owner.mutation(api.payouts.setTaxForm, { userId: creator, onFile: true });
    // The same hash was recorded by hand for an earlier payment.
    await t.run(async (ctx) => {
      const owner_ = (await ctx.db.query("users").filter((q) => q.eq(q.field("platformRole"), "super_admin_owner")).first())!;
      await ctx.db.insert("payouts", { recipientId: creator, amountCents: 6000, rows: 0, method: "usdc", reference: TX, paidBy: owner_._id, paidAt: Date.now() });
    });
    const { requestId } = await me.mutation(api.payouts.withdraw, {});
    fakeMonad(() => usdcReceipt(PAYOUT_ADDRESS, 60_000_000n));
    await owner.mutation(api.payouts.startSending, { requestId });
    await owner.mutation(api.payouts.recordSent, { requestId, txHash: TX });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run((ctx) => ctx.db.get("payoutRequests", requestId))).toMatchObject({ status: "sending", checkError: expect.stringMatching(/already paid/u) });
  });
});
