import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { A, usePage } from '../lib/context.jsx';
import { api, signedIn } from '../lib/api.js';
import { EMIRATES_AR, T, serverText } from '../lib/text.js';

const PATHS = { global: { demo: '/demo', login: '/login' }, uae: { demo: '/uae/demo', login: '/uae/login' }, 'uae-ar': { demo: '/uae/ar/demo', login: '/uae/ar/login' } };

/** Everyone logs in at the store panel, with the Company Code. /login?account is for trial accounts made here earlier, ?out after logging out of one. */
export const storeLogin = (site, lang) => (site.settings.contact.storePanel ? `${site.settings.contact.storePanel.replace(/\/+$/, '')}/login${lang === 'ar' ? '?lang=ar' : ''}` : '');
export const ownLogin = (query) => query.has('account') || query.has('out');

/** "7-day" stays on one line */
const whole = (text) => String(text || '').split(/(\d+-\p{L}+)/u).map((part, i) => (i % 2 ? <span key={i} style={{ whiteSpace: 'nowrap' }}>{part}</span> : part));

export const Field = ({ id, label, hint, children, ...input }) => (
  <div className="field">
    <label htmlFor={id}>{label}</label>
    {children || <input id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...input} />}
    {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
  </div>
);
export const Password = ({ id, label, hint, t, ...input }) => {
  const [shown, setShown] = useState(false);
  return (
    <Field id={id} label={label} hint={hint}>
      <div className="with-button"><input id={id} type={shown ? 'text' : 'password'} required aria-describedby={hint ? `${id}-hint` : undefined} {...input} /><button type="button" onClick={() => setShown(!shown)} aria-pressed={shown}>{shown ? t.hide : t.show}</button></div>
    </Field>
  );
};

