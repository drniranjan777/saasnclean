import React from 'react';
import { A, usePage } from '../lib/context.jsx';
import { T } from '../lib/text.js';
import { Cover } from '../components/Icons.jsx';
import { Blocks, PostCards, sectionId } from '../blocks/Blocks.jsx';

export const day = (value, lang) => (value ? new Intl.DateTimeFormat(lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(value)) : '');

export default function Article() {
  const { page, site, variant, lang } = usePage(); const t = T[lang]; const { doc } = page;
  const blog = site.pages.find((p) => p.site === variant && p.key === 'blog') || { path: '/blog', title: 'Blog' };
  const toc = doc.blocks.filter((b) => b.type === 'sections' && !b.hidden);
  const items = toc.flatMap((b) => b.items.filter((i) => i.heading));
  const more = site.pages.filter((p) => p.kind === 'post' && p.site === page.site && p.path !== page.path).sort((a, b) => (b.category === doc.category) - (a.category === doc.category)).slice(0, 3);
  return (
    <>
      <div className="article-top">
        <div className="wrap">
          <div>
            <nav aria-label="Breadcrumb"><A href={site.sites[variant].home}>{t.home}</A> / <A href={blog.path}>{lang === 'ar' ? 'المدونة' : 'Blog'}</A>{doc.category && <> / {doc.category}</>}</nav>
            <h1>{doc.title}</h1>
            {doc.excerpt && <p className="lead">{doc.excerpt}</p>}
            <p className="byline">{doc.author && <>{t.by} {doc.author} · </>}{page.publishedAt && <><time dateTime={page.publishedAt}>{day(page.publishedAt, lang)}</time> · </>}{t.minutes(page.minutes)}</p>
          </div>
          <Cover post={doc} size={190} className="cover-top" eager />
        </div>
      </div>
      <div className="wrap reading article-body">
        {items.length > 1 && <aside className="toc"><h2>{toc[0].tocTitle}</h2>{items.map((i, n) => <a key={n} href={`#${sectionId(i.heading, n)}`}>{i.heading}</a>)}</aside>}
        <article className="prose"><Blocks blocks={doc.blocks} inside /></article>
      </div>
      {more.length > 0 && <section className="wrap more"><PostCards posts={more} level="h2" /></section>}
    </>
  );
}
