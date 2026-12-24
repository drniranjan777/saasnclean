/** Laundry in a turning drum: pieces fall, push each other, and are carried up by the wall. The drum changes direction every 9 seconds. */
const COLORS = ['#ffffff', '#19a7e0', '#0f8f84', '#e8785c', '#f3ecdc', '#24528f', '#efc25a'];
export class Tumble {
  constructor() {
    this.t = 0; this.a = 0;
    this.p = COLORS.map((c, i) => ({ c, x: Math.cos(i * 1.9) * .45, y: .2 + Math.sin(i * 1.9) * .35, vx: 0, vy: 0, r: .3 + (i % 3) * .035, q: i }));
  }

  step(d) {
    this.t += d;
    const beat = this.t % 9; const w = 3.5 * Math.sin((Math.min(1, beat / 1.2) * Math.PI) / 2) * Math.min(1, (9 - beat) / 1.2) * (Math.floor(this.t / 9) % 2 ? -1 : 1);
    this.a += w * d;
    for (const p of this.p) {
      p.vy += 5.2 * d;
      if (p.y > .35) { p.vx *= 1 - 1.1 * d; p.vy *= 1 - 1.4 * d; } // in the water
      for (const o of this.p) if (o !== p) { const dx = p.x - o.x; const dy = p.y - o.y; const m = Math.hypot(dx, dy) || .01; const k = (p.r + o.r) * .8 - m; if (k > 0) { p.vx += (dx / m) * k * 26 * d; p.vy += (dy / m) * k * 26 * d; } }
      p.x += p.vx * d; p.y += p.vy * d;
      const m = Math.hypot(p.x, p.y); const L = 1 - p.r * .82;
      if (m > L) {
        const nx = p.x / m; const ny = p.y / m; p.x = nx * L; p.y = ny * L;
        const vn = p.vx * nx + p.vy * ny; if (vn > 0) { p.vx -= nx * vn * 1.15; p.vy -= ny * vn * 1.15; }
        const vt = p.vx * -ny + p.vy * nx; const g = (w * L * .82 - vt) * Math.min(1, 7 * d); p.vx += -ny * g; p.vy += nx * g;
      }
      p.q += (w * .55 + p.vx) * d;
    }
  }
}