/** Sign-up, the email code, "trial ready", log in and a forgotten password */
export default function Auth({ start, block }) {
  const { site, page, variant, lang } = usePage(); const t = T[lang]; const navigate = useNavigate();
  const uae = variant !== 'global'; const paths = PATHS[variant];
  const [step, setStep] = useState(start);
  const [form, setForm] = useState({ name: '', laundry: '', country: uae ? 'AE' : 'IN', region: uae ? 'Dubai' : '', phone: '', email: '', password: '', terms: false, data: false });
  const [wait, setWait] = useState(null); // { id, email } the code was sent for
  const [code, setCode] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [note, setNote] = useState('');
  const [leaving, setLeaving] = useState(false); // on the way to the store panel's login
  const box = useRef(null); const moved = useRef(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  // ?out: logged out of the store panel, so the sign-in here ends too
  useEffect(() => {
    if (start === 'login' && new URLSearchParams(window.location.search).has('out')) { signedIn.set(false); window.history.replaceState(window.history.state, '', window.location.pathname); api('/logout', { method: 'POST' }).catch(() => {}); return; }
    const away = start === 'login' && !page?.preview && !ownLogin(new URLSearchParams(window.location.search)) && storeLogin(site, lang);
    if (away) setLeaving(true);
    if (['login', 'details'].includes(start) && signedIn.get()) api('/me').then(() => navigate('/dashboard', { replace: true })).catch((e) => { if (e.status === 401) signedIn.set(false); if (away) window.location.replace(away); });
    else if (away) window.location.replace(away);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // the first field of a new step, for the keyboard and screen readers
    if (!moved.current) return;
    (box.current?.querySelector('input:not([type=checkbox])') || box.current?.querySelector('h1'))?.focus({ preventScroll: true }); window.scrollTo(0, 0);
  }, [step]);
  const go = (next) => { moved.current = true; setError(''); setNote(''); setStep(next); };
  const run = (work) => async (e) => {
    e?.preventDefault(); if (busy) return;
    setBusy(true); setError('');
    try { await work(); } catch (err) { setError(serverText(lang, err.message)); } finally { setBusy(false); }
  };

  // Their own store on stores.ncleanpos.com. Making it takes some seconds the first time; if it can't be opened now, the dashboard has the button.
  const enter = async (me) => {
    signedIn.set(true);
    if (!me.storeOpens) { if (step === 'code') go('ready'); else navigate('/dashboard'); return; }
    go('opening');
    try { window.location.assign((await api('/me/store', { method: 'POST' })).url); } catch { navigate('/dashboard'); }
  };
  const signUp = run(async () => { setWait(await api('/signup', { method: 'POST', body: { ...form, language: lang } })); setCode(''); go('code'); });
  const verify = run(async () => {
    if (code.length !== 6) throw new Error(t.codeShort);
    await enter(await api('/verify', { method: 'POST', body: { id: wait.id, code } }));
  });
  const resend = run(async () => { await api('/resend', { method: 'POST', body: { id: wait.id } }); setCode(''); setNote(t.resent); });
  const logIn = run(async () => { await enter(await api('/login', { method: 'POST', body: { email: form.email, password: form.password } })); });
  const forgot = run(async () => { setWait(await api('/password/forgot', { method: 'POST', body: { email: form.email, language: lang } })); setCode(''); setForm((f) => ({ ...f, password: '' })); go('reset'); });
  const reset = run(async () => {
    if (code.length !== 6) throw new Error(t.codeShort);
    await enter(await api('/password/reset', { method: 'POST', body: { id: wait.id, code, password: form.password } }));
  });

  const failed = error && <p className="error" role="alert">{error}</p>;
  const submit = (label) => <button type="submit" className="btn btn-green btn-full" disabled={busy}>{busy ? t.wait : label}</button>;
  const codeField = <Field id="su-otp" label={t.code}><input id="su-otp" className="code" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" value={code} aria-invalid={!!error} onChange={(e) => { setCode(e.target.value.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '')); setError(''); }} /></Field>;
  const heading = block?.heading; const contact = site.settings.contact;
  const other = lang === 'ar' ? site.pages.find((p) => p.site === 'uae' && p.key === page?.key)?.path : site.pages.find((p) => p.site === 'uae-ar' && p.key === page?.key)?.path;

  const steps = {
    details: () => (
      <>
        <h1 tabIndex={-1}>{whole(heading)}</h1><p className="sub">{block.text}</p>
        <form onSubmit={signUp}>
          <div className="two">
            <Field id="su-name" label={t.name} required autoComplete="name" maxLength={100} value={form.name} onChange={set('name')} />
            <Field id="su-shop" label={t.laundry} required autoComplete="organization" maxLength={120} value={form.laundry} onChange={set('laundry')} />
          </div>
          <div className="two">
            {uae ? (
              <Field id="su-place" label={t.emirate}><select id="su-place" value={form.region} onChange={set('region')}>{site.emirates.map((e) => <option key={e} value={e}>{lang === 'ar' ? EMIRATES_AR[e] : e}</option>)}</select></Field>
            ) : (
              <Field id="su-place" label={t.country}><select id="su-place" autoComplete="country" value={form.country} onChange={set('country')}>{Object.entries(site.countries).filter(([k]) => k !== 'AE').map(([k, c]) => <option key={k} value={k}>{c.name}</option>)}</select></Field>
            )}
            <Field id="su-tel" label={t.mobile}><div className="tel" dir="ltr"><span>+{site.countries[form.country].dial}</span><input id="su-tel" type="tel" required autoComplete="tel-national" maxLength={20} value={form.phone} onChange={set('phone')} /></div></Field>
          </div>
          <Field id="su-email" label={t.workEmail} type="email" dir="ltr" required autoComplete="email" maxLength={254} value={form.email} onChange={set('email')} />
          <Password id="su-pass" label={t.newPassword} hint={t.passwordHint} t={t} autoComplete="new-password" minLength={8} maxLength={72} value={form.password} onChange={set('password')} />
          <label className="tick"><input type="checkbox" required checked={form.terms} onChange={set('terms')} /><span>{t.agree[0]}<a href="/terms" target="_blank" rel="noopener">{t.agree[1]}</a>{t.agree[2]}<a href="/privacy-policy" target="_blank" rel="noopener">{t.agree[3]}</a></span></label>
          <label className="tick"><input type="checkbox" required checked={form.data} onChange={set('data')} /><span>{t.agreeData}</span></label>
          {failed}{submit(t.next)}
        </form>
        <p className="after">{t.haveAccount} <A href={`${paths.login}?account=1`}>{t.login}</A></p>
        <p className="after">{uae ? t.outsideUae : t.inUae} <A href={uae ? '/signup' : '/uae/signup'}>{uae ? t.useGlobal : t.useUae}</A></p>
      </>
    ),
    code: () => (
      <>
        <h1 tabIndex={-1}>{t.checkEmail}</h1><p className="sub">{t.sentTo} <strong dir="ltr">{wait.email}</strong></p>
        <form onSubmit={verify} noValidate>{codeField}{failed}{submit(t.verify)}</form>
        <div className="row"><button type="button" className="text-btn" onClick={resend} disabled={busy}>{t.resend}</button><button type="button" className="text-btn" onClick={() => go('details')}>{t.changeEmail}</button></div>
        <p role="status" className="ok">{note}</p><p className="quiet">{t.spam}</p>
      </>
    ),
    opening: () => (<div role="status"><span className="opening" aria-hidden="true" /><h1 tabIndex={-1}>{t.opening}</h1><p className="sub">{t.openingText}</p></div>),
    ready: () => (
      <>
        <svg className="done" aria-hidden="true" width="76" height="76" viewBox="0 0 76 76"><circle cx="38" cy="38" r="38" fill="#d8f1ed" /><path d="M23 39l11 11 20-23" fill="none" stroke="#00776d" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <h1 tabIndex={-1}>{whole(t.ready)}</h1><p className="sub">{t.readyText}</p>
        <A className="btn btn-green btn-full" href="/dashboard">{t.openDashboard}</A>
        {(contact.customerApp || contact.riderApp) && <h2>{t.getApps}</h2>}
        {[[t.customerApp, contact.customerApp], [t.riderApp, contact.riderApp]].filter(([, href]) => href).map(([label, href]) => <div className="line" key={label}><span>{label}</span><A href={href}>{t.download}</A></div>)}
      </>
    ),
    login: () => (
      <>
        <h1 tabIndex={-1}>{whole(heading)}</h1><p className="sub">{block.text}</p>
        <form onSubmit={logIn}>
          <Field id="li-email" label={t.loginEmail} type="email" dir="ltr" required autoComplete="username" value={form.email} onChange={set('email')} />
          <Password id="li-pass" label={t.password} t={t} autoComplete="current-password" value={form.password} onChange={set('password')} />
          <button type="button" className="text-btn forgot" onClick={() => go('forgot')}>{t.forgot}</button>
          {failed}{submit(t.login)}
        </form>
        <p className="after">{t.newHere} <A href={paths.demo}>{t.demo.book}</A></p>
        {contact.storePanel && <p className="after">{t.storeTitle} <a href={storeLogin(site, lang)}>{t.storeOpen}</a></p>}
      </>
    ),
    forgot: () => (
      <>
        <h1 tabIndex={-1}>{t.forgotTitle}</h1><p className="sub">{t.forgotText}</p>
        <form onSubmit={forgot}><Field id="fp-email" label={t.workEmail} type="email" dir="ltr" required autoComplete="username" value={form.email} onChange={set('email')} />{failed}{submit(t.sendCode)}</form>
        <div className="row">{start === 'login' ? <button type="button" className="text-btn" onClick={() => go('login')}>{t.backLogin}</button> : <A className="text-btn" href={`${paths.login}?account=1`}>{t.backLogin}</A>}</div>
      </>
    ),
    reset: () => (
      <>
        <h1 tabIndex={-1}>{t.resetTitle}</h1><p className="sub">{t.resetSent} <strong dir="ltr">{wait.email}</strong></p>
        <form onSubmit={reset}>{codeField}<Password id="fp-pass" label={t.choosePassword} hint={t.passwordHint} t={t} autoComplete="new-password" minLength={8} maxLength={72} value={form.password} onChange={set('password')} />{failed}{submit(t.savePassword)}</form>
        <div className="row"><button type="button" className="text-btn" onClick={() => go('forgot')}>{t.changeEmail}</button></div><p className="quiet">{t.spam}</p>
      </>
    ),
  };

  return (
    <div className="auth">
      <div className="auth-form">
        <div className="auth-top"><A href={site.sites[variant].home}><img src="/images/nclean-logo.png" width="160" height="35" alt="NClean" /></A>{other && <A className="pill" href={other} lang={lang === 'ar' ? 'en' : 'ar'}>{lang === 'ar' ? 'English' : 'العربية'}</A>}</div>
        <main id="main" ref={box} className={step === 'details' ? 'signup-card' : undefined}><div key={step} className={step === start ? undefined : 'step'}>{leaving ? <p className="sub" role="status">{t.wait}</p> : steps[step]()}</div></main>
      </div>
    </div>
  );
}
