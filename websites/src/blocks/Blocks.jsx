import React, { Suspense, useState } from 'react';
import { A, Rich, usePage } from '../lib/context.jsx';
import { T } from '../lib/text.js';
import { Check, Chevron, Cover } from '../components/Icons.jsx';
import { Dashboard, Features, Hero } from './Live.jsx';
import { Journey } from './Journey.jsx';
import { DeleteAccount } from './DeleteAccount.jsx';

export const sectionId = (heading, i) => String(heading).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || `part-${i + 1}`;
const Buttons = ({ b, main = 'btn-green', second = 'btn-line' }) => ((b.primaryLabel && b.primaryHref) || (b.secondaryLabel && b.secondaryHref) ? (
  <div className="buttons">
    {b.primaryLabel && b.primaryHref && <A className={`btn ${main}`} href={b.primaryHref}>{b.primaryLabel}</A>}
    {b.secondaryLabel && b.secondaryHref && <A className={`btn ${second}`} href={b.secondaryHref}>{b.secondaryLabel}</A>}
  </div>
) : null);

const Products = ({ b, H }) => (
  <section id={b.anchor || undefined} className="wrap block first">
    {b.heading && <H className="h2">{b.heading}</H>}{b.text && <p className="intro">{b.text}</p>}
    <div className="cards-2">
      {b.cards.map((c, i) => (
        <article key={i} className={`product ${c.look} reveal`}>
          {c.look === 'globe'
            ? <svg className="art" aria-hidden="true" width="340" height="340" viewBox="0 0 340 340" fill="none" stroke="#0080d0" strokeWidth="3"><circle cx="170" cy="170" r="166" /><ellipse cx="170" cy="170" rx="60" ry="166" /><ellipse cx="170" cy="170" rx="122" ry="166" /><path d="M4 170h332M27 86h286M27 254h286M170 4v332" /><g fill="#00bfff" stroke="none"><circle cx="110" cy="86" r="9" /><circle cx="48" cy="170" r="9" /><circle cx="170" cy="130" r="9" /><circle cx="228" cy="170" r="9" /></g></svg>
            : <svg className="art" aria-hidden="true" width="330" height="250" viewBox="0 0 330 250"><path fill="#08867a" d="M30 250V150h34v-20h26v120zM250 250V120l40-24v154zM296 250V160h34v90z" /><path fill="#1fb5a5" d="M166 250V6l5 44h5v44h9v48h9v48h10v60zM166 250V6l-5 44h-5v54h-8v50h-9v96z" /><path fill="#0fa090" d="M96 250V130c26 10 34 60 34 120zM214 250v-90h30v90z" /></svg>}
          <h3>{c.title}</h3><p>{c.text}</p><Buttons b={c} main="btn-white" second="btn-ghost" />
        </article>
      ))}
    </div>
  </section>
);

const Trial = ({ b, H }) => (
  <section id={b.anchor || undefined} className="trial">
    <div className="wrap">
      <div className="trial-steps">
        <H className="h2">{b.heading}</H>
        <ol>{b.steps.map((s, i) => <li key={i}><span>{i + 1}</span><div><h3>{s.title}</h3><p>{s.text}</p></div></li>)}</ol>
        <Buttons b={b} />
      </div>
      <div className="trial-box reveal">
        {b.trialItems.length > 0 && <div><h3 className="green">{b.trialTitle}</h3><ul>{b.trialItems.map((i, n) => <li key={n}><Check /><span>{i}</span></li>)}</ul></div>}
        {b.planItems.length > 0 && <div><h3>{b.planTitle}</h3><ul>{b.planItems.map((i, n) => <li key={n}>{i}</li>)}</ul>{b.planNote && <p className="plan-note">{b.planNote}</p>}</div>}
      </div>
    </div>
  </section>
);

