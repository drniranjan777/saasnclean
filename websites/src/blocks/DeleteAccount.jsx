import React, { useEffect, useRef, useState } from 'react';
import { A, Rich, usePage } from '../lib/context.jsx';
import { api } from '../lib/api.js';
import { T, serverText } from '../lib/text.js';
import { Field } from '../pages/Auth.jsx';

/** Asking for an account to be deleted, without the app. Our team finds it in the Super Admin, under Website → Account deletion. */
export const DeleteAccount = ({ b, H }) => {
  const { site, variant, lang } = usePage(); const t = T[lang]; const d = t.del;
  const [form, setForm] = useState({ app: '', what: 'account', name: '', laundry: '', country: variant === 'global' ? 'IN' : 'AE', phone: '', email: '', details: '', website: '' });
  const [sent, setSent] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const done = useRef(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  useEffect(() => { if (sent) done.current?.focus(); }, [sent]);
  const send = async (e) => {
    e.preventDefault(); if (busy) return;
    setBusy(true); setError('');
    try { await api('/delete-account', { method: 'POST', body: { ...form, language: lang } }); setSent(true); } catch (err) { setError(serverText(lang, err.message)); } finally { setBusy(false); }
  };
  return (
    <section id={b.anchor || undefined} className="wrap block narrow first">
      {b.heading && <H className="h1">{b.heading}</H>}
      <div className="prose delete-intro"><Rich text={b.body} /></div>
      <div className="delete-card">
        {sent ? <div role="status"><h2 ref={done} tabIndex={-1}>{b.doneTitle}</h2><p>{b.doneText}</p></div> : (
          <>
            {b.formTitle && <h2>{b.formTitle}</h2>}
            <form className="form" onSubmit={send}>
              <div className="two">
                <Field id="da-app" label={d.app}><select id="da-app" required value={form.app} onChange={set('app')}><option value="" disabled>{t.demo.choose}</option>{b.apps.map((a) => <option key={a} value={a}>{a}</option>)}</select></Field>
                <Field id="da-shop" label={d.shop} required maxLength={120} value={form.laundry} onChange={set('laundry')} />
                <Field id="da-name" label={t.name} required autoComplete="name" maxLength={100} value={form.name} onChange={set('name')} />
                <Field id="da-email" label={d.email} type="email" dir="ltr" autoComplete="email" maxLength={254} value={form.email} onChange={set('email')} />
                <Field id="da-place" label={t.country}><select id="da-place" autoComplete="country" value={form.country} onChange={set('country')}>{Object.entries(site.countries).map(([k, c]) => <option key={k} value={k}>{(lang === 'ar' && c.nameAr) || c.name}</option>)}</select></Field>
                <Field id="da-tel" label={d.mobile}><div className="tel" dir="ltr"><span>+{site.countries[form.country].dial}</span><input id="da-tel" type="tel" required autoComplete="tel-national" maxLength={20} value={form.phone} onChange={set('phone')} /></div></Field>
              </div>
              <Field id="da-what" label={d.what}><select id="da-what" value={form.what} onChange={set('what')}><option value="account">{d.account}</option><option value="data">{d.data}</option></select></Field>
              <Field id="da-more" label={form.what === 'data' ? d.which : d.more}><textarea id="da-more" rows={3} required={form.what === 'data'} maxLength={1000} value={form.details} onChange={set('details')} /></Field>
              {/* Not for people: a robot that fills in every box is found out by it */}
              <div className="trap" aria-hidden="true"><label htmlFor="da-empty">Leave this empty</label><input id="da-empty" tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} /></div>
              {error && <p className="error" role="alert">{error}</p>}
              <button type="submit" className="btn btn-green btn-full" disabled={busy}>{busy ? t.wait : d.send}</button>
              <p className="hint">{d.use[0]}<A href="/privacy-policy">{d.use[1]}</A>{d.use[2]}</p>
            </form>
          </>
        )}
      </div>
    </section>
  );
};
