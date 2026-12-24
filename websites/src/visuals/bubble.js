/**
 * A soap bubble, worked out point by point: a thin film is seen against its edge, so the rim is bright and coloured by
 * interference, the middle nearly clear, with a window reflected in the front and, upside down, in the back.
 */
let sprites = null;
const make = (size, turn) => {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const g = cv.getContext('2d'); const img = g.createImageData(size, size); const d = img.data;
  const R = size / 2 - 1; const soft = (v, a, b) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const pane = (x, y, cx, cy, w, h) => soft(w - Math.abs(x - cx), 0, .035) * soft(h - Math.abs(y - cy), 0, .035);
  for (let j = 0; j < size; j += 1) for (let i = 0; i < size; i += 1) {
    const x = (i + .5 - size / 2) / R; const y = (j + .5 - size / 2) / R; const r = Math.hypot(x, y);
    if (r > 1.02) continue;
    const z = Math.sqrt(Math.max(0, 1 - r * r)); const edge = (1 - z) ** 2.6;
    // Film: thicker at the bottom, stirred a little
    const film = 260 + 330 * (y * .5 + .5) + 60 * Math.sin(3 * x + turn + 2 * Math.sin(2.2 * y + turn)) + 45 * Math.sin(5 * y - 2 * x + turn * 2);
    const c = [650, 545, 455].map((l) => .5 - .5 * Math.cos((4 * Math.PI * 1.33 * film * Math.sqrt(1 - (r * r) / 1.77)) / l));
    // On the ball's surface: windows bend with it
    const u = x / (.45 + .75 * z); const v = y / (.45 + .75 * z);
    const front = pane(u, v, -.47, -.5, .2, .26) * (1 - .55 * soft(.018 - Math.abs(u + .47), 0, .012)) * (1 - .55 * soft(.018 - Math.abs(v + .5), 0, .012));
    const back = pane(u, v, .42, .5, .13, .17) * .5;
    const shine = Math.min(1, front + back);
    const glow = edge * .95 + .05;
    const a = Math.min(1, glow * .8 + shine * .9) * soft(1.01 - r, 0, .03);
    const k = (j * size + i) * 4; const white = .42 + .4 * edge;
    for (let n = 0; n < 3; n += 1) d[k + n] = 255 * Math.min(1, (white + c[n] * .62) * (1 - shine) + shine);
    d[k + 3] = 255 * a;
  }
  g.putImageData(img, 0, 0);
  return cv;
};
export const bubbleSprites = () => { sprites = sprites || [0, 1.7, 3.9].map((t) => make(128, t)); return sprites; };
