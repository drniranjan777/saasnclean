import React, { createContext, useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { inline, parse, safeHref } from './rich.js';

/** { site, page, year, variant ('global'|'uae'|'uae-ar'), lang } of the page on the screen */
export const PageContext = createContext(null);
export const usePage = () => useContext(PageContext);

/** Motion of the whole page: off with the "Pause animation" button, and for people who ask their device for less motion */
export const MotionContext = createContext({ paused: false, setPaused: () => {}, still: false });
export const useMotion = () => useContext(MotionContext);
export const useReducedMotion = () => {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const q = matchMedia('(prefers-reduced-motion: reduce)');
    const read = () => setOn(q.matches);
    read(); q.addEventListener('change', read);
    return () => q.removeEventListener('change', read);
  }, []);
  return on;
};

/** A link: inside the website without loading the page again, to another website in a new tab */
export const A = ({ href, children, ...rest }) => {
  const to = safeHref(href);
  if (!to) return <span {...rest}>{children}</span>;
  if (to.startsWith('/')) return <Link to={to} {...rest}>{children}</Link>;
  return <a href={to} {...(/^https?:/i.test(to) && { target: '_blank', rel: 'noopener' })} {...rest}>{children}</a>;
};

const Inline = ({ text }) => inline(text).map((p, i) => (p.bold ? <strong key={i}>{p.bold}</strong> : p.link ? <A key={i} href={p.href}>{p.link}</A> : <React.Fragment key={i}>{p.text}</React.Fragment>));
export const useValues = () => usePage().site.settings.contact;
export const Rich = ({ text }) => {
  const values = useValues();
  return parse(text, values).map((p, i) => {
    if (p.list) return <ul key={i}>{p.list.map((l, j) => <li key={j}><Inline text={l} /></li>)}</ul>;
    if (p.heading) return <h3 key={i}>{p.heading}</h3>;
    return <p key={i}>{p.lines.map((l, j) => <React.Fragment key={j}>{j > 0 && <br />}<Inline text={l} /></React.Fragment>)}</p>;
  });
};
