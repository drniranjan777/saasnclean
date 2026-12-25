import React, { useEffect, useRef, useState } from 'react';
import { A, usePage } from '../lib/context.jsx';
import { api } from '../lib/api.js';
import { EMIRATES_AR, T, serverText } from '../lib/text.js';
import { Field } from './Auth.jsx';

const PATHS = { global: '/demo', uae: '/uae/demo', 'uae-ar': '/uae/ar/demo' };

/** The demo: a short form, a code by email, and the demo store opens. Our team finds the laundry in the Super Admin, under Website → Demo requests. */
export default function Demo({ block }) {
  const { site, page, variant, lang } = usePage(); const t = T[lang]; const d = t.demo;
  const uae = variant !== 'global'; const home = site.sites[variant].home;
  const [form, setForm] = useState({ name: '', laundry: '', country: uae ? 'AE' : 'IN', region: '', city: '', phone: '', email: '', stores: '', orders: '', starts: '', website: '' });
  const [step, setStep] = useState('form'); // form → code → opening, or later when the store can't open now
  const [wait, setWait] = useState(null); // { id, email } the code was sent for
  const [key, setKey] = useState(''); // opens the store, after the code
  const [code, setCode] = useState(''); const [note, setNote] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const box = useRef(null); const moved = useRef(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  useEffect(() => { if (moved.current) { (box.current?.querySelector('input') || box.current?.querySelector('h1'))?.focus({ preventScroll: true }); window.scrollTo(0, 0); } }, [step]);
  // Back from the demo: the browser may show this page as it was left
  useEffect(() => { const back = (e) => { if (e.persisted) setStep((s) => (s === 'opening' ? 'later' : s)); }; window.addEventListener('pageshow', back); return () => window.removeEventListener('pageshow', back); }, []);
  const go = (next) => { moved.current = true; setError(''); setNote(''); setStep(next); };
  const run = (work) => async (e) => {
    e?.preventDefault(); if (busy) return;
    setBusy(true); setError('');
    try { await work(); } catch (err) { setError(serverText(lang, err.message)); } finally { setBusy(false); }
  };
  const send = run(async () => { setWait(await api('/demo', { method: 'POST', body: { ...form, language: lang } })); setCode(''); go('code'); });
  const resend = run(async () => { await api('/resend', { method: 'POST', body: { id: wait.id } }); setCode(''); setNote(t.resent); });
  const open = async (pass) => {
    go('opening');
    try {
      for (let i = 0; i < 60; i += 1) { // the store may be being made: a minute, longer on a busy server
        const { url } = await api('/demo/open', { method: 'POST', body: { key: pass } });
        if (url) { window.location.assign(url); return; }
        await new Promise((ok) => { setTimeout(ok, 3000); });
      }
      go('later');
    } catch (e) { if (e.status === 401) { go('form'); setError(serverText(lang, e.message)); } else go('later'); }
  };
  const verify = run(async () => {
    if (code.length !== 6) throw new Error(t.codeShort);
    const pass = (await api('/demo/verify', { method: 'POST', body: { id: wait.id, code } })).key;
    setKey(pass); await open(pass);
  });
  const other = site.pages.find((p) => p.site === (lang === 'ar' ? 'uae' : 'uae-ar') && p.key === page.key)?.path;
  const choice = (k) => (
    <Field id={`de-${k}`} label={d[k]}><select id={`de-${k}`} required value={form[k]} onChange={set(k)}><option value="" disabled>{d.choose}</option>{d.choices[k].map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></Field>
  );

  const failed = error && <p className="error" role="alert">{error}</p>;

  return (
    <div className="auth">
      <div className="auth-form">
        <div className="auth-top"><A href={home}><img src="/images/nclean-logo.png" width="160" height="35" alt="NClean" /></A>{other && <A className="pill" href={other} lang={lang === 'ar' ? 'en' : 'ar'}>{lang === 'ar' ? 'English' : 'العربية'}</A>}</div>
        <main id="main" ref={box} className={step === 'form' ? 'signup-card' : undefined}>
          {step === 'later' && (
            <div className="step">
              <svg className="done" aria-hidden="true" width="76" height="76" viewBox="0 0 76 76"><circle cx="38" cy="38" r="38" fill="#d8f1ed" /><path d="M23 39l11 11 20-23" fill="none" stroke="#00776d" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <h1 tabIndex={-1}>{block.doneTitle}</h1><p className="sub">{block.doneText}</p>
              <button type="button" className="btn btn-green btn-full" onClick={() => open(key)}>{d.again}</button>
              <p className="after"><A href={home}>{t.goHome}</A></p>
            </div>
          )}
          {step === 'opening' && <div className="step" role="status"><span className="opening" aria-hidden="true" /><h1 tabIndex={-1}>{d.opening}</h1><p className="sub">{d.openingText}</p></div>}
          {step === 'code' && (
            <div className="step">
              <h1 tabIndex={-1}>{t.checkEmail}</h1><p className="sub">{t.sentTo} <strong dir="ltr">{wait.email}</strong></p>
              <form onSubmit={verify} noValidate>
                <Field id="de-otp" label={t.code}><input id="de-otp" className="code" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" value={code} aria-invalid={!!error} onChange={(e) => { setCode(e.target.value.replace(/[٠-٩]/g, (n) => '٠١٢٣٤٥٦٧٨٩'.indexOf(n)).replace(/\D/g, '')); setError(''); }} /></Field>
                {failed}<button type="submit" className="btn btn-green btn-full" disabled={busy}>{busy ? t.wait : d.verify}</button>
              </form>
              <div className="row"><button type="button" className="text-btn" onClick={resend} disabled={busy}>{t.resend}</button><button type="button" className="text-btn" onClick={() => go('form')}>{t.changeEmail}</button></div>
              <p role="status" className="ok">{note}</p><p className="quiet">{t.spam}</p>
            </div>
          )}
          {step === 'form' && (
            <>
              <h1 tabIndex={-1}>{block.heading}</h1><p className="sub">{block.text}</p>
              <form onSubmit={send}>
                <div className="two">
                  <Field id="de-name" label={t.name} required autoComplete="name" maxLength={100} value={form.name} onChange={set('name')} />
                  <Field id="de-shop" label={d.shop} required autoComplete="organization" maxLength={120} value={form.laundry} onChange={set('laundry')} />
                </div>
                <div className="two">
                  {uae ? (
                    <Field id="de-place" label={t.emirate}><select id="de-place" required value={form.region} onChange={set('region')}><option value="" disabled>{d.choose}</option>{site.emirates.map((e) => <option key={e} value={e}>{lang === 'ar' ? EMIRATES_AR[e] : e}</option>)}</select></Field>
                  ) : (
                    <Field id="de-place" label={t.country}><select id="de-place" autoComplete="country" value={form.country} onChange={set('country')}>{Object.entries(site.countries).filter(([k]) => k !== 'AE').map(([k, c]) => <option key={k} value={k}>{c.name}</option>)}</select></Field>
                  )}
                  {!uae && <Field id="de-city" label={d.city} required autoComplete="address-level2" maxLength={80} value={form.city} onChange={set('city')} />}
                  <Field id="de-tel" label={d.mobile}><div className="tel" dir="ltr"><span>+{site.countries[form.country].dial}</span><input id="de-tel" type="tel" required autoComplete="tel-national" maxLength={20} value={form.phone} onChange={set('phone')} /></div></Field>
                  {!uae && choice('starts')}
                </div>
                <Field id="de-email" label={d.email} type="email" dir="ltr" required autoComplete="email" maxLength={254} value={form.email} onChange={set('email')} />
                <div className="two">{choice('stores')}{choice('orders')}</div>
                {uae && choice('starts')}
                {/* Not for people: a robot that fills in every box is found out by it */}
                <div className="trap" aria-hidden="true"><label htmlFor="de-empty">Leave this empty</label><input id="de-empty" tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} /></div>
                {failed}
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
