import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, chmodSync, existsSync, mkdirSync } from 'node:fs';
const args = process.argv.slice(2);
const file = args[0]; const vars = args.slice(1);
if (!file || !/^[a-z0-9-]+\.env$/.test(file) || vars.length === 0 || vars.some((v) => !/^[A-Z][A-Z0-9_]*$/.test(v))) { console.error('usage: paste-secret.ts <name>.env VAR [VAR...]'); process.exit(2); }
const dir = process.env.HOME + '/.config/cultremix';
mkdirSync(dir, { recursive: true, mode: 0o700 });
const path = dir + '/' + file;
const token = randomBytes(12).toString('hex');
const pending = new Set(vars);
function save(name: string, value: string): boolean {
  const v = value.replace(/[\r\n]/g, '').trim();
  if (!v) return false;
  const lines = existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter((l) => l && !l.startsWith(name + '=')) : [];
  lines.push(name + '=' + v);
  const tmp = path + '.tmp';
  writeFileSync(tmp, lines.join('\n') + '\n', { mode: 0o600 });
  renameSync(tmp, path); chmodSync(path, 0o600);
  return true;
}
function page(msg: string): string {
  let fields = '';
  for (const n of pending) fields += '<label>' + n + '<br><input name="' + n + '" type=password autocomplete=off autocapitalize=off spellcheck=false style="width:100%;font-size:17px;padding:10px;margin:6px 0 16px;box-sizing:border-box"></label>';
  return '<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>CultRemix key</title><body style="font:17px -apple-system,sans-serif;max-width:560px;margin:40px auto;padding:0 16px">' + msg + '<h1 style="font-size:22px">Save to ' + file + '</h1><form method=post>' + fields + '<button style="font-size:17px;padding:10px 18px">Save</button></form>';
}
const html = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' };
Bun.serve({
  hostname: '127.0.0.1', port: 8799,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname !== '/' + token) return new Response('not found', { status: 404 });
    if (req.method === 'POST') {
      const form = await req.formData();
      const saved: string[] = [];
      for (const n of [...pending]) { const v = form.get(n); if (typeof v === 'string' && save(n, v)) { pending.delete(n); saved.push(n); } }
      console.log('saved: ' + (saved.join(', ') || 'none'));
      if (pending.size === 0) { setTimeout(() => process.exit(0), 500); return new Response('<body style="font:17px -apple-system,sans-serif;margin:40px">Saved ' + saved.join(', ') + '. You can close this page.</body>', { headers: html }); }
      return new Response(page('<p>Saved ' + (saved.join(', ') || 'nothing') + '. Still needed below.</p>'), { headers: html });
    }
    return new Response(page(''), { headers: html });
  },
});
console.log('path /' + token);
setTimeout(() => { console.log('timed out'); process.exit(1); }, 30 * 60 * 1000);
