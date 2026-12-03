import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { creditBalance, getViewerUser, isOwner } from "./identity";
import { authorizeDispatch, closeReservation, hasRoom, openReservation, spendValidator } from "./lib/budget";
import { flagDefault } from "./lib/flags";
import { isBlockedError, publicTileError } from "./lib/imageErrors";
import { imageUrlReader } from "./lib/imageUrls";
import { EMPTY_PAGE, cappedPage } from "./lib/paging";
import { styleShares } from "./lib/prompts";
import { NANO_BANANA_WORST_CENTS, RECRAFT_WORST_CENTS, gridWorstCaseCents, qualityOf, singleWorstCaseCents } from "./lib/pricing";
import { adminAllows } from "./lib/adminAccess";
import { formatCr, isDevDeployment, parseCr, publicUrl } from "./lib/r2";
import { MAX_FIELDS } from "./lib/remixFields";
import { MAX_PART_PHOTOS, checkPartChanges, partChangeInstruction, partSummary } from "./lib/remixParts";
import { checkedWordChanges, wordChangesPrompt } from "./remixFields";
import { scheduleSpellingCheck } from "./spelling";
import { SESSION_TITLE_MAX, sessionName } from "./lib/sessions";
import { isImageKey } from "./lib/sizes";
import {
  BATCH_COUNT_CAP,
  BATCH_CREDITS,
  COMPARE_MAX,
  DESIGNS_PER_BATCH,
  MAX_IMAGES,
  MAX_REQUEST,
  MAX_STYLES,
  MIX_ENGINES,
  creditsBack,
  engineMakesGrid,
  engineName,
} from "./lib/studioRules";
import { IMAGE_MODEL_TEXT_ONLY, IMAGE_MODEL_WITH_IMAGES, NANO_BANANA_MODEL, RECRAFT_MODEL } from "./lib/models";
import type { Engine, SingleEngine } from "./lib/studioRules";
import type { PartProblem, RemixPart } from "./lib/remixParts";
import type { RemixField } from "./lib/remixFields";
import type { ImageRole } from "./lib/prompts";
import type { Infer, ObjectType } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

type Ctx = QueryCtx | MutationCtx;

export const MODEL_TEXT = IMAGE_MODEL_TEXT_ONLY;
export const MODEL_EDIT = IMAGE_MODEL_WITH_IMAGES;
const HEX = /^#[0-9a-f]{6}$/iu;

export const engineValidator = v.union(v.literal("gpt"), v.literal("nano-banana"), v.literal("recraft"), v.literal("mix"));
const styleJobValidator = v.union(v.literal("lead"), v.literal("subject"), v.literal("around"), v.literal("lettering"), v.literal("accents"));

// The roles read before a batch (GPT-6 Luna): under a cent, held as one.
const ROLES_CENTS = 1;

export const tileStatus = v.union(
  v.literal("queued"),
  v.literal("dispatched"),
  v.literal("succeeded"),
  v.literal("failed"),
  v.literal("needs_provider_choice"),
  v.literal("unknown_outcome"),
  v.literal("refused"),
  v.literal("expired"),
);

const tileView = v.object({
  generationId: v.id("generations"),
  batchId: v.id("batches"),
  status: tileStatus,
  // The original, for download and "Open full size"; the medium and thumbnail are for showing it.
  url: v.optional(v.string()),
  mediumUrl: v.optional(v.string()),
  thumbUrl: v.optional(v.string()),
  key: v.optional(v.string()),
  favorite: v.boolean(),
  // Dismissed from the studio (hidden unless the member shows dismissed designs); never deleted.
  rejected: v.boolean(),
  // A fixed message (publicTileError); the provider's own error text stays on the server.
  error: v.optional(v.string()),
  // The provider's content filter refused it; the studio shows a friendly stamp instead of the error.
  blocked: v.boolean(),
  backgroundColor: v.string(),
  publishedCr: v.optional(v.string()),
  // The original's size in pixels, when known (Compare draws every design at the same scale).
  width: v.optional(v.number()),
  height: v.optional(v.number()),
  // The model that made it, on batches an admin made with another model.
  model: v.optional(v.string()),
  // Kept just for the member ("Keep it just for you"): its private page, in place of a CR number.
  keptId: v.optional(v.id("works")),
  // Asked-for words it drew a letter or two off (convex/spelling.ts), with what it reads instead.
  spelling: v.optional(v.array(v.object({ asked: v.string(), read: v.string() }))),
});

const batchView = v.object({
  batchId: v.id("batches"),
  createdAt: v.number(),
  instruction: v.string(),
  presets: v.array(v.string()),
  backgroundColor: v.string(),
  inspirationUrl: v.optional(v.string()),
  // An image that is one of the member's own designs ("Use as image") names it, so the batch line
  // can link back to the design it started from.
  images: v.array(
    v.object({
      url: v.optional(v.string()),
      thumbUrl: v.optional(v.string()),
      design: v.optional(
        v.object({ generationId: v.id("generations"), sessionId: v.id("creativeSessions"), backgroundColor: v.string() }),
      ),
    }),
  ),
  // The style mix as thumbnails and shares; what the styles were read as stays on the server.
  // With a mix of two or more, what each style did (convex/lib/prompts.ts styleJobs), once the batch ran.
  styles: v.array(v.object({ url: v.optional(v.string()), thumbUrl: v.optional(v.string()), share: v.number(), job: v.optional(styleJobValidator) })),
  // A grid batch is charged as a whole; refunded is the credits it gave back for missing designs.
  grid: v.boolean(),
  refunded: v.optional(v.number()),
  // A remix's changed words, for "Changed the words: GROW SLOW to GROW WILD".
  wordChanges: v.optional(v.array(v.object({ label: v.string(), from: v.string(), to: v.string() }))),
  // A remix's changed parts, as one line: "Santa from a photo · Elves: 5 from photos".
  parts: v.optional(v.string()),
  // Made while the member tried their own design as a remix.
  tried: v.optional(v.boolean()),
  // The image model an admin picked, when it isn't GPT Image 2.5.
  engine: v.optional(v.string()),
  // Already run again with "Try again".
  retried: v.optional(v.boolean()),
  tiles: v.array(tileView),
});

const sessionView = v.object({
  sessionId: v.id("creativeSessions"),
  // The member's title, and the name shown (title, "Remix of CR …", or the first request).
  title: v.optional(v.string()),
  name: v.string(),
  createdAt: v.number(),
  remix: v.optional(
    v.object({
      workId: v.id("works"),
      cr: v.string(),
      title: v.optional(v.string()),
      artKey: v.optional(v.string()),
      artUrl: v.optional(v.string()),
      artThumbUrl: v.optional(v.string()),
      backgroundColor: v.string(),
    }),
  ),
  // How many batches it has, counted up to BATCH_COUNT_CAP.
  batchCount: v.number(),
  // The newest batch's settings, so reopening a session picks up where it left off.
  lastInputs: v.optional(
    v.object({
      instruction: v.string(),
      backgroundColor: v.string(),
      images: v.array(
        v.object({ imageId: v.id("userImages"), url: v.optional(v.string()), thumbUrl: v.optional(v.string()) }),
      ),
      styles: v.array(
        v.object({
          imageId: v.id("userImages"),
          url: v.optional(v.string()),
          thumbUrl: v.optional(v.string()),
          weight: v.number(),
        }),
      ),
      // A batch from the previous studio: its one image, not yet in the member's images.
      legacyKey: v.optional(v.string()),
      legacyUrl: v.optional(v.string()),
    }),
  ),
});

export async function flagEnabled(ctx: Ctx, key: string) {
  const row = await ctx.db
    .query("featureFlags")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
  // No row yet: the switch's default, as the admin page shows it (convex/lib/flags.ts).
  return row ? row.enabled : flagDefault(key);
}

