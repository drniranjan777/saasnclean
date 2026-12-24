import { parseAst } from 'vite';

/**
 * Makes the panel's texts translatable at build time, so pages are written in plain English:
 *
 *   <p>Due in {days} days</p>          →  <p>{_tx('Due in {0} days', [days])}</p>
 *   toast.success('Saved')             →  toast.success(_t('Saved'))
 *   `Only ${n} left`                   →  _t('Only {0} left', [n])
 *   toLocaleString('en-IN')            →  toLocaleString(_loc)
 *
 * _t looks the text up in the Arabic dictionary (i18n/ar.tsv) and puts the store's currency sign for ₹
 * (src/i18n.js), and its tax for GST. A text is wrapped when it is in the dictionary or has a ₹ or GST; everything else is left exactly as it is.
 * A text used as data, not shown (saved or compared), is marked with a comment before it: i18n-ignore
 */
const LETTER = /\p{L}/u;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', rarr: '→', larr: '←', hellip: '…', mdash: '—', ndash: '–', times: '×', middot: '·', bull: '•' };
const decode = (s) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e] ?? m));

/** JSX whitespace: lines are trimmed and joined with one space; spaces inside a line stay */
const jsxText = (raw) => {
  const lines = raw.split(/\r\n|\n|\r/);
  if (lines.length === 1) return decode(raw.replace(/\t/g, ' '));
  return decode(lines.map((l, i) => {
    let x = l.replace(/\t/g, ' ');
    if (i !== 0) x = x.replace(/^ +/, '');
    if (i !== lines.length - 1) x = x.replace(/ +$/, '');
    return x;
  }).filter((x) => x !== '').join(' '));
};

const walk = (node, parents, visit) => {
  if (!node || typeof node.type !== 'string') return;
  if (visit(node, parents) === false) return;
  const next = [...parents, node];
  for (const key of Object.keys(node)) {
    const v = node[key];
    if (Array.isArray(v)) v.forEach((c) => c && typeof c === 'object' && walk(c, next, visit));
    else if (v && typeof v === 'object' && key !== 'loc') walk(v, next, visit);
  }
};

const COMPARE = new Set(['===', '!==', '==', '!=', 'in', 'instanceof']);
// Attributes and calls whose texts are never shown
const SILENT_ATTR = /^(className|key|id|type|to|href|src|name|value|htmlFor|role|autoComplete|inputMode|data-.*|aria-(current|controls|live|hidden|haspopup|labelledby|describedby)|d|viewBox|fill|stroke|dataKey|rel|target|pattern|accept|provider|cap|style)$/;
const SILENT_CALL = /(^|\.)(getItem|setItem|removeItem|includes|startsWith|endsWith|indexOf|split|join|replace|replaceAll|test|match|querySelector|querySelectorAll|addEventListener|removeEventListener|createElement|get|post|put|patch|delete|closest|getAttribute|setAttribute|has|RegExp|require|useState|padStart|padEnd|log|warn|error_)$/;

const isShown = (node, parents) => {
  const p = parents[parents.length - 1];
  if (!p) return false;
  if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration', 'ImportExpression', 'SwitchCase', 'ExpressionStatement', 'TaggedTemplateExpression'].includes(p.type)) return false;
  if (p.type === 'Property' && p.key === node && !p.computed) return false;
  if (p.type === 'MemberExpression') return false;
  if (p.type === 'BinaryExpression' && COMPARE.has(p.operator)) return false;
  for (let i = parents.length - 1; i >= 0; i -= 1) {
    const a = parents[i];
    if (a.type === 'JSXAttribute') return !SILENT_ATTR.test(a.name.name || a.name.name?.name || '');
    if (/Function|Class/.test(a.type)) break;
  }
  if (p.type === 'CallExpression' && p.callee !== node) {
    const c = p.callee;
    const name = c.type === 'MemberExpression' ? `.${c.property.name}` : c.name;
    if (SILENT_CALL.test(name || '') && !/^\.(get|post|put|patch|delete)$/.test(name) ) return false;
    if (/^\.(get|post|put|patch|delete)$/.test(name || '')) return false;
  }
  return true;
};

/** A small word that is part of a text: `${paid ? 'paid' : 'unpaid'} orders` or <p>{open ? 'open' : 'closed'}</p> */
const isPiece = (node, parents) => {
  let child = node;
  for (let i = parents.length - 1; i >= 0; i -= 1) {
    const p = parents[i];
    if (p.type === 'TemplateLiteral') return isShown(p, parents.slice(0, i));
    if (p.type === 'JSXExpressionContainer') return parents[i - 1]?.type !== 'JSXAttribute';
    if (!(p.type === 'ParenthesizedExpression' || (p.type === 'ConditionalExpression' && p.test !== child) || (p.type === 'LogicalExpression' && p.right === child))) return false;
    child = p;
  }
  return false;
};

/**
 * known: (text) => boolean, whether the text has a translation. all: also report texts that don't have one.
 * Returns { code, found } — found: every text that could be shown, for the dictionary check.
 */
