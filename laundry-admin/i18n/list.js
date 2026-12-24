// node i18n/list.js            texts of the panel without an Arabic translation (exit 1 when there are any)
// node i18n/list.js --all      every text, with the file it is in
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from './transform.js';
import { readArabic } from './vite-plugin.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const dict = readArabic();
const skip = fs.existsSync(path.join(root, 'i18n', 'english-only.json')) ? new Set(JSON.parse(fs.readFileSync(path.join(root, 'i18n', 'english-only.json'), 'utf8'))) : new Set();
const files = fs.readdirSync(path.join(root, 'src'), { recursive: true }).map((f) => f.replaceAll('\\', '/')).filter((f) => /\.jsx?$/.test(f) && !/superadmin|SuperAdmin|IntegrationsPage|OtpSmsPage|StaticOtp|InvoicePrint|clothIcons|(i18n|pwa)\.js/.test(f));
const seen = new Map();
for (const f of files) {
  for (const t of transform(fs.readFileSync(path.join(root, 'src', f), 'utf8'), () => false).found) if (!seen.has(t)) seen.set(t, f);
}
const all = process.argv.includes('--all');
const rows = [...seen].filter(([t]) => all || (!(t in dict) && !skip.has(t) && /\p{L}/u.test(t.replace(/\{\d+\}/g, ''))));
let file = '';
for (const [t, f] of rows) { if (f !== file) { console.log(`\n# ${f}`); file = f; } console.log(JSON.stringify(t)); }
console.error(`${rows.length} texts`);
if (!all && rows.length) process.exitCode = 1;
