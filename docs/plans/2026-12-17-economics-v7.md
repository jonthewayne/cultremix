# Economics v7: creators get half

December 17, 2026. Builds the decision of December 9 ([decisions.md](../decisions.md), "Creators get half; brands are funded half by creators, half by CultRemix"). v7 ships as one rules version, registered on Monad after v5 and v6, and becomes the current rules in one deploy with everything below.

## The rules (done, commit after this plan)

`ECONOMIC_CONFIG_V7` in `convex/lib/economics.ts`, published at `/economics/v7.json` but not current: `currentEconomicConfig` still returns v6 unless `ECONOMICS_VERSION=7`.

- Creator pool 50% of what's left after costs (`creatorPoolBps: 5000`); affiliate 5% from CultRemix's side; costs first and the $1 allowance as in v6.
- A brand's share is one rate CultRemix sets per brand (`brandDefaultBps: 2500`), whole percents up to `brandMaxBps: 7000` (creators at the floor plus an affiliate then use every basis point). Half of it comes out of the creators' pool (`brandFromCreatorsBps: 5000`), the rest out of CultRemix's share, and the creators' pool never drops below `creatorPoolFloorBps: 2500`. A rate that isn't a whole percent counts as no brand share, so a bad value never stops an order.
- v4's brand fields (`brandCreatorPoolMinBps`, `brandFamilyMaxBps`, `brandCreatorDefaultBps`) are gone: the brand no longer splits a family total with its creators.
- Artist credits: still a fifth of the crediting creator's part, but taken after the pool is sized, in whole basis points of what's left (`artistSharesOfRemainder`). v5's hundredths of the pool don't land on whole basis points at a 37.5% pool.
- Rounding as before: each line's pool rounds down once, and leftover cents go to the work's creator. The decision's $24 examples round each share on its own, so the code differs by a cent: with a brand, creators 372 and brand 247 cents (decision $3.72 and $2.48); without one, creators $4.95 and CultRemix $5.96 (decision $4.96 and $5.95).
- Registration guard: `FINAL_ECONOMICS_VERSION` (6) in `convex/lib/economicsConfigs.ts`. Admin's "register economic config" refuses any newer current version, so a deployment pinned to v7 can't put unsettled bytes on Monad. Raise it in step 5.

Tests: `tests/unit/economicsV7.test.ts` (which also pins v1–v6's published SHA-256s), `tests/unit/economicsRoute.test.ts`, and the registration guard in `tests/convex-local/chainAdmin.test.ts`.

## Still to build, in order

1. **Brand deals are one number.** Admin, Brands sets the brand's share (default 25%, whole percents, at most 70%) and shows the creators' and CultRemix's resulting shares. `/brand` shows the brand its share and its creators' share, read-only; the brand's slider for the creators' share goes. Under v7 `brands.bps` is the brand's share of what's left and `creatorBps`/`totalBps` are ignored (kept on the table for lines sold under v4–v6). Production has no brand deals; dev has one test deal.
2. **Sales.** `orders.insertItem` already passes the brand's `bps` to `saleRecipients`, which handles v7; check the earnings, refund and cost paths with v7 pinned in the Convex tests (a brand sale, an affiliate, an artist credit, a refund).
3. **Work page.** The Economics panel shows shares of what's left under v7: creators' pool, each person's part, the brand's family note with the creators' share (the brand's own rate stays private, per the October 15 confidentiality). Before anyone remixes a design in a brand's family, the remix flow says the brand shares in each sale and what creators get.
4. **Admin tables and docs.** `src/lib/shirtMath.ts` and Admin, Brands margin tables follow v7; [how the money works](../reference/how-money-works.md) moves its v7 examples from "agreed" to live; decisions.md gets an "As built" note; the Terms' earnings policy states 50%, the brand funding and the 25% floor.
5. **Switch and register.** Make v7 current, raise `FINAL_ECONOMICS_VERSION` to 7, deploy in the documented order, then register v7 on Monad after v5 and v6.

Until step 5, don't pin `ECONOMICS_VERSION=7` on a shared deployment: brand deal limits, the brand's own slider and the Economics panel still read v4–v6 fields and would show or save the wrong numbers.

## Open with Jon

- **Running allowance $1 or $1.50.** It's part of v7's published bytes, so it has to be settled before v7 is registered on Monad. v7 uses $1 today.
- **Shirt Club's $22 plan** comes to about $1.58 under v7; flag before building the club.
