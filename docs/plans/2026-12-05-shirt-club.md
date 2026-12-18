# Shirt Club and "buy it, make it yours"

Status: back on for launch (Jon, December 9, 2026), using the simpler store-credit design below. Nothing here is built. Numbers come from Printful's order estimate on December 5, 2026 (Bella+Canvas 3001, size M, US) and economics v6.

## The one idea underneath both

A **shirt pass**: a prepaid right to one standard tee, tied to a member's account. A pass takes the standard price ($24) off one shirt at checkout; the member pays shipping and anything above standard (a back print, a hoodie's difference, a creator's markup). Passes come from two places:

- **Shirt Club** plans: one, two, or three passes a month, with generation credits.
- **Buy it, make it yours**: buying a design's shirt before customizing it gives a pass held for that design's family, plus credits to remix it.

Building the pass once serves both.

## Simpler design: passes as Shopify store credit (December 9)

Instead of custom passes and per-pass discounts, each billing adds the plan's shirts to the member's Shopify store credit at the standard price ($24 a shirt), with an expiry date (one month's carryover), plus generation credits in CultRemix. The member shops normally and pays with store credit at checkout.

- **Tax:** store credit is a form of payment, so the shirt is taxed when it's ordered, like any sale, and the plan billing isn't taxed as goods. Shopify Tax does it automatically. (Accountant to confirm the plan billing's treatment, including the credits part.)
- **Shipping:** paid at each order; one to three shirts in one order ship together.
- **Creators** are paid exactly as on any $24 sale: the order's price is $24 whatever paid for it. No new economics version. CultRemix absorbs the gap between $24 and the plan price.
- **Upgrades** (back print, hoodie, a pricier product): the member pays the difference with a card.
- **Unused credit** expires after the carryover month; the Shopify credit's own expiry date does it.
- **What's built:** plan products with Shopify Subscriptions selling plans; a webhook on each successful billing that adds store credit (Admin API) and CultRemix credits, and stops on cancel or failed payment; a Club page and the member's balance on their account page. Affiliates earn nothing on store-credit orders.

## Shirt Club

### Tiers (proposed)

| Plan | Price | Passes | Credits |
| --- | --- | --- | --- |
| Creator | $5/mo | none | 40 |
| One Shirt | $22/mo | 1 | 40 |
| Two Shirts | $42/mo | 2 | 60 |
| Three Shirts | $60/mo | 3 | 80 |

Credits top up separately. A pass carries over one month, then expires, with reminders. Optional "surprise me": if a pass is about to expire, we send the month's featured drop in the member's saved size and color.

### What CultRemix keeps each month

Costs per shirt: Printful $11.92, creators paid as on a $24 sale ($1.49: 15% of the $9.91 left after Printful, the card fee, and the $1 allowance), and the $1 running allowance counted as CultRemix's. Card fee 2.9% + 30¢ on the plan charge. Credits cost about 6.5¢ each when used (a 2-credit batch is about 13¢). Members pay shipping on each order, so it's left out.

| Plan | Price | Printful | Creators | Card fee | Credits, all used | CultRemix keeps (all credits used) | (half used) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| One Shirt | $22 | $11.92 | $1.49 | $0.94 | $2.60 | **$5.05** | $6.35 |
| Two Shirts | $42 | $23.84 | $2.98 | $1.52 | $3.90 | **$9.76** | $11.71 |
| Three Shirts | $60 | $35.76 | $4.47 | $2.04 | $5.20 | **$12.53** | $15.13 |

For comparison, one ordinary $24 sale leaves CultRemix about $9.42 (85% of $9.91 plus the $1 allowance), or $8.92 when an affiliate brought the buyer (corrected December 9: the allowance comes out before shares). So a club shirt earns CultRemix about half of a normal sale. What it buys: predictable monthly revenue, a reason to come back every month, members who become creators, and expired passes (pure margin). Extra shirts beyond the plan sell at full price.

A 2XL adds $2 of Printful cost per shirt; a member who picks a hoodie pays the difference, so it doesn't change the table.

### Shipping

The store charges a flat $5.95 per order. Printful charges $5.35 for one tee and $2.20 per extra tee ($7.55, $9.75, $11.95). A three-shirt order at the flat rate loses $3.80 on shipping. Change the store's rate to follow Printful's: $5.95 for the first shirt and $2.50 each after. Members still save by ordering together, and shipping stops losing money.

### How creators get paid on a club shirt (economics v7)

A pass-covered shirt pays its creators as if it sold at the standard price: 15% of what's left after costs at $24. CultRemix absorbs the gap. Affiliates earn nothing on pass shirts (the member is already ours); a brand's share is figured the same way as creators'. Anything the member pays above the pass (back print, markup) is shared like a normal sale.

### Creator prices above standard

Today creators can't set prices; every design sells at its product's price. Under v6, every dollar above costs is shared 15% to creators and 85% to CultRemix, so a markup would mostly go to CultRemix. For markups, a separate rule (economics v7):

- A creator may add up to $10 above the product's price.
- The markup, after its card fee, splits 70% to the design's creators (split by the usual lineage table) and 30% to CultRemix.
- Members pay the markup on top of their pass; standard-priced designs stay the easy choice.
- Lower prices, and markups above $10, are partner deals set in Admin like brand deals.

Recommend launching with one price for everything and adding markups once sales show demand.

## Buy it, make it yours

**Settled, December 10–17 (supersedes the 14-day and 60-day fallbacks below).** Jon: a held order has no time limit; the buyer gets reminders, and nothing ships automatically in their place. The cart line carries a hold flag (the buy box's "Remix it first" choice, Designer's proposal in `design/CultRemix.bl`, commit 6501016). The order's credits are granted when it's paid, before any remix (built December 17, `convex/purchaseCredits.ts`). Open risks of an unlimited hold to handle in the build: stale addresses (the buyer confirms or changes it before printing) and Printful's price rising past what was charged (the owner sees it before confirming).

On any design page, beside Buy: **Make it yours**. The buyer picks product, size, and color, and pays the normal price plus shipping. They get a pass held for that design's family and 10 credits, then land in the studio with the design loaded as a remix.

- When they publish or keep the remix, the shirt prints with their version. It's a remix, so the original's creator earns their share by the usual lineage rules.
- If they don't finish, the order keeps waiting, with reminders; nothing ships in its place (superseded: the 14-day fallback).
- They can pick any remix they've made from that family; one shirt per purchase.
- Words-only remixes print the same day; anything needing review follows the usual remix checks.

Fulfillment already holds orders that need attention, so the new part is a "waiting for the buyer's version" hold and its reminders.

### Update, December 9: every shirt comes with credits

Jon's refinement: every shirt purchase includes credits (about 10, roughly 65 cents of image cost if all are used), so every buyer is invited in, whether they keep the design as it is or make it their own.

- **Buy as is** stays the common path: a normal checkout with tax and shipping, it ships right away, and the credits land in the buyer's account.
- **Make it yours** is the same checkout with "hold it so I can customize it first" ticked. Tax and shipping are paid then, to the address given then; the order waits until the buyer publishes or keeps their version. The buyer can change the address before it ships.
- **How long it waits:** no limit, with reminders (Jon, December 10; this replaced the 60-day proposal). Stale addresses and Printful price rises are handled when the buyer's version is ready.
- **Upgrades while customizing** (back print, hoodie): the buyer pays the difference plus its tax.

This differs from a club pass (parked): a club plan is taxed when it bills, and shipping is paid later per order, so one to three passes can go in one shipment. A Make it yours purchase is one shirt, already taxed and shipped-for, to one address.

## Sales tax

Not legal advice; confirm with the accountant, who is already on the list for payouts.

- **Plan charges.** A monthly plan that includes shirts is, in most states, a prepaid sale of goods, taxed when billed, at the delivery address's rate. The credits part may be taxable as a digital product in some states. Simplest compliant setup: bill the plan through Shopify with Shopify Tax on, which taxes each billing by the customer's address.
- **Pass orders.** The shirt was already taxed when the plan billed, so the order taxes only what the member pays then: shipping (taxable in many states when the goods are) and anything above the pass.
- **Where you must collect.** Your home state now; other states only after passing their economic-nexus thresholds (commonly $100,000 in sales). Shopify Tax tracks this.
- **Printful** charges sales tax on its wholesale cost unless the store gives it a resale certificate; set that up.
- **Make it yours** is a normal sale, taxed at checkout.

## Other things to work out

- **Billing.** Shopify Subscriptions (or Recharge, Appstle) sells the plan as a monthly product inside the existing checkout. A webhook grants passes and credits on each successful billing and stops on failure or cancel. Stripe is the alternative, but it adds a second checkout and tax setup.
- **Checkout.** At cart, each pass becomes a member-only discount of $24 on one eligible line (Shopify discount via the Storefront cart, issued per member per order, single use). The cart shows "Covered by your club shirt" and what's left to pay.
- **Cancel and pause.** Cancel any time; passes already granted stay usable until they expire. Pause skips a month's billing and passes.
- **Failed payments.** Shopify retries; no passes until paid.
- **Returns and exchanges.** Printful replaces misprints and damage. Wrong size: a pass shirt is exchanged once at the member's cost of shipping; the pass isn't returned.
- **Gifts.** Gift plans (3 months of One Shirt) as a prepaid product; the recipient claims with an email code.
- **Abuse.** Passes belong to a signed-in account, one discount per pass, never transferable codes.
- **Terms.** Add plan, pass, expiry, cancel, and Make it yours rules to the Terms.
- **Admin.** A Club page: members by plan, passes granted, used, expired, and each month's margin.
- **Economics v7** recorded in `docs/decisions.md` and registered on Monad after v5 and v6.

## How much this adds

| Part | Size |
| --- | --- |
| Shirt passes and the cart discount | Medium: new table, Shopify discount per pass, cart and checkout UI |
| Make it yours | Medium: buy box hold flag, held fulfillment with reminders, studio handoff |
| Shirt Club billing | Medium to large: Shopify Subscriptions app, webhooks, plan page, account page, cancel/pause |
| Economics v7 (pass shares, markup split, no affiliate on passes) | Small to medium, plus tests and the Monad registration |
| Shipping that follows Printful | Small: Shopify shipping rate settings |
| Tax | Settings: Shopify Tax on, resale certificate with Printful |

Order: turn on checkout and get first sales; then passes plus Make it yours (no billing needed, and it tests the pass); then the One Shirt plan; then more tiers, gifts, and markups.