async function latestSession(ctx: Ctx, ownerId: Id<"users">) {
  return await ctx.db
    .query("creativeSessions")
    .withIndex("by_owner_updated", (q) => q.eq("ownerId", ownerId))
    .order("desc")
    .first();
}

// The session's first request, for its default name.
async function firstInstruction(ctx: Ctx, sessionId: Id<"creativeSessions">) {
  const early = await ctx.db
    .query("batches")
    .withIndex("by_session", (q) => q.eq("sessionId", sessionId))
    .order("asc")
    .take(5);
  return early.find((batch) => batch.instruction.trim())?.instruction;
}

async function remixCrOf(ctx: Ctx, session: Doc<"creativeSessions">) {
  if (!session.remixOfWorkId) return undefined;
  const work = await ctx.db.get("works", session.remixOfWorkId);
  return work ? formatCr(work.crFamily, work.crExpression) : undefined;
}

// One design as the studio shows it.
async function tileOf(
  ctx: Ctx,
  urls: ReturnType<typeof imageUrlReader>,
  g: Doc<"generations">,
  backgroundColor: string,
  // Names the model on each design (a batch an admin made with another model).
  showModel = false,
): Promise<Infer<typeof tileView>> {
  const blocked = g.status === "failed" && isBlockedError(g.error);
  const { url, mediumUrl, thumbUrl } = await urls(g.fullKey);
  const work =
    g.status === "succeeded"
      ? await ctx.db
          .query("works")
          .withIndex("by_generation", (q) => q.eq("generationId", g._id))
          .first()
      : null;
  return {
    generationId: g._id,
    batchId: g.batchId,
    status: g.status,
    url,
    mediumUrl,
    thumbUrl,
    key: g.fullKey,
    favorite: g.favorite,
    rejected: g.rejected === true,
    error: blocked ? undefined : publicTileError(g.error),
    blocked,
    backgroundColor,
    publishedCr: work && work.status !== "private" && work.keep !== "private" ? formatCr(work.crFamily, work.crExpression) : undefined,
    keptId: work && (work.status === "private" || work.keep === "private") ? work._id : undefined,
    width: g.width,
    height: g.height,
    model: showModel ? modelLabel(g.model) : undefined,
    spelling: g.spelling?.status === "checked" && g.spelling.misses.length > 0 ? g.spelling.misses : undefined,
  };
}

// A design's model by name.
function modelLabel(model: string) {
  if (model === NANO_BANANA_MODEL) return engineName("nano-banana");
  if (model === RECRAFT_MODEL) return engineName("recraft");
  return engineName("gpt");
}

// The member's own finished design that a batch image is (its parent, for a batch made with
// "Use as image"), or undefined for an upload. Another member's design never matches.
async function designFor(ctx: Ctx, batch: Doc<"batches">, key: string) {
  const found = await ctx.db
    .query("generations")
    .withIndex("by_owner_fullKey", (q) => q.eq("ownerId", batch.ownerId).eq("fullKey", key))
    .take(4);
  const design = found.find((g) => g.status === "succeeded" && g.batchId !== batch._id);
  if (!design) return undefined;
  const from = await ctx.db.get("batches", design.batchId);
  if (!from) return undefined;
  return { generationId: design._id, sessionId: design.sessionId, backgroundColor: from.backgroundColor };
}

// A batch as the studio shows it: its line (request, images, style mix) and its four designs.
async function batchViewOf(ctx: Ctx, urls: ReturnType<typeof imageUrlReader>, batch: Doc<"batches">) {
  const generations = await ctx.db
    .query("generations")
    .withIndex("by_batch", (q) => q.eq("batchId", batch._id))
    .take(DESIGNS_PER_BATCH * 2);
  generations.sort((a, b) => a.index - b.index);
  // The mixer's styles plus images the request named for their look (as studioPrompt reads them).
  const mix = (batch.styles ?? []).map((s) => ({ imageId: s.imageId, key: s.key, weight: s.weight }));
  for (const [i, role] of (batch.roles ?? []).entries()) {
    const image = batch.images?.[i];
    if (!image || role === "content") continue;
    const at = mix.findIndex((s) => s.imageId === image.imageId);
    if (at < 0) mix.push({ imageId: image.imageId, key: image.key, weight: 100 });
    else if (mix[at].weight <= 0) mix[at] = { ...mix[at], weight: 100 };
  }
  const shares = styleShares(mix.map((s) => s.weight));
  const styles = [];
  for (const [i, style] of mix.entries()) {
    if (shares[i] <= 0) continue;
    const { url, thumbUrl } = await urls(style.key);
    const job = batch.styleJobs?.find((entry) => entry.key === style.key)?.job;
    styles.push({ url, thumbUrl, share: shares[i], ...(job ? { job } : {}) });
  }
  const images = [];
  for (const image of batch.images ?? []) {
    const { url, thumbUrl } = await urls(image.key);
    images.push({ url, thumbUrl, design: await designFor(ctx, batch, image.key) });
  }
  const tiles = [];
  const showModel = batch.engine !== undefined && batch.engine !== "gpt";
  for (const g of generations) tiles.push(await tileOf(ctx, urls, g, batch.backgroundColor, showModel));
  return {
    batchId: batch._id,
    createdAt: batch._creationTime,
    instruction: batch.instruction,
    presets: batch.presets,
    backgroundColor: batch.backgroundColor,
    inspirationUrl: publicUrl(batch.inspirationKey),
    images,
    styles,
    grid: batch.layout === "grid",
    refunded: batch.refunded,
    wordChanges: batch.wordChanges?.map((c) => ({ label: c.label, from: c.from, to: c.to })),
    parts: batch.partChanges?.length ? partSummary(batch.partChanges) : undefined,
    tried: batch.tryDesign ? true : undefined,
    engine: showModel && batch.engine ? engineName(batch.engine) : undefined,
    retried: batch.retriedAs ? true : undefined,
    tiles,
  };
}

// The session's header: its name, remix source, how many batches it has, and the newest batch's
// settings. Its batches page in through sessionBatches.
async function buildSessionView(ctx: Ctx, session: Doc<"creativeSessions">) {
  const urls = imageUrlReader(ctx);
  const counted = await ctx.db
    .query("batches")
    .withIndex("by_session", (q) => q.eq("sessionId", session._id))
    .order("desc")
    .take(BATCH_COUNT_CAP);

  let remix = undefined;
  if (session.remixOfWorkId) {
    const work = await ctx.db.get("works", session.remixOfWorkId);
    if (work) {
      const art = await urls(work.artKey);
      remix = {
        workId: work._id,
        cr: formatCr(work.crFamily, work.crExpression),
        title: work.title,
        artKey: work.artKey,
        artUrl: art.url,
        artThumbUrl: art.thumbUrl,
        backgroundColor: work.backgroundColor,
      };
    }
  }
  const newest = counted[0];
  let lastInputs = undefined;
  if (newest) {
    const images = [];
    for (const image of newest.images ?? []) {
      const { url, thumbUrl } = await urls(image.key);
      images.push({ imageId: image.imageId, url, thumbUrl });
    }
    const styles = [];
    for (const style of newest.styles ?? []) {
      const { url, thumbUrl } = await urls(style.key);
      styles.push({ imageId: style.imageId, url, thumbUrl, weight: style.weight });
    }
    const legacy = !newest.images && !newest.styles;
    lastInputs = {
      instruction: newest.instruction,
      backgroundColor: newest.backgroundColor,
      images,
      styles,
      legacyKey: legacy ? newest.inspirationKey : undefined,
      legacyUrl: legacy ? publicUrl(newest.inspirationKey) : undefined,
    };
  }
  return {
    sessionId: session._id,
    title: session.title,
    name: sessionName({
      title: session.title,
      remixCr: remix?.cr,
      firstInstruction: await firstInstruction(ctx, session._id),
    }),
    createdAt: session._creationTime,
    remix,
    batchCount: counted.length,
    lastInputs,
  };
}

