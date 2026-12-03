import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { PRINT_PRODUCT } from "../../shared/config/print-products";
import { rawOrder } from "../fixtures/shopifyOrder";
import { newTest } from "./setup";
import { SHOP_ENV, deliver, fakeShopify, makeOnSale, makeUser, makeWork } from "./shopFixtures";
import type { Id } from "../../convex/_generated/dataModel";

// Costs first, end to end (economics v6, docs/decisions.md): a sale saves what it recovered and
// shares only what's left; a sale below cost, or without a saved cost, shares nothing and staff hear.
type T = ReturnType<typeof newTest>;
vi.setConfig({ testTimeout: 30_000 });

let shopify: ReturnType<typeof fakeShopify>;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-02T00:00:00Z"));
  for (const [key, value] of Object.entries(SHOP_ENV)) vi.stubEnv(key, value);
  vi.stubEnv("DEPLOYMENT_ENV", "staging");
  vi.stubEnv("ECONOMICS_VERSION", "6");
  shopify = fakeShopify();
  vi.stubGlobal("fetch", shopify.fetchFake);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function setup(t: T, costCents: number | null) {
  const owner = await makeUser(t, { name: "Owner", platformRole: "super_admin_owner" });
  const a = await makeUser(t, { name: "A", creatorNumber: 2 });
  const work = await makeWork(t, { creatorId: a, family: 101, expression: 1, printKey: "works/101/001/print-x/print.png" });
  await makeOnSale(t, work, "101-001", 1000, 5000);
  if (costCents !== null) {
    await t.run((ctx) =>
      ctx.db.insert("merchProducts", {
        provider: "printful",
        productId: PRINT_PRODUCT.printful.productId,
        name: PRINT_PRODUCT.name,
        colors: [
          {
            key: "white",
            name: "White",
            hex: "#ffffff",
            variants: Array.from({ length: 60 }, (_, i) => ({ size: "M", id: 5000 + i, costCents })),
            inStock: true,
            offered: false,
          },
        ],
        active: false,
        offered: false,
        fetchedAt: 0,
      }),
    );
  }
  return { owner, a };
}

async function earningsFor(t: T, who: Id<"users">) {
  return await t.run((ctx) => ctx.db.query("earnings").withIndex("by_recipient_created", (q) => q.eq("recipientId", who)).collect());
}

