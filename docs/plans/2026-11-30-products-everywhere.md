# Products everywhere: hoodie placements, totes, wall art

Status: plan for Jon's review (November 30, 2026). Nothing here is built yet. It extends [the products plan](2026-11-11-products-hoodies.md), which picks the hoodie (Cotton Heritage M2580, $54 / $58 for 2XL, 12 colors).

## Where print can go

Printful's catalog, checked November 30, 2026:

| Product | Placement | Print area | Notes |
| --- | --- | --- | --- |
| **M2580 hoodie** | Front | 12 × 12 in | Ends above the pouch pocket, so it's shorter than the tee's 12 × 16 |
| | Back | 12 × 16 in | Same as the tee's back; the usual spot for a big hoodie design |
| | Left / right sleeve | 3 × 12 in | A tall narrow strip; fits a word or a short line, not the main art |
| | Outside label | 3 × 3 in | Small mark near the hem or neck |
| | Inside label | 2.5 × 0.94 in | Could carry the CR number and "remix this at cultremix.com" |
| | Chest or wrist embroidery | 4 × 4 in, 2 × 3 in | Thread, limited colors; needs its own simplified file. Later, if ever |
| Bella+Canvas 3001 tee (today) | Front, back | 12 × 16 in | Already live |
| **AS Colour 1001 tote** | Front, back | 10 × 10 in | $17.50 at Printful; black, camel, cream |
| Econscious EC8000 tote | Front, back | 10 × 10 in | $14.75–15.87; black, oyster, dolphin, pacific |
| Fine Art Matte Paper poster | Whole sheet | 5 × 7 to 24 × 36 in | Giclée on 285 g/m² archival paper |
| Canvas, framed canvas | Whole surface | 6 × 6 to 40 × 60 in | Pine frame, ready to hang |

The app's print code accepts only front, back, and front_large today (`DTG_PLACEMENTS` in `convex/merch.ts`), so sleeves and labels need new placements end to end: publishing controls, print files, Shopify listing, the Printful order, and the preview.

## Recommendation

**One placement, carried to every product.** The creator places the design once, on the tee, as today. We already store that placement as shares of the print area (which side, how wide, how far down), and every other product reuses it:

- **Width share carries over.** A design at 85% of the tee's width sits at 85% of the hoodie's or tote's width.
- **It must fit.** If the result runs past the bottom of a shorter area (the hoodie front is 12 in tall against the tee's 16), it shrinks until it fits. That's an area-based share, which would shrink wide designs on square areas for no reason, so we won't use one.
- **The drop from the top carries over** as a share of the area's height, so a design that sits high on the chest sits high on the hoodie.
- **Side carries over.** A back print on the tee is a back print on the hoodie, which is what most hoodie buyers want.
- **Totes center** the design in their 10 × 10 area, using the same width share.

**Show the real product, let the creator change it.** After placing on the tee, the publish screen shows a row of Printful mockups, one per product, already placed. Each has a tick (on by default) and an Adjust button that opens the same size-and-position controls for that product only. Per-product changes are saved as overrides; everything else follows the tee.

**Hoodies get two extra choices**, shown only when the hoodie is on:

1. **Front, back, or both.** Default: same as the tee.
2. **A small extra**: a chest mark on the front when the main design is on the back (the chest-mark code exists and is switched off), and later a sleeve line.

**Sleeves come second.** A 3 × 12 in strip can't hold most designs. The natural use is words: the design's phrase or the CR number running down the sleeve, set in a font we choose. That's its own small design step, so it follows the hoodie launch.

**Inside labels are worth testing.** A printed inside label with the CR number makes each piece traceable back to its lineage. Printful charges extra per label; check the price on a sample order first.

**Wall art is not automatic.** Our designs have clear backgrounds made for fabric. A poster or canvas needs:

- a background (the shirt color, a paper tone, or a generated full-frame version),
- a crop to the frame's shape,
- enough pixels. A 24 × 36 in poster at 150 DPI needs 3600 × 5400 px, and a 40 × 60 canvas needs about 6000 × 9000, so it depends on the Topaz upscale.

So wall art is opt-in, per design, with its own preview and a size limit set by the upscaled file. It also fits a different buyer (see the business note below).

## Build order

1. **Hoodie, front and back, on every design for sale.** Add the M2580 in Admin, Products; add "also on hoodies" for designs already selling; carry placement with the width-share rule; check each print file. This gets Sadal his hoodie.
2. **Printful mockups per product** in publishing and the buy box (the products plan's step 5), with tick and Adjust per product.
3. **Chest mark plus back print** for hoodies (turn on the existing switch, show it in publishing).
4. **Tote** (AS Colour 1001), centered, auto-offered with the same rule.
5. **Sleeve line and inside label**, after a sample order.
6. **Wall art**, opt-in, after the upscale path is checked at poster sizes.

## Decisions for Jon

- New designs on every product by default, creator unticks any they don't want? (Recommended: yes.)
- Tote: AS Colour 1001 (sturdier, $17.50) or Econscious EC8000 ($15)? Price around $28?
- Sleeve and inside-label printing: try on a sample hoodie first?

## Business note: fine-art portraits

On November 24 Jon shared a site that sells fine-art portraits of people's dogs. Its offer:

- a fine art print from $89,
- a large canvas from $299,
- an instant 4K download for $19 (marked down from $39),
- a membership: 5 portraits for $19 a month.

Every purchase includes a digital Christmas card.

**What Printful can match.** The Fine Art Matte Paper poster (giclée, archival 285 g/m² paper, 5 × 7 to 24 × 36 in) and canvas (poly-cotton on pine, 6 × 6 to 40 × 60 in, from $13.72; framed 8 × 10 to 24 × 36 from $27.80) cover both of their printed products. Printify also sells a 40 × 60 canvas. Their "cotton blend canvas on wood, ready to hang" is the same class of product, and the margins at $89 and $299 are large.

**What to learn from it:**

- A cheap digital tier makes the printed tiers feel worth it.
- A membership turns one gift into a habit.
- Gift deadlines ("arrives Dec 2 to Dec 7") create urgency.
- A small extra with every purchase (the digital card) feels generous and costs nothing.
- Plain material words ("archival paper, fade resistant inks") sell quality without jargon.

**Why it's a side direction for CultRemix, not the core:**

- Portraits of your own pet are private, one-off pieces, closer to the "keep this just for you" option than to public remixing.
- Paid downloads give away the file, which breaks the lineage economics (a remix can't be traced or paid once the file leaves).
- Large prints depend on the upscale being reliably good.

It could work as a separate product or brand on the same studio and print pipeline: a "portrait in a style" flow using the Style Of library, sold as wall art and cards. Revisit once wall art (step 6 above) exists.