// The member's own session, or null (signed out, a bad id, or someone else's).
async function ownSession(ctx: Ctx, sessionId: string) {
  const user = await getViewerUser(ctx);
  if (!user) return null;
  const id = ctx.db.normalizeId("creativeSessions", sessionId);
  if (!id) return null;
  const found = await ctx.db.get("creativeSessions", id);
  return found && found.ownerId === user._id ? found : null;
}

// The member's latest session (the previous studio always reopened it).
export const current = query({
  args: {},
  returns: v.union(v.null(), sessionView),
  handler: async (ctx) => {
    const user = await getViewerUser(ctx);
    if (!user) return null;
    const session = await latestSession(ctx, user._id);
    if (!session) return null;
    return await buildSessionView(ctx, session);
  },
});

// One session, by the id in the studio's address (?s=…). Null if it isn't the member's.
export const session = query({
  args: { sessionId: v.string() },
  // null while the caller isn't signed in (the page is still waiting for its sign-in token);
  // { missing: true } when the session isn't the member's or no longer exists, so the page falls
  // back to a blank studio only then.
  returns: v.union(v.null(), v.object({ missing: v.literal(true) }), sessionView),
  handler: async (ctx, args) => {
    if (!(await ctx.auth.getUserIdentity())) return null;
    const found = await ownSession(ctx, args.sessionId);
    return found ? await buildSessionView(ctx, found) : { missing: true as const };
  },
});

// A session's batches, newest first, a page at a time. Empty if the session isn't the member's.
// A new batch lands at the top of the first page, and in-flight designs update in place.
export const sessionBatches = query({
  args: { sessionId: v.string(), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(batchView),
  handler: async (ctx, args) => {
    const found = await ownSession(ctx, args.sessionId);
    if (!found) return EMPTY_PAGE;
    const result = await ctx.db
      .query("batches")
      .withIndex("by_session", (q) => q.eq("sessionId", found._id))
      .order("desc")
      .paginate(cappedPage(args.paginationOpts, 12));
    const urls = imageUrlReader(ctx);
    const page = [];
    for (const batch of result.page) page.push(await batchViewOf(ctx, urls, batch));
    return { ...result, page };
  },
});

// A session's favorites in the order they were favorited, a page at a time, for the favorites tray
// and the viewer's favorites scope. Empty if the session isn't the member's.
export const sessionFavorites = query({
  args: { sessionId: v.string(), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(tileView),
  handler: async (ctx, args) => {
    const found = await ownSession(ctx, args.sessionId);
    if (!found) return EMPTY_PAGE;
    const result = await ctx.db
      .query("generations")
      .withIndex("by_session_favorite", (q) => q.eq("sessionId", found._id).eq("favorite", true))
      .order("asc")
      .paginate(cappedPage(args.paginationOpts, 100));
    const urls = imageUrlReader(ctx);
    const colors = new Map<Id<"batches">, string>();
    const page = [];
    for (const g of result.page) {
      // Rejecting a design unfavorites it; this only guards rows written some other way.
      if (g.status !== "succeeded" || g.rejected) continue;
      let color = colors.get(g.batchId);
      if (color === undefined) {
        color = (await ctx.db.get("batches", g.batchId))?.backgroundColor ?? "#ffffff";
        colors.set(g.batchId, color);
      }
      page.push(await tileOf(ctx, urls, g, color));
    }
    return { ...result, page };
  },
});

// The batch holding one design, for a viewer opened from a link before that batch has paged in.
// Null unless the design is in this session and the session is the member's.
export const designBatch = query({
  args: { sessionId: v.string(), generationId: v.string() },
  returns: v.union(v.null(), batchView),
  handler: async (ctx, args) => {
    const found = await ownSession(ctx, args.sessionId);
    if (!found) return null;
    const id = ctx.db.normalizeId("generations", args.generationId);
    const generation = id ? await ctx.db.get("generations", id) : null;
    if (!generation || generation.sessionId !== found._id) return null;
    const batch = await ctx.db.get("batches", generation.batchId);
    return batch ? await batchViewOf(ctx, imageUrlReader(ctx), batch) : null;
  },
});

// Up to four of a session's finished designs, in the order asked, for Compare (a link can name
// designs whose batches haven't paged in). Designs that aren't in this session of the member's,
// aren't finished, or repeat are left out.
export const compareDesigns = query({
  args: { sessionId: v.string(), generationIds: v.array(v.string()) },
  returns: v.array(tileView),
  handler: async (ctx, args) => {
    const found = await ownSession(ctx, args.sessionId);
    if (!found) return [];
    const urls = imageUrlReader(ctx);
    const seen = new Set<string>();
    const tiles = [];
    for (const raw of args.generationIds.slice(0, COMPARE_MAX * 2)) {
      const id = ctx.db.normalizeId("generations", raw);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const g = await ctx.db.get("generations", id);
      if (!g || g.sessionId !== found._id || g.status !== "succeeded") continue;
      const batch = await ctx.db.get("batches", g.batchId);
      tiles.push(await tileOf(ctx, urls, g, batch?.backgroundColor ?? "#ffffff"));
      if (tiles.length === COMPARE_MAX) break;
    }
    return tiles;
  },
});

const sessionCard = v.object({
  sessionId: v.id("creativeSessions"),
  name: v.string(),
  updatedAt: v.number(),
  // Counted up to BATCH_COUNT_CAP; the studio shows "100+" from there.
  batches: v.number(),
  // The newest finished designs, newest first: the original and its thumbnail.
  thumbs: v.array(v.object({ url: v.optional(v.string()), thumbUrl: v.optional(v.string()), backgroundColor: v.string() })),
});

// A session's card, or null for a session with no batches (opened, then left).
async function sessionCardOf(ctx: Ctx, urls: ReturnType<typeof imageUrlReader>, row: Doc<"creativeSessions">) {
  const batches = await ctx.db
    .query("batches")
    .withIndex("by_session", (q) => q.eq("sessionId", row._id))
    .order("desc")
    .take(BATCH_COUNT_CAP);
  if (batches.length === 0) return null;
  const thumbs = [];
  for (const batch of batches.slice(0, 6)) {
    const generations = await ctx.db
      .query("generations")
      .withIndex("by_batch", (q) => q.eq("batchId", batch._id))
      .take(DESIGNS_PER_BATCH * 2);
    generations.sort((a, b) => a.index - b.index);
    for (const g of generations) {
      if (g.status === "succeeded" && !g.rejected && g.fullKey && thumbs.length < 4) {
        const { url, thumbUrl } = await urls(g.fullKey);
        thumbs.push({ url, thumbUrl, backgroundColor: batch.backgroundColor });
      }
    }
    if (thumbs.length >= 4) break;
  }
  const first = [...batches].reverse().find((batch) => batch.instruction.trim())?.instruction;
  return {
    sessionId: row._id,
    name: sessionName({ title: row.title, remixCr: await remixCrOf(ctx, row), firstInstruction: first }),
    updatedAt: row.updatedAt,
    batches: batches.length,
    thumbs,
  };
}

// The member's sessions with work in them, most recently used first, a page at a time, for the
// blank studio. Sessions with no batches are left out, so a page can hold fewer cards than asked.
export const sessions = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(sessionCard),
  handler: async (ctx, args) => {
    const user = await getViewerUser(ctx);
    if (!user) return EMPTY_PAGE;
    const result = await ctx.db
      .query("creativeSessions")
      .withIndex("by_owner_updated", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .paginate(cappedPage(args.paginationOpts, 24));
    const urls = imageUrlReader(ctx);
    const page = [];
    for (const row of result.page) {
      const card = await sessionCardOf(ctx, urls, row);
      if (card) page.push(card);
    }
    return { ...result, page };
  },
});

export const renameSession = mutation({
  args: { sessionId: v.id("creativeSessions"), title: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireMember(ctx);
    const found = await ctx.db.get("creativeSessions", args.sessionId);
    if (!found || found.ownerId !== user._id) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Session not found." });
    }
    const title = args.title.replace(/\s+/gu, " ").trim().slice(0, SESSION_TITLE_MAX);
    await ctx.db.patch("creativeSessions", found._id, { title: title || undefined });
    return null;
  },
});