describe("costs before sharing", () => {
  it("saves what a sale recovered and shares only what's left", async () => {
    const t = newTest();
    const { a } = await setup(t, 1295);
    shopify.set(rawOrder({ id: 7001, lines: [{ id: 11, variant: 1002, quantity: 1, price: "36.00" }] }));
    await deliver(t, { topic: "orders/paid", body: { id: 7001 } });
    const item = await t.run(async (ctx) => (await ctx.db.query("orderItems").collect())[0]);
    // Total paid $36.00 (the fixture has no shipping line): fee 104 + 30; flat shipping covers Printful's.
    expect(item.configVersion).toBe(6);
    expect(item.costs).toEqual({ productionCents: 1295, feeCents: 134, shippingCents: 0, allowanceCents: 100, distributableCents: 2071, belowCost: false, known: true });
    // 15% of $20.71, not of $36.
    expect(item.poolCents).toBe(310);
    expect((await earningsFor(t, a)).map((r) => r.amountCents)).toEqual([310]);
  });

  it("shares nothing when a discount takes a sale below cost, and holds it from printing", async () => {
    const t = newTest();
    const { a } = await setup(t, 1295);
    shopify.set(rawOrder({ id: 7002, name: "#2002", lines: [{ id: 12, variant: 1002, quantity: 1, price: "36.00", discount: "24.00" }] }));
    await deliver(t, { topic: "orders/paid", body: { id: 7002 } });
    const item = await t.run(async (ctx) => (await ctx.db.query("orderItems").collect())[0]);
    expect(item.costs).toMatchObject({ distributableCents: 0, belowCost: true });
    expect(item.poolCents).toBe(0);
    expect(await earningsFor(t, a)).toHaveLength(0);
    // Printing waits for the owner (convex/fulfillment.ts createPlan).
    const order = await t.run(async (ctx) => (await ctx.db.query("orders").collect())[0]);
    await t.mutation(internal.fulfillment.advance, { orderId: order._id });
    const held = await t.run((ctx) => ctx.db.get("orders", order._id));
    expect(held).toMatchObject({ fulfillmentState: "needs_attention", attentionReason: expect.stringMatching(/less than it costs/u) });
  });

  it("charges a line added later with the fee and shipping it brought, leaving earlier lines as saved", async () => {
    const t = newTest();
    await setup(t, 1295);
    shopify.set(rawOrder({ id: 7004, lines: [{ id: 14, variant: 1002, quantity: 1, price: "36.00" }] }));
    await deliver(t, { topic: "orders/paid", body: { id: 7004 } });
    const first = await t.run(async (ctx) => (await ctx.db.query("orderItems").collect())[0]);
    // Staff add a second shirt to the order in Shopify.
    shopify.set(rawOrder({ id: 7004, updatedAt: "2026-10-02T18:00:00Z", lines: [{ id: 14, variant: 1002, quantity: 1, price: "36.00" }, { id: 15, variant: 1003, quantity: 1, price: "36.00" }] }));
    await deliver(t, { topic: "refunds/create", body: { order_id: 7004, id: 1 } });
    const items = await t.run((ctx) => ctx.db.query("orderItems").collect());
    expect(items).toHaveLength(2);
    expect(items.find((i) => i._id === first._id)?.costs).toEqual(first.costs);
    const added = items.find((i) => i._id !== first._id)!;
    // The order's card fee on $72 is 239; the first line kept 134, so the second recovers the rest,
    // and the order's shipping shortfall (535 + 260 - 595 = 200) falls to it too.
    expect(added.costs!.feeCents + added.costs!.shippingCents).toBe(239 - 134 + 200);
  });

  it("shares nothing until a product's cost is saved", async () => {
    const t = newTest();
    const { a } = await setup(t, null);
    shopify.set(rawOrder({ id: 7003, lines: [{ id: 13, variant: 1002, quantity: 1, price: "36.00" }] }));
    await deliver(t, { topic: "orders/paid", body: { id: 7003 } });
    const item = await t.run(async (ctx) => (await ctx.db.query("orderItems").collect())[0]);
    expect(item.costs).toMatchObject({ known: false, distributableCents: 0 });
    expect(await earningsFor(t, a)).toHaveLength(0);
  });

  it("refuses a product price that can't cover what a sale costs", async () => {
    const t = newTest();
    const { owner } = await setup(t, 1295);
    await t.run((ctx) => ctx.db.patch("users", owner, { authId: "auth-owner" }));
    const productId = await t.run(async (ctx) => (await ctx.db.query("merchProducts").first())!._id);
    const admin = t.withIdentity({ subject: "auth-owner", issuer: "test" });
    await expect(admin.mutation(api.merch.adminSetSale, { productId, priceCents: 1400, largePriceCents: 2600 })).rejects.toThrow(/at least \$/u);
    await admin.mutation(api.merch.adminSetSale, { productId, priceCents: 2400, largePriceCents: 2600 });
  });
});

describe("pricing each print option", () => {
  it("charges a chest mark as a second print area and shows every option's margin", async () => {
    const t = newTest();
    const { owner } = await setup(t, 1295);
    await t.run(async (ctx) => {
      await ctx.db.patch("users", owner, { authId: "auth-owner" });
      const product = (await ctx.db.query("merchProducts").first())!;
      await ctx.db.patch("merchProducts", product._id, { placements: [{ id: "front", extraCents: 675 }, { id: "back", extraCents: 675 }] });
    });
    const productId = await t.run(async (ctx) => (await ctx.db.query("merchProducts").first())!._id);
    const admin = t.withIdentity({ subject: "auth-owner", issuer: "test" });
    await admin.mutation(api.merch.adminSetSale, { productId, priceCents: 2400, largePriceCents: 2600, backExtraCents: 0, markExtraCents: 800 });
    const [view] = await admin.query(api.merch.adminList, {});
    expect(view.sale).toMatchObject({ backExtraCents: 0, markExtraCents: 800 });
    const byLabel = new Map(view.options.map((option) => [option.label, option]));
    // A back print alone costs Printful what a front does; a chest mark adds a second area.
    expect(byLabel.get("Front")).toMatchObject({ priceCents: 2400, costCents: 1295 });
    expect(byLabel.get("Back")).toMatchObject({ priceCents: 2400, costCents: 1295 });
    expect(byLabel.get("Back + chest mark")).toMatchObject({ priceCents: 3200, costCents: 1295 + 675 });
    expect(byLabel.get("Front")!.leftCents).toBe(byLabel.get("Back")!.leftCents);
    // A chest mark priced below its cost is refused.
    await expect(
      admin.mutation(api.merch.adminSetSale, { productId, priceCents: 1600, largePriceCents: 2600, backExtraCents: 0, markExtraCents: 0 }),
    ).rejects.toThrow(/chest mark/u);
  });
});


