import React, { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { A, usePage } from '../lib/context.jsx';
import { T } from '../lib/text.js';
import { Chevron, Flag, Globe } from './Icons.jsx';

/** Where the language buttons lead: this same page in the other language, else that site's home */
const useLanguages = () => {
  const { site, page, variant } = usePage();
  const twin = (at) => (page?.key ? site.pages.find((p) => p.site === at && p.key === page.key && p.kind === page.kind)?.path : null);
  const arabic = variant === 'uae-ar';
  return { arabic, en: arabic ? twin('uae') || twin('global') || '/uae' : page?.path || '/', ar: arabic ? page?.path || '/uae/ar' : twin('uae-ar') || '/uae/ar' };
};

export const Header = () => {
  const { site, variant } = usePage();
  const s = site.settings[variant]; const home = site.sites[variant].home;
  const lang = useLanguages(); const { pathname, hash } = useLocation();
  const bar = useRef(null);
  const close = () => bar.current?.querySelectorAll('details[open]').forEach((d) => { d.open = false; });
  useEffect(() => {
    const outside = (e) => bar.current?.querySelectorAll('details[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; });
    const key = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('click', outside); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('click', outside); document.removeEventListener('keydown', key); };
  }, []);
  useEffect(close, [pathname, hash]);
  const current = (href) => (href === pathname ? { 'aria-current': 'page' } : {});
  return (
    <header className="header" ref={bar}>
      <a className="skip" href="#main">{T[site.sites[variant].lang].skip}</a>
      <div className="topbar">
        <div className="wrap">
          <span className="topbar-name">{variant === 'global' ? <Globe /> : <Flag />}<span>{s.name}</span></span>
          <span className="wide">{s.topNote}</span>
          <A className="solid" href={s.switchHref}>{s.switchLabel}</A>
        </div>
      </div>
      <div className="navbar">
        <div className="wrap">
          <A className="logo" href={home}><img src="/images/nclean-logo.png" width="176" height="38" alt="NClean laundry software" /></A>
          <nav className="wide nav" aria-label={T[site.sites[variant].lang].mainMenu}>
            {s.products.length > 0 && (
              <details>
                <summary>{s.productsLabel} <Chevron /></summary>
                <div className="menu">
                  {s.products.map((p, i) => <A key={i} href={p.href}><span className="menu-name">{p.flag ? <Flag /> : <Globe />}{p.name}</span><span className="menu-text">{p.text}</span></A>)}
                </div>
              </details>
            )}
            {s.menu.map((m, i) => <A key={i} href={m.href} {...current(m.href)}>{m.label}</A>)}
          </nav>
          <div className="nav-end">
            <div className="lang" role="group" aria-label="Language">
              <A href={lang.en} lang="en" {...(!lang.arabic && { 'aria-current': 'true' })}>EN</A>
              <A href={lang.ar} lang="ar" {...(lang.arabic && { 'aria-current': 'true' })}>العربية</A>
            </div>
            <A className="wide login" href={s.loginHref}>{s.loginLabel}</A>
            <A className="wide btn btn-green btn-s" href={s.trialHref}>{s.trialLabel}</A>
            <details className="small">
              <summary aria-label={T[site.sites[variant].lang].menu}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M3 6h14M3 10h14M3 14h14" /></svg></summary>
              <div className="sheet">
                {[...s.products.map((p) => ({ label: p.name, href: p.href })), ...s.menu, { label: s.loginLabel, href: s.loginHref }].map((m, i) => <A key={i} href={m.href}>{m.label}</A>)}
                <A className="btn btn-green" href={s.trialHref}>{s.trialLabel}</A>
              </div>
            </details>
          </div>
        </div>
      </div>
    </header>
  );
};

export const Footer = () => {
  const { site, variant, year, lang } = usePage();
  const s = site.settings[variant]; const c = site.settings.contact; const t = T[lang];
  const company = [[c.owner, c.ownerUrl], ['Instagram', c.instagram], ['Facebook', c.facebook], ['LinkedIn', c.linkedin]].filter(([name, href]) => name && href);
  const digits = c.whatsapp.replace(/\D/g, '');
  return (
    <footer className="footer">
      <div className="wrap footer-main">
        <div className="footer-about">
          <img src="/images/nclean-logo-tagline.png" width="280" height="72" loading="lazy" alt="NClean, a laundry software to manage online order and delivery" />
          <p>{s.footerText}</p>
          {(c.email || c.phone || digits) && (
            <p className="footer-contact">
              {c.email && <span><span>{t.email}</span> <a href={`mailto:${c.email}`}>{c.email}</a></span>}
              {c.phone && <span><span>{t.phone}</span> <a dir="ltr" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>{c.phone}</a></span>}
              {digits && <span><span>WhatsApp</span> <a dir="ltr" href={`https://wa.me/${digits}`} target="_blank" rel="noopener">{c.whatsapp}</a></span>}
            </p>
          )}
        </div>
        <div className="footer-columns">
          {[...s.columns, ...(company.length ? [{ title: s.companyTitle, links: company.map(([label, href]) => ({ label, href })) }] : [])].map((col, i) => (
            <nav key={i} aria-label={col.title}><h2>{col.title}</h2>{col.links.map((l, j) => <A key={j} href={l.href}>{l.label}</A>)}</nav>
          ))}
        </div>
      </div>
      <div className="footer-last">
        <div className="wrap">
          <span>© {year} NClean.{c.owner && s.productOf && <> {s.productOf} <A className="solid" href={c.ownerUrl}>{c.owner}</A></>}</span>
          <span>{s.legal.map((l, i) => <A key={i} className="solid" href={l.href}>{l.label}</A>)}</span>
        </div>
      </div>
    </footer>
  );
};
