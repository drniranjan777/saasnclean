import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { MotionContext, PageContext, useReducedMotion } from './lib/context.jsx';
import { api } from './lib/api.js';
import { headOf } from './lib/head.js';
import { Header, Footer } from './components/Frame.jsx';
import { Blocks } from './blocks/Blocks.jsx';
import Article from './pages/Article.jsx';
import Auth from './pages/Auth.jsx';
import Demo from './pages/Demo.jsx';
import NotFound from './pages/NotFound.jsx';

const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const APP_PATHS = ['/dashboard', '/reset-password'];
export const isAppPath = (path) => APP_PATHS.includes(path);

const applyHead = (data) => {
  document.head.querySelectorAll('[data-head]').forEach((e) => e.remove());
  for (const [name, attrs, text] of headOf(data)) {
    if (name === 'title') { document.title = text; continue; }
    const el = document.createElement(name);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    el.setAttribute('data-head', '');
    if (text !== undefined) el.textContent = text;
    document.head.append(el);
  }
};

export default function App({ data }) {
  const location = useLocation(); const navigate = useNavigate(); const type = useNavigationType();
  const [shown, setShown] = useState(data); // the page on the screen: it stays until the next one has come
  const [loading, setLoading] = useState(false);
  const [paused, setPaused] = useState(false);
  const reduced = useReducedMotion();
  const [here, setHere] = useState(false); useEffect(() => setHere(true), []); // the dashboard is only made in the browser
  const first = useRef(true);

  useEffect(() => {
    const path = location.pathname.replace(/\/+$/, '') || '/';
    if (path === shown.path) { setLoading(false); return undefined; }
    let gone = false;
    const show = (page) => { if (!gone) { setShown((s) => ({ ...s, path, page })); setLoading(false); } };
    if (isAppPath(path)) { show(null); return undefined; }
    setLoading(true);
    api(`/page?path=${encodeURIComponent(path)}`).then((page) => { if (page.redirect) navigate(page.redirect, { replace: true }); else show(page); })
      .catch((e) => { if (e.status === 404) show(null); else if (!gone) window.location.assign(location.pathname + location.hash); });
    return () => { gone = true; };
  }, [location.pathname, shown.path]); // eslint-disable-line react-hooks/exhaustive-deps

  const { site, page, path } = shown;
  const variant = page?.site || 'global';
  const info = site.sites[variant];
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    applyHead(shown);
    document.documentElement.lang = info.lang; document.documentElement.dir = info.dir;
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps

  // To the part named in the address, or to the top of a new page (Back keeps its place)
  useEffect(() => {
    if ((location.pathname.replace(/\/+$/, '') || '/') !== path) return;
    const at = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (at) at.scrollIntoView();
    else if (!location.hash && type !== 'POP') window.scrollTo({ top: 0, behavior: 'instant' });
  }, [path, location.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const context = useMemo(() => ({ ...shown, variant, lang: info.lang }), [shown, variant, info.lang]);
  const motion = useMemo(() => ({ paused, setPaused, still: paused || reduced }), [paused, reduced]);
  const form = page?.doc.blocks.find((b) => ['demo', 'signup', 'login'].includes(b.type) && !b.hidden);

  let body;
  if (path === '/dashboard') body = here ? <Suspense fallback={<div className="dash" />}><Dashboard /></Suspense> : <div className="dash" />;
  else if (path === '/reset-password') body = <Auth key="reset" start="forgot" />;
  else if (form?.type === 'demo') body = <Demo key={page.path} block={form} />;
  else if (form) body = <Auth key={page.path} start={form.type === 'login' ? 'login' : 'details'} block={form} />;
  else {
    body = (
      <>
        <Header />
        <main id="main">{!page ? <NotFound /> : page.kind === 'post' ? <Article /> : <Blocks blocks={page.doc.blocks} />}</main>
        <Footer />
      </>
    );
  }
  return (
    <PageContext.Provider value={context}>
      <MotionContext.Provider value={motion}>
        <div className={`nc site-${variant}`} data-still={paused ? 'yes' : 'no'} dir={info.dir} lang={info.lang}>
          {loading && <div className="loading" role="progressbar" aria-label="Loading" />}
          {page?.preview && <div className="preview">Preview: this draft is not on the website yet</div>}
          {body}
        </div>
      </MotionContext.Provider>
    </PageContext.Provider>
  );
}
