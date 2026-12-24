import * as THREE from 'three';

/** Shared pieces of the scenes: noise, woven cloth, folded laundry, soft light */
const table = new Uint8Array(512); { let s = 1234; for (let i = 0; i < 256; i += 1) { s = (s * 16807) % 2147483647; table[i] = table[i + 256] = s & 255; } }
const fade = (t) => t * t * (3 - 2 * t);
export const noise = (x, y, z = 0) => {
  const X = Math.floor(x); const Y = Math.floor(y); const Z = Math.floor(z); const u = fade(x - X); const v = fade(y - Y); const w = fade(z - Z);
  const h = (a, b, c) => table[(table[(table[(X + a) & 255] + Y + b) & 255] + Z + c) & 255] / 127.5 - 1;
  const mix = (a, b, t) => a + (b - a) * t; const plane = (c) => mix(mix(h(0, 0, c), h(1, 0, c), u), mix(h(0, 1, c), h(1, 1, c), u), v);
  return mix(plane(0), plane(1), w);
};
export const fbm = (x, y, z = 0, n = 4) => { let s = 0; let a = .5; for (let i = 0; i < n; i += 1) { s += a * noise(x, y, z); x *= 2.03; y *= 2.03; z *= 2.03; a *= .5; } return s; };

export const canvasOf = (w, h, paint) => { const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d'), w, h); return c; };
export const texture = (canvas, { color = true, repeat } = {}) => {
  const t = new THREE.CanvasTexture(canvas); if (color) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); } return t;
};
const gray = (size, value) => canvasOf(size, size, (g) => {
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) { const v = Math.max(0, Math.min(255, 255 * value(x / size, y / size))); const k = (y * size + x) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = 255; }
  g.putImageData(img, 0, 0);
});
/** Threads over and under each other */
export const weave = (n = 24) => gray(256, (u, v) => {
  const x = u * n; const y = v * n; const over = (Math.floor(x) + Math.floor(y)) % 2; const a = Math.sin((x % 1) * Math.PI); const b = Math.sin((y % 1) * Math.PI);
  return .2 + .7 * (over ? a * (.55 + .45 * b) : b * (.55 + .45 * a));
});
export const grain = (scale = 30, rough = .5) => gray(256, (u, v) => {
  // The same on opposite edges, so it can repeat
  const s = (x, y) => fbm(x * scale / 4, y * scale / 4, 3); const a = fade(u); const b = fade(v);
  return .5 + rough * ((s(u, v) * (1 - a) + s(u - 1, v) * a) * (1 - b) + (s(u, v - 1) * (1 - a) + s(u - 1, v - 1) * a) * b);
});

export const cloth = (color, { repeat = [3, 3], bump = .6, threads = 40 } = {}) => {
  const map = texture(weave(threads), { color: false, repeat });
  return new THREE.MeshPhysicalMaterial({ color, roughness: .92, bumpMap: map, bumpScale: bump, sheen: .5, sheenRoughness: .6, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), .5), side: THREE.DoubleSide });
};

