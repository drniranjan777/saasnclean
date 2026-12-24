import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transform } from './transform.js';

const FILE = fileURLToPath(new URL('./ar.tsv', import.meta.url));

/** ar.tsv: one text a line, English, a tab, Arabic. Lines starting with # are comments. */
export const readArabic = () => Object.fromEntries(fs.readFileSync(FILE, 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('# ')).map((l) => l.split('\t')).filter((p) => p.length === 2));

/** Texts of the pages through i18n/transform.js; the dictionary as virtual:arabic */
export default function i18n() {
  let words = readArabic();
  return {
    name: 'panel-i18n',
    enforce: 'pre',
    buildStart() { words = readArabic(); this.addWatchFile?.(FILE); },
    resolveId(id) { return id === 'virtual:arabic' ? '\0virtual:arabic' : null; },
    load(id) { return id === '\0virtual:arabic' ? `export default JSON.parse(${JSON.stringify(JSON.stringify(words))});` : null; },
    transform(code, id) {
      const file = id.split('?')[0].replaceAll('\\', '/');
      if (!/\/src\/.*\.jsx?$/.test(file) || file.includes('/node_modules/') || /\/src\/(i18n|pwa)\.js$/.test(file)) return null;
      // The printed bill stays English, and icon names are searched in English (both only need the currency)
      const english = /\/(InvoicePrint\.jsx|clothIcons\.js)$/.test(file);
      const out = transform(code, (text) => !english && Object.hasOwn(words, text));
      return out.code ? { code: out.code, map: null } : null;
    },
  };
}