export async function requireMember(ctx: MutationCtx) {
  const user = await getViewerUser(ctx);
  if (!user) throw new ConvexError({ code: "SIGNED_OUT", message: "Sign in first." });
  if (!user.username) {
    throw new ConvexError({ code: "NEEDS_USERNAME", message: "Pick a username first." });
  }
  return user;
}

export const newSession = mutation({
  args: {},
  returns: v.id("creativeSessions"),
  handler: async (ctx) => {
    const user = await requireMember(ctx);
    return await ctx.db.insert("creativeSessions", {
      ownerId: user._id,
      updatedAt: Date.now(),
      phrase: "",
      styleDirection: "",
      presets: [],
    });
  },
});

// Opens a remix session on a published work; the studio then uses the work's
// art and background color as the inspiration.
export const startRemix = mutation({
  // fresh: always a new session (the studio's remix links); otherwise the latest session
  // remixing this work is reused.
  args: { cr: v.string(), fresh: v.optional(v.boolean()) },
  returns: v.object({
    sessionId: v.id("creativeSessions"),
    artKey: v.optional(v.string()),
    artUrl: v.optional(v.string()),
    artThumbUrl: v.optional(v.string()),
    backgroundColor: v.string(),
  }),
  handler: async (ctx, args) => {
    const user = await requireMember(ctx);
    const parsed = parseCr(args.cr);
    if (!parsed) throw new ConvexError({ code: "NOT_FOUND", message: "No such CR number." });
    const work = await ctx.db
      .query("works")
      .withIndex("by_family_expression", (q) =>
        q.eq("crFamily", parsed.family).eq("crExpression", parsed.expression),
      )
      .unique();
    if (!work || work.status !== "published") {
      throw new ConvexError({ code: "NOT_FOUND", message: "That design is not published." });
    }
    const art = await imageUrlReader(ctx)(work.artKey);
    const result = {
      artKey: work.artKey,
      artUrl: art.url,
      artThumbUrl: art.thumbUrl,
      backgroundColor: work.backgroundColor,
    };
    const existing = await latestSession(ctx, user._id);
    if (!args.fresh && existing && existing.remixOfWorkId === work._id) {
      await ctx.db.patch("creativeSessions", existing._id, { updatedAt: Date.now() });
      return { sessionId: existing._id, ...result };
    }
    const sessionId = await ctx.db.insert("creativeSessions", {
      ownerId: user._id,
      updatedAt: Date.now(),
      phrase: "",
      styleDirection: "",
      presets: [],
      remixOfWorkId: work._id,
      remixMode: "variation",
    });
    return { sessionId, ...result };
  },
});

const generateArgs = {
  // The session to add the batch to (from the studio's address). Without it, a new session
  // starts; pages from the previous studio send nothing and keep using their latest session.
  sessionId: v.optional(v.id("creativeSessions")),
  newSession: v.optional(v.boolean()),
  instruction: v.string(),
  backgroundColor: v.string(),
  // The studio's numbered images in order, and its style mix (a 0-100 slider per style).
  images: v.optional(v.array(v.id("userImages"))),
  styles: v.optional(v.array(v.object({ imageId: v.id("userImages"), weight: v.number() }))),
  // Sent by pages still running the previous studio until they reload.
  presets: v.optional(v.array(v.string())),
  inspirationKey: v.optional(v.string()),
  // A remix's new words for the parent's remixable words (convex/remixFields.ts).
  words: v.optional(v.array(v.object({ fieldId: v.string(), text: v.string() }))),
  // An admin's choice of image model (convex/lib/studioRules.ts ENGINES); members get GPT Image 2.5.
  engine: v.optional(engineValidator),
  // A remix's filled-in parts (convex/remixParts.ts): new words for a character, and photos for a
  // character, person, or group, as the member's images.
  parts: v.optional(
    v.array(v.object({ partId: v.string(), to: v.optional(v.string()), photos: v.array(v.id("userImages")) })),
  ),
  // The creator trying their own design's remixable parts before publishing.
  tryDesign: v.optional(v.id("generations")),
};
type GenerateArgs = ObjectType<typeof generateArgs>;

const generateResult = v.union(
  v.object({ batchId: v.id("batches"), sessionId: v.id("creativeSessions") }),
  v.object({
    refused: v.union(v.literal("NO_CREDITS"), v.literal("GENERATION_OFF"), v.literal("BUDGET")),
  }),
);

export const generate = mutation({
  args: generateArgs,
  returns: generateResult,
  handler: async (ctx, args) => await startBatch(ctx, await requireMember(ctx), args),
});

// "Try again" on a batch whose designs didn't come back (a filter, an outage): the same request
// runs again in its session, through every check a new batch gets, and costs what a new one
// does (the failed batch gave its credits back). A batch runs again once.
export const retryBatch = mutation({
  args: { batchId: v.id("batches") },
  returns: generateResult,
  handler: async (ctx, args) => {
    const user = await requireMember(ctx);
    const batch = await ctx.db.get("batches", args.batchId);
    if (!batch || batch.ownerId !== user._id) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Batch not found." });
    }
    if (batch.retriedAs) {
      throw new ConvexError({ code: "ALREADY_RETRIED", message: "This one is already running again. Its new designs are at the top." });
    }
    const result = await startBatch(ctx, user, retryArgs(batch));
    if ("batchId" in result) await ctx.db.patch("batches", batch._id, { retriedAs: result.batchId });
    return result;
  },
});

// The request a batch was made from, as generate takes it. Parts left out because the creator
// lets them be (omit) aren't asked for; the check adds them again.
export function retryArgs(batch: Doc<"batches">): GenerateArgs {
  const legacy = !batch.images && !batch.styles;
  return {
    sessionId: batch.sessionId,
    instruction: batch.instruction,
    backgroundColor: batch.backgroundColor,
    presets: batch.presets,
    ...(legacy ? { inspirationKey: batch.inspirationKey } : {}),
    images: batch.images?.map((image) => image.imageId),
    styles: batch.styles?.map((style) => ({ imageId: style.imageId, weight: style.weight })),
    ...(batch.wordChanges?.length ? { words: batch.wordChanges.map((change) => ({ fieldId: change.fieldId, text: change.to })) } : {}),
    ...(batch.partChanges?.some((change) => !change.omit)
      ? {
          parts: batch.partChanges
            .filter((change) => !change.omit)
            .map((change) => ({ partId: change.partId, to: change.to, photos: change.photos.map((photo) => photo.imageId) })),
        }
      : {}),
    ...(batch.tryDesign ? { tryDesign: batch.tryDesign } : {}),
    ...(batch.engine ? { engine: batch.engine } : {}),
  };
}