/** One garment folded flat: a sheet that goes back and forth, with round folds at its ends and small creases */
export const folded = ({ w = 1.5, d = 1.1, layers = 4, thick = .034, gap = .006, seed = 1 }) => {
  const path = []; const pitch = thick + gap; const half = w / 2; const ends = 9; const run = 26;
  for (let i = 0; i < layers; i += 1) {
    const dir = i % 2 ? -1 : 1; const y = i * pitch; const short = (i % 3) * .012 * w;
    for (let k = 0; k <= run; k += 1) path.push([dir * (-half + short + ((w - short * 2) * k) / run), y]);
    if (i < layers - 1) for (let k = 1; k < ends; k += 1) { const a = -Math.PI / 2 + (Math.PI * k) / ends; path.push([dir * (half - short + Math.cos(a) * pitch * .62), y + pitch / 2 + (Math.sin(a) * pitch) / 2]); }
  }
  const depth = 22; const pos = []; const uv = []; const index = []; const N = path.length;
  const around = 2 * N; // up one side of the sheet, back along the other
  for (let j = 0; j <= depth; j += 1) {
    const z = (j / depth - .5) * d;
    for (let i = 0; i < around; i += 1) {
      const top = i < N; const k = top ? i : around - 1 - i; const [x, y] = path[k]; const [ax, ay] = path[Math.max(0, k - 1)]; const [bx, by] = path[Math.min(N - 1, k + 1)];
      const l = Math.hypot(bx - ax, by - ay) || 1; const nx = -(by - ay) / l; const ny = (bx - ax) / l; const side = (top ? 1 : -1) * thick * .5;
      const edge = Math.abs(j / depth - .5) * 2; const soft = fbm(x * 1.7 + seed, z * 1.7, seed * 3) * .05 + fbm(x * 5 + seed, z * 5, y * 9 + seed) * .014;
      const lift = y / ((layers - 1) * pitch || 1);
      pos.push(x + nx * side + fbm(z * 2.4, y * 14 + seed, 7) * .03, y + ny * side * (1 - .55 * edge ** 8) + soft * (.35 + lift * .65) - edge ** 6 * .012, z + fbm(x * 2 + seed, y * 16, 1) * .035);
      uv.push((k / N) * layers, j / depth);
    }
  }
  for (let j = 0; j < depth; j += 1) for (let i = 0; i < around; i += 1) { const a = j * around + i; const b = j * around + ((i + 1) % around); index.push(a, b, a + around, b, b + around, a + around); }
  for (const j of [0, depth]) for (let k = 0; k < N - 1; k += 1) { const a = j * around + k; const b = a + 1; const c = j * around + around - 1 - k; const e = c - 1; if (j) index.push(a, b, c, b, e, c); else index.push(b, a, c, e, b, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals();
  g.userData.height = layers * pitch; return g;
};
/** A neat pile of them */
export const pile = (colors, { w = 1.5, d = 1.1, seed = 1 } = {}) => {
  const group = new THREE.Group(); let y = 0;
  colors.forEach((color, i) => {
    const geo = folded({ w: w * (1 - .02 * ((i * 7 + seed) % 4)), d: d * (1 - .02 * ((i * 5 + seed) % 3)), layers: 3 + ((i + seed) % 3), seed: seed + i * 3.7 });
    const m = new THREE.Mesh(geo, cloth(color)); m.position.set(((i * 13 + seed * 3) % 5 - 2) * .008, y + .02, ((i * 11 + seed) % 5 - 2) * .008); m.rotation.y = ((i * 17 + seed) % 7 - 3) * .009; m.castShadow = m.receiveShadow = true; group.add(m);
    y += geo.userData.height + .012;
  });
  group.userData.height = y; return group;
};

export const box = (w, h, d, material, r = .02) => {
  const s = new THREE.Shape(); const x = w / 2 - r; const y = h / 2 - r;
  s.absarc(x, y, r, 0, Math.PI / 2); s.absarc(-x, y, r, Math.PI / 2, Math.PI); s.absarc(-x, -y, r, Math.PI, Math.PI * 1.5); s.absarc(x, -y, r, Math.PI * 1.5, Math.PI * 2);
  const b = Math.min(r * .6, d * .3); const g = new THREE.ExtrudeGeometry(s, { depth: d - b * 2, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 4, curveSegments: 8 }); g.translate(0, 0, -(d - b * 2) / 2);
  const m = new THREE.Mesh(g, material); m.castShadow = m.receiveShadow = true; return m;
};
export const sun = (color, power, from, size = 4, soft = 5) => {
  const l = new THREE.DirectionalLight(color, power); l.position.set(...from); l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.radius = soft; l.shadow.bias = -.0004; l.shadow.normalBias = .02;
  Object.assign(l.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: .1, far: 30 }); return l;
};
export const start = (env, back, power = .6) => { const scene = new THREE.Scene(); scene.environment = env; scene.environmentIntensity = power; if (back) scene.background = new THREE.Color(back); return scene; };
export const ease = (t) => { const x = Math.min(1, Math.max(0, t)); return x * x * x * (x * (x * 6 - 15) + 10); };