describe("what a print option costs to make", () => {
  async function saleWith(placement: { side: "front" | "back"; size: number; drop: number; mark?: number }, orderId: number) {
    const t = newTest();
    await setup(t, 1295);
    await t.run(async (ctx) => {
      const product = (await ctx.db.query("merchProducts").first())!;
      await ctx.db.patch("merchProducts", product._id, { placements: [{ id: "front", extraCents: 0 }, { id: "back", extraCents: 675 }] });
      const listing = (await ctx.db.query("shopProducts").first())!;
      await ctx.db.patch("shopProducts", listing._id, { listing: { ...listing.listing!, placement } });
    });
    shopify.set(rawOrder({ id: orderId, lines: [{ id: 21, variant: 1002, quantity: 1, price: "36.00" }] }));
    await deliver(t, { topic: "orders/paid", body: { id: orderId } });
    return await t.run(async (ctx) => (await ctx.db.query("orderItems").collect())[0]);
  }

  it("charges a back print alone what a front costs, and a chest mark as a second area", async () => {
    const back = await saleWith({ side: "back", size: 0.9, drop: 0.05 }, 7101);
    expect(back.costs?.productionCents).toBe(1295);
    const marked = await saleWith({ side: "back", size: 0.9, drop: 0.05, mark: 3 }, 7102);
    expect(marked.costs?.productionCents).toBe(1295 + 675);
  });
});

describe("featuring from the feed", () => {
  it("is for the owner and ops only", async () => {
    const t = newTest();
    const owner = await makeUser(t, { name: "Owner", platformRole: "super_admin_owner" });
    const support = await makeUser(t, { name: "Support", platformRole: "super_admin_support" });
    const a = await makeUser(t, { name: "A", creatorNumber: 2 });
    const workId = await makeWork(t, { creatorId: a, family: 101, expression: 1 });
    await t.run(async (ctx) => {
      await ctx.db.patch("users", owner, { authId: "auth-owner" });
      await ctx.db.patch("users", support, { authId: "auth-support" });
    });
    const asOwner = t.withIdentity({ subject: "auth-owner", issuer: "test" });
    const asSupport = t.withIdentity({ subject: "auth-support", issuer: "test" });
    await expect(asSupport.mutation(api.feed.setFeatured, { workId, featured: true })).rejects.toThrow();
    await asOwner.mutation(api.feed.setFeatured, { workId, featured: true });
    const page = await t.query(api.feed.latest, { paginationOpts: { numItems: 5, cursor: null } });
    expect(page.page.find((item) => item.workId === workId)?.featured).toBe(true);
  });
});


describe("a chest mark on a product whose placements weren't read", () => {
  it("costs the usual second area everywhere: the price check, the options table, and the sale", async () => {
    const t = newTest();
    const { owner } = await setup(t, 1295);
    await t.run((ctx) => ctx.db.patch("users", owner, { authId: "auth-owner" }));
    const productId = await t.run(async (ctx) => (await ctx.db.query("merchProducts").first())!._id);
    const admin = t.withIdentity({ subject: "auth-owner", issuer: "test" });
    // $16 with a free chest mark would leave less than nothing once the mark's $6.75 is counted.
    await expect(
      admin.mutation(api.merch.adminSetSale, { productId, priceCents: 1600, largePriceCents: 2600, backExtraCents: 0, markExtraCents: 0 }),
    ).rejects.toThrow(/chest mark/u);
    await admin.mutation(api.merch.adminSetSale, { productId, priceCents: 2400, largePriceCents: 2600, backExtraCents: 0, markExtraCents: 800 });
    const [view] = await admin.query(api.merch.adminList, {});
    expect(view.options.find((option) => option.label === "Back + chest mark")?.costCents).toBe(1295 + 675);
  });
});