const money = (n, lang) => Number(n).toLocaleString(lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-US', { maximumFractionDigits: 2 });
const Pricing = ({ b, H }) => {
  const { site, lang } = usePage(); const t = T[lang];
  const plans = site.plans.filter((p) => p.country === b.country);
  if (!plans.length) return null;
  return (
    <section id={b.anchor || undefined} className="wrap block">
      {b.heading && <H className="h2">{b.heading}</H>}{b.text && <p className="intro">{b.text}</p>}
      <div className="cards-2 prices">
        {plans.map((p) => (
          <article key={p.period} className="price reveal"><h3>{p.label}</h3><p className="amount"><span dir="ltr">{p.symbol} {money(p.price, lang)}</span> <small>{p.period === 'yearly' ? t.perYear : t.perMonth}</small></p>
            <p className="tax">{p.taxPercent > 0 ? t.plusTax(p.taxName, p.taxPercent) : t.noTax}</p>{p.description && <p>{p.description}</p>}<Buttons b={b} /></article>
        ))}
      </div>
    </section>
  );
};

const usePosts = () => { const { site, variant } = usePage(); const mine = site.pages.filter((p) => p.kind === 'post' && p.site === variant); return mine.length || variant === 'uae-ar' ? mine : site.pages.filter((p) => p.kind === 'post' && p.site === 'global'); };
export const PostCards = ({ posts, level: L = 'h3', topics }) => (
  <div className="posts">{posts.map((p) => <article key={p.path} className="reveal"><A href={p.path}><Cover post={p} />{topics && <span className="topic">{p.category}</span>}<L>{p.title}</L></A><p>{p.excerpt}</p></article>)}</div>
);
const BlogTeasers = ({ b, H }) => {
  const posts = usePosts().slice(0, b.count);
  return posts.length ? (
    <section id={b.anchor || undefined} className="wrap block">
      <div className="head-row"><H className="h2">{b.heading}</H>{b.linkLabel && <A href={b.linkHref}>{b.linkLabel}</A>}</div>
      <PostCards posts={posts} />
    </section>
  ) : null;
};
const BlogList = ({ b, H }) => {
  const { lang } = usePage(); const posts = usePosts(); const [topic, setTopic] = useState('');
  const topics = [...new Set(posts.map((p) => p.category).filter(Boolean))];
  const lead = !topic && posts[0]; const rest = topic ? posts.filter((p) => p.category === topic) : posts.slice(1);
  return (
    <section id={b.anchor || undefined} className="wrap blog">
      <H className="h1">{b.heading}</H>{b.text && <p className="intro big">{b.text}</p>}
      {topics.length > 1 && <div className="topics" role="group" aria-label={T[lang].topic}>{['', ...topics].map((x) => <button key={x} type="button" aria-pressed={topic === x} onClick={() => setTopic(x)}>{x || b.allLabel}</button>)}</div>}
      {lead && <article className="lead-post"><A href={lead.path}><Cover post={lead} size={220} eager /><span className="lead-text"><span className="topic">{lead.category}</span><h2>{lead.title}</h2><span>{lead.excerpt}</span><span className="under">{b.readLabel}</span></span></A></article>}
      <PostCards posts={rest} level="h2" topics />
    </section>
  );
};

const Faq = ({ b, H, inside }) => (
  <section id={b.anchor || undefined} className={inside ? 'faq-in' : 'wrap block faq'}>
    {b.heading && <H className="h2">{b.heading}</H>}
    <div>{b.items.filter((i) => i.question).map((q, i) => <details key={i} open={i === 0}><summary><span>{q.question}</span><Chevron /></summary><div className="answer"><Rich text={q.answer} /></div></details>)}</div>
  </section>
);
const Cta = ({ b, H, inside }) => (inside
  ? <div className="cta-box"><p className="cta-title">{b.heading}</p>{b.text && <p>{b.text}</p>}<Buttons b={b} main="btn-white" /></div>
  : <section id={b.anchor || undefined} className="cta"><div className="wrap"><div><H>{b.heading}</H>{b.text && <p>{b.text}</p>}</div><Buttons b={b} main="btn-white" /></div></section>);

const Text = ({ b, H, inside }) => <section id={b.anchor || undefined} className={inside ? '' : 'wrap block narrow'}>{b.heading && <H className="h2">{b.heading}</H>}<div className="prose"><Rich text={b.body} /></div></section>;
const ImageText = ({ b, H, inside }) => (
  <section id={b.anchor || undefined} className={`${inside ? '' : 'wrap block '}image-text ${b.side}`}>
    <div>{b.heading && <H className="h2">{b.heading}</H>}<div className="prose"><Rich text={b.body} /></div><Buttons b={b} /></div>
    {b.image && <img src={b.image} alt={b.alt} loading="lazy" />}
  </section>
);
const Picture = ({ b, inside }) => (b.image ? <figure id={b.anchor || undefined} className={inside ? 'picture' : 'wrap block picture'}><img src={b.image} alt={b.alt} loading="lazy" />{b.caption && <figcaption>{b.caption}</figcaption>}</figure> : null);

const Sections = ({ b, H, inside }) => {
  const { page, lang, site } = usePage();
  const c = site.settings.contact;
  // A section that says only what isn't filled in yet is left out
  const items = b.items.filter((i) => i.heading || i.body).filter((i) => !i.body || !i.body.split(/\n\s*\n/).every((p) => [...p.matchAll(/\{\{(\w+)\}\}/g)].some((m) => !c[m[1]])));
  const list = items.map((s, i) => <section key={i} id={s.heading ? sectionId(s.heading, i) : undefined}>{s.heading && <h2>{s.heading}</h2>}<Rich text={s.body} /></section>);
  if (inside) return <><Rich text={b.intro} />{list}</>;
  const date = page?.updatedAt || page?.publishedAt;
  return (
    <div id={b.anchor || undefined} className="wrap legal">
      {b.heading && <H className="h1">{b.heading}</H>}
      {b.dateLabel && date && <p className="quiet">{b.dateLabel} <time dateTime={date}>{new Intl.DateTimeFormat(lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(date))}</time></p>}
      <div className="legal-intro"><Rich text={b.intro} /></div>
      <div className="reading"><nav className="toc" aria-label={b.tocTitle}>{items.filter((i) => i.heading).map((s, i) => <a key={i} href={`#${sectionId(s.heading, i)}`}>{s.heading}</a>)}</nav><div className="prose">{list}</div></div>
    </div>
  );
};

const TYPES = { hero: Hero, products: Products, features: Features, dashboard: Dashboard, journey: Journey, trial: Trial, pricing: Pricing, blogTeasers: BlogTeasers, blogList: BlogList, faq: Faq, cta: Cta, richText: Text, imageText: ImageText, image: Picture, sections: Sections, deleteAccount: DeleteAccount };

/** The blocks of a page, in order. The first heading is the page's only H1. */
export const Blocks = ({ blocks, inside }) => {
  const shown = blocks.filter((b) => !b.hidden && TYPES[b.type]);
  const top = inside ? -1 : shown.findIndex((b) => b.heading);
  return <Suspense fallback={null}>{shown.map((b, i) => { const Block = TYPES[b.type]; return <Block key={i} b={b} H={i === top ? 'h1' : 'h2'} inside={inside} />; })}</Suspense>;
};
