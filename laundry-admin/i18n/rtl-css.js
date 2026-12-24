/**
 * Right-to-left without a second stylesheet: left and right in the CSS become "start" and "end", which the browser
 * places by the page's direction. In English that is exactly what they were.
 */
const PROPS = {
  'margin-left': 'margin-inline-start', 'margin-right': 'margin-inline-end', 'padding-left': 'padding-inline-start', 'padding-right': 'padding-inline-end',
  left: 'inset-inline-start', right: 'inset-inline-end',
  'border-left': 'border-inline-start', 'border-right': 'border-inline-end',
  'border-left-width': 'border-inline-start-width', 'border-right-width': 'border-inline-end-width',
  'border-left-color': 'border-inline-start-color', 'border-right-color': 'border-inline-end-color',
  'border-left-style': 'border-inline-start-style', 'border-right-style': 'border-inline-end-style',
  'border-top-left-radius': 'border-start-start-radius', 'border-top-right-radius': 'border-start-end-radius',
  'border-bottom-left-radius': 'border-end-start-radius', 'border-bottom-right-radius': 'border-end-end-radius',
  'scroll-margin-left': 'scroll-margin-inline-start', 'scroll-margin-right': 'scroll-margin-inline-end',
};

export default function rtlCss() {
  return {
    postcssPlugin: 'rtl-css',
    OnceExit(root, { Rule }) {
      root.walkRules((rule) => {
        if (rule.parent?.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
        rule.walkDecls((d) => {
          // Both sides the same (inset-x-0, a two-sided position): nothing to swap
          if (PROPS[d.prop]) d.prop = PROPS[d.prop];
          else if (d.prop === 'text-align' && d.value === 'left') d.value = 'start';
          else if (d.prop === 'text-align' && d.value === 'right') d.value = 'end';
        });
        // Moves along x go the other way
        const x = rule.nodes?.find((d) => d.type === 'decl' && d.prop === '--tw-translate-x' && !/^0(px)?$/.test(d.value));
        if (x && !rule.selector.includes('[dir=')) {
          const mirrored = rule.clone();
          mirrored.selectors = rule.selectors.map((s) => `[dir="rtl"] ${s}`);
          mirrored.removeAll();
          mirrored.append({ prop: '--tw-translate-x', value: x.value.startsWith('-') ? x.value.slice(1) : x.value.startsWith('calc') ? `calc(${x.value} * -1)` : `-${x.value}` });
          rule.after(mirrored);
        }
      });
    },
  };
}
rtlCss.postcss = true;
