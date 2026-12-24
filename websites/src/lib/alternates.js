export const absolute = (site, path) => (/^https?:/.test(path) ? path : site.url + (path === '/' ? '/' : path));

/** The page in our other languages and markets (hreflang). Empty when it is alone. */
export const alternates = (site, page) => {
  if (!page.key) return [];
  const same = site.pages.filter((p) => p.key === page.key && p.kind === page.kind && !p.noindex);
  if (same.length < 2) return [];
  const list = same.map((p) => ({ hreflang: site.sites[p.site].hreflang, href: absolute(site, p.path) }));
  const main = same.find((p) => p.site === 'global');
  return main ? [...list, { hreflang: 'x-default', href: absolute(site, main.path) }] : list;
};
