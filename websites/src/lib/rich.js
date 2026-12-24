/** The small text format of the Super Admin: paragraphs, "- " lists, "### " headings, **bold** and [links](/path) */
export const inline = (text) => {
  const out = []; const re = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g; let at = 0; let m;
  while ((m = re.exec(text))) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push(m[1] ? { bold: m[1] } : { link: m[2], href: m[3] });
    at = re.lastIndex;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
};

/** {{email}} and the like come from Contact and company. A paragraph with one that isn't filled in yet is left out. */
export const parse = (text, values = {}) => String(text || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).flatMap((p) => {
  let missing = false;
  const full = p.replace(/\{\{(\w+)\}\}/g, (_, k) => { if (!values[k]) missing = true; return values[k] || ''; });
  if (missing) return [];
  const lines = full.split('\n');
  if (lines.every((l) => /^- /.test(l))) return [{ list: lines.map((l) => l.slice(2)) }];
  if (/^### /.test(full)) return [{ heading: full.slice(4) }];
  return [{ lines }];
});
export const plain = (text) => String(text || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1');

/** Only addresses that are safe to open; the Super Admin checks them too */
export const safeHref = (href) => (/^(https?:\/\/|mailto:|tel:|\/(?![/\\])|#)/i.test(href || '') ? href : '');