async function startBatch(ctx: MutationCtx, user: Doc<"users">, args: GenerateArgs): Promise<Infer<typeof generateResult>> {
  const engine: Engine = args.engine ?? "gpt";
  if (engine !== "gpt" && !adminAllows(user.platformRole, "manage")) {
    throw new ConvexError({ code: "FORBIDDEN", message: "Other image models are for admins for now." });
  }
  const instruction = args.instruction.trim().slice(0, MAX_REQUEST);
  const imageIds = args.images ?? [];
  const styleArgs = args.styles ?? [];
  if (imageIds.length > MAX_IMAGES || styleArgs.length > MAX_STYLES) {
    throw new ConvexError({
      code: "INVALID_INPUT",
      message: `Use up to ${MAX_IMAGES} images and ${MAX_STYLES} styles.`,
    });
  }
  if (
    new Set(imageIds).size !== imageIds.length ||
    new Set(styleArgs.map((s) => s.imageId)).size !== styleArgs.length
  ) {
    throw new ConvexError({ code: "INVALID_INPUT", message: "Each image can be added once." });
  }
  const load = async (imageId: Id<"userImages">) => {
    const image = await ctx.db.get("userImages", imageId);
    if (!image || image.ownerId !== user._id) {
      throw new ConvexError({ code: "NOT_FOUND", message: "That image is not available." });
    }
    return image;
  };
  const images = [];
  for (const imageId of imageIds) {
    const image = await load(imageId);
    images.push({ imageId: image._id, key: image.key });
  }
  // The parts' photos, checked as the member's own and counted with the call's images.
  const askedParts = [];
  let partPhotoCount = 0;
  for (const entry of args.parts ?? []) {
    const photos = [];
    for (const imageId of entry.photos) {
      const photo = await load(imageId);
      photos.push({ imageId: photo._id as string, key: photo.key });
    }
    partPhotoCount += photos.length;
    askedParts.push({ partId: entry.partId, to: entry.to, photos });
  }
  if (partPhotoCount > MAX_PART_PHOTOS) {
    throw new ConvexError({ code: "INVALID_INPUT", message: `Use up to ${MAX_PART_PHOTOS} photos for the remix's parts.` });
  }
  const styles = [];
  for (const style of styleArgs) {
    if (!Number.isFinite(style.weight) || style.weight < 0 || style.weight > 100) {
      throw new ConvexError({ code: "INVALID_INPUT", message: "Style sliders go from 0 to 100." });
    }
    const image = await load(style.imageId);
    styles.push({ imageId: image._id, key: image.key, weight: Math.round(style.weight) });
  }
  const styleOnly = styles.filter((s) => s.weight > 0 && !imageIds.includes(s.imageId));
  // The previous studio's one image, used as it was: no notes and no style mix.
  const legacyKey = images.length === 0 && styles.length === 0 ? args.inspirationKey : undefined;
  if (legacyKey && !isImageKey(legacyKey) && !(isDevDeployment() && legacyKey.startsWith("fake:"))) {
    throw new ConvexError({ code: "INVALID_INPUT", message: "That image did not upload." });
  }
  const presets = (args.presets ?? []).map((p) => p.trim()).filter(Boolean).slice(0, 6);
  const attached = images.length + styleOnly.length + partPhotoCount + (legacyKey ? 1 : 0);
  if (!instruction && attached === 0) {
    throw new ConvexError({
      code: "INVALID_INPUT",
      message: "Say what to make, or add an image.",
    });
  }
  if (!HEX.test(args.backgroundColor)) {
    throw new ConvexError({ code: "INVALID_INPUT", message: "Pick a background color." });
  }
  if (!(await flagEnabled(ctx, "gen.vercel"))) return { refused: "GENERATION_OFF" as const };
  const owner = isOwner(user);
  const chatgpt = Boolean(process.env.CHATGPT_ACCESS_TOKEN && process.env.CHATGPT_ACCOUNT_ID);
  const forced = process.env.IMAGE_PROVIDER;
  // The other models are only on the gateway.
  const provider = engine !== "gpt" ? "gateway" : forced === "gateway" || forced === "chatgpt" ? forced : chatgpt ? "chatgpt" : "gateway";
  // A grid (one call cut into four) on the gateway; the ChatGPT path and STUDIO_LAYOUT=single
  // make four separate designs, charged one credit each. Nano Banana makes a grid too; Recraft
  // and a mix make four separate designs.
  const layout =
    engine === "gpt"
      ? provider === "gateway" && process.env.STUDIO_LAYOUT !== "single" ? "grid" : "single"
      : engineMakesGrid(engine) ? "grid" : "single";
  const price = layout === "grid" ? BATCH_CREDITS : DESIGNS_PER_BATCH;
  if (!owner && (await creditBalance(ctx, user._id)) < price) {
    return { refused: "NO_CREDITS" as const };
  }
  // The daily budget (convex/lib/budget.ts): the batch's worst case must fit in what's left of
  // the gateway's UTC day, all four designs or none. The owner counts too. Each design of a
  // separate-call batch reserves its own model's worst case.
  const now = Date.now();
  const only: SingleEngine = engine === "mix" ? "gpt" : engine;
  const tileEngines: Array<SingleEngine> = engine === "mix" ? [...MIX_ENGINES] : Array.from({ length: DESIGNS_PER_BATCH }, () => only);
  const singleCents = (one: SingleEngine) =>
    one === "nano-banana"
      ? NANO_BANANA_WORST_CENTS + ROLES_CENTS
      : one === "recraft"
        ? RECRAFT_WORST_CENTS + ROLES_CENTS
        : engine === "mix"
          ? singleWorstCaseCents(attached, qualityOf(process.env.GRID_QUALITY, "high")) + ROLES_CENTS
          : singleWorstCaseCents(attached, qualityOf(process.env.IMAGE_QUALITY, "medium"));
  const gridCents =
    engine === "nano-banana" ? NANO_BANANA_WORST_CENTS + ROLES_CENTS : gridWorstCaseCents(attached, qualityOf(process.env.GRID_QUALITY, "high"));
  const tileCents = tileEngines.map((one) => (provider === "gateway" && layout === "single" ? singleCents(one) : 0));
  const designCents = provider === "gateway" && layout === "grid" ? gridCents : 0;
  const batchCents = layout === "grid" ? designCents : tileCents.reduce((sum, cents) => sum + cents, 0);
  if (batchCents > 0 && !(await hasRoom(ctx, "gateway", batchCents, now))) {
    return { refused: "BUDGET" as const };
  }
  let session: Doc<"creativeSessions"> | null = null;
  if (args.sessionId) {
    session = await ctx.db.get("creativeSessions", args.sessionId);
    if (!session || session.ownerId !== user._id) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Session not found." });
    }
  } else if (!args.newSession) {
    session = await latestSession(ctx, user._id);
  }
  if (!session) {
    const sessionId = await ctx.db.insert("creativeSessions", {
      ownerId: user._id,
      updatedAt: now,
      phrase: instruction,
      styleDirection: "",
      presets: [],
    });
    session = (await ctx.db.get("creativeSessions", sessionId))!;
  }
  const inspirationKey = images[0]?.key ?? legacyKey;
  if ((args.words?.length ?? 0) > MAX_FIELDS || args.words?.some((w) => w.text.length > 400)) {
    throw new ConvexError({ code: "INVALID_INPUT", message: "That's too many words." });
  }
  // What this batch remixes, when image 1 is its art: a published work (a remix session) or the
  // creator's own design (trying its remixable parts). Its words and parts are the stored ones.
  const source = await remixSource(ctx, user._id, session, images[0]?.key, args.tryDesign);
  const wordChanges = checkedWordChanges(source?.fields, args.words);
  let partChanges;
  if (source) {
    const result = checkPartChanges(source.parts, askedParts);
    if (!result.ok) throw new ConvexError({ code: `PARTS_${result.problem}`, message: partProblem(result.problem, result.label, result.limit) });
    partChanges = result.changes.length > 0
      ? result.changes.map((c) => ({ ...c, photos: c.photos.map((p) => ({ imageId: p.imageId as Id<"userImages">, key: p.key })) }))
      : undefined;
  } else if (askedParts.length > 0) {
    throw new ConvexError({ code: "PARTS_NOT_REMIXABLE", message: "These parts can't be changed here." });
  }
  // The batch's number in its session, which names its folder (batch-01, batch-02, ...).
  const batchNumber = (session.batchCount ?? (await countBatches(ctx, session._id))) + 1;
  const operation = session.remixOfWorkId ? "remix" : attached > 0 ? "edit" : "create";
  const modelOf = (one: SingleEngine) =>
    one === "nano-banana"
      ? NANO_BANANA_MODEL
      : one === "recraft"
        ? RECRAFT_MODEL
        : provider === "chatgpt"
          ? (process.env.CHATGPT_IMAGE_MODEL ?? "gpt-5.5")
          : attached > 0
            ? MODEL_EDIT
            : MODEL_TEXT;
  const model = engine === "mix" ? "mix" : modelOf(only);
  const batchId = await ctx.db.insert("batches", {
    sessionId: session._id,
    ownerId: user._id,
    instruction,
    presets,
    inspirationKey,
    images: legacyKey ? undefined : images,
    styles: legacyKey ? undefined : styles,
    backgroundColor: args.backgroundColor.toLowerCase(),
    operation,
    model,
    count: DESIGNS_PER_BATCH,
    layout,
    charged: layout === "grid" && !owner ? BATCH_CREDITS : undefined,
    number: batchNumber,
    wordChanges,
    partChanges,
    tryDesign: source?.kind === "design" ? source.designId : undefined,
    engine: engine === "gpt" ? undefined : engine,
  });
  if (layout === "grid" && !owner) {
    await ctx.db.insert("creditLedger", { userId: user._id, kind: "settle", amount: -BATCH_CREDITS, batchId });
  }
  if (layout === "grid" && designCents > 0) {
    await openReservation(ctx, {
      attemptKind: "batch",
      attemptId: batchId,
      batchId,
      provider: "gateway",
      userId: user._id,
      credits: owner ? 0 : BATCH_CREDITS,
      worstCaseCents: designCents,
    }, now);
  }
  for (let index = 0; index < DESIGNS_PER_BATCH; index++) {
    const generationId = await ctx.db.insert("generations", {
      sessionId: session._id,
      batchId,
      ownerId: user._id,
      index,
      kind: operation === "create" ? "concept" : operation,
      status: "queued",
      provider,
      model: layout === "grid" ? model : modelOf(tileEngines[index]),
      // Grid designs are charged with their batch.
      charged: layout === "single" && !owner,
      favorite: false,
    });
    if (layout === "single") {
      if (!owner) await ctx.db.insert("creditLedger", { userId: user._id, kind: "settle", amount: -1, generationId });
      if (tileCents[index] > 0) {
        await openReservation(ctx, {
          attemptKind: "tile",
          attemptId: generationId,
          generationId,
          provider: "gateway",
          userId: user._id,
          credits: owner ? 0 : 1,
          worstCaseCents: tileCents[index],
        }, now);
      }
      await ctx.scheduler.runAfter(0, internal.imageGen.runTile, { generationId });
    }
  }
  if (layout === "grid") await ctx.scheduler.runAfter(0, internal.imageGen.runBatch, { batchId });
  for (const image of images) await ctx.db.patch("userImages", image.imageId, { usedAt: now });
  for (const change of partChanges ?? []) {
    for (const photo of change.photos) await ctx.db.patch("userImages", photo.imageId, { usedAt: now });
  }
  for (const style of styles) {
    await ctx.db.patch("userImages", style.imageId, { usedAt: now, styleAt: now });
  }
  await ctx.db.patch("creativeSessions", session._id, {
    updatedAt: now,
    phrase: instruction,
    batchCount: batchNumber,
  });
  return { batchId, sessionId: session._id };
}

