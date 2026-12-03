import { describe, expect, it } from "vitest";
import {
  DEFAULT_COLOR_COUNT,
  GARMENT_COLORS,
  defaultOfferedColors,
  nearestGarmentColor,
  rankShirtColors,
  suggestShirtColors,
  validateOfferedColors,
  visibilityOn,
} from "../../convex/lib/garments";
import { normalizeWaitlistEmail } from "../../convex/lib/earlyAccess";
import { readDesignPixels } from "../../src/lib/designPixels";
import { pickedKey, stepColor } from "../../src/components/studio/BackgroundSwatches";

describe("offered colors", () => {
  it("accepts only shirt colors, at least one, keeping the lead first", () => {
    expect(validateOfferedColors(["moss", "Ivory", "moss"])).toEqual({ ok: true, keys: ["moss", "ivory"] });
    expect(validateOfferedColors([])).toMatchObject({ ok: false });
    expect(validateOfferedColors(["ivory", "neon"])).toMatchObject({ ok: false });
    expect(validateOfferedColors(["#1f1f1f"])).toMatchObject({ ok: false });
  });

  it("has unique keys and valid hex values", () => {
    expect(new Set(GARMENT_COLORS.map((color) => color.key)).size).toBe(GARMENT_COLORS.length);
    for (const color of GARMENT_COLORS) expect(color.hex).toMatch(/^#[0-9a-f]{6}$/u);
  });

  it("starts from the closest shade to the design's background", () => {
    // The studio's default off-white reads as the white shirt.
    expect(nearestGarmentColor("#f4f1ea").key).toBe("white");
    expect(nearestGarmentColor("#ece4d2").key).toBe("ivory");
    expect(nearestGarmentColor("#000000").key).toBe("black");
    expect(nearestGarmentColor("not a color").key).toBe("ivory");
    expect(defaultOfferedColors("#f4f1ea")).toEqual(["white", "ivory", "black", "true-navy"]);
    expect(defaultOfferedColors("#efe8d8")).toEqual(["ivory", "black", "true-navy", "butter"]);
    expect(defaultOfferedColors("#5d7590")).toEqual(["blue-jean", "ivory", "black", "true-navy"]);
    const skipped = defaultOfferedColors("#efe8d8", new Set(["black", "true-navy"]));
    expect(skipped).toHaveLength(DEFAULT_COLOR_COUNT);
    expect(skipped).not.toContain("black");
  });
});

describe("the contrast check", () => {
  const black: [number, number, number] = [20, 20, 20];
  const yellow: [number, number, number] = [240, 220, 60];

  it("warns when the design would disappear into the shirt", () => {
    const allBlack = Array.from({ length: 50 }, () => black);
    expect(visibilityOn(allBlack, "#1f1f1f")).toBe("disappears");
    expect(visibilityOn(allBlack, "#efe8d8")).toBe("clear");
    const half = [...Array.from({ length: 20 }, () => black), ...Array.from({ length: 30 }, () => yellow)];
    expect(visibilityOn(half, "#1f1f1f")).toBe("faint");
    expect(visibilityOn([], "#1f1f1f")).toBe("clear");
    // Dark ink on navy is nearly the same brightness; a bright hue of the same brightness isn't lost.
    expect(visibilityOn(allBlack, "#2c3447")).toBe("disappears");
    expect(visibilityOn(allBlack, "#6c6c47")).toBe("clear");
    const red = Array.from({ length: 50 }, (): [number, number, number] => [200, 40, 40]);
    expect(visibilityOn(red, "#b4d9c8")).toBe("clear");
  });

  it("looks at the edge, where the shirt meets the design", () => {
    const half = [...Array.from({ length: 20 }, () => black), ...Array.from({ length: 30 }, () => yellow)];
    const mostlyBlack = [...Array.from({ length: 35 }, () => black), ...Array.from({ length: 15 }, () => yellow)];
    const yellowEdge = Array.from({ length: 12 }, () => yellow);
    const blackEdge = Array.from({ length: 12 }, () => black);
    // Black lines inside a yellow sticker stay visible on a black shirt; a black outline doesn't.
    expect(visibilityOn(half, "#1f1f1f", yellowEdge)).toBe("clear");
    expect(visibilityOn(half, "#1f1f1f", blackEdge)).toBe("faint");
    // Mostly black inside a yellow rim reads faint; with a black edge too it disappears.
    expect(visibilityOn(mostlyBlack, "#1f1f1f", yellowEdge)).toBe("faint");
    expect(visibilityOn(mostlyBlack, "#1f1f1f", blackEdge)).toBe("disappears");
  });
});

describe("reading a design's pixels", () => {
  // A size × size RGBA image: paint(x, y) gives each pixel's [r, g, b, a].
  const image = (size: number, paint: (x: number, y: number) => [number, number, number, number]) =>
    Array.from({ length: size * size }, (_, i) => paint(i % size, Math.floor(i / size))).flat();
  const RED: [number, number, number, number] = [220, 30, 30, 255];
  const CLEAR: [number, number, number, number] = [0, 0, 0, 0];

  it("takes the opaque pixels, and those beside transparency as the edge", () => {
    // A 3×3 red square in the middle of a transparent 5×5: its 8 outer pixels are the edge.
    const data = image(5, (x, y) => (x >= 1 && x <= 3 && y >= 1 && y <= 3 ? RED : CLEAR));
    const { all, edge } = readDesignPixels(data, 5, 5, 5, "#ffffff");
    expect(all).toHaveLength(9);
    expect(edge).toHaveLength(8);
  });

  it("drops a painted background, and the design's edge is where it was", () => {
    // Solid all over: a white background around a 2×2 red middle.
    const data = image(4, (x, y) => (x >= 1 && x <= 2 && y >= 1 && y <= 2 ? RED : [255, 255, 255, 255]));
    const { all, edge } = readDesignPixels(data, 4, 4, 4, "#ffffff");
    expect(all).toEqual(Array.from({ length: 4 }, () => [220, 30, 30]));
    expect(edge).toHaveLength(4);
  });
});


// A palette like the Bella+Canvas 3001's, with neutrals and strong colors.
const TEE = [
  { key: "white", name: "White", hex: "#f7f7f5" },
  { key: "natural", name: "Natural", hex: "#efe6d2" },
  { key: "athletic-heather", name: "Athletic Heather", hex: "#b4b4b4" },
  { key: "black", name: "Black", hex: "#141414" },
  { key: "black-heather", name: "Black Heather", hex: "#202020" },
  { key: "navy", name: "Navy", hex: "#1d2338" },
  { key: "red", name: "Red", hex: "#c8102e" },
  { key: "pink", name: "Pink", hex: "#f2a6c2" },
  { key: "kelly", name: "Kelly", hex: "#16a05c" },
  { key: "purple", name: "Team Purple", hex: "#4b2a7b" },
  { key: "yellow", name: "Yellow", hex: "#ffd23f" },
];
type Rgb = [number, number, number];
const fill = (parts: Array<[Rgb, number]>) => parts.flatMap(([rgb, count]) => Array.from({ length: count }, () => rgb));

describe("shirt colors that suit a design", () => {
  // Orange lettering with teal shadows: warm and cool inks.
  const orangeTeal = { all: fill([[[240, 120, 30], 60], [[20, 150, 150], 40]]) };

  it("calls unrelated strong colors clashes and keeps neutrals on top", () => {
    const ranks = rankShirtColors(orangeTeal, "#f7f7f5", TEE);
    const fit = new Map(ranks.map((rank) => [rank.key, rank.fit]));
    expect(fit.get("pink")).toBe("clash");
    expect(fit.get("black")).toBe("neutral");
    expect(fit.get("kelly")).not.toBe("neutral");
    const score = new Map(ranks.map((rank) => [rank.key, rank.score]));
    expect(score.get("black")!).toBeGreaterThan(score.get("pink")!);
    expect(score.get("natural")!).toBeGreaterThan(score.get("purple")!);
  });

  it("suggests suiting colors without near-duplicates", () => {
    const keys = suggestShirtColors(orangeTeal, "#f7f7f5", TEE);
    expect(keys.length).toBeGreaterThanOrEqual(2);
    expect(keys.length).toBeLessThanOrEqual(DEFAULT_COLOR_COUNT);
    expect(keys).not.toContain("pink");
    expect(keys.includes("black") && keys.includes("black-heather")).toBe(false);
  });

  it("never suggests a color the design disappears on", () => {
    const blackArt = { all: fill([[[15, 15, 15], 100]]) };
    const keys = suggestShirtColors(blackArt, "#141414", TEE);
    expect(keys).not.toContain("black");
    expect(keys).not.toContain("black-heather");
    expect(keys[0]).toBeDefined();
  });

  it("puts a red-and-white banner on dark neutrals ahead of loud colors", () => {
    // A red peaked banner with white lettering, made for a black hat.
    const banner = { all: fill([[[200, 30, 40], 60], [[250, 250, 250], 40]]) };
    const keys = suggestShirtColors(banner, "#141414", TEE);
    expect(keys[0]).toBe("black");
    expect(keys).not.toContain("pink");
    expect(keys).not.toContain("yellow");
  });
});


describe("suggestions in hard cases", () => {
  const red = { all: fill([[[200, 30, 40], 100]]) };

  it("suggests nothing rather than a color the design disappears on", () => {
    expect(suggestShirtColors(red, "#c8102e", [{ key: "red", name: "Red", hex: "#c8102e" }])).toEqual([]);
  });

  it("doesn't throw on a palette it can't read", () => {
    expect(suggestShirtColors(red, "#ffffff", [{ key: "odd", name: "Odd", hex: "not-a-color" }])).toEqual([]);
  });

  it("leaves out clashing and faint colors instead of padding to two", () => {
    const strong = TEE.filter((color) => ["kelly", "purple", "yellow", "red"].includes(color.key));
    const keys = suggestShirtColors(red, "#ffffff", strong);
    expect(keys).not.toContain("kelly");
    expect(keys).not.toContain("purple");
    expect(keys).not.toContain("red");
  });

  it("treats gradient art as busy, so loud shirts don't win", () => {
    // Forty different hues, none with a 5% share.
    const gradient = { all: Array.from({ length: 400 }, (_, i): Rgb => {
      const h = (i % 40) * 9;
      return [Math.round(128 + 120 * Math.cos((h * Math.PI) / 180)), Math.round(128 + 120 * Math.cos(((h - 120) * Math.PI) / 180)), Math.round(128 + 120 * Math.cos(((h + 120) * Math.PI) / 180))];
    }) };
    const ranks = rankShirtColors(gradient, "#ffffff", TEE);
    const fit = new Map(ranks.map((rank) => [rank.key, rank.fit]));
    expect(fit.get("yellow")).toBe("clash");
    const keys = suggestShirtColors(gradient, "#ffffff", TEE);
    expect(keys).not.toContain("yellow");
    expect(keys).not.toContain("pink");
  });

  it("keeps a place for a color that echoes the design", () => {
    // Deep red art with white: maroon echoes it.
    const art = { all: fill([[[150, 25, 35], 70], [[250, 250, 250], 30]]) };
    const palette = [...TEE, { key: "maroon", name: "Maroon", hex: "#5b1a24" }];
    expect(suggestShirtColors(art, "#141414", palette)).toContain("maroon");
  });
});


describe("a design made on a color the palette lacks", () => {
  it("doesn't lead with the palette's nearest color when it's far off", () => {
    // Black-and-white art made on hot pink: red is the nearest tee color, but not a match.
    const art = { all: fill([[[15, 15, 15], 60], [[250, 250, 250], 40]]) };
    expect(suggestShirtColors(art, "#ff2fa0", TEE)[0]).not.toBe("red");
  });
});


describe("stepping through background colors", () => {
  it("moves to the next shirt color and wraps around", () => {
    const palette = TEE.slice(0, 3);
    expect(pickedKey(palette, "#f7f7f5")).toBe("white");
    expect(pickedKey(palette, "#123456")).toBeNull();
    expect(stepColor(palette, "#f7f7f5", 1)).toBe(palette[1].hex);
    expect(stepColor(palette, palette[2].hex, 1)).toBe(palette[0].hex);
    expect(stepColor(palette, "#123456", 1)).toBe(palette[0].hex);
    expect(stepColor(palette, "#f7f7f5", -1)).toBe(palette[2].hex);
  });
});


describe("early-access emails", () => {
  it("normalizes and validates", () => {
    expect(normalizeWaitlistEmail("  Fan@Example.COM ")).toEqual({ ok: true, emailLower: "fan@example.com" });
    for (const bad of ["", "fan", "fan@example", "fan@@example.com", "fan @example.com", `${"x".repeat(250)}@a.co`]) {
      expect(normalizeWaitlistEmail(bad).ok).toBe(false);
    }
  });
});
