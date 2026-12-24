import { absolute, alternates } from './alternates.js';
import { plain } from './rich.js';

const APP = {
  '/dashboard': { title: 'Your trial | NClean', noindex: true },
  '/reset-password': { title: 'Choose a new password | NClean', noindex: true },
};

/** Everything a page says about itself to Google and to apps that show a shared link: [tag, attributes, text] */
export const headOf = ({ site, page, path }) => {
  const c = site.settings.contact;
  if (!page) {
    const app = APP[path] || { title: 'Page not found | NClean', noindex: true };
    return [['title', {}, app.title], ['meta', { name: 'robots', content: 'noindex' }]];
  }
  const { doc } = page; const { seo } = doc; const post = page.kind === 'post';
  const s = site.sites[page.site];
  const url = absolute(site, page.path);
  const title = seo.title || `${doc.title} | NClean`;
  const description = seo.description || doc.excerpt || '';
  const image = absolute(site, seo.image || doc.cover || site.settings.seo.image || '/images/share.png');
  const hidden = seo.noindex || page.preview;
  const out = [
    ['title', {}, title], ['meta', { name: 'description', content: description }],
    ['meta', { name: 'robots', content: hidden ? 'noindex, follow' : 'index, follow, max-image-preview:large' }],
    ['link', { rel: 'canonical', href: url }],
    ['meta', { property: 'og:type', content: post ? 'article' : 'website' }], ['meta', { property: 'og:site_name', content: 'NClean' }], ['meta', { property: 'og:title', content: title }],
    ['meta', { property: 'og:description', content: description }], ['meta', { property: 'og:url', content: url }], ['meta', { property: 'og:image', content: image }],
    ['meta', { property: 'og:locale', content: s.lang === 'ar' ? 'ar_AE' : 'en_US' }], ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
  ];
  if (seo.keywords) out.push(['meta', { name: 'keywords', content: seo.keywords }]);
  if (!hidden) for (const a of alternates(site, page)) out.push(['link', { rel: 'alternate', hreflang: a.hreflang, href: a.href }]);
  if (post) out.push(['meta', { property: 'article:published_time', content: page.publishedAt || '' }], ['meta', { property: 'article:modified_time', content: page.updatedAt || '' }]);
  if (page.path === '/') {
    if (site.settings.seo.google) out.push(['meta', { name: 'google-site-verification', content: site.settings.seo.google }]);
    if (site.settings.seo.bing) out.push(['meta', { name: 'msvalidate.01', content: site.settings.seo.bing }]);
  }
  for (const data of structured({ site, page, url, description, image, c })) out.push(['script', { type: 'application/ld+json' }, JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c')]);
  return out;
};

const structured = ({ site, page, url, description, image, c }) => {
  const { doc } = page; const s = site.sites[page.site]; const list = [];
  const org = { '@type': 'Organization', '@id': `${site.url}/#company`, name: 'NClean', url: `${site.url}/`, logo: `${site.url}/images/nclean-logo.png` };
  const social = [c.instagram, c.facebook, c.linkedin].filter(Boolean);
  if (page.path === s.home) {
    list.push({ ...org, ...(c.companyName && { legalName: c.companyName }), ...(c.email && { email: c.email }), ...(social.length && { sameAs: social }), ...((c.whatsapp || c.phone) && { contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', telephone: c.phone || c.whatsapp } }) });
    // The real prices, from Plans by country: every one on the Global site, dirhams on the UAE's
    const offers = site.plans.filter((p) => page.site === 'global' || p.country === 'AE').map((p) => ({ '@type': 'Offer', name: `${p.label}, ${p.country}`, price: p.price, priceCurrency: p.currency, eligibleRegion: p.country }));
    list.push({ '@type': 'SoftwareApplication', name: 'NClean', applicationCategory: 'BusinessApplication', operatingSystem: 'Web, Android, iOS', url, description, inLanguage: s.hreflang, publisher: { '@id': org['@id'] }, ...(offers.length && { offers }) });
    if (page.path === '/') list.push({ '@type': 'WebSite', name: 'NClean', url: `${site.url}/` });
  }
  const questions = doc.blocks.filter((b) => b.type === 'faq' && !b.hidden).flatMap((b) => b.items).filter((q) => q.question && q.answer);
  if (questions.length) list.push({ '@type': 'FAQPage', mainEntity: questions.map((q) => ({ '@type': 'Question', name: q.question, acceptedAnswer: { '@type': 'Answer', text: plain(q.answer) } })) });
  if (page.kind === 'post') {
    const blog = page.site === 'uae-ar' ? '/uae/ar/blog' : '/blog';
    list.push({ '@type': 'BlogPosting', headline: doc.title, description, image, datePublished: page.publishedAt, dateModified: page.updatedAt, inLanguage: s.hreflang, mainEntityOfPage: url, author: { '@type': 'Organization', name: doc.author || 'NClean' }, publisher: org });
    list.push({ '@type': 'BreadcrumbList', itemListElement: [['NClean', s.home], [s.lang === 'ar' ? 'المدونة' : 'Blog', blog], [doc.title, page.path]].map(([name, at], i) => ({ '@type': 'ListItem', position: i + 1, name, item: absolute(site, at) })) });
  }
  return list;
};
