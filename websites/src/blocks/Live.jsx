import React, { useEffect, useRef, useState } from 'react';
import { A, useMotion } from '../lib/context.jsx';
import { Garment } from '../components/Icons.jsx';
import { Water } from '../visuals/Water.jsx';

/** Counts on while the block is on the screen; stands still when paused */
const useTick = (ref, ms = 2200) => {
  const { still } = useMotion(); const [tick, setTick] = useState(0);
  useEffect(() => {
    if (still) return undefined;
    let seen = false; const view = new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; }); view.observe(ref.current);
    const timer = setInterval(() => { if (seen && !document.hidden) setTick((n) => n + 1); }, ms);
    return () => { clearInterval(timer); view.disconnect(); };
  }, [still, ms]); // eslint-disable-line react-hooks/exhaustive-deps
  return tick;
};

const KPI = [[18, 26, 11], [17, 27, 11], [17, 26, 12], [18, 26, 11]];
const FIRST = [0, 2, 3, 4]; const QTY = [3, 5, 2, 4];
const at = (list, i, or = '') => (list.length ? list[i % list.length] : or);

/** Each beat one order moves to its next stage; a delivered one makes room for a new one */
const Board = ({ b, tick }) => (
  <div className="board">
    <div className="board-top"><strong>{b.title}</strong><span>{b.store}</span></div>
    <div className="kpis">{b.counters.map((c, i) => <div key={i}><b>{KPI[tick % 4][i]}</b><span>{c}</span></div>)}</div>
    <div className="orders">
      {FIRST.map((first, i) => {
        const n = first + Math.floor((tick + 3 - i) / 4); const loop = Math.floor(n / 5); const moved = tick > 0 && (tick + 3 - i) % 4 === 0;
        return (
          <div key={i} className={`order ${moved ? 'moved' : ''}`}>
            <div><strong>{at(b.names, i + loop * 4)}</strong><small dir="ltr">NC-{1042 - i + loop * 4}</small></div>
            <span>{at(b.items, i + loop)} × {QTY[(i + loop) % 4]}</span>
            <em className={`stage s${n % 5}`}>{at(b.statuses, n % 5)}</em>
          </div>
        );
      })}
    </div>
  </div>
);

export const Hero = ({ b, H }) => {
  const ref = useRef(null); const card = useRef(null); const tick = useTick(ref); const { paused, setPaused, still } = useMotion();
  const tilt = (e) => {
    if (still || e.pointerType !== 'mouse') return;
    const r = ref.current.getBoundingClientRect();
    card.current.style.transform = `perspective(1300px) rotateY(${((e.clientX - r.left) / r.width - .5) * 9}deg) rotateX(${(.5 - (e.clientY - r.top) / r.height) * 7}deg)`;
  };
  return (
    <section id={b.anchor || undefined} className="hero" ref={ref} onPointerMove={tilt} onPointerLeave={() => { card.current.style.transform = 'none'; }}>
      <div className="wrap">
        <div className="hero-text">
          <H>{b.heading}</H><p className="hero-lead">{b.text}</p>
          <div className="buttons">{b.primaryLabel && <A className="btn btn-white" href={b.primaryHref}>{b.primaryLabel}</A>}{b.secondaryLabel && <A className="btn btn-ghost" href={b.secondaryHref}>{b.secondaryLabel}</A>}</div>
          {b.note && <p className="hero-note">{b.note}</p>}
        </div>
        <div className="hero-board">
          <div ref={card} className="tilt"><Board b={b.board} tick={tick} /></div>
          <div className="board-note"><span>{b.board.note}</span><button type="button" aria-pressed={paused} onClick={() => setPaused(!paused)}>{paused ? b.board.play : b.board.pause}</button></div>
        </div>
      </div>
      <Water />
    </section>
  );
};

export const Features = ({ b, H }) => {
  const ref = useRef(null); const phase = useTick(ref) % 4; const c = b.customer; const r = b.rider;
  return (
    <section id={b.anchor || undefined} className="wrap block" ref={ref}>
      <H className="h2">{b.heading}</H>
      <div className="cards-2">
        <article className="app sky reveal"><div><h3>{c.title}</h3><p>{c.text}</p></div>
          <div className="device"><div className="screen">
            <h4>{c.screenTitle}</h4>
            {c.items.map((i, n) => <div key={n} className="garment"><Garment icon={i.icon} /><div><strong>{i.name}</strong><small>{i.detail}</small></div><b className={n === 0 && phase === 1 ? 'hit' : ''}>{n === 0 && phase > 0 ? i.qty + 1 : i.qty}</b></div>)}
            <div className="pickup"><span>{c.pickupLabel}</span><strong>{c.pickupValue}</strong></div>
            <div className={`fake-btn ${phase === 2 ? 'press' : ''} ${phase === 3 ? 'placed' : ''}`}>{phase === 3 ? c.buttonDone : c.button}</div>
          </div></div>
        </article>
        <article className="app mint reveal"><div><h3>{r.title}</h3><p>{r.text}</p></div>
          <div className="device"><div className="screen">
            <h4>{r.screenTitle}</h4>
            {r.stops.map((s, n) => <div key={n} className="stop"><i className={`${n % 2 ? 'blue' : ''} ${n < phase ? 'full' : ''}`} /><div><strong>{s.kind}</strong><small>{s.place}</small></div><small>{s.time}</small></div>)}
            <div className="fake-btn">{r.button}</div>
          </div></div>
        </article>
      </div>
    </section>
  );
};

export const Dashboard = ({ b }) => {
  const ref = useRef(null); const tick = useTick(ref); const most = Math.max(1, ...b.stores.map((s) => s.orders));
  return (
    <section id={b.anchor || undefined} className="wrap stores-wrap" ref={ref}>
      <article className="stores reveal">
        <div><h3>{b.title}</h3><p>{b.text}</p>{b.moreTitle && <h4>{b.moreTitle}</h4>}<p>{b.moreText}</p></div>
        <div className="bars"><strong>{b.boardTitle}</strong>
          {b.stores.map((s, i) => { const n = s.orders + (i ? Math.floor((tick + i) / 3) % 9 : 0); return <div key={i}><b>{s.name}</b><span>{b.ordersLabel.replace('{n}', n)}</span><i aria-hidden="true"><i style={{ width: `${Math.min(100, Math.round((n / most) * 100))}%` }} /></i></div>; })}
        </div>
      </article>
    </section>
  );
};
