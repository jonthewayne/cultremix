import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../../convex/_generated/api";
import { rawOrder } from "../fixtures/shopifyOrder";
import { newTest } from "./setup";
import { SHOP_ENV, deliver, fakeShopify, makeOnSale, makeUser, makeWork } from "./shopFixtures";
import type { Id } from "../../convex/_generated/dataModel";

type T = ReturnType<typeof newTest>;
type OrderArgs = Parameters<typeof rawOrder>[0];

vi.setConfig({ testTimeout: 30_000 });

const ORDER_ID = 5551234;
const DAY = 24 * 60 * 60 * 1000;
let shopify: ReturnType<typeof fakeShopify>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-20T00:00:00Z"));
  for (const [key, value] of Object.entries(SHOP_ENV)) vi.stubEnv(key, value);
  vi.stubEnv("DEPLOYMENT_ENV", "staging");
  vi.stubEnv("ARTIST_HASH_SECRET", "test-hash-secret");
  shopify = fakeShopify();
  vi.stubGlobal("fetch", shopify.fetchFake);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function designOnSale(t: T) {
  const creator = await makeUser(t, { name: "Ana", creatorNumber: 1 });
  const work = await makeWork(t, { creatorId: creator, family: 101, expression: 1, printKey: "works/101/001/print-x/print.png" });
  await makeOnSale(t, work, "101-001", 1000);
}

// A paid order for the design, paid by the fixture's buyer@example.com after the grant began.
const order = (quantity: number, extra: Partial<OrderArgs> = {}) =>
  rawOrder({ paidAt: "2026-12-19T17:00:00Z", lines: [{ id: 11, variant: 1001, quantity, price: "24.00" }], ...extra });

async function paid(t: T, raw = order(1)) {
  shopify.set(raw);
  await deliver(t, { topic: "orders/paid", body: { id: Number(raw.id.split("/").pop()) } });
}

async function credits(t: T, userId: Id<"users">) {
  const rows = await t.run((ctx) => ctx.db.query("creditLedger").withIndex("by_user", (q) => q.eq("userId", userId)).collect());
  return rows.filter((row) => row.reason === "purchase").reduce((sum, row) => sum + row.amount, 0);
}

const grants = (t: T) => t.run((ctx) => ctx.db.query("purchaseCredits").collect());

// Signs up the way Better Auth does once an email code or magic link proves the address.
async function signUp(t: T, email: string) {
  await t.mutation(internal.auth.onCreate, { model: "user", doc: { _id: `auth-${email}`, email, name: "Buyer" } });
  return (await t.run((ctx) => ctx.db.query("users").withIndex("by_email", (q) => q.eq("email", email.toLowerCase())).first()))!._id;
}