// How many batches a session has (sessions from before batch numbers are counted once).
async function countBatches(ctx: QueryCtx, sessionId: Id<"creativeSessions">) {
  const batches = await ctx.db
    .query("batches")
    .withIndex("by_session", (q) => q.eq("sessionId", sessionId))
    .collect();
  return batches.length;
}

type RemixSource =
  | { kind: "work"; workId: Id<"works">; fields?: Array<RemixField>; parts: Array<RemixPart> }
  | { kind: "design"; designId: Id<"generations">; fields?: Array<RemixField>; parts: Array<RemixPart> };

// What a batch remixes when image 1 is its art: the creator's own design being tried as a remix,
// or the published work a remix session started from. Null when image 1 is something else.
async function remixSource(
  ctx: QueryCtx,
  userId: Id<"users">,
  session: Doc<"creativeSessions">,
  firstKey: string | undefined,
  tryDesign: Id<"generations"> | undefined,
): Promise<RemixSource | null> {
  if (!firstKey) return null;
  if (tryDesign) {
    const design = await ctx.db.get("generations", tryDesign);
    const setup = design?.remixSetup;
    if (!design || design.ownerId !== userId || setup?.status !== "ready" || design.fullKey !== firstKey) {
      throw new ConvexError({ code: "PARTS_NOT_REMIXABLE", message: "Set up this design's remixable parts first." });
    }
    return { kind: "design", designId: design._id, fields: setup.fields, parts: setup.parts ?? [] };
  }
  const parent = session.remixOfWorkId ? await ctx.db.get("works", session.remixOfWorkId) : null;
  if (!parent || parent.status !== "published" || parent.artKey !== firstKey) return null;
  return { kind: "work", workId: parent._id, fields: parent.remixFields, parts: parent.remixParts ?? [] };
}

function partProblem(problem: PartProblem, label?: string, limit?: number) {
  switch (problem) {
    case "NEEDS_PHOTO":
      return `Add a photo for ${label ?? "this part"}. The creator asks for one.`;
    case "TOO_MANY_PHOTOS":
      return `${label ?? "This part"} takes up to ${limit ?? 1} ${limit === 1 ? "photo" : "photos"}.`;
    case "TOO_LONG":
      return `Keep ${label ? label.toLowerCase() : "the swap"} to ${limit ?? 120} characters, or say more under Anything else to change.`;
    case "PART_LOCKED":
      return `${label ?? "That part"} isn't remixable anymore. Reload and try again.`;
    case "REPEATED":
      return "Each part can be changed once.";
    default:
      return "That part isn't on this design anymore. Reload and try again.";
  }
}

// The member's own design, or an error.
async function ownDesign(ctx: MutationCtx, generationId: Id<"generations">) {
  const user = await requireMember(ctx);
  const generation = await ctx.db.get("generations", generationId);
  if (!generation || generation.ownerId !== user._id) {
    throw new ConvexError({ code: "NOT_FOUND", message: "Tile not found." });
  }
  return generation;
}

// Hearts a design or takes the heart away. With favorite, sets it (so a quick double tap can't
// flip it back); without, toggles. Favoriting brings a dismissed design back, and a design that's
// already a favorite keeps its place in the tray.
export const toggleFavorite = mutation({
  args: { generationId: v.id("generations"), favorite: v.optional(v.boolean()) },
  returns: v.object({ favorite: v.boolean() }),
  handler: async (ctx, args) => {
    const generation = await ownDesign(ctx, args.generationId);
    if (generation.status !== "succeeded") {
      throw new ConvexError({ code: "NOT_READY", message: "That tile is not ready." });
    }
    const favorite = args.favorite ?? !generation.favorite;
    if (favorite === generation.favorite && !(favorite && generation.rejected)) return { favorite };
    await ctx.db.patch("generations", generation._id, {
      favorite,
      favoritedAt: favorite ? (generation.favorite ? generation.favoritedAt : Date.now()) : undefined,
      ...(favorite ? { rejected: undefined } : {}),
    });
    return { favorite };
  },
});

// Dismisses a design (or brings it back). Dismissed designs stay in the session, hidden unless the
// member shows them, and leave the favorites. Nothing is deleted.
export const setRejected = mutation({
  args: { generationId: v.id("generations"), rejected: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const generation = await ownDesign(ctx, args.generationId);
    if (generation.status === "queued" || generation.status === "dispatched") {
      throw new ConvexError({ code: "NOT_READY", message: "That tile is still being made." });
    }
    if (args.rejected) {
      await ctx.db.patch("generations", generation._id, { rejected: true, favorite: false, favoritedAt: undefined });
    } else if (generation.rejected) {
      await ctx.db.patch("generations", generation._id, { rejected: undefined });
    }
    return null;
  },
});

