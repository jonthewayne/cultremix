import { v } from "convex/values";
import { PURCHASE_CREDITS_PER_ITEM } from "../shared/config/purchaseCredits";
import { query } from "./_generated/server";
import { getViewerUser } from "./identity";
import { sha256Hex } from "./lib/economicsConfigs";
import { isPhoneTempEmail } from "./lib/phone";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

// Every item bought comes with studio credits so the buyer can make their own designs (owner,
// December 2026; docs/decisions.md). A member whose email matches the order gets them when it's
// paid; a buyer without an account gets them on signing up with that email, which an email code or
// magic link proves. A held grant never expires.

// Orders paid before this get none: the grant began on December 17, 2026, and older orders that
// happen to be synced again shouldn't pick it up by accident.
export const PURCHASE_CREDITS_FROM = Date.parse("2026-12-17T08:00:00Z");

type Ctx = Pick<MutationCtx, "db">;

// Only a real, proven email can carry credits: phone sign-ups get a placeholder address.
function usableEmail(email: string | undefined | null): string | null {
  const normalized = email?.trim().toLowerCase();
  if (!normalized || isPhoneTempEmail(normalized)) return null;
  return normalized;
}

// A held grant is found by a keyed hash of the buyer's email, so the table holds no address and
// can't be checked against a list of guesses without the key. The key is ARTIST_HASH_SECRET, which
// never changes once set (docs/environment-variables.md); the prefix keeps the two uses apart.
// Without it nothing is held (a member with the email still gets their credits at once).
export async function buyerEmailHash(email: string): Promise<string | null> {
  const secret = process.env.ARTIST_HASH_SECRET?.trim();
  if (!secret) return null;
  return await sha256Hex(`cultremix-buyer:${secret}:${email}`);
}

async function give(ctx: Ctx, row: Doc<"purchaseCredits">, userId: Id<"users">, now: number) {
  await ctx.db.insert("creditLedger", { userId, kind: "grant", amount: row.credits, reason: "purchase", orderId: row.orderId });
  await ctx.db.patch("purchaseCredits", row._id, { status: "granted", userId, grantedAt: now, emailHash: undefined });
}

// Items linked to a design, less any refunded. Only a refund that went through counts, so one
// still pending or later failed never shrinks a held grant.
async function unitsKept(ctx: Ctx, orderId: Id<"orders">) {
  const items = await ctx.db.query("orderItems").withIndex("by_order", (q) => q.eq("orderId", orderId)).take(250);
  const refunds = await ctx.db.query("refunds").withIndex("by_order", (q) => q.eq("orderId", orderId)).take(100);
  let units = 0;
  for (const item of items) {
    if (item.workId === undefined) continue;
    const refunded = refunds
      .filter((refund) => refund.status === "succeeded")
      .flatMap((refund) => refund.lines)
      .filter((line) => line.orderItemId === item._id)
      .reduce((sum, line) => sum + line.quantity, 0);
    units += Math.max(0, item.quantity - refunded);
  }
  return units;
}

/**
 * Records the credits a paid order comes with, once per order, and gives them to the member with
 * the buyer's email when there is one. While a grant waits, a cancellation voids it and a refund
 * shrinks it; credits already given stay, since they may be spent. Shopify test orders count only
 * where test orders are simulated (dev and staging).
 */
export async function grantPurchaseCredits(ctx: Ctx, orderId: Id<"orders">, now: number) {
  const order = await ctx.db.get("orders", orderId);
  if (!order) return;
  const existing = await ctx.db
    .query("purchaseCredits")
    .withIndex("by_order", (q) => q.eq("orderId", orderId))
    .unique();
  if (existing) {
    if (existing.status !== "waiting") return;
    const credits = order.cancelled ? 0 : (await unitsKept(ctx, orderId)) * PURCHASE_CREDITS_PER_ITEM;
    if (credits <= 0) await ctx.db.patch("purchaseCredits", existing._id, { status: "void", emailHash: undefined, voidedAt: now });
    else if (credits < existing.credits) await ctx.db.patch("purchaseCredits", existing._id, { credits });
    return;
  }
  if (order.economicEventAt === undefined || order.economicEventAt < PURCHASE_CREDITS_FROM || order.cancelled) return;
  if (order.isTest && !order.simulated) return;
  const email = usableEmail(order.recipient?.email);
  if (!email) return;
  const units = await unitsKept(ctx, orderId);
  if (units <= 0) return;

  const member = await ctx.db
    .query("users")
    .withIndex("by_email", (q) => q.eq("email", email))
    .first();
  const emailHash = member ? undefined : await buyerEmailHash(email);
  if (!member && !emailHash) {
    console.error("purchase credits not held: ARTIST_HASH_SECRET is not set");
    return;
  }
  const id = await ctx.db.insert("purchaseCredits", {
    orderId,
    credits: units * PURCHASE_CREDITS_PER_ITEM,
    status: "waiting",
    ...(emailHash ? { emailHash } : {}),
    createdAt: now,
  });
  if (member) await give(ctx, (await ctx.db.get("purchaseCredits", id))!, member._id, now);
}

// A new member collects whatever their email's orders were holding for them.
export async function claimPurchaseCredits(ctx: Ctx, userId: Id<"users">, email: string | undefined, now: number) {
  const usable = usableEmail(email);
  if (!usable) return 0;
  const emailHash = await buyerEmailHash(usable);
  if (!emailHash) return 0;
  const waiting = await ctx.db
    .query("purchaseCredits")
    .withIndex("by_emailHash_status", (q) => q.eq("emailHash", emailHash).eq("status", "waiting"))
    .take(100);
  for (const row of waiting) await give(ctx, row, userId, now);
  return waiting.reduce((sum, row) => sum + row.credits, 0);
}

// A privacy request for the order: forget the buyer's email hash; a grant still waiting is void.
export async function forgetPurchaseCredits(ctx: Ctx, orderId: Id<"orders">, now: number) {
  const row = await ctx.db
    .query("purchaseCredits")
    .withIndex("by_order", (q) => q.eq("orderId", orderId))
    .unique();
  if (!row || row.emailHash === undefined) return;
  await ctx.db.patch("purchaseCredits", row._id, {
    emailHash: undefined,
    ...(row.status === "waiting" ? { status: "void" as const, voidedAt: now } : {}),
  });
}

// The signed-in member's proven email, which the cart gives Shopify as the checkout email so the
// order's credits reach this account (src/server/cart.ts).
export const checkoutEmail = query({
  args: {},
  returns: v.union(v.string(), v.null()),
  handler: async (ctx) => {
    const user = await getViewerUser(ctx);
    return user ? usableEmail(user.email) : null;
  },
});
