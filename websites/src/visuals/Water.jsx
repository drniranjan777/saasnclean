import React, { useEffect, useRef } from 'react';
import { useMotion } from '../lib/context.jsx';
import { bubbleSprites } from './bubble.js';

/**
 * Water with soap bubbles along the bottom of a dark section. The still drawing below is what the server sends; the
 * moving water is drawn over it: several swells of different length and speed added together, so it never repeats.
 */
const LAYERS = [
  { y: 62, k: [[.0042, .55, 15], [.0091, -.8, 7], [.021, 1.3, 2.6]], from: '#0b6fbb', to: '#0a5da3', shine: 'rgba(120,205,255,.5)' },
  { y: 84, k: [[.0051, -.62, 14], [.0112, .9, 6], [.026, -1.5, 2.2]], from: '#18b4f0', to: '#0580c9', shine: 'rgba(205,243,255,.85)' },
];
const EDGE = { y: 116, k: [[.0056, .5, 12], [.0127, -.78, 5], [.03, 1.2, 1.6]] };
const level = (l, x, t) => l.k.reduce((s, [n, w, a]) => s + Math.sin(x * n + t * w + n * 900) * a, l.y);
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

export const Water = ({ edge = '#ffffff', height = 150, reach = 190 }) => {
  const box = useRef(null); const { still } = useMotion();
  const state = useRef(null);
  useEffect(() => {
    const cv = box.current.querySelector('canvas'); const g = cv.getContext('2d');
    if (!g) return undefined;
    const sprites = bubbleSprites();
    const s = state.current || (state.current = { t: 20, bubbles: [], drops: [] });
    const total = height + reach; let W = 0; let frame = 0; let seen = true; let last = 0;
    const count = () => Math.min(26, Math.round(W / 62));
    const release = (first) => {
      const r = 4 + 17 * rnd() ** 2.2;
      return { x: rnd() * W, y: reach + 84 + (first ? -rnd() * reach : 14), r, a: rnd() * 6.3, sprite: Math.floor(rnd() * 3), wob: first ? 0 : 1, age: first ? 2 : 0, end: 8 + rnd() * (reach - 40), sway: .5 + rnd(), v: 0, sp: rnd() * 6 };
    };
    const size = () => {
      const w = box.current.clientWidth; const z = Math.min(2, window.devicePixelRatio || 1);
      if (!w || (w === W && cv.width === Math.round(w * z))) return;
      W = w; cv.width = Math.round(W * z); cv.height = Math.round(total * z); g.setTransform(z, 0, 0, z, 0, 0);
      s.bubbles = s.bubbles.filter((b) => b.x < W); while (s.bubbles.length < count()) s.bubbles.push(release(true));
      s.bubbles.length = count();
    };
    const swell = (l) => { g.beginPath(); g.moveTo(0, total); for (let x = 0; x <= W + 6; x += 6) g.lineTo(x, reach + level(l, x, s.t)); g.lineTo(W, total); g.closePath(); };
    const draw = () => {
      g.clearRect(0, 0, W, total);
      LAYERS.forEach((l, i) => {
        const fill = g.createLinearGradient(0, reach + l.y - 24, 0, total); fill.addColorStop(0, l.from); fill.addColorStop(1, l.to);
        swell(l); g.fillStyle = fill; g.fill();
        // Light through the crests, and caught on the side of a swell that faces up
        g.save(); swell(l); g.clip();
        const glow = g.createLinearGradient(0, reach + l.y - 26, 0, reach + l.y + 34); glow.addColorStop(0, 'rgba(255,255,255,.26)'); glow.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = glow; g.fillRect(0, reach + l.y - 30, W, 70);
        g.lineCap = 'round'; g.strokeStyle = l.shine;
        for (let x = 0; x < W; x += 6) {
          const slope = (level(l, x + 6, s.t) - level(l, x - 6, s.t)) / 12; const lit = Math.max(0, Math.sin(x * .013 + s.t * (i ? .6 : -.4)) * .5 + .35 - slope * 1.6);
          if (lit < .04) continue;
          g.globalAlpha = Math.min(1, lit); g.lineWidth = .8 + lit * 2.4; g.beginPath(); g.moveTo(x, reach + level(l, x, s.t) + 1.2); g.lineTo(x + 6.4, reach + level(l, x + 6.4, s.t) + 1.2); g.stroke();
        }
        g.restore();
        if (i === 0) s.bubbles.forEach((b, n) => { if (n % 3 === 0) bubble(b); });
      });
      if (edge) { swell(EDGE); g.fillStyle = edge; g.fill(); }
      s.bubbles.forEach((b, n) => { if (n % 3) bubble(b); });
      g.fillStyle = 'rgba(255,255,255,.85)';
      s.drops.forEach((d) => { g.globalAlpha = Math.max(0, d.life * 2.4); g.beginPath(); g.arc(d.x, d.y, d.r, 0, 6.3); g.fill(); }); g.globalAlpha = 1;
    };
    const bubble = (b) => {
      const show = Math.min(1, b.age * 2.2); const w = b.wob * .16 * Math.sin(b.sp * 9) + .025 * Math.sin(b.sp * 3.1);
      g.save(); g.globalAlpha = show * .95; g.translate(b.x, b.y); g.rotate(.18 * Math.sin(b.sp * .5 + b.a)); g.scale(1 + w, 1 - w);
      g.drawImage(sprites[b.sprite], -b.r, -b.r, b.r * 2, b.r * 2); g.restore();
    };
    const step = (dt) => {
      s.t += dt; const wind = Math.sin(s.t * .23) * 7 + Math.sin(s.t * .61) * 4;
      s.bubbles.forEach((b, i) => {
        b.age += dt; b.sp += dt; b.wob *= 1 - 1.1 * dt;
        const up = 15 + 9 * Math.sin(b.a + b.sp * .7) + 40 / b.r; b.v += (up - b.v) * dt * 1.8;
        b.y -= b.v * dt; b.x += (wind * (.4 + 5 / b.r) + Math.sin(b.sp * b.sway + b.a) * 6) * dt;
        if (b.y < b.end || b.x < -30 || b.x > W + 30) { // it bursts into a fine spray
          if (b.y < b.end) for (let k = 0; k < Math.min(9, b.r); k += 1) { const a = rnd() * 6.3; s.drops.push({ x: b.x + Math.cos(a) * b.r, y: b.y + Math.sin(a) * b.r, vx: Math.cos(a) * 34, vy: Math.sin(a) * 26, r: .4 + rnd() * .7, life: .4 }); }
          s.bubbles[i] = release(false);
        }
      });
      s.drops.forEach((d) => { d.life -= dt; d.vy += 120 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.vx *= 1 - 3 * dt; }); s.drops = s.drops.filter((d) => d.life > 0);
    };
    const run = (now) => {
      frame = requestAnimationFrame(run);
      const dt = Math.min(.05, (now - last) / 1000); if (dt < .022) return; last = now;
      if (seen && !document.hidden) { step(dt); draw(); }
    };
    size(); draw(); box.current.classList.add('on');
    const watch = new ResizeObserver(() => { size(); draw(); }); watch.observe(box.current);
    const view = new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; }); view.observe(box.current);
    if (!still) { last = performance.now(); frame = requestAnimationFrame(run); }
    return () => { cancelAnimationFrame(frame); watch.disconnect(); view.disconnect(); };
  }, [still, edge, height, reach]);
  return (
    <div className="water" aria-hidden="true" ref={box} style={{ height: height + reach }}>
      <svg viewBox="0 0 1280 150" preserveAspectRatio="none" style={{ height }}>
        <path fill="#0a66b0" d="M0 62C213 0 427 0 640 62S1067 124 1280 62V150H0z" /><path fill="#0f9bdd" d="M0 80C213 22 427 22 640 80S1067 138 1280 80V150H0z" />
        {edge && <path fill={edge} d="M0 112C213 72 427 72 640 112S1067 152 1280 112V150H0z" />}
      </svg>
      <canvas style={{ height: height + reach }} />
    </div>
  );
};