// ---- Internal steps used by imageGen.runTile and imageGen.runBatch ----

// Repaints a batch's background after it's made: its designs are transparent, so the color is only
// how the studio shows them and the colors Publish suggests first. Generation doesn't use it.
export const setBatchBackground = mutation({
  args: { batchId: v.id("batches"), backgroundColor: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireMember(ctx);
    const batch = await ctx.db.get("batches", args.batchId);
    if (!batch || batch.ownerId !== user._id) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Batch not found." });
    }
    if (!HEX.test(args.backgroundColor)) {
      throw new ConvexError({ code: "INVALID_INPUT", message: "Pick a background color." });
    }
    await ctx.db.patch("batches", batch._id, { backgroundColor: args.backgroundColor.toLowerCase() });
    return null;
  },
});

const attachmentView = v.object({
  key: v.string(),
  styleOnly: v.boolean(),
  analysis: v.optional(v.union(v.literal("pending"), v.literal("ready"), v.literal("failed"))),
  summary: v.optional(v.string()),
  kind: v.optional(v.union(v.literal("photo"), v.literal("art"))),
  notes: v.optional(v.string()),
  // A remix part's photo: the part's name ("Santa"); only the likeness in it is used.
  partFor: v.optional(v.string()),
});

const jobInputs = {
  instruction: v.string(),
  presets: v.array(v.string()),
  model: v.string(),
  provider: v.string(),
  remixOfParent: v.boolean(),
  // What the member typed for this batch: the request, plus a remix's new words and characters.
  // The request screen and the lettering check read it (convex/lib/requestGuard.ts, promptLeak.ts).
  typed: v.string(),
  // A remix's word changes, written for the prompt (convex/lib/remixFields.ts). Server only.
  wordChanges: v.optional(v.string()),
  // A remix's part changes, written for the prompt (convex/lib/remixParts.ts). Server only.
  partChanges: v.optional(v.string()),
  // Every image sent with the call: the numbered images, then images added only as styles.
  attachments: v.array(attachmentView),
  // Each style's 1-based attachment number and slider value, and its row in the mixer (the
  // member sees "Style 1", "Style 2", … and can use those names in the request).
  styles: v.array(v.object({ attachment: v.number(), weight: v.number(), position: v.optional(v.number()) })),
  place: v.object({
    memberId: v.id("users"),
    sessionId: v.id("creativeSessions"),
    sessionStartedAt: v.number(),
    batchNumber: v.number(),
  }),
  // The image model an admin picked; absent means GPT Image 2.5.
  engine: v.optional(engineValidator),
};

// What a batch's prompt is built from.
async function batchInputs(ctx: QueryCtx, batch: Doc<"batches">) {
  const session = await ctx.db.get("creativeSessions", batch.sessionId);
  // A remix keeps the parent's look only while the parent is still the reference image. A creator
  // trying their own design as a remix is treated the same, with the design's own setup.
  let remixOfParent = false;
  let fields: Array<RemixField> | undefined;
  let parts: Array<RemixPart> = [];
  if (batch.tryDesign && batch.inspirationKey) {
    const design = await ctx.db.get("generations", batch.tryDesign);
    remixOfParent = design?.fullKey === batch.inspirationKey;
    fields = design?.remixSetup?.fields;
    parts = design?.remixSetup?.parts ?? [];
  } else if (batch.operation === "remix" && batch.inspirationKey) {
    const parent = session?.remixOfWorkId ? await ctx.db.get("works", session.remixOfWorkId) : null;
    remixOfParent = parent?.artKey === batch.inspirationKey;
    fields = parent?.remixFields;
    parts = parent?.remixParts ?? [];
  }
  const wordChanges = remixOfParent ? wordChangesPrompt(batch, fields) : undefined;
  const describe = async (imageId: Id<"userImages">, key: string, styleOnly: boolean) => {
    const image = await ctx.db.get("userImages", imageId);
    return {
      key,
      styleOnly,
      analysis: image?.analysis,
      summary: image?.summary,
      kind: image?.kind,
      notes: image?.notes,
    };
  };
  const attachments: Array<Infer<typeof attachmentView>> = [];
  const photoNumbers = new Map<string, Array<number>>();
  const styles: Array<{ attachment: number; weight: number; position: number }> = [];
  if (batch.images || batch.styles) {
    const workIds = (batch.images ?? []).map((image) => image.imageId);
    for (const image of batch.images ?? []) attachments.push(await describe(image.imageId, image.key, false));
    // The parts' photos come right after the member's own images, numbered with them.
    if (remixOfParent) {
      for (const change of batch.partChanges ?? []) {
        const numbers: Array<number> = [];
        for (const photo of change.photos) {
          attachments.push({ ...(await describe(photo.imageId, photo.key, false)), partFor: change.label });
          numbers.push(attachments.length);
        }
        photoNumbers.set(change.partId, numbers);
      }
    }
    for (const [row, style] of (batch.styles ?? []).entries()) {
      if (style.weight <= 0) continue;
      let index = workIds.indexOf(style.imageId);
      if (index < 0) {
        attachments.push(await describe(style.imageId, style.key, true));
        index = attachments.length - 1;
      }
      styles.push({ attachment: index + 1, weight: style.weight, position: row + 1 });
    }
  } else if (batch.inspirationKey) {
    attachments.push({ key: batch.inspirationKey, styleOnly: false });
  }
  // Where the batch's files go (convex/lib/sizes.ts batchFolder).
  const place = {
    memberId: batch.ownerId,
    sessionId: batch.sessionId,
    sessionStartedAt: session?._creationTime ?? batch._creationTime,
    batchNumber: batch.number ?? (await batchNumberOf(ctx, batch)),
  };
  const partChanges =
    remixOfParent && batch.partChanges?.length
      ? partChangeInstruction(
          parts,
          batch.partChanges.map((c) => ({ ...c, photos: c.photos.map((p) => ({ imageId: p.imageId, key: p.key })) })),
          photoNumbers,
        ) || undefined
      : undefined;
  return {
    instruction: batch.instruction,
    presets: batch.presets,
    remixOfParent,
    typed: [
      batch.instruction,
      ...(remixOfParent ? (batch.wordChanges ?? []).map((change) => change.to) : []),
      ...(remixOfParent ? (batch.partChanges ?? []).flatMap((change) => (change.omit || !change.to ? [] : [change.to])) : []),
    ].join("\n"),
    wordChanges,
    partChanges,
    attachments,
    styles,
    place,
    engine: batch.engine,
  };
}

// A batch's number from its position in its session (for batches made before batches had numbers).
export async function batchNumberOf(ctx: QueryCtx, batch: Doc<"batches">) {
  const earlier = await ctx.db
    .query("batches")
    .withIndex("by_session", (q) => q.eq("sessionId", batch.sessionId).lte("_creationTime", batch._creationTime))
    .collect();
  return earlier.length;
}

export const tileJob = internalQuery({
  args: { generationId: v.id("generations") },
  returns: v.union(v.null(), v.object({ status: tileStatus, index: v.number(), ...jobInputs })),
  handler: async (ctx, args) => {
    const generation = await ctx.db.get("generations", args.generationId);
    if (!generation) return null;
    const batch = await ctx.db.get("batches", generation.batchId);
    if (!batch) return null;
    return {
      status: generation.status,
      index: generation.index,
      model: generation.model,
      provider: generation.provider,
      ...(await batchInputs(ctx, batch)),
    };
  },
});

