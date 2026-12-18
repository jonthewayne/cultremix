# How the money works

A plain reference for who gets paid what when a CultRemix shirt sells, with worked examples. The rules of record are [decisions.md](../decisions.md) and the code (`convex/lib/economics.ts`, `convex/lib/saleCosts.ts`); this page explains them. Updated December 17, 2026.

**Which rules are live.** Every deployment runs **economics v6** today: costs first, then a 15% creator pool. **v7** is agreed (December 9) and its rules are built on dev (December 17) but not live yet: creators get half, and brands are funded half by creators and half by CultRemix. The examples below use v7, with today's v6 figures beside them where it helps.

**Rounding.** The amounts below are what the code pays, to the cent. Each sale works out everyone's shares together, rounds that total down to the cent once, and gives any leftover cent to the design's own creator. So a figure can be a cent off a percentage worked out on its own.

## The rule in one line

Costs come out first; what's left is split, **half to creators and half to CultRemix**.

## Step 1: costs come out first

Before anyone shares a sale, these are recovered from it:

| Cost | What it is | On a $24 tee |
| --- | --- | --- |
| Making it | Printful's price for the exact shirt and print areas | $11.92 (Bella+Canvas 3001, S–XL) |
| Card fee | 2.9% + 30¢ of everything the buyer paid, shipping and tax included | $1.17 (on $29.95) |
| Shipping shortfall | What Printful charges for shipping beyond what the buyer paid | $0 (buyer pays $5.95; Printful charges $5.35) |
| Running allowance | $1 per shirt toward running CultRemix (hosting, support, free credits) | $1.00 |
| **Left to share** | | **$9.91** |

Shipping and tax the buyer pays are never shared. A sale that doesn't cover its costs (a heavy discount, say) shares nothing and waits for the owner.

## Step 2: split what's left

**A normal sale, $24 tee, $9.91 to share:**

| Who | v7 (agreed) | v6 (live today) |
| --- | --- | --- |
| Creators | **$4.95** (50%) | $1.48 (15%) |
| CultRemix (incl. the $1 allowance) | **$5.96** | $9.43 |

## Remixes: how creators split their half

The creators' half is shared among the people behind a design by its lineage. On a $24 tee (creators' half $4.95):

| The design | Who gets the creators' $4.95 |
| --- | --- |
| An original by Ana | Ana $4.95 |
| A **variation** by Ben of Ana's design (same family) | Ana $2.47 (family root), Ben $2.48 |
| A **fork** by Cal of a design by Uma (a new family) | Uma $1.48 (upstream, 30%), Cal $3.47 (70%) |
| A variation by Dee in Cal's fork family | Uma $0.99 (20%), Cal $1.48 (30%), Dee $2.48 (50%) |

Upstream credit travels one fork back: a fork of a fork pays its parent's creator, never the grandparent's. A words-only change is a variation; a remix that clearly changes the design is a fork (the studio checks).

## Brands

A brand is treated like a creator, and both sides chip in: a brand's share comes **half from the creators' half and half from CultRemix's**, because the brand's promotion sells more for both.

- CultRemix sets each brand's share (default **25%** of what's left). It stays private.
- Creators never drop below **25%**; a deal above 25% for the brand takes the rest from CultRemix.
- A design in a brand's family says so before anyone remixes it, along with the creators' share.
- When the brand made the original, it also gets that design's creator share.

**$24 tee in a brand's family, $9.91 to share:**

| Who | Share | Amount |
| --- | --- | --- |
| Creators | 37.5% | $3.72 |
| Brand | 25% | $2.47 |
| CultRemix (incl. the $1) | 37.5% | $4.72 |

## Affiliates

A member whose link brought the buyer earns **5% of what's left**, from CultRemix's side; creators and brands are untouched. Nobody earns it on their own purchase.

| $24 tee | Normal sale | In a brand's family |
| --- | --- | --- |
| Affiliate | $0.49 | $0.49 |
| CultRemix | $5.46 | $4.23 |

Creators get $4.96 on the normal sale with an affiliate (the leftover cent) and $3.72 in a brand's family; the brand still gets $2.47.

## Credited outside artists

A creator (or staff) can credit an outside artist whose work or style a design draws on. The artist's share is **one fifth of that creator's part**, split among up to three artists, held until the artist claims it. It never touches the family root, upstream creators, brands, or CultRemix. Example, an original crediting one artist: creator $3.96, artist $0.99.

## Prices above the standard

One rule covers every price: the same split applies to whatever is left. Creators can't set prices yet; when they can (planned, capped at about +$10), a higher price simply makes the amount to share bigger.

**The same tee at $30:** costs $11.92 + $1.34 card fee + $1 = $14.26, leaving $15.74. Creators $7.87, CultRemix $8.87. The extra $6 gave creators $2.92.

## Every shirt comes with credits

Each item bought comes with **10 generation credits** (roughly 65¢ of image cost if all are used), to remix it or make original designs that earn. Members get them when the order is paid; buyers without an account get them when they sign up with the email they checked out with, and a signed-in member's checkout starts with their email filled in. (Built on dev December 17; see [decisions.md](../decisions.md).)

## The Shirt Club (planned)

Monthly plans: **$5** credits only; **$22** one shirt + 40 credits; **$42** two shirts + 60; **$60** three shirts + 80.

- Each billing adds **$24 per shirt of Shopify store credit** (carries over one month), plus the credits.
- Members shop normally and pay with store credit; they pay **shipping per order**, so one to three shirts ship together cheaper ($5.95 first shirt, $2.50 each extra).
- A club shirt is an ordinary $24 sale, so **creators are paid exactly as above** ($4.95). CultRemix covers the gap between the plan price and $24.
- Tax is charged when the shirt is ordered (store credit is a payment method); the accountant confirms how the plan billing itself is treated.

**What CultRemix keeps per club shirt under v7** ($22 plan): $22 − Printful $11.92 − plan card fee $0.94 − creators $4.95 − credits up to $2.60 = **about $1.59** if every credit is used, $2.89 if half are. That's thin: before launch, raise the one-shirt plan to $24 or include about 25 credits.

## Where to see it

- **A design's page:** its Economics panel shows who shares each sale.
- **Admin, Products:** each print option's price, Printful's cost, and what's left to share.
- **Admin, Brands:** each brand's deal (private).
- **Monad:** each rules version's hash is registered in order (v5, v6, then v7), so anyone can check which rules a sale used. Individual brand deals are never published.

## Still open

- Raising the running allowance from $1 to $1.50 to cover the free credits with every shirt.
- Club plan prices under v7 (see above).
- Unclaimed artist money: how long it's held and where it goes (lawyer and accountant).

