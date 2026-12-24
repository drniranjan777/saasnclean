import React, { useEffect, useRef } from 'react';
import { useMotion } from '../lib/context.jsx';

/** A small filmed-looking scene. The picture is there at once; the moving one is loaded when it is about to be seen. */
const Scene = ({ name }) => {
  const box = useRef(null); const { still } = useMotion(); const live = useRef(null);
  const stillNow = useRef(still); stillNow.current = still;
  useEffect(() => {
    let gone = false; const el = box.current;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const view = new IntersectionObserver((entries) => {
      const seen = entries[entries.length - 1].isIntersecting;
      if (live.current) { live.current.seen(seen); return; }
      if (!seen || el.dataset.asked) return;
      el.dataset.asked = '1';
      import('../visuals/stage.js').then(({ queue }) => queue(name, el.querySelector('canvas'), () => el.classList.add('on'), () => !gone)).then((made) => {
        if (gone) { made?.stop(); return; }
        live.current = made;
        live.current?.pause(stillNow.current);
      }).catch(() => { /* no 3D here: the picture stays */ });
    }, { rootMargin: '200px' });
    view.observe(el);
    return () => { gone = true; view.disconnect(); live.current?.stop(); live.current = null; delete el.dataset.asked; el.classList.remove('on'); };
  }, [name]);
  useEffect(() => { live.current?.pause(still); }, [still]);
  return <div className="scene" ref={box} aria-hidden="true"><img src={`/images/scene-${name}.webp`} alt="" loading="lazy" /><canvas /></div>;
};

export const Journey = ({ b, H }) => (
  <section id={b.anchor || undefined} className="wrap block">
    <H className="h2">{b.heading}</H>
    <ol className="steps">{b.steps.map((s, i) => <li key={i} className={s.scene === 'washer' ? 'wide-step' : ''}><Scene name={s.scene} /><h3>{s.title}</h3><p>{s.text}</p></li>)}</ol>
  </section>
);