export const transform = (source, known) => {
  const ast = parseAst(source, { lang: 'jsx' });
  const edits = [];
  const found = [];
  const uses = new Set();
  const ignoredAt = [...source.matchAll(/\/\*\s*i18n-ignore\s*\*\//g)].map((m) => m.index + m[0].length);
  const ignored = (node) => ignoredAt.some((at) => at <= node.start && /^\s*$/.test(source.slice(at, node.start)));
  const wanted = (text) => {
    const t = text.trim();
    if (!t || (!LETTER.test(t.replace(/\{\d+\}/g, '')) && !t.includes('₹'))) return false;
    // Addresses, classes and formats are not texts
    if (/^(\/|https?:|Bearer |#|\{0\}[\/|:_-])|^[\w-]*[-:\[][\w\[\]./:%()-]*( [\w\[\]./:%()!-]+)*$/.test(t) && !/^[A-Z][a-z]+(-[a-z]+)?( |$)/.test(t)) return false;
    found.push(t);
    return /₹|\bGST(IN)?\b/.test(t) || known(t);
  };

  const children = (node) => {
    const list = node.children;
    // A run: from the first text with letters to the last one, with what stands between them as {0}, {1}…
    const texty = (c) => c.type === 'JSXText' && (LETTER.test(decode(c.raw ?? c.value)) || (c.raw ?? c.value).includes('₹'));
    const first = list.findIndex(texty);
    if (first < 0) return;
    const last = list.findLastIndex(texty);
    // ₹{price}: the sign and its amount are one text
    const run = list.slice(first, last + 1);
    let n = 0;
    let template = '';
    for (const c of run) {
      if (c.type === 'JSXText') template += jsxText(source.slice(c.start, c.end));
      else if (c.type === 'JSXExpressionContainer' && c.expression.type === 'JSXEmptyExpression') continue;
      else { template += `{${n}}`; n += 1; }
    }
    if (!wanted(template)) return;
    uses.add('_tx');
    edits.push({ at: run[0].start, end: run[0].start, text: `{_tx(${JSON.stringify(template)}, [` });
    for (const c of run) {
      if (c.type === 'JSXText') edits.push({ at: c.start, end: c.end, text: '' });
      else if (c.type === 'JSXExpressionContainer') {
        if (c.expression.type === 'JSXEmptyExpression') edits.push({ at: c.start, end: c.end, text: '' });
        else { edits.push({ at: c.start, end: c.start + 1, text: '(' }); edits.push({ at: c.end - 1, end: c.end, text: '),' }); }
      } else edits.push({ at: c.end, end: c.end, text: ',' });
    }
    edits.push({ at: run[run.length - 1].end, end: run[run.length - 1].end, text: '])}', last: true });
  };

  walk(ast, [], (node, parents) => {
    if (node.type === 'JSXElement' || node.type === 'JSXFragment') { children(node); return true; }
    if (node.type === 'Literal' && typeof node.value === 'string') {
      const p = parents[parents.length - 1];
      if (node.value === 'Asia/Kolkata' && p?.type === 'Property') { uses.add('_tz'); edits.push({ at: node.start, end: node.end, text: '_tz' }); return true; }
      if (node.value === 'Asia/Kolkata' && p?.type === 'VariableDeclarator') { uses.add('_tz'); edits.push({ at: node.start, end: node.end, text: '_tz' }); return true; }
      if (node.value === 'en-IN') { uses.add('_loc'); edits.push({ at: node.start, end: node.end, text: '_loc' }); return true; }
      if (ignored(node) || !isShown(node, parents) || !(/\s|^[^a-z]|₹/.test(node.value) || isPiece(node, parents)) || !wanted(p?.type === 'JSXAttribute' ? decode(node.value) : node.value)) return true;
      uses.add('_t');
      const call = `_t(${JSON.stringify(p?.type === 'JSXAttribute' ? decode(node.value) : node.value)})`;
      edits.push({ at: node.start, end: node.end, text: p?.type === 'JSXAttribute' ? `{${call}}` : call });
    }
    if (node.type === 'TemplateElement' && node.value.raw.endsWith('+05:30')) {
      uses.add('_off');
      const at = source.indexOf('+05:30', node.start);
      edits.push({ at, end: at + 6, text: '${_off}' });
      return true;
    }
    if (node.type === 'TemplateLiteral' && node.expressions.length) {
      if (ignored(node) || !isShown(node, parents)) return true;
      const template = node.quasis.map((q, i) => (q.value.cooked ?? q.value.raw) + (i < node.expressions.length ? `{${i}}` : '')).join('');
      if (!wanted(template)) return true;
      uses.add('_t');
      edits.push({ at: node.start, end: node.expressions[0].start, text: `_t(${JSON.stringify(template)}, [(` });
      node.expressions.forEach((e, i) => {
        const next = node.expressions[i + 1];
        edits.push({ at: e.end, end: next ? next.start : node.end, text: next ? '), (' : ')])' });
      });
    }
    return true;
  });

  if (!edits.length) return { code: null, found };
  // Edits never overlap; at the same place an end comes before a start
  edits.sort((a, b) => a.at - b.at || a.end - b.end || (a.last ? -1 : 0) - (b.last ? -1 : 0));
  let code = '';
  let at = 0;
  for (const e of edits) {
    if (e.at < at) throw new Error(`i18n: overlapping texts near: ${source.slice(e.at, e.at + 60)}`);
    code += source.slice(at, e.at) + e.text;
    at = e.end;
  }
  code += source.slice(at);
  return { code: `import { ${[...uses].join(', ')} } from '/src/i18n.js'; ${code}`, found };
};
