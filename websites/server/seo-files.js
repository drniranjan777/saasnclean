import { alternates, absolute } from '../src/lib/alternates.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Addresses of the first (HTML) version of the website, and what replaced them */
const OLD = {
  '/index.html': '/', '/uae.html': '/uae', '/uae-ar.html': '/uae/ar', '/signup.html': '/signup', '/signup-uae.html': '/uae/signup', '/signup-uae-ar.html': '/uae/ar/signup',
  '/login.html': '/login', '/dashboard.html': '/dashboard', '/blog.html': '/blog', '/blog-take-laundry-orders-online.html': '/blog/take-laundry-orders-online', '/privacy-policy.html': '/privacy-policy', '/terms.html': '/terms',
};
export const oldAddress = (path) => (Object.hasOwn(OLD, path) ? OLD[path] : null);

export const robots = (site) => `User-agent: *\nDisallow: /dashboard\nDisallow: /reset-password\nDisallow: /api/\nDisallow: /*?preview=\n${site ? `\nSitemap: ${site.url}/sitemap.xml\n` : ''}`;

export const sitemap = (site) => {
  const urls = site.pages.filter((p) => !p.noindex).map((p) => {
    const others = alternates(site, p).map((a) => `\n    <xhtml:link rel="alternate" hreflang="${a.hreflang}" href="${esc(a.href)}"/>`).join('');
    return `  <url>\n    <loc>${esc(absolute(site, p.path))}</loc>\n    <lastmod>${new Date(p.updatedAt).toISOString()}</lastmod>${others}\n  </url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`;
};
