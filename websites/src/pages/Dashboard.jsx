import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { A, usePage } from '../lib/context.jsx';
import { api, signedIn } from '../lib/api.js';
import { D } from '../lib/dash-text.js';
import { EMIRATES_AR, T, serverText } from '../lib/text.js';
import { Check, Garment } from '../components/Icons.jsx';
import { Field, Password } from './Auth.jsx';

const TABS = ['orders', 'pickups', 'customers', 'partners', 'stores', 'settings'];

/** The 7-day trial: one store's orders, kept on the server */
export default function Dashboard() {
  const { site } = usePage(); const nav = useNavigate(); const navRef = useRef(nav); navRef.current = nav; const navigate = useCallback((...a) => navRef.current(...a), []);
  const [opening, setOpening] = useState(false); const [me, setMe] = useState(null); const [work, setWork] = useState(null); const [tab, setTab] = useState('orders'); const [toast, setToast] = useState(null); const [failed, setFailed] = useState('');
  const lang = me?.language === 'ar' ? 'ar' : 'en'; const d = D[lang]; const home = me?.country === 'AE' ? (lang === 'ar' ? 'uae-ar' : 'uae') : 'global';
  const paths = { global: '/login', uae: '/uae/login', 'uae-ar': '/uae/ar/login' };
  const title = useRef(null); const saving = useRef({ timer: 0, busy: false, next: null }); const clock = useRef(0);

  const say = useCallback((text, bad) => { setToast({ text, bad }); clearTimeout(clock.current); clock.current = setTimeout(() => setToast(null), 3500); }, []);
  const load = useCallback(() => {
    setFailed('');
    api('/me').then((a) => { setMe(a); setWork(a.workspace); signedIn.set(true); }).catch((e) => { if (e.status === 401) { signedIn.set(false); navigate('/login', { replace: true }); } else setFailed(e.message); });
  }, [navigate]);
  useEffect(load, [load]);
  useEffect(() => { document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'; }, [lang]);
  // One save at a time, always with the newest state
  const push = async () => {
    const s = saving.current; if (s.busy || !s.next) return; const body = s.next; s.next = null; s.busy = true;
    try { await api('/me/workspace', { method: 'PUT', body }); } catch (e) { say(serverText(lang, e.message), true); if (e.status === 401 || e.status === 402) { s.next = null; load(); } else if (!s.next && !e.status) s.next = body; } finally { s.busy = false; if (s.next) s.timer = setTimeout(push, 1500); }
  };
  const flush = useRef(push); flush.current = push;
  useEffect(() => { const leave = () => { if (document.hidden) flush.current(); }; document.addEventListener('visibilitychange', leave); return () => { document.removeEventListener('visibilitychange', leave); clearTimeout(saving.current.timer); flush.current(); }; }, []);
  const change = (fn) => { const next = fn(work); setWork(next); saving.current.next = next; clearTimeout(saving.current.timer); saving.current.timer = setTimeout(push, 350); };
  const go = (next) => { setTab(next); window.scrollTo(0, 0); setTimeout(() => title.current?.focus({ preventScroll: true })); };
  const logOut = async () => { await push(); try { await api('/logout', { method: 'POST' }); } catch { /* the cookie ends by itself */ } signedIn.set(false); navigate(site.sites[home].home); };

  const openStore = async () => { setOpening(true); try { window.location.assign((await api('/me/store', { method: 'POST' })).url); } catch (e) { say(serverText(lang, e.message), true); setOpening(false); } };

  if (failed) return <div className="dash"><main id="main" className="dash-main"><div className="dash-body"><h1>NClean</h1><p>{failed}</p><button type="button" className="btn btn-green btn-s" onClick={load}>{d.retry}</button></div></main></div>;
  if (!me) return <div className="dash"><nav className="dash-nav" /><main className="dash-main" aria-busy="true" /></div>;

  const own = !!(me.storeOpens || me.trialCode || me.companyCode); // their orders are in a store of their own, not here
  const tabs = own ? ['plans', 'settings'] : TABS; const at = own && !tabs.includes(tab) ? 'plans' : tab;
  const ended = me.trial.ended; const contact = site.settings.contact;
  const money = (n) => `${me.symbol ? `${me.symbol} ` : ''}${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  const total = (o) => o.items.reduce((s, i) => s + i.qty * i.price, 0); const items = (o) => o.items.map((i) => `${i.name} × ${i.qty}`).join(', ');
  const add = (o) => change((w) => ({ ...w, next: w.next + 1, orders: [{ id: `NC-${w.next}`, stage: 0, at: new Date().toISOString(), partner: w.partners[0]?.name || '', ...o }, ...w.orders].slice(0, 100) }));
  const testOrder = () => { const n = work.next; const p = work.prices; add({ customer: d.names[n % d.names.length], phone: '', place: d.places[n % d.places.length], slot: d.slots[n % 2], items: p.length ? [0, 1].slice(0, Math.min(2, p.length)).map((k) => ({ ...p[(n + k) % p.length], qty: 1 + ((n + k) % 4) })) : [{ name: d.shirt, qty: 3, price: 0 }] }); };
  const edit = (id, more) => change((w) => ({ ...w, orders: w.orders.map((o) => (o.id === id ? { ...o, ...more } : o)) }));
  const Stage = ({ o }) => <button type="button" className={`stage s${o.stage}`} disabled={ended || o.stage > 3} onClick={() => edit(o.id, { stage: o.stage + 1 })} aria-label={`${o.id}, ${d.stages[o.stage]}. ${o.stage < 4 ? d.move : ''}`}>{d.stages[o.stage]}</button>;
  const view = { own, me, setMe, work, change, d, lang, ended, money, total, items, add, edit, Stage, testOrder, go, say, contact, site, load };
  const Tab = { orders: Orders, pickups: Pickups, customers: Customers, partners: Partners, stores: Stores, settings: Settings, plans: Plans }[at];
  return (
    <div className="dash" dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang}>
      <nav className="dash-nav" aria-label={d.dashboard}>
        <A className="dash-logo" href={site.sites[home].home}><img src="/images/nclean-logo.png" width="140" height="31" alt="NClean" /></A>
        {tabs.map((k) => <button key={k} type="button" onClick={() => go(k)} {...(at === k && { 'aria-current': 'page' })}>{d.tabs[k] || d.plans}</button>)}
        <button type="button" className="out" onClick={logOut}>{d.logOut}</button>
      </nav>
      <main id="main" className="dash-main">
        <div className={`trial-bar ${ended ? 'ended' : ''}`}>
          {me.companyCode ? <><span>{d.storeReady} <strong dir="ltr">{me.companyCode}</strong></span></>
            : <><span>{ended ? <strong>{d.ended}</strong> : <><strong>{d.days(me.trial.daysLeft)}</strong> {d.inTrial}</>}</span><button type="button" className="text-btn" onClick={() => go('plans')}>{d.talk}</button></>}
          {me.storeOpens && <button type="button" className="btn btn-green btn-s" disabled={opening} onClick={openStore}>{opening ? T[lang].opening : T[lang].openStore}</button>}
        </div>
        <div className="dash-body"><h1 ref={title} tabIndex={-1} style={{ outline: 0 }}>{at === 'orders' ? d.welcome : at === 'plans' ? d.plans : d.tabs[at]}</h1><Tab v={view} /></div>
      </main>
      {toast && <p role="status" className={`toast ${toast.bad ? 'bad' : ''}`}>{toast.text}</p>}
    </div>
  );
}

const Empty = ({ text, children }) => <div className="empty"><Garment icon="shirt" size={84} /><p>{text}</p>{children}</div>;

const Orders = ({ v }) => {
  const { work: w, d, ended, contact, go, change, say } = v; const [form, setForm] = useState(false);
  const share = () => { if (navigator.share) navigator.share({ title: v.me.laundry, url: contact.customerApp }).catch(() => {}); else navigator.clipboard?.writeText(contact.customerApp).then(() => say(d.copied)).catch(() => say(contact.customerApp)); if (!ended) change((x) => ({ ...x, shared: true })); };
  const tasks = [[d.tasks[0], w.prices.length > 0, () => go('settings')], [d.tasks[1], w.partners.length > 0, () => go('partners')], ...(contact.customerApp ? [[d.tasks[2], w.shared, share]] : []), [d.tasks[3], w.orders.length > 0, () => !ended && v.testOrder()]];
  return (
    <div className="panes">
      <section className="pane"><h2>{d.setUp}</h2><p className="quiet" style={{ margin: '4px 0 12px' }}>{d.done(tasks.filter((t) => t[1]).length, tasks.length)}</p>
        {tasks.map(([label, yes, act]) => <button key={label} type="button" className={`task ${yes ? 'yes' : ''}`} onClick={act}><i>{yes && <Check color="#fff" />}</i><span>{label}{yes && <span className="sr"> ({d.isDone})</span>}</span></button>)}
      </section>
      <section className="pane big-pane">
        <div className="pane-top"><h2>{d.orders}</h2><div className="item-end"><button type="button" className="btn btn-line btn-s" disabled={ended} onClick={() => setForm(!form)} aria-expanded={form}>{d.newOrder}</button><button type="button" className="btn btn-green btn-s" disabled={ended} onClick={v.testOrder}>{d.testOrder}</button></div></div>
        {form && <OrderForm v={v} close={() => setForm(false)} />}
        {!w.orders.length ? <Empty text={d.noOrders} /> : w.orders.map((o) => <div key={o.id} className="item"><div><strong>{o.id} · {o.customer}</strong><small>{v.items(o)}{v.total(o) > 0 && ` · ${v.money(v.total(o))}`}</small></div><v.Stage o={o} /></div>)}
      </section>
    </div>
  );
};

const OrderForm = ({ v, close }) => {
  const { work: w, d } = v; const list = w.prices.length ? w.prices : [{ name: d.shirt, price: 0 }];
  const [f, setF] = useState({ customer: '', phone: '', place: '', slot: d.slots[0] }); const [qty, setQty] = useState({}); const [bad, setBad] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = (e) => { e.preventDefault(); const items = list.map((p, i) => ({ ...p, qty: Number(qty[i]) || 0 })).filter((i) => i.qty > 0).slice(0, 20); if (!items.length) { setBad(true); return; } v.add({ ...f, items }); close(); };
  return (
    <form className="form" onSubmit={save}>
      <div className="two"><Field id="o-name" label={d.customer} required maxLength={60} value={f.customer} onChange={set('customer')} /><Field id="o-tel" label={d.mobile} type="tel" dir="ltr" maxLength={25} value={f.phone} onChange={set('phone')} /></div>
      <div className="two"><Field id="o-place" label={d.address} maxLength={120} value={f.place} onChange={set('place')} /><Field id="o-slot" label={d.pickupTime}><select id="o-slot" value={f.slot} onChange={set('slot')}>{d.slots.map((s) => <option key={s}>{s}</option>)}</select></Field></div>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className="quiet">{d.garments}</legend><div className="two" style={{ marginTop: 8 }}>{list.map((p, i) => <Field key={i} id={`o-q${i}`} label={`${p.name}${p.price ? ` · ${v.money(p.price)}` : ''}`} type="number" min="0" max="999" inputMode="numeric" placeholder="0" value={qty[i] ?? ''} onChange={(e) => { setBad(false); setQty({ ...qty, [i]: e.target.value }); }} />)}</div></fieldset>
      {bad && <p className="error" role="alert">{d.needGarment}</p>}
      <div className="item-end"><button className="btn btn-green btn-s" type="submit">{d.saveOrder}</button><button className="text-btn" type="button" onClick={close}>{d.cancel}</button></div>
    </form>
  );
};

const Pickups = ({ v }) => {
  const { work: w, d } = v; const list = w.orders.filter((o) => [0, 3].includes(o.stage));
  return <div className="panes"><section className="pane">{!list.length ? <Empty text={d.noPickups} /> : list.map((o) => (
    <div key={o.id} className="item"><div><strong>{o.stage === 0 ? d.pickup : d.delivery}: {o.customer}</strong><small>{[o.id, o.place, o.stage === 0 && o.slot].filter(Boolean).join(' · ')}</small></div>
      <div className="item-end">{w.partners.length > 0 && <><label className="sr" htmlFor={`p-${o.id}`}>{d.partner}</label><select id={`p-${o.id}`} disabled={v.ended} value={o.partner} onChange={(e) => v.edit(o.id, { partner: e.target.value })}><option value="">{d.noPartner}</option>{w.partners.map((p) => <option key={p.name}>{p.name}</option>)}</select></>}
        <button type="button" className="btn btn-green btn-s" disabled={v.ended} onClick={() => v.edit(o.id, { stage: o.stage + 1 })}>{o.stage === 0 ? d.markPicked : d.markDelivered}</button></div></div>
  ))}</section></div>;
};

const Customers = ({ v }) => {
  const { work: w, d } = v; const by = new Map(); w.orders.forEach((o) => { const c = by.get(o.customer) || { name: o.customer, phone: '', orders: 0, spent: 0 }; c.orders += 1; c.spent += v.total(o); c.phone = c.phone || o.phone; by.set(o.customer, c); });
  return <div className="panes"><section className="pane">{!by.size ? <Empty text={d.noCustomers} /> : [...by.values()].map((c) => <div key={c.name} className="item"><div><strong>{c.name}</strong>{c.phone && <small dir="ltr">{c.phone}</small>}</div><span>{d.orderCount(c.orders)}{c.spent > 0 && ` · ${v.money(c.spent)}`}</span></div>)}</section></div>;
};

const Partners = ({ v }) => {
  const { work: w, d } = v; const [f, setF] = useState({ name: '', phone: '' });
  const add = (e) => { e.preventDefault(); const name = f.name.trim(); if (!name || w.partners.some((p) => p.name === name)) return; v.change((x) => ({ ...x, partners: [...x.partners, { name, phone: f.phone.trim() }] })); setF({ name: '', phone: '' }); };
  return (
    <div className="panes">
      <section className="pane"><h2>{d.addPartner}</h2><form className="form" onSubmit={add}><Field id="r-name" label={d.name} required maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /><Field id="r-tel" label={d.mobile} type="tel" dir="ltr" maxLength={25} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /><button className="btn btn-green btn-s" type="submit" disabled={v.ended || w.partners.length >= 10}>{d.add}</button></form></section>
      <section className="pane big-pane">{!w.partners.length ? <Empty text={d.noPartners} /> : w.partners.map((p) => <div key={p.name} className="item"><div><strong>{p.name}</strong><small dir="ltr">{p.phone}</small></div><div className="item-end"><span className="quiet">{d.openStops(w.orders.filter((o) => o.partner === p.name && [0, 3].includes(o.stage)).length)}</span><button type="button" className="x" disabled={v.ended} aria-label={`${d.remove} ${p.name}`} onClick={() => v.change((x) => ({ ...x, partners: x.partners.filter((q) => q !== p), orders: x.orders.map((o) => (o.partner === p.name && o.stage < 4 ? { ...o, partner: '' } : o)) }))}>×</button></div></div>)}</section>
    </div>
  );
};

const Stores = ({ v }) => {
  const { me, d, work: w, lang } = v; const today = w.orders.filter((o) => new Date(o.at).toDateString() === new Date().toDateString());
  return <div className="panes"><section className="pane"><div className="item" style={{ border: 0, margin: 0, padding: 0 }}><div><strong style={{ fontSize: 21 }}>{me.laundry}</strong><small>{[lang === 'ar' ? EMIRATES_AR[me.region] : me.region, lang === 'ar' && me.country === 'AE' ? 'الإمارات' : me.countryName].filter(Boolean).join(lang === 'ar' ? '، ' : ', ')}</small></div><span>{d.today(today.length)}</span></div><p className="quiet" style={{ marginTop: 18 }}>{d.oneStore}</p><button type="button" className="text-btn" onClick={() => v.go('plans')}>{d.talk}</button></section></div>;
};

const Settings = ({ v }) => {
  const { me, d, work: w, lang, site } = v; const t = T[lang]; const [row, setRow] = useState({ name: '', price: '' });
  const dial = `+${site.countries[me.country].dial}`; const [f, setF] = useState({ name: me.name, laundry: me.laundry, region: me.region || '', phone: me.phone.startsWith(dial) ? me.phone.slice(dial.length) : me.phone }); const [p, setP] = useState({ current: '', password: '' }); const [error, setError] = useState({});
  const send = (key, path, body, done) => async (e) => { e.preventDefault(); setError({}); try { const a = await api(path, { method: 'PUT', body }); v.setMe(a); v.say(d.saved); done?.(); } catch (err) { setError({ [key]: serverText(lang, err.message) }); } };
  const setPrice = (i, more) => v.change((x) => ({ ...x, prices: x.prices.map((q, k) => (k === i ? { ...q, ...more } : q)) }));
  const add = (e) => { e.preventDefault(); if (!row.name.trim()) return; v.change((x) => ({ ...x, prices: [...x.prices, { name: row.name.trim(), price: Number(row.price) || 0 }] })); setRow({ name: '', price: '' }); };
  return (
    <div className="panes">
      {!v.own && <section className="pane big-pane"><h2>{d.priceList}{me.symbol && ` (${me.symbol})`}</h2>
        {!w.prices.length && <p style={{ margin: '10px 0' }}>{d.priceHelp} <button type="button" className="text-btn" disabled={v.ended} onClick={() => v.change((x) => ({ ...x, prices: d.common.map((name) => ({ name, price: 0 })) }))}>{d.fill}</button></p>}
        <div className="lines" style={{ marginTop: 16 }}>{w.prices.map((q, i) => <div key={i} className="price-row"><input aria-label={d.garment} disabled={v.ended} maxLength={60} value={q.name} onChange={(e) => setPrice(i, { name: e.target.value })} /><input aria-label={`${q.name}: ${d.price}`} disabled={v.ended} type="number" min="0" step="any" inputMode="decimal" value={q.price || ''} placeholder="0" onChange={(e) => setPrice(i, { price: Number(e.target.value) || 0 })} /><button type="button" className="x" disabled={v.ended} aria-label={`${d.remove} ${q.name}`} onClick={() => v.change((x) => ({ ...x, prices: x.prices.filter((_, k) => k !== i) }))}>×</button></div>)}
          <form className="price-row" onSubmit={add}><input aria-label={d.garment} placeholder={d.garment} maxLength={60} value={row.name} onChange={(e) => setRow({ ...row, name: e.target.value })} /><input aria-label={d.price} placeholder={d.price} type="number" min="0" step="any" inputMode="decimal" value={row.price} onChange={(e) => setRow({ ...row, price: e.target.value })} /><button type="submit" className="x" disabled={v.ended || w.prices.length >= 60} aria-label={d.add}>+</button></form></div>
      </section>}
      <section className="pane"><h2>{d.account}</h2><form className="form" onSubmit={send('me', '/me', f)}><Field id="m-name" label={t.name} required maxLength={100} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /><Field id="m-shop" label={t.laundry} required maxLength={120} value={f.laundry} onChange={(e) => setF({ ...f, laundry: e.target.value })} />
        {me.country === 'AE' && <Field id="m-place" label={t.emirate}><select id="m-place" value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })}>{site.emirates.map((e) => <option key={e} value={e}>{lang === 'ar' ? EMIRATES_AR[e] : e}</option>)}</select></Field>}
        <Field id="m-tel" label={t.mobile}><div className="tel" dir="ltr"><span>{dial}</span><input id="m-tel" type="tel" required value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div></Field><p className="quiet" dir="ltr" style={{ textAlign: 'start' }}>{me.email}</p>{error.me && <p className="error" role="alert">{error.me}</p>}<button className="btn btn-green btn-s" type="submit">{d.save}</button></form>
        <h2 style={{ marginTop: 32 }}>{d.changePassword}</h2><form className="form" onSubmit={send('pass', '/me/password', p, () => setP({ current: '', password: '' }))}><Password id="m-old" label={d.currentPassword} t={t} autoComplete="current-password" value={p.current} onChange={(e) => setP({ ...p, current: e.target.value })} /><Password id="m-new" label={t.choosePassword} hint={t.passwordHint} t={t} autoComplete="new-password" minLength={8} maxLength={72} value={p.password} onChange={(e) => setP({ ...p, password: e.target.value })} />{error.pass && <p className="error" role="alert">{error.pass}</p>}<button className="btn btn-line btn-s" type="submit">{d.changePassword}</button></form>
      </section>
    </div>
  );
};

const Plans = ({ v }) => {
  const { me, d, lang, contact } = v; const t = T[lang]; const digits = contact.whatsapp.replace(/\D/g, '');
  const ask = async (period) => { try { v.setMe(await api('/me/plan', { method: 'POST', body: { period } })); v.say(d.asked); } catch (e) { v.say(serverText(lang, e.message), true); } };
  const Ask = ({ period }) => <button type="button" className="btn btn-green btn-s" disabled={me.planAsked === period} onClick={() => ask(period)}>{me.planAsked === period ? d.asked2 : d.wantPlan}</button>;
  return (
    <>
      <p style={{ marginTop: 8, maxWidth: 620 }}>{d.plansText}</p>
      <div className="panes">{me.plans.map((p) => <section key={p.period} className="pane"><h2>{p.period === 'yearly' ? d.yearly : d.monthly}</h2><p className="amount"><span dir="ltr">{p.symbol} {Number(p.price).toLocaleString('en-US')}</span> <small>{p.period === 'yearly' ? t.perYear : t.perMonth}</small></p><p className="tax">{p.taxPercent > 0 ? t.plusTax(p.taxName, p.taxPercent) : t.noTax}</p><Ask period={p.period} /></section>)}
        {!me.plans.length && <section className="pane"><p style={{ marginBottom: 16 }}>{d.noPlans}</p><Ask period="talk" /></section>}</div>
      {(contact.email || digits) && <p style={{ marginTop: 24 }}>{contact.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}{contact.email && digits && ' · '}{digits && <a href={`https://wa.me/${digits}`} target="_blank" rel="noopener">WhatsApp <span dir="ltr">{contact.whatsapp}</span></a>}</p>}
      {!v.own && <button type="button" className="text-btn" onClick={() => v.go('orders')}>{d.back}</button>}
    </>
  );
};
