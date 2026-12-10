# ops

Small pieces of CultRemix's infrastructure that live outside the app.

- **www-redirect/**: the Cloudflare Worker that sends www.cultremix.com to cultremix.com. Deploy with
  `bunx wrangler deploy` from this folder.
- **r2-cors.json**: the CORS rules on the R2 public buckets (`docs/setup/accounts.md`).
- **paste-secret.ts**: a one-time local page for pasting a key into `~/.config/cultremix/<name>.env`
  (mode 600) without it passing through chat: `bun ops/paste-secret.ts shop.env PRINTFUL_API_TOKEN`.

