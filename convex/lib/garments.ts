// The launch shirt and the colors it comes in (V1 KTD-17; amendment A5). Works store the keys of
// the colors they're offered in (`works.offeredColors`), lead color first: the shop page shows the
// lead first and the model photo is shot on it. Shared by Convex and the browser, so nothing here
// may import server code. An admin can pick the shirt and its offered colors from Printful's
// catalog (convex/merch.ts, /admin/products); the functions below take that palette, and fall back
// to GARMENT_COLORS until one is set.

export type GarmentColor = { key: string; name: string; hex: string };
// The colors on offer: the active shirt's (convex/merch.ts palette), or GARMENT_COLORS.
export type Palette = ReadonlyArray<GarmentColor>;

// A color's key from its catalog name: "True Navy" is "true-navy", as the launch colors' keys are.
export function colorKey(name: string) {
  return name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "");
}

export const LAUNCH_GARMENT = {
  key: "heavyweight-tee",
  name: "Heavyweight garment-dyed tee",
  priceCents: 3600,
} as const;

// The longest shop-page description a creator can write when publishing.
export const MAX_DESCRIPTION_LENGTH = 280;

// Garment-dyed shades, lightest first. The hex values are close to the dyed fabric, for previews.
export const GARMENT_COLORS: ReadonlyArray<GarmentColor> = [
  { key: "white", name: "White", hex: "#f7f6f2" },
  { key: "ivory", name: "Ivory", hex: "#efe8d8" },
  { key: "butter", name: "Butter", hex: "#f2df9c" },
  { key: "chalky-mint", name: "Chalky mint", hex: "#b4dccb" },
  { key: "bay", name: "Bay", hex: "#b9c3ae" },
  { key: "watermelon", name: "Watermelon", hex: "#e2737b" },
  { key: "blue-jean", name: "Blue jean", hex: "#5d7590" },
  { key: "moss", name: "Moss", hex: "#6c6c47" },
  { key: "crimson", name: "Crimson", hex: "#8c2a35" },
  { key: "pepper", name: "Pepper", hex: "#545454" },
  { key: "true-navy", name: "True navy", hex: "#2c3447" },
  { key: "black", name: "Black", hex: "#1f1f1f" },
];

// The four a design is offered in unless the creator picks others, from whichever of these the
// shirt comes in: ivory, black, true navy and butter on the launch tee; natural, black, navy and
// heather dust on the Bella+Canvas 3001.
export const DEFAULT_COLOR_KEYS: ReadonlyArray<string> = ["ivory", "natural", "black", "true-navy", "navy", "butter", "heather-dust"];
export const DEFAULT_COLOR_COUNT = 4;
// The most colors one design can be sold in: 20 colors in 5 sizes is 100 Shopify variants.
export const MAX_OFFERED_COLORS = 20;

const BY_KEY = new Map(GARMENT_COLORS.map((color) => [color.key, color]));

export function garmentColor(key: string, palette?: Palette): GarmentColor | undefined {
  return palette?.find((color) => color.key === key) ?? BY_KEY.get(key);
}

export type OfferedColorsResult = { ok: true; keys: Array<string> } | { ok: false; message: string };

