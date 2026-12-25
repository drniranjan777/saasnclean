import React, { useEffect, useRef, useState } from 'react';
import { A, usePage } from '../lib/context.jsx';
import { api } from '../lib/api.js';
import { EMIRATES_AR, T, serverText } from '../lib/text.js';
import { Field } from './Auth.jsx';

const PATHS = { global: '/demo', uae: '/uae/demo', 'uae-ar': '/uae/ar/demo' };

/** "Book a demo": a short form, then "we will call you". Our team finds it in the Super Admin, under Website → Demo requests. */
export default function Demo({ block }) {
  const { site, page, variant, lang } = usePage(); const t = T[lang]; const d = t.demo;
  const uae = variant !== 'global'; const home = site.sites[variant].home;
  const [form, setForm] = useState({ name: '', laundry: '', country: uae ? 'AE' : 'IN', region: uae ? 'Dubai' : '', city: '', phone: '', stores: '', orders: '', starts: '', website: '' });
  const [sent, setSent] = useState(false); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const title = useRef(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  useEffect(() => { if (sent) { title.current?.focus({ preventScroll: true }); window.scrollTo(0, 0); } }, [sent]);
  const send = async (e) => {
    e.preventDefault(); if (busy) return;
    setBusy(true); setError('');
    try { await api('/demo', { method: 'POST', body: { ...form, language: lang } }); setSent(true); } catch (err) { setError(serverText(lang, err.message)); } finally { setBusy(false); }
  };
  const other = site.pages.find((p) => p.site === (lang === 'ar' ? 'uae' : 'uae-ar') && p.key === page.key)?.path;
  const choice = (k) => (
    <Field id={`de-${k}`} label={d[k]}><select id={`de-${k}`} required value={form[k]} onChange={set(k)}><option value="" disabled>{d.choose}</option>{d.choices[k].map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></Field>
  );

  return (
    <div className="auth">
      <div className="auth-form">
        <div className="auth-top"><A href={home}><img src="/images/nclean-logo.png" width="160" height="35" alt="NClean" /></A>{other && <A className="pill" href={other} lang={lang === 'ar' ? 'en' : 'ar'}>{lang === 'ar' ? 'English' : 'العربية'}</A>}</div>
        <main id="main" className={sent ? undefined : 'signup-card'}>
          {sent ? (
            <div className="step">
              <svg className="done" aria-hidden="true" width="76" height="76" viewBox="0 0 76 76"><circle cx="38" cy="38" r="38" fill="#d8f1ed" /><path d="M23 39l11 11 20-23" fill="none" stroke="#00776d" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <h1 tabIndex={-1} ref={title}>{block.doneTitle}</h1><p className="sub">{block.doneText}</p>
              <A className="btn btn-green btn-full" href={home}>{t.goHome}</A>
            </div>
          ) : (
            <>
              <h1>{block.heading}</h1><p className="sub">{block.text}</p>
              <form onSubmit={send}>
                <div className="two">
                  <Field id="de-name" label={t.name} required autoComplete="name" maxLength={100} value={form.name} onChange={set('name')} />
                  <Field id="de-shop" label={t.laundry} required autoComplete="organization" maxLength={120} value={form.laundry} onChange={set('laundry')} />
                </div>
                <div className="two">
                  {uae ? (
                    <Field id="de-place" label={t.emirate}><select id="de-place" value={form.region} onChange={set('region')}>{site.emirates.map((e) => <option key={e} value={e}>{lang === 'ar' ? EMIRATES_AR[e] : e}</option>)}</select></Field>
                  ) : (
                    <Field id="de-place" label={t.country}><select id="de-place" autoComplete="country" value={form.country} onChange={set('country')}>{Object.entries(site.countries).filter(([k]) => k !== 'AE').map(([k, c]) => <option key={k} value={k}>{c.name}</option>)}</select></Field>
                  )}
                  {!uae && <Field id="de-city" label={d.city} required autoComplete="address-level2" maxLength={80} value={form.city} onChange={set('city')} />}
                  <Field id="de-tel" label={d.mobile}><div className="tel" dir="ltr"><span>+{site.countries[form.country].dial}</span><input id="de-tel" type="tel" required autoComplete="tel-national" maxLength={20} value={form.phone} onChange={set('phone')} /></div></Field>
                  {!uae && choice('starts')}
                </div>
                <div className="two">{choice('stores')}{choice('orders')}</div>
                {uae && choice('starts')}
                {/* Not for people: a robot that fills in every box is found out by it */}
                <div className="trap" aria-hidden="true"><label htmlFor="de-empty">Leave this empty</label><input id="de-empty" tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} /></div>
                {error && <p className="error" role="alert">{error}</p>}
                <button type="submit" className="btn btn-green btn-full" disabled={busy}>{busy ? t.wait : d.send}</button>
                <p className="hint">{d.consent[0]}<a href="/privacy-policy" target="_blank" rel="noopener">{d.consent[1]}</a>{d.consent[2]}</p>
              </form>
              <p className="after">{uae ? t.outsideUae : t.inUae} <A href={uae ? PATHS.global : PATHS.uae}>{uae ? d.useGlobal : d.useUae}</A></p>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
