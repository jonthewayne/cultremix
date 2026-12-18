import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ECONOMIC_CONFIG_V7, canonicalConfigJson, poolFromAmount, saleRecipients, splitUnit } from "../../convex/lib/economics";
import { ECONOMIC_CONFIGS } from "../../convex/lib/economicsConfigs";
import type { EconomicLineage } from "../../convex/lib/economics";

// Economics v7 (docs/decisions.md, 2026-12-09): shares are basis points of what's left after costs.
const v7 = ECONOMIC_CONFIG_V7;
const original: EconomicLineage = { kind: "original", creator: "ana" };
const variation: EconomicLineage = { kind: "variation", creator: "bo", root: { kind: "original", creator: "ana" } };
const inFork: EconomicLineage = { kind: "variation", creator: "dee", root: { kind: "fork", creator: "cy", parentCreator: "uma" } };
const fork: EconomicLineage = { kind: "fork", creator: "cy", parentCreator: "uma" };

const byWho = (recipients: Array<{ who: string; bps: number; roles: Array<string> }>) =>
  Object.fromEntries(recipients.map((r) => [r.who, r.bps]));

describe("economics v7", () => {
  it("gives creators half of what's left", () => {
    const { recipients, poolBps } = saleRecipients(variation, v7);
    expect(byWho(recipients)).toEqual({ ana: 2500, bo: 2500 });
    expect(poolBps).toBe(5000);
  });

  it("funds a brand at the default 25% half from creators and half from CultRemix", () => {
    const { recipients, poolBps } = saleRecipients(original, v7, { affiliate: "cam", brand: { who: "nike", bps: 2500 } });
    // Creators 37.5%, brand 25%, affiliate 5%; CultRemix keeps the other 32.5%.
    expect(byWho(recipients)).toEqual({ ana: 3750, nike: 2500, cam: 500 });
    expect(poolBps).toBe(6750);
  });

  it("never drops creators below 25%, and caps a brand at 70%", () => {
    expect(byWho(saleRecipients(original, v7, { brand: { who: "nike", bps: 6000 } }).recipients)).toEqual({ ana: 2500, nike: 6000 });
    const capped = saleRecipients(original, v7, { affiliate: "cam", brand: { who: "nike", bps: 9000 } });
    expect(byWho(capped.recipients)).toEqual({ ana: 2500, nike: 7000, cam: 500 });
    expect(capped.poolBps).toBe(10000);
  });

  it("ignores a brand rate that isn't a whole percent instead of failing the sale", () => {
    expect(byWho(saleRecipients(original, v7, { brand: { who: "nike", bps: 2550 } }).recipients)).toEqual({ ana: 5000 });
  });

  it("splits a smaller creators' pool by the lineage table in whole basis points", () => {
    const { recipients } = saleRecipients(inFork, v7, { brand: { who: "nike", bps: 2500 } });
    expect(byWho(recipients)).toEqual({ uma: 750, cy: 1125, dee: 1875, nike: 2500 });
  });

  it("pays a credited artist a fifth of the crediting creator's part, in whole basis points", () => {
    const { recipients, poolBps } = saleRecipients(variation, v7, { brand: { who: "nike", bps: 2500 }, artists: { family_root: ["jane"] } });
    expect(byWho(recipients)).toEqual({ ana: 1500, jane: 375, bo: 1875, nike: 2500 });
    expect(poolBps).toBe(6250);
  });

  it("gives a brand that made the original both its creator share and its brand share", () => {
    const { recipients } = saleRecipients(variation, v7, { brand: { who: "ana", bps: 2500 } });
    expect(recipients.find((r) => r.who === "ana")).toMatchObject({ bps: 1875 + 2500, roles: ["family_root", "brand"] });
  });

  it("matches the decision's $24 tee: $9.91 left, a brand at 25%", () => {
    const { recipients, poolBps } = saleRecipients(original, v7, { brand: { who: "nike", bps: 2500 } });
    const { units } = poolFromAmount(991, 1, poolBps);
    const split = Object.fromEntries(splitUnit(units[0], recipients).map((r) => [r.who, r.cents]));
    // The decision's creators $3.72 and brand $2.48 round each share; a sale rounds the pool down
    // once (619 cents) and gives the leftover cent to the creator. CultRemix keeps the rest.
    expect(split).toEqual({ ana: 372, nike: 247 });
  });

  it("publishes no v4 brand fields", () => {
    const json = canonicalConfigJson(v7);
    for (const field of ["brandCreatorPoolMinBps", "brandFamilyMaxBps", "brandCreatorDefaultBps"]) expect(json).not.toContain(field);
    expect(JSON.parse(json)).toEqual({
      version: 7,
      creatorPoolBps: 5000,
      affiliateBps: 500,
      brandDefaultBps: 2500,
      brandFromCreatorsBps: 5000,
      creatorPoolFloorBps: 2500,
      brandMaxBps: 7000,
      artistShareBps: 2000,
      artistSharesOfRemainder: true,
      costsFirst: true,
      operatingAllowanceCents: 100,
      maturityDays: 30,
      shares: {
        original: { creator: 10000 },
        variation: { familyRoot: 5000, creator: 5000 },
        fork: { upstream: 3000, creator: 7000 },
        variationInFork: { upstream: 2000, familyRoot: 3000, creator: 5000 },
      },
    });
  });

  it("splits a plain fork, and odd or boundary brand rates, in whole basis points", () => {
    expect(byWho(saleRecipients(fork, v7).recipients)).toEqual({ uma: 1500, cy: 3500 });
    // 26%: creators 50% - 13% = 37%.
    expect(byWho(saleRecipients(fork, v7, { brand: { who: "nike", bps: 2600 } }).recipients)).toEqual({ uma: 1110, cy: 2590, nike: 2600 });
    expect(byWho(saleRecipients(original, v7, { brand: { who: "nike", bps: 5000 } }).recipients)).toEqual({ ana: 2500, nike: 5000 });
    expect(byWho(saleRecipients(original, v7, { brand: { who: "nike", bps: 7000 } }).recipients)).toEqual({ ana: 2500, nike: 7000 });
    // A negative rate is no brand share; it never raises the creators' pool above half.
    expect(byWho(saleRecipients(original, v7, { brand: { who: "nike", bps: -100 } }).recipients)).toEqual({ ana: 5000 });
  });

  it("splits artists evenly in whole basis points, the crediting creator keeping the rounding", () => {
    const { recipients } = saleRecipients(variation, v7, { brand: { who: "nike", bps: 2500 }, artists: { creator: ["jane", "kim"] } });
    expect(byWho(recipients)).toEqual({ ana: 1875, bo: 1501, jane: 187, kim: 187, nike: 2500 });
    const upstream = saleRecipients(fork, v7, { artists: { upstream: ["jane"] } }).recipients;
    expect(byWho(upstream)).toEqual({ uma: 1200, jane: 300, cy: 3500 });
  });

  it("never changes the published bytes of earlier versions", () => {
    const hash = (version: number) => createHash("sha256").update(canonicalConfigJson(ECONOMIC_CONFIGS[version])).digest("hex");
    expect([1, 2, 3, 4, 5, 6].map(hash)).toEqual([
      "231537cac8dcaaa36f77c6dc3472d2c147d099ad132cc186573d38e48d25d68d",
      "30f6fcd279815358382d44237fa86ccef944054c5519510069485fe4e696114b",
      "cfc1e657864bbbf4685a760001b6dd977e6eee1fcd936c6ad4eec59852726a95",
      "c076ffb835ef0afa87e009513cefb53876291324163b0b8c1c6b82667936674d",
      "13d9fce4728d403b037a0b4e1c65ec1cbb6b715612764851b478ed3ee54dd782",
      "e58c7a84443c602519ce30ba9fbbd9e35a7b4aeae77713132c7756c5effadf9e",
    ]);
  });
});