// Offered colors must be colors the shirt comes in, at least one. Repeats collapse, keeping the
// first, so the lead color stays first.
export function validateOfferedColors(keys: ReadonlyArray<string>, palette: Palette = GARMENT_COLORS): OfferedColorsResult {
  const known = new Set(palette.map((color) => color.key));
  const seen = new Set<string>();
  const out: Array<string> = [];
  for (const raw of keys) {
    const key = raw.trim().toLowerCase();
    if (!known.has(key)) return { ok: false, message: "Pick colors from the swatch board." };
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  if (out.length === 0) return { ok: false, message: "Pick at least one shirt color." };
  if (out.length > MAX_OFFERED_COLORS) return { ok: false, message: `Pick up to ${MAX_OFFERED_COLORS} shirt colors.` };
  return { ok: true, keys: out };
}

function rgbOf(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/iu.exec(hex);
  if (!m) return null;
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

// sRGB to CIE Lab (D65), for color differences that roughly match what eyes see.
export function toLab([r, g, b]: [number, number, number]): [number, number, number] {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const [fx, fy, fz] = [f(x), f(y), f(z)];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function labDistance(a: [number, number, number], b: [number, number, number]) {
  return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
}

// The garment color closest to any hex (a design's background), so a design keeps its look.
export function nearestGarmentColor(hex: string, palette: Palette = GARMENT_COLORS): GarmentColor {
  const rgb = rgbOf(hex);
  if (palette.length === 0) return BY_KEY.get("ivory")!;
  if (!rgb) return palette.find((color) => color.key === "ivory") ?? palette[0];
  const lab = toLab(rgb);
  let best = palette[0];
  let bestDistance = Infinity;
  for (const color of palette) {
    const rgbColor = rgbOf(color.hex);
    if (!rgbColor) continue;
    const distance = labDistance(lab, toLab(rgbColor));
    if (distance < bestDistance) {
      best = color;
      bestDistance = distance;
    }
  }
  return best;
}

// How far apart two colors look (CIE Lab distance); Infinity when either hex can't be read.
export function colorDistance(hexA: string, hexB: string): number {
  const a = rgbOf(hexA);
  const b = rgbOf(hexB);
  return a && b ? labDistance(toLab(a), toLab(b)) : Infinity;
}

// The palette from nearest to farthest from a hex (a design's background): shades that keep its look
// and its contrast first.
export function colorsByNearness(hex: string, palette: Palette): Array<GarmentColor> {
  return [...palette].sort((a, b) => colorDistance(hex, a.hex) - colorDistance(hex, b.hex));
}

// The colors a design starts with: its own background's nearest shade first, then the defaults,
// skipping any the contrast check says it would disappear on.
export function defaultOfferedColors(backgroundHex: string, hidden: ReadonlySet<string> = new Set(), palette: Palette = GARMENT_COLORS) {
  const keys = [nearestGarmentColor(backgroundHex, palette).key];
  const known = new Set(palette.map((color) => color.key));
  const fill = (candidates: ReadonlyArray<string>) => {
    for (const key of candidates) {
      if (keys.length >= DEFAULT_COLOR_COUNT) return;
      if (known.has(key) && !keys.includes(key) && !hidden.has(key)) keys.push(key);
    }
  };
  fill(DEFAULT_COLOR_KEYS);
  fill(palette.map((color) => color.key));
  return keys;
}

// Advisory contrast check (A5). `pixels` are the design's visible pixels as [r, g, b]. A pixel
// blends in when it's within BLEND_DISTANCE of the shirt in Lab, or when it's nearly the same
// brightness (under LOW_CONTRAST to 1) without a strong hue difference: dark ink on navy reads as
// one shade on fabric. When most of the design blends in, it would disappear on that shirt.
// `edge`, when given, are the visible pixels beside transparency, where the shirt meets the
// design. Inside, a design sits against its own colors: a sticker's dark outlines don't vanish on a
// black shirt while its white border holds. So the design only looks faint, or disappears, when
// its edge blends in too; otherwise it reads, at worst faint when most of it matches the shirt.
export type Visibility = "clear" | "faint" | "disappears";

const BLEND_DISTANCE = 14;
const LOW_CONTRAST = 1.5;
const HUE_DISTANCE = 30;
const FAINT_SHARE = 0.3;
const DISAPPEARS_SHARE = 0.6;
const EDGE_SHARE = 0.5;

export function blendShare(pixels: ReadonlyArray<[number, number, number]>, shirtHex: string): number {
  const shirt = rgbOf(shirtHex);
  if (!shirt || pixels.length === 0) return 0;
  const shirtLab = toLab(shirt);
  let blended = 0;
  for (const pixel of pixels) {
    const lab = toLab(pixel);
    const distance = labDistance(lab, shirtLab);
    if (distance < BLEND_DISTANCE || (distance < HUE_DISTANCE && contrastRatio(lab, shirtLab) < LOW_CONTRAST)) {
      blended++;
    }
  }
  return blended / pixels.length;
}

// WCAG contrast ratio from Lab lightness.
function contrastRatio(a: [number, number, number], b: [number, number, number]) {
  const luminance = ([l]: [number, number, number]) => (l > 8 ? ((l + 16) / 116) ** 3 : l / 903.3);
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export function visibilityOn(
  pixels: ReadonlyArray<[number, number, number]>,
  shirtHex: string,
  edge?: ReadonlyArray<[number, number, number]>,
): Visibility {
  const share = blendShare(pixels, shirtHex);
  const edgeBlends = !edge || edge.length === 0 || blendShare(edge, shirtHex) >= EDGE_SHARE;
  if (share >= DISAPPEARS_SHARE) return edgeBlends ? "disappears" : "faint";
  if (share >= FAINT_SHARE && edgeBlends) return "faint";
  return "clear";
}

// ---- Which shirt colors suit a design ----
// Reading well isn't enough: a pink shirt under an orange-and-teal design reads, but clashes. A
// shirt color suits a design when it's a neutral (black, white, naturals, greys), when it echoes
// one of the design's own inks or the background it was made on, or when it's the opposite hue of
// the design's main ink. A strong color unrelated to the design clashes. Each color's score mixes
// how much of the design stays visible on it with how well it fits; suggestShirtColors picks the
// best few, skipping near-duplicates (black and a charcoal) so the picks give real choice.

export type ColorFit = "neutral" | "background" | "echo" | "mono" | "complement" | "clash";
export type ColorRank = { key: string; score: number; visibility: Visibility; fit: ColorFit };

type Lab = [number, number, number];
const NEUTRAL_CHROMA = 14;
// Navy, charcoal-blue, and other deep muted shades wear like neutrals.
const DARK_NEUTRAL = { lightness: 30, chroma: 30 };
const INK_CHROMA = 18;
const INK_SHARE = 0.05;
// Close enough in hue to read as the same family (red with maroon, not red with orange).
const ECHO_HUE = 15;
const SUGGEST_SCORE = 0.6;
const DUPLICATE_DISTANCE = 12;

const chroma = (lab: Lab) => Math.hypot(lab[1], lab[2]);
const hueOf = (lab: Lab) => (Math.atan2(lab[2], lab[1]) * 180) / Math.PI;
function hueGap(a: Lab, b: Lab) {
  const gap = Math.abs(hueOf(a) - hueOf(b)) % 360;
  return gap > 180 ? 360 - gap : gap;
}

// The design's main inks: its pixels grouped into coarse Lab boxes, with each box's share.
export function designInks(pixels: ReadonlyArray<[number, number, number]>): Array<{ lab: Lab; share: number }> {
  const boxes = new Map<string, { sum: Lab; count: number }>();
  for (const pixel of pixels) {
    const lab = toLab(pixel);
    const id = lab.map((part) => Math.round(part / 14)).join(",");
    const box = boxes.get(id) ?? { sum: [0, 0, 0] as Lab, count: 0 };
    box.sum = [box.sum[0] + lab[0], box.sum[1] + lab[1], box.sum[2] + lab[2]];
    box.count += 1;
    boxes.set(id, box);
  }
  const total = pixels.length || 1;
  return [...boxes.values()]
    .map((box) => ({ lab: box.sum.map((part) => part / box.count) as Lab, share: box.count / total }))
    .filter((ink) => ink.share >= INK_SHARE)
    .sort((a, b) => b.share - a.share);
}

export function rankShirtColors(
  pixels: { all: ReadonlyArray<[number, number, number]>; edge?: ReadonlyArray<[number, number, number]> },
  backgroundHex: string,
  palette: Palette,
): Array<ColorRank> {
  const inks = designInks(pixels.all).filter((ink) => chroma(ink.lab) >= INK_CHROMA);
  const mainInk = inks[0];
  // Gradients and photo-like art spread their color thin, so no ink reaches a 5% share. When a
  // fifth of the pixels are colorful anyway, it's busy art, not black-and-white: strong shirt
  // colors are a gamble with it.
  const colorful = pixels.all.length > 0 ? pixels.all.filter((pixel) => chroma(toLab(pixel)) >= INK_CHROMA).length / pixels.all.length : 0;
  const busy = !mainInk && colorful >= 0.2;
  const background = rgbOf(backgroundHex);
  const backgroundLab = background ? toLab(background) : null;
  return palette
    .flatMap((color) => {
      const rgb = rgbOf(color.hex);
      if (!rgb) return [];
      const lab = toLab(rgb);
      const visibility = visibilityOn(pixels.all, color.hex, pixels.edge);
      const shows = 1 - blendShare(pixels.all, color.hex);
      let fit: ColorFit;
      let harmony: number;
      if (chroma(lab) < NEUTRAL_CHROMA || (lab[0] < DARK_NEUTRAL.lightness && chroma(lab) < DARK_NEUTRAL.chroma)) {
        fit = "neutral";
        harmony = chroma(lab) < NEUTRAL_CHROMA ? 1 : 0.9;
      } else if (backgroundLab && labDistance(lab, backgroundLab) < 14) {
        fit = "background";
        harmony = 0.95;
      } else if (inks.some((ink) => hueGap(ink.lab, lab) < ECHO_HUE)) {
        fit = "echo";
        harmony = 0.85;
      } else if (busy) {
        fit = "clash";
        harmony = chroma(lab) < 25 ? 0.5 : 0.3;
      } else if (!mainInk) {
        // Black, white, or grey art goes on most colors; quieter shades suit it better.
        fit = "mono";
        harmony = chroma(lab) < 40 ? 0.75 : 0.6;
      } else if (hueGap(mainInk.lab, lab) >= 150) {
        fit = "complement";
        harmony = 0.6;
      } else {
        fit = "clash";
        harmony = chroma(lab) < 25 ? 0.45 : 0.15;
      }
      let score = 0.45 * shows + 0.55 * harmony;
      if (visibility === "faint") score *= 0.8;
      if (visibility === "disappears") score = 0;
      return [{ key: color.key, score: Math.round(score * 1000) / 1000, visibility, fit }];
    })
    .sort((a, b) => b.score - a.score);
}

// The colors a design starts with when its pixels are known: the shade of the background it was
// made on first (when it suits), then the best fits, up to DEFAULT_COLOR_COUNT, without two that
// look nearly the same. Only colors the design reads clearly on and that score at the bar are
// suggested, and one place is kept for the best color that echoes or answers the design (so the
// picks aren't only neutrals). Fewer, or none, when few colors suit it: the member then picks.
export function suggestShirtColors(
  pixels: { all: ReadonlyArray<[number, number, number]>; edge?: ReadonlyArray<[number, number, number]> },
  backgroundHex: string,
  palette: Palette,
): Array<string> {
  if (palette.length === 0) return [];
  if (pixels.all.length === 0) return defaultOfferedColors(backgroundHex, new Set(), palette);
  // Never a color that reads poorly, scores under the bar, or clashes with the design.
  const ranks = rankShirtColors(pixels, backgroundHex, palette).filter(
    (rank) => rank.visibility === "clear" && rank.score >= SUGGEST_SCORE && rank.fit !== "clash",
  );
  if (ranks.length === 0) return [];
  const hexOf = new Map(palette.map((color) => [color.key, color.hex]));
  // The background's own shade leads only when the palette really has it (not just its nearest).
  const nearest = nearestGarmentColor(backgroundHex, palette);
  const own = colorDistance(nearest.hex, backgroundHex) < 14 ? nearest.key : null;
  const ordered = [...ranks.filter((rank) => rank.key === own), ...ranks.filter((rank) => rank.key !== own)];
  const accent = ordered.find((rank) => rank.fit === "echo" || rank.fit === "complement" || rank.fit === "background");
  const near = (a: string, b: string) => colorDistance(hexOf.get(a)!, hexOf.get(b)!) < DUPLICATE_DISTANCE;
  const keys: Array<string> = [];
  for (const rank of ordered) {
    // Leave the last place for the accent color when there is one.
    const room = accent && !keys.includes(accent.key) && rank.key !== accent.key ? DEFAULT_COLOR_COUNT - 1 : DEFAULT_COLOR_COUNT;
    if (keys.length >= room) continue;
    if (keys.some((key) => near(key, rank.key))) continue;
    keys.push(rank.key);
  }
  return keys;
}