export const batchJob = internalQuery({
  args: { batchId: v.id("batches") },
  returns: v.union(
    v.null(),
    v.object({
      ...jobInputs,
      // The batch's four designs, in grid order (top left, top right, bottom left, bottom right).
      tiles: v.array(v.object({ generationId: v.id("generations"), index: v.number(), status: tileStatus })),
    }),
  ),
  handler: async (ctx, args) => {
    const batch = await ctx.db.get("batches", args.batchId);
    if (!batch) return null;
    const generations = await ctx.db
      .query("generations")
      .withIndex("by_batch", (q) => q.eq("batchId", batch._id))
      .collect();
    if (generations.length === 0) return null;
    generations.sort((a, b) => a.index - b.index);
    return {
      model: generations[0].model,
      provider: generations[0].provider,
      ...(await batchInputs(ctx, batch)),
      tiles: generations.map((g) => ({ generationId: g._id, index: g.index, status: g.status })),
    };
  },
});

// Claims a grid batch's designs for one runBatch; false if they're already claimed or generation
// is paused (then the batch fails and its credits come back).
export const markBatchDispatched = internalMutation({
  args: { batchId: v.id("batches") },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const generations = await ctx.db
      .query("generations")
      .withIndex("by_batch", (q) => q.eq("batchId", args.batchId))
      .collect();
    if (generations.length === 0 || generations.some((g) => g.status !== "queued")) return false;
    if (!(await flagEnabled(ctx, "gen.vercel"))) {
      await settleBatch(ctx, args.batchId, generations.map((g) => ({ index: g.index, error: "Generation is paused." })));
      await closeReservation(ctx, args.batchId, { kind: "release", reason: "paused" });
      return false;
    }
    const now = Date.now();
    // Its reservation must still be open (the sweeper may have released it).
    if (!(await authorizeDispatch(ctx, args.batchId, now))) return false;
    for (const g of generations) await ctx.db.patch("generations", g._id, { status: "dispatched", dispatchedAt: now });
    return true;
  },
});

const designResult = v.object({
  index: v.number(),
  design: v.optional(
    v.object({ fullKey: v.string(), sha256: v.optional(v.string()), width: v.number(), height: v.number(), hasAlpha: v.boolean() }),
  ),
  error: v.optional(v.string()),
});

// Records a grid batch's four results and gives back credits for missing designs
// (convex/lib/studioRules.ts).
export async function settleBatch(
  ctx: MutationCtx,
  batchId: Id<"batches">,
  results: Array<Infer<typeof designResult>>,
  extra: {
    gridKey?: string;
    roles?: Array<ImageRole>;
    styleJobs?: Array<{ key: string; job: Infer<typeof styleJobValidator> }>;
    // What a missing design becomes: failed, or (when the call may have run) unknown_outcome, or
    // (when it never started) expired. Credits come back the same way for all three.
    missingStatus?: "failed" | "unknown_outcome" | "expired";
  } = {},
) {
  const batch = await ctx.db.get("batches", batchId);
  if (!batch) return;
  const generations = await ctx.db
    .query("generations")
    .withIndex("by_batch", (q) => q.eq("batchId", batchId))
    .collect();
  const now = Date.now();
  let missing = 0;
  const finished: Array<Id<"generations">> = [];
  for (const g of generations) {
    if (g.status !== "dispatched" && g.status !== "queued") continue;
    const result = results.find((r) => r.index === g.index);
    if (result?.design) {
      await ctx.db.patch("generations", g._id, { status: "succeeded", finishedAt: now, ...result.design });
      finished.push(g._id);
    } else {
      missing++;
      await ctx.db.patch("generations", g._id, {
        status: extra.missingStatus ?? "failed",
        finishedAt: now,
        error: (result?.error ?? "No design came back.").slice(0, 300),
      });
    }
  }
  const refund = batch.charged ? Math.min(creditsBack(missing), batch.charged - (batch.refunded ?? 0)) : 0;
  if (refund > 0) {
    await ctx.db.insert("creditLedger", { userId: batch.ownerId, kind: "refund_credit", amount: refund, batchId });
  }
  await ctx.db.patch("batches", batchId, {
    ...(refund > 0 ? { refunded: (batch.refunded ?? 0) + refund } : {}),
    ...(extra.gridKey ? { gridKey: extra.gridKey } : {}),
    ...(extra.roles ? { roles: extra.roles } : {}),
    ...(extra.styleJobs?.length ? { styleJobs: extra.styleJobs } : {}),
  });
  await scheduleSpellingCheck(ctx, batch, finished);
}

export const finishBatch = internalMutation({
  args: {
    batchId: v.id("batches"),
    results: v.array(designResult),
    gridKey: v.optional(v.string()),
    roles: v.optional(v.array(v.union(v.literal("content"), v.literal("style"), v.literal("both")))),
    // What each style of the mix did, by its image's key.
    styleJobs: v.optional(v.array(v.object({ key: v.string(), job: styleJobValidator }))),
    // What the grid call cost (convex/lib/paidAttempts.ts); without it, the batch's reservation
    // settles at its worst case. unknown: the call may have run, so missing designs are unknown_outcome.
    spend: v.optional(spendValidator),
    unknown: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await settleBatch(ctx, args.batchId, args.results, {
      gridKey: args.gridKey,
      roles: args.roles,
      styleJobs: args.styleJobs,
      missingStatus: args.unknown ? "unknown_outcome" : undefined,
    });
    await closeReservation(ctx, args.batchId, args.spend ?? { kind: "settle" });
    return null;
  },
});


export const markDispatched = internalMutation({
  args: { generationId: v.id("generations") },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const generation = await ctx.db.get("generations", args.generationId);
    if (!generation || generation.status !== "queued") return false;
    if (!(await flagEnabled(ctx, "gen.vercel"))) {
      await failAndRefund(ctx, generation, "Generation is paused.");
      await closeReservation(ctx, generation._id, { kind: "release", reason: "paused" });
      return false;
    }
    const now = Date.now();
    if (!(await authorizeDispatch(ctx, generation._id, now))) return false;
    await ctx.db.patch("generations", generation._id, {
      status: "dispatched",
      dispatchedAt: now,
    });
    return true;
  },
});

export const markSucceeded = internalMutation({
  args: {
    generationId: v.id("generations"),
    fullKey: v.string(),
    sha256: v.optional(v.string()),
    width: v.number(),
    height: v.number(),
    hasAlpha: v.boolean(),
    spend: v.optional(spendValidator),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const generation = await ctx.db.get("generations", args.generationId);
    if (!generation || generation.status !== "dispatched") return null;
    await closeReservation(ctx, generation._id, args.spend ?? { kind: "settle" });
    await ctx.db.patch("generations", generation._id, {
      status: "succeeded",
      finishedAt: Date.now(),
      fullKey: args.fullKey,
      sha256: args.sha256,
      width: args.width,
      height: args.height,
      hasAlpha: args.hasAlpha,
    });
    const batch = await ctx.db.get("batches", generation.batchId);
    if (batch) await scheduleSpellingCheck(ctx, batch, [generation._id]);
    return null;
  },
});

export async function failAndRefund(
  ctx: MutationCtx,
  generation: Doc<"generations">,
  error: string,
  status: "failed" | "unknown_outcome" | "expired" = "failed",
) {
  await ctx.db.patch("generations", generation._id, {
    status,
    finishedAt: Date.now(),
    error,
  });
  if (generation.charged) {
    await ctx.db.insert("creditLedger", {
      userId: generation.ownerId,
      kind: "refund_credit",
      amount: 1,
      generationId: generation._id,
    });
  }
}

export const markFailed = internalMutation({
  args: {
    generationId: v.id("generations"),
    error: v.string(),
    // As in finishBatch.
    spend: v.optional(spendValidator),
    unknown: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const generation = await ctx.db.get("generations", args.generationId);
    if (!generation || (generation.status !== "dispatched" && generation.status !== "queued")) {
      return null;
    }
    await failAndRefund(ctx, generation, args.error.slice(0, 300), args.unknown ? "unknown_outcome" : "failed");
    await closeReservation(ctx, generation._id, args.spend ?? { kind: "settle" });
    return null;
  },
});
