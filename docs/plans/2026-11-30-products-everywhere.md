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
| **Westford Mill W101 tote** | Front, back | 10 × 10 in | $10.18 at Printful, 15 colors, DTF film print |
| Econscious EC8000 tote | Front, back | 10 × 10 in | $15.87; black, oyster, dolphin, pacific |
| AS Colour 1001 tote | Front, back | 10 × 10 in | Ships to Australia and New Zealand only, so it's out |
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
4. **Tote** (Westford Mill W101), centered, auto-offered with the same rule.
5. **Sleeve line and inside label**, after a sample order.
6. **Wall art**, opt-in, after the upscale path is checked at poster sizes.

## Decisions for Jon

- New designs on every product by default, creator unticks any they don't want? (Recommended: yes.)
- Tote: Westford Mill W101 ($10.18, 15 colors) at $22, or Econscious EC8000 ($15.87, organic) at $26?

## What extra print areas cost

Printful's order estimate, November 30, 2026 (US address, one item). Printful's catalog lists $6.75 per area; the estimate charges less, and the estimate is what an order costs.

| | Printful adds | Suggested add-on for buyers |
| --- | --- | --- |
| One print, front or back | nothing | nothing |
| Second large print (front plus back) on a tee, long sleeve, hoodie, crewneck, or tote | $5.95 | +$8 |
| Chest mark on the front with a back print | $5.95 | +$8 |
| Sleeve on a short-sleeve tee | $2.49 | +$4 |
| Sleeve on a hoodie, crewneck, or long sleeve | $5.95 | +$8 |

Two fixes follow. Today a product's "back print adds" price is charged for any back print, though a back print alone costs nothing extra. And publishing says a chest mark "doesn't change the price," though it's a second area. Price should follow the number of print areas: the base price covers one, and each extra area adds its own amount, set per product in Admin, Products.

## Product list and prices

Printful cost (size M, and 2XL where it differs) plus Printful's US shipping for one item, November 30, 2026. Suggested prices assume the store's flat $5.95 shipping and about 3% card fees; "left to share" is what remains before the creator, brand, affiliate, and CultRemix shares. Pictures and links for every product are on the comparison page at https://mighteous.tailb6e2ea.ts.net:3021/products/all.html (tailnet only; `.tmp/screens/products/all.html`).

| Product | Printful | Shipping | Suggested price | Left to share |
| --- | --- | --- | --- | --- |
| **Bella+Canvas 3001 tee** (live) | $11.92 / $13.92 | $5.35 | $24 / $26 | $11.51 |
| Comfort Colors 1717 heavyweight tee | $15.60 / $17.60 | $5.35 | $32 / $34 | $15.60 |
| Bella+Canvas 3501 long sleeve | $18.66 / $20.66 | $5.35 | $32 / $34 | $12.54 |
| **Cotton Heritage M2580 hoodie** | $27.84 / $29.84 | $9.19 | $54 / $58 | $20.88 |
| Lane Seven LS14001 hoodie | $23.72 / $25.72 | $9.19 | $49 / $53 | $20.15 |
| Gildan 18500 hoodie | $22.63 / $24.63 | $9.19 | $46 / $50 | $18.32 |
| Cotton Heritage M2480 crewneck | $24.53 / $26.53 | $9.19 | $46 / $50 | $16.42 |
| Gildan 18000 crewneck | $19.17 / $21.17 | $9.19 | $40 / $44 | $15.96 |
| **Westford Mill W101 tote** | $10.18 | $5.09 | $22 | $11.57 |
| Econscious EC8000 tote | $15.87 | $5.09 | $26 | $9.76 |
| **Enhanced matte poster, 18 × 24** | $13.15 | $5.39 | $35 | $20.92 |
| Fine art giclée poster, 18 × 24 | $19.52 | about $6 | $45 | about $24 |
| Framed poster, 18 × 24 | $46.30 | $14.89 | $89 | $30.71 |
| Canvas, 18 × 24 | $33.66 | $10.79 | $79 | $37.74 |
| Kiss-cut sticker, 4 × 4 | $2.54 | $4.89 | $5 | $2.90 |
| White mug, 11 oz | $6.07 | $7.09 | $18 | $9.80 |
| Greeting card, 5 × 7 | $2.95 | $4.89 | $8 | $5.41 |

Recommended start: the 3001 tee, the M2580 hoodie, the W101 tote, the Yupoong 6245CM dad hat, and the enhanced matte poster, with stickers as a cheap add-on. The fine-art poster is only orderable through Printful's newer API, so it needs extra order code. Other Printful products worth knowing about: phone cases, mugs, greeting cards, blankets, puzzles, and canvas shoes.

### Hats (added December 2, 2026)

Printful's order estimate, one hat shipped in the US ($5.09 shipping). Several hats take a full-color DTF transfer on the front, so detailed art prints as-is; the rest are embroidery only, which needs a simplified version of the design in up to six thread colors. Hat print areas are small and wide (about 5 × 2 in), so tall designs print small.

| Hat | Full-color print | Embroidery | Colors | Suggested price | Left to share |
| --- | --- | --- | --- | --- | --- |
| **Yupoong 6245CM dad hat** | $14.02 | $14.94 | 11 | $30 | $15.50 |
| **Comfort Colors CCST0 sunwashed trucker** | $14.75 | $15.99 | 10 | $32 | $16.71 |
| Otto Cap 39-165 foam trucker | $12.73 | $12.80 | 13 | $28 | $14.85 |
| Big Accessories BX003 bucket hat | $15.86 | $16.62 | 3 | $32 | $15.60 |
| Yupoong 6606 retro trucker | none | $13.56 | 20 | $30 | |
| Yupoong 6089M snapback | none | $17.23 | 21 | $34 | |
| Richardson 112 trucker | none | $18.25 | 7 | $36 | |
| Yupoong 1501KC cuffed beanie | none | $13.05 | 12 | $28 | |

Hats need code beyond the shirt path: a "hat" kind with its own preview, the DTF hat placement (`front_dtf_hat`) in print files and orders, a wide crop or a wide version of the design, and a model photo of a hat. Embroidery adds thread colors to each order.

### Built December 2, 2026 (dev)

- A chest mark with a back print is priced as the second print area it is: products have "Chest mark adds" (default $8) in Admin, Products, and publishing shows it.
- A back print alone costs Printful nothing extra, so the earnings cost estimate (`convex/lib/saleCostBasis.ts`) and the price check no longer charge it as a second area. "Back print adds" stays a price the admin sets; it can be $0.
- Admin, Products links each product to its Printful page and shows every print option (front, back, back + chest mark) with its price, Printful's cost, and what's left to share, at S–XL and 2XL.
- Not yet: products other than shirts, hoodies, and sweatshirts (totes, hats, posters need their own kinds), sleeve prints, and per-option prices beyond these three.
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