describe("credits that come with a purchase", () => {
  it("gives a member whose email paid for the order 10 credits an item, once", async () => {
    const t = newTest();
    await designOnSale(t);
    const buyer = await t.run((ctx) => ctx.db.insert("users", { name: "Buyer", email: "buyer@example.com" }));
    await paid(t, order(2));
    await deliver(t, { topic: "orders/updated", body: { id: ORDER_ID } });
    expect(await credits(t, buyer)).toBe(20);
    // Once given, the email's hash isn't kept.
    expect((await grants(t))[0].emailHash).toBeUndefined();
  });

  it("holds them for a buyer without an account until they sign up with that email, for every order", async () => {
    const t = newTest();
    await designOnSale(t);
    await paid(t, order(1));
    await paid(t, order(3, { id: 5551235, name: "#1002" }));
    const held = await grants(t);
    expect(held.map((row) => [row.status, row.credits])).toEqual([
      ["waiting", 10],
      ["waiting", 30],
    ]);
    expect(JSON.stringify(held)).not.toContain("buyer@example.com");

    const someoneElse = await signUp(t, "other@example.com");
    expect(await credits(t, someoneElse)).toBe(0);
    const buyer = await signUp(t, "Buyer@Example.com");
    expect(await credits(t, buyer)).toBe(40);
    // Replaying the order or the sign-up gives nothing more.
    await deliver(t, { topic: "orders/updated", body: { id: ORDER_ID } });
    await t.mutation(internal.auth.onCreate, { model: "user", doc: { _id: "auth-Buyer@Example.com", email: "buyer@example.com", name: "Buyer" } });
    expect(await credits(t, buyer)).toBe(40);
  });

  it("never gives them to a phone sign-up's placeholder email", async () => {
    const t = newTest();
    await designOnSale(t);
    vi.stubEnv("PHONE_TEMP_EMAIL_DOMAIN", "phone.cultremix.invalid");
    await paid(t, { ...order(1), email: "+15035550100@phone.cultremix.invalid" });
    expect(await grants(t)).toHaveLength(0);
  });

  it("gives nothing for an unpaid order or one paid before the grant began", async () => {
    const t = newTest();
    await designOnSale(t);
    shopify.set(order(1, { paid: false }));
    await deliver(t, { topic: "orders/create", body: { id: ORDER_ID } });
    await paid(t, order(1, { id: 5551236, paidAt: "2026-12-01T17:00:00Z" }));
    expect(await grants(t)).toHaveLength(0);
  });

  it("voids a held grant when the order is cancelled, and shrinks it when part is refunded", async () => {
    const t = newTest();
    await designOnSale(t);
    await paid(t, order(2));
    shopify.set(
      order(2, {
        updatedAt: "2026-12-19T19:00:00Z",
        refunds: [{ id: 900, createdAt: "2026-12-19T19:00:00Z", lines: [{ lineItem: 11, quantity: 1, subtotal: "24.00" }], total: "24.00" }],
      }),
    );
    await deliver(t, { topic: "refunds/create", body: { id: 900, order_id: ORDER_ID } });
    expect((await grants(t))[0]).toMatchObject({ status: "waiting", credits: 10 });

    shopify.set(order(2, { cancelledAt: "2026-12-19T20:00:00Z", updatedAt: "2026-12-19T20:00:00Z" }));
    await deliver(t, { topic: "orders/cancelled", body: { id: ORDER_ID } });
    expect(await grants(t)).toMatchObject([{ status: "void" }]);
    expect(await credits(t, await signUp(t, "buyer@example.com"))).toBe(0);
  });

  it("counts Shopify test orders on staging but not in production", async () => {
    const t = newTest();
    await designOnSale(t);
    await paid(t, order(1, { test: true }));
    expect(await grants(t)).toHaveLength(1);

    const prod = newTest();
    vi.stubEnv("DEPLOYMENT_ENV", "prod");
    await designOnSale(prod);
    const buyer = await prod.run((ctx) => ctx.db.insert("users", { name: "Buyer", email: "buyer@example.com" }));
    await paid(prod, order(1, { test: true }));
    expect(await credits(prod, buyer)).toBe(0);
  });

  it("keeps a held grant through the routine address cleanup", async () => {
    const t = newTest();
    await designOnSale(t);
    await paid(t);
    const orderId = (await t.run((ctx) => ctx.db.query("orders").first()))!._id;
    await t.run((ctx) => ctx.db.patch("orders", orderId, { printfulOrderId: 1, fulfillmentState: "shipped", updatedAt: Date.now() - 31 * DAY }));
    await t.mutation(internal.privacy.sweep, {});
    expect((await t.run((ctx) => ctx.db.get("orders", orderId)))!.recipient).toBeUndefined();
    expect(await credits(t, await signUp(t, "buyer@example.com"))).toBe(10);
  });

  it("forgets a held grant when the buyer asks Shopify to erase their data", async () => {
    const t = newTest();
    await designOnSale(t);
    await paid(t);
    const orderId = (await t.run((ctx) => ctx.db.query("orders").first()))!._id;
    await t.run((ctx) => ctx.db.patch("orders", orderId, { printfulOrderId: 1, fulfillmentState: "shipped" }));
    await t.mutation(internal.privacy.recordRequest, {
      webhookId: "p-1",
      topic: "customers/redact",
      shopDomain: SHOP_ENV.SHOPIFY_SHOP_DOMAIN,
      orderIds: [String(ORDER_ID)],
    });
    const [row] = await grants(t);
    expect(row.status).toBe("void");
    expect(row.emailHash).toBeUndefined();
    expect(await credits(t, await signUp(t, "buyer@example.com"))).toBe(0);
  });

  it("forgets held grants on a shop erase, even on orders the routine cleanup already scrubbed", async () => {
    const t = newTest();
    await designOnSale(t);
    await paid(t);
    const orderId = (await t.run((ctx) => ctx.db.query("orders").first()))!._id;
    await t.run((ctx) => ctx.db.patch("orders", orderId, { printfulOrderId: 1, fulfillmentState: "shipped", updatedAt: Date.now() - 31 * DAY }));
    await t.mutation(internal.privacy.sweep, {});
    await t.mutation(internal.privacy.redactShop, { cursor: null });
    expect(await grants(t)).toMatchObject([{ status: "void" }]);
    expect(await credits(t, await signUp(t, "buyer@example.com"))).toBe(0);
  });
});
