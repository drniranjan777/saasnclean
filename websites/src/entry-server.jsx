import React from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import App, { isAppPath } from './App.jsx';
import { headOf } from './lib/head.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const tag = ([name, attrs, text]) => {
  const list = Object.entries(attrs).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
  if (name === 'title') return `<title>${esc(text)}</title>`;
  return text === undefined ? `<${name}${list} data-head>` : `<${name}${list} data-head>${text}</${name}>`;
};

export const render = (data, url) => {
  const site = data.site.sites[data.page?.site || 'global'];
  return {
    status: data.page || isAppPath(data.path) ? 200 : 404, lang: site.lang, dir: site.dir,
    head: headOf(data).map(tag).join('\n    '),
    html: renderToString(<StaticRouter location={url}><App data={data} /></StaticRouter>),
  };
};
