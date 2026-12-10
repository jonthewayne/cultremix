# Project Instructions

CultRemix, built from starter `4b5d609`. Today's plan: `docs/plans/2026-09-29-sprint-4pm.md`.

## Production (judging freeze lifted 2026-11-11)

Jon lifted the judging freeze in writing on November 11, 2026. Production can be deployed again from this folder, in the order in `docs/deployment-cloudflare.md`, after the usual checks pass on dev. Production ran `4e90c3b` (tag `hackathon-submission`) through judging, `982012c` on November 16 (prompt protection and artist credits), `69ea9a4` later that day (costs-first sharing as economics v6, artist claims and Monad credit records), `1d237cb` on November 22 (creator USDC withdrawals), `6d72c3d` on December 2 (featuring from the feed, batch backgrounds, shirt-color suggestions, prices per print option), and `2d7a44a` on December 3 (attached images open big in the studio); each after a cross-model review. Every deployment runs economics v6. Costs-first sharing and private brand deals shipped together as v6 (`docs/decisions.md`); register rules versions on Monad in order, never v4 by itself. The priorities after the hackathon are in `docs/roadmap.md`.

## Git

There is one copy of the code: this folder (`~/Projects/CultRemix`), with no clones or worktrees (Jon, October 12). The CultRemix Builder thread builds, commits to `dev`, pushes, and deploys production, all from this folder, in the order in `docs/deployment-cloudflare.md`. Production's settings (`wrangler.jsonc`'s `env.production` block and `.env.production`, non-secret values) are committed here like everything else. Pull with `--rebase` before pushing. Secrets live only in `~/.config/cultremix/*.env` and deployment env; never commit or print them.

## Plans And Docs

- Read [docs/decisions.md](docs/decisions.md) before changing economics, brand agreements, remixing, or lineage. It records the agreed direction and implementation gaps, including costs before sharing, private brand deals, the five-point creator minimum, and phrase attribution. It supersedes conflicting assumptions in older plans; an agreed decision is not evidence that code already implements it. Record future product and architecture decisions there.
- [docs/reference/how-money-works.md](docs/reference/how-money-works.md) explains, with worked examples, who gets paid what on a sale (costs first, the creator/CultRemix split, remixes, brands, affiliates, artists, the Shirt Club). Keep it in step with decisions.md and the economics code.
- Local-only files (production backups, clips, demo seeds, archived hackathon scratch projects) live in the git-ignored `_local/` folder (see `_local/README.md`); small infrastructure pieces outside the app live in `ops/`. Nothing CultRemix-related belongs in the home folder or in other `~/Projects` folders.
- Save implementation plans in `docs/plans/`.
- Record starter-template changes and lessons in `docs/starter-improvements.md`.
- Keep README and relevant docs updated when setup, env vars, deployment, auth, or testing behavior changes.
- Treat `docs/usage-flow.md`, `docs/setup.md`, `docs/environment-variables.md`, `docs/testing.md`, and `docs/deployment-cloudflare.md` as user-facing setup contracts.

## Convex

For Convex schema, queries, mutations, actions, auth, and tests, follow `docs/convex_rules.mdc`.

Important local pattern:

- The shared `ConvexQueryClient` (`src/router.tsx`) waits for the member's token only on pages the server rendered for a signed-in member (the `cr-session` meta, `src/lib/sessionMeta.ts`); public pages load signed out (KTD-1a).
- Pre-auth screens must use `src/lib/convex-preauth.ts`, not authenticated Convex hooks.
- Keep roles DB-authoritative in Convex tables. Do not put authorization roles in JWT claims.

## Setup And Testing

Agents running `bun run setup` must not let Convex silently choose a team from local CLI state. When the wizard reaches the Convex team choice, ask the human which existing team slug to use. Only use `interactive` when the human explicitly asks to take over Convex CLI prompts. If the human needs a new Convex team, pause and have them create it in the Convex dashboard first.

When starting a new app from this starter, prefer `bun run new-project ../name` instead of ad hoc copy commands. After setup, check `.starter/setup-state.json` for non-secret setup context before changing env or deployment values. Do not rotate `AUTH_SECRET` or `TEST_HELPER_SECRET` unless the user explicitly asks; setup preserves them by default, and `--rotate-secrets` is intentional.

Default verification:

```bash
bun run typecheck
bun run test
bun run build
```

For user-facing changes, also run:

```bash
bun run test:e2e
```

The default local test suite should not require real Resend, Telnyx, Cloudflare, or production credentials.

## UI

The UI uses the shadcn/ui CSS variable contract in `src/styles/app.css`. Keep components on semantic tokens such as `bg-background`, `bg-card`, `bg-sidebar`, `text-foreground`, `border-border`, and related tokens so generated shadcn themes can be dropped into the `:root` and `.dark` blocks.
