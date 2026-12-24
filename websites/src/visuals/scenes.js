import * as THREE from 'three';
import { box, canvasOf, cloth, ease, fbm, grain, noise, pile, start, sun, texture } from './kit.js';
import { Tumble } from './tumble.js';

const V = (...a) => new THREE.Vector3(...a);
const plastic = (color, roughness = .5, more) => new THREE.MeshPhysicalMaterial({ color, roughness, ...more });
const metal = (color, roughness = .25) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 1 });

// ===== The customer's phone, lying among fresh laundry =====

const GARMENT = { shirt: 'M12 6h3a3 3 0 006 0h3l8 5-3 7-4-2v14H11V16l-4 2-3-7z', trousers: 'M10 4h16l2 28h-7l-3-18-3 18H8z', dress: 'M14 2h8l8 5-2 9-4-1 2 19H10l2-19-4 1-2-9z' };
const paintScreen = (g, t) => {
  const W = 540; const H = 1140; const round = (x, y, w, h, r, f) => { g.fillStyle = f; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
  g.fillStyle = '#f4f8fb'; g.fillRect(0, 0, W, H); round(0, 0, W, 210, 0, '#ffffff');
  g.fillStyle = '#0d2a52'; g.font = '600 24px Rubik, sans-serif'; g.fillText('9:41', 46, 52); round(446, 34, 44, 20, 6, '#0d2a52');
  round(46, 118, 250, 34, 17, '#072c5a'); round(46, 166, 160, 16, 8, '#c3d3e2'); round(440, 112, 54, 54, 27, '#dcf4ff');
  [['shirt', '#0080d0', '#e4f4fd', 190, 3], ['trousers', '#00776d', '#e0f4f0', 160, 1], ['dress', '#00a5e6', '#e4f4fd', 210, 2]].forEach(([k, c, b, w, qty], i) => {
    const p = ease((t - .5 - i * .55) / .6); const y = 240 + i * 206 + (1 - p) * 70; g.globalAlpha = p;
    g.save(); g.shadowColor = 'rgba(7,44,90,.12)'; g.shadowBlur = 22; g.shadowOffsetY = 8; round(34, y, W - 68, 180, 30, '#ffffff'); g.restore();
    round(56, y + 22, 136, 136, 24, b); g.save(); g.translate(70, y + 36); g.scale(3, 3); g.fillStyle = c; g.fill(new Path2D(GARMENT[k])); g.restore();
    round(218, y + 48, w * .8, 22, 11, '#4c6987'); round(218, y + 88, w * .55, 18, 9, '#c3d3e2');
    round(414, y + 62, 66, 58, 29, t > 2.6 && t < 3.1 && i === 0 ? '#8fe3ff' : '#e7edf4'); g.fillStyle = '#072c5a'; g.font = '600 32px Rubik, sans-serif'; g.textAlign = 'center'; g.fillText(i === 0 && t > 2.6 ? qty + 1 : qty, 447, y + 102); g.textAlign = 'left'; g.globalAlpha = 1;
  });
  const done = ease((t - 4.4) / .35); const press = t > 4 && t < 4.35 ? 6 : 0;
  round(34, 880, W - 68, 76, 20, '#ffffff'); round(60, 908, 120, 20, 10, '#c3d3e2'); round(330, 908, 150, 20, 10, '#4c6987');
  round(34 + press, 990 + press, W - 68 - press * 2, 100 - press * 2, 50, done > .5 ? '#072c5a' : '#00776d');
  if (done > 0) { g.strokeStyle = '#ffffff'; g.lineWidth = 11; g.lineCap = g.lineJoin = 'round'; g.setLineDash([90 * done, 200]); g.beginPath(); g.moveTo(244, 1041); g.lineTo(263, 1060); g.lineTo(300, 1020); g.stroke(); g.setLineDash([]); } else round(180, 1029, 180, 22, 11, '#ffffff');
  [[447, 332, 2.35], [270, 1040, 3.95]].forEach(([x, y, at]) => { const k = (t - at) / .55; if (k > 0 && k < 1) { g.fillStyle = `rgba(7,44,90,${.22 * (1 - k)})`; g.beginPath(); g.arc(x, y, 24 + 46 * k, 0, 7); g.fill(); } });
  round(190, 1116, 160, 8, 4, '#0d2a52');
};
export const phone = (env) => {
  const scene = start(env, '#cfe6f2', .55); const camera = new THREE.PerspectiveCamera(27, .85, .1, 30);
  // A linen sheet with soft creases
  const sheet = new THREE.PlaneGeometry(9, 9, 150, 150); const p = sheet.attributes.position;
  for (let i = 0; i < p.count; i += 1) { const x = p.getX(i); const y = p.getY(i); const calm = Math.min(1, Math.hypot(x * .9, y * .62) / 1.7) ** 2; const c = Math.abs(fbm(x * .55 + y * .32 + 4, y * .5 - x * .22, 2, 3)); p.setZ(i, (.34 * (1 - Math.min(1, c * 5)) ** 2 + fbm(x * 1.6, y * 1.6, 5) * .05) * calm); }
  sheet.computeVertexNormals(); const linen = new THREE.Mesh(sheet, cloth('#bfdfee', { repeat: [26, 26], threads: 24, bump: 1 })); linen.rotation.x = -Math.PI / 2; linen.receiveShadow = linen.castShadow = true; scene.add(linen);

  const body = new THREE.Group(); const frameMat = metal('#aab4bf', .28);
  const shell = box(1.44, 3, .15, frameMat, .23); shell.rotation.x = -Math.PI / 2; body.add(shell);
  const glass = box(1.41, 2.97, .02, plastic('#05070a', .06, { clearcoat: 1, clearcoatRoughness: .02 }), .215); glass.rotation.x = -Math.PI / 2; glass.position.y = .072; body.add(glass);
  const cv = canvasOf(378, 798, (g) => { g.scale(.7, .7); paintScreen(g, 9); }); const map = texture(cv); const s = new THREE.Shape(); const w = .66; const h = 1.44; const r = .17;
  s.absarc(w - r, h - r, r, 0, Math.PI / 2); s.absarc(-w + r, h - r, r, Math.PI / 2, Math.PI); s.absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5); s.absarc(w - r, -h + r, r, Math.PI * 1.5, Math.PI * 2);
  const sg = new THREE.ShapeGeometry(s, 12); const uv = sg.attributes.uv; const sp = sg.attributes.position; for (let i = 0; i < uv.count; i += 1) uv.setXY(i, (sp.getX(i) + w) / (2 * w), (sp.getY(i) + h) / (2 * h));
  const screen = new THREE.Mesh(sg, new THREE.MeshPhysicalMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: map, emissiveIntensity: .92, roughness: .09, clearcoat: .6, clearcoatRoughness: .04, envMapIntensity: .5 })); screen.rotation.x = -Math.PI / 2; screen.position.y = .0835; body.add(screen);
  const pill = box(.3, .085, .004, plastic('#000000', .2), .042); pill.rotation.x = -Math.PI / 2; pill.position.set(0, .085, -1.33); body.add(pill);
  [[.735, -.55, .34], [-.735, -.7, .2], [-.735, -.38, .2]].forEach(([x, z, l]) => { const b = box(.02, .05, l, frameMat, .009); b.position.set(x, 0, z); body.add(b); });
  body.position.set(.06, .115, .1); body.rotation.set(.012, .2, .01); scene.add(body);

  const a = pile(['#ffffff', '#4aa8dc', '#f3efe6'], { w: 1.9, d: 1.5, seed: 2 }); a.position.set(-1.62, .02, -1.75); a.rotation.y = .5; scene.add(a);
  const b = pile(['#17877d', '#ffffff'], { w: 1.8, d: 1.4, seed: 5 }); b.position.set(1.95, .02, 1.7); b.rotation.y = -.35; scene.add(b);
  const lamp = sun('#fff3e2', 2.5, [-3.6, 6, -2.4], 4, 7); lamp.shadow.autoUpdate = false; lamp.shadow.needsUpdate = true; // nothing on the table moves
  scene.add(lamp, new THREE.HemisphereLight('#eaf6ff', '#a9c4d2', .5));
  let t = 9; const LONG = 8.5; let shownAll = false;
  const place = (u) => { camera.position.set(.5 + Math.sin(u * .32) * .16, 6.9, 3.55 + Math.cos(u * .27) * .14); camera.lookAt(.05, 0, .1); };
  place(0); let c = 0;
  return { scene, camera, exposure: 1.02, step: (dt) => { t += dt; c += dt; const now = t % LONG; if (now < 5.2 || !shownAll) { paintScreen(cv.getContext('2d'), now); map.needsUpdate = true; } shownAll = now >= 5.2; place(c); }, fit: (k) => { camera.fov = k < .8 ? 30 : k > 1.1 ? 24 : 27; } };
};

// ===== The delivery van on its way =====

const wheel = () => {
  const g = new THREE.Group(); const r = .36; const profile = [[.2, .1], [.25, .115], [.31, .118], [.34, .105], [.358, .08], [.36, .04], [.36, -.04], [.358, -.08], [.34, -.105], [.31, -.118], [.25, -.115], [.2, -.1]].map(([x, y]) => new THREE.Vector2(x, y));
  const tyre = new THREE.Mesh(new THREE.LatheGeometry(profile, 48), plastic('#17191c', .85)); tyre.rotation.x = Math.PI / 2; tyre.castShadow = true; g.add(tyre);
  const rim = new THREE.Group(); const alloy = metal('#c9d0d7', .3);
  const lip = new THREE.Mesh(new THREE.LatheGeometry([[.2, .1], [.225, .112], [.232, .1], [.22, .06], [.21, -.09]].map(([x, y]) => new THREE.Vector2(x, y)), 48), alloy); lip.rotation.x = Math.PI / 2; rim.add(lip);
  const dark = new THREE.Mesh(new THREE.CircleGeometry(.21, 40), plastic('#22262b', .7)); dark.position.z = .02; rim.add(dark);
  for (let i = 0; i < 5; i += 1) { const s = box(.052, .2, .03, alloy, .014); s.position.set(Math.cos((i / 5) * 6.2832) * .115, Math.sin((i / 5) * 6.2832) * .115, .082); s.rotation.z = (i / 5) * 6.2832 + Math.PI / 2; rim.add(s); }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(.045, .05, .03, 24), alloy); hub.rotation.x = Math.PI / 2; hub.position.z = .1; rim.add(hub); g.add(rim); g.userData = { rim, r }; return g;
};
const street = (seed, base, far) => canvasOf(2048, 512, (g, W, H) => {
  // A street out of focus: buildings, their windows, trees
  g.fillStyle = far ? '#cfe3ee' : 'rgba(0,0,0,0)'; if (far) { const s = g.createLinearGradient(0, 0, 0, H); s.addColorStop(0, '#9fcbe6'); s.addColorStop(1, '#eaf3f6'); g.fillStyle = s; g.fillRect(0, 0, W, H); }
  g.filter = far ? 'blur(9px)' : 'blur(6px)'; let s = seed; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const shapes = []; let x = 0; while (x < W) { const w = 110 + r() * 170; shapes.push([x, w, H * (far ? .35 + r() * .45 : .3 + r() * .38), base[Math.floor(r() * base.length)], r()]); x += w + (r() < .3 ? 30 + r() * 60 : 2); }
  for (const shift of [-W, 0, W]) {
    shapes.forEach(([X, w, h, c, k]) => {
      const at = X + shift; g.fillStyle = c; g.fillRect(at, H - h, w, h); g.fillStyle = 'rgba(20,40,60,.14)'; g.fillRect(at + w * .82, H - h, w * .18, h);
      for (let y = H - h + 22; y < H - 70; y += 38) for (let i = 14; i < w - 24; i += 32) { const lit = Math.sin(i * 12.9 + y * 78.2 + k * 99) * .5 + .5; g.fillStyle = lit > .93 ? 'rgba(255,240,208,.6)' : `rgba(70,100,125,${.25 + lit * .3})`; g.fillRect(at + i, y, 17, 22); }
      if (!far) { g.fillStyle = 'rgba(255,245,220,.8)'; g.fillRect(at + 12, H - 62, w - 24, 44); g.fillStyle = k > .5 ? '#0c6f9e' : '#c9d4da'; g.fillRect(at + 8, H - 76, w - 16, 14); }
    });
    if (!far) { let q = seed + 9; const r2 = () => { q = (q * 16807) % 2147483647; return q / 2147483647; }; for (let X = 60; X < W; X += 230) { const at = X + shift + r2() * 50; g.fillStyle = '#5c4a3a'; g.fillRect(at - 5, H - 130, 10, 130); g.filter = 'blur(5px)'; for (let i = 0; i < 340; i += 1) { const a = r2() * 6.2832; const q2 = Math.sqrt(r2()); const lx = Math.cos(a) * q2 * 74; const ly = Math.sin(a) * q2 * 62; const light = 34 + (lx * .1 - ly * .22) + r2() * 14; g.fillStyle = `hsla(${96 + r2() * 26}, ${22 + r2() * 12}%, ${light * .82}%, .8)`; g.beginPath(); g.ellipse(at + lx + (r2() - .5) * 26, H - 182 + ly, 7 + r2() * 9, 5 + r2() * 7, a, 0, 7); g.fill(); } g.filter = 'blur(6px)'; } }
  }
});
export const van = (env) => {
  const scene = start(env, '#dfeaf0', .75); const camera = new THREE.PerspectiveCamera(24, .85, .1, 60);
  const paint = new THREE.MeshPhysicalMaterial({ color: '#f5f8fa', roughness: .32, clearcoat: 1, clearcoatRoughness: .05, metalness: 0 }); const black = plastic('#1b1f24', .6); const glassMat = new THREE.MeshPhysicalMaterial({ color: '#0c1a26', roughness: .05, clearcoat: 1, clearcoatRoughness: .02, envMapIntensity: .85 });
  const car = new THREE.Group(); const WIDE = 1.72; const belt = 1.12;
  const lean = (y) => (y > belt ? 1 - (y - belt) * .13 : 1 - Math.max(0, .5 - y) * .12); // the sides come in above the windows
  const slab = (shape, wide, mat, bevel = .07) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth: wide - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 7, curveSegments: 20 }); g.translate(0, 0, -(wide - bevel * 2) / 2);
    const p = g.attributes.position; for (let i = 0; i < p.count; i += 1) { const nose = Math.max(0, p.getX(i) - 1.7); p.setZ(i, p.getZ(i) * lean(p.getY(i)) * (1 - nose * nose * .34)); } g.computeVertexNormals(); const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m;
  };
  const F = 1.42; const B = -1.3; const A = .45; // wheel places and arch
  const s = new THREE.Shape(); s.moveTo(-2.18, .34); s.lineTo(B - A, .34); s.absarc(B, .36, A, Math.PI, 0, true); s.lineTo(F - A, .34); s.absarc(F, .36, A, Math.PI, 0, true); s.lineTo(2.3, .34); s.quadraticCurveTo(2.42, .4, 2.41, .62); s.quadraticCurveTo(2.41, .92, 2.27, 1); s.quadraticCurveTo(1.98, 1.1, 1.78, 1.16); s.quadraticCurveTo(1.44, 1.64, 1.16, 1.98); s.quadraticCurveTo(1.04, 2.1, .78, 2.12); s.lineTo(-2.02, 2.12); s.quadraticCurveTo(-2.2, 2.11, -2.21, 1.9); s.lineTo(-2.23, .5); s.quadraticCurveTo(-2.23, .36, -2.18, .34);
  car.add(slab(s, WIDE, paint, .09));
  const under = box(4.1, .3, 1.5, black, .05); under.position.set(.05, .38, 0); car.add(under);
  [F, B].forEach((x) => { const a = new THREE.Mesh(new THREE.TorusGeometry(A - .005, .028, 10, 40, Math.PI), black); [1, -1].forEach((k) => { const c = a.clone(); c.position.set(x, .36, k * (WIDE / 2 - .035)); car.add(c); }); });
  // On the side: drawn a little out from the body and leaning with it
  const onSide = (geo, mat, out = .004) => [1, -1].map((k) => { const g = geo.clone(); const p = g.attributes.position; for (let i = 0; i < p.count; i += 1) p.setZ(i, k * ((WIDE / 2) * lean(p.getY(i)) * (1 - Math.max(0, p.getX(i) - 1.7) ** 2 * .34) + out)); if (k < 0) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; } g.computeVertexNormals(); const m = new THREE.Mesh(g, mat); car.add(m); return m; });
  const win = new THREE.Shape(); win.moveTo(.46, 1.2); win.lineTo(1.62, 1.2); win.quadraticCurveTo(1.4, 1.52, 1.14, 1.84); win.quadraticCurveTo(1.08, 1.9, .98, 1.9); win.lineTo(.5, 1.9); win.quadraticCurveTo(.46, 1.9, .46, 1.85); win.closePath();
  const seen = texture(canvasOf(256, 256, (g) => { const q = g.createLinearGradient(40, 0, 150, 256); q.addColorStop(0, '#9db4c2'); q.addColorStop(.3, '#51687a'); q.addColorStop(.55, '#1c2c39'); q.addColorStop(1, '#0c151d'); g.fillStyle = q; g.fillRect(0, 0, 256, 256); g.filter = 'blur(5px)'; g.fillStyle = 'rgba(8,13,18,.75)'; g.beginPath(); g.roundRect(24, 92, 62, 190, 24); g.roundRect(36, 52, 40, 46, 16); g.fill(); g.fillStyle = 'rgba(214,230,240,.2)'; g.beginPath(); g.moveTo(130, 0); g.lineTo(176, 0); g.lineTo(96, 256); g.lineTo(50, 256); g.fill(); }));
  seen.repeat.set(1 / 1.2, 1 / .74); seen.offset.set(-.44 / 1.2, -1.18 / .74); const sideGlass = glassMat.clone(); sideGlass.color.set('#ffffff'); sideGlass.map = seen; onSide(new THREE.ShapeGeometry(win, 14), sideGlass);
  const line = (pts, r = .006) => { const c = new THREE.CatmullRomCurve3(pts.map(([x, y]) => V(x, y, 0)), false, 'catmullrom', .02); return new THREE.TubeGeometry(c, 60, r, 5); };
  const seam = plastic('#59636d', .8); [[[.4, .48], [.4, 2]], [[1.7, 1.12], [1.62, .84]], [[-1.95, 1.86], [.38, 1.86]]].forEach((pts) => onSide(line(pts), seam, -.003));
  onSide(new THREE.PlaneGeometry(.17, .032).translate(.58, 1.06, 0), black, .012); onSide(new THREE.PlaneGeometry(.17, .032).translate(-2, 1.06, 0), black, .012); onSide(new THREE.PlaneGeometry(1.7, .09).translate(.06, .52, 0), black, .01);
  // Lettering and wave of the brand
  const art = canvasOf(1024, 560, (g, W, H) => {
    const wave = (y, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, H); g.lineTo(0, y + 70); g.bezierCurveTo(W * .22, y - 90, W * .42, y + 10, W * .62, y + 66); g.bezierCurveTo(W * .8, y + 116, W * .93, y + 40, W, y - 50); g.lineTo(W, H); g.fill(); };
    wave(330, '#00a9e8'); wave(392, '#0077c4'); g.fillStyle = '#072c5a'; g.font = '700 150px Rubik, sans-serif'; g.textAlign = 'center'; g.fillText('NClean', W / 2, 190); g.font = '500 44px Rubik, sans-serif'; g.fillStyle = '#0080d0'; g.fillText('Laundry pickup & delivery', W / 2, 262);
  });
  const decal = new THREE.MeshPhysicalMaterial({ map: texture(art), transparent: true, roughness: .3, clearcoat: 1, clearcoatRoughness: .06 });
  const plane = new THREE.PlaneGeometry(2.42, 1.3, 24, 14).translate(-.86, 1.24, 0); const [, other] = onSide(plane, decal, .006); { const u = other.geometry.attributes.uv; for (let i = 0; i < u.count; i += 1) u.setX(i, 1 - u.getX(i)); }
  // Windscreen, lights, mirrors
  const scr = new THREE.PlaneGeometry(1, 1, 14, 10); { const p = scr.attributes.position; for (let i = 0; i < p.count; i += 1) { const u = p.getX(i) * 2; const v = p.getY(i) + .5; const x = 1.72 - .6 * v - .05 * Math.sin(v * 3) * -1 - u * u * .05; const y = 1.25 + .67 * v; p.setXYZ(i, x + .035, y + .02, u * (.71 * lean(y) - .02) * (1 - .05 * v)); } scr.computeVertexNormals(); } glassMat.side = THREE.DoubleSide; car.add(new THREE.Mesh(scr, glassMat));
  const lamp = new THREE.MeshPhysicalMaterial({ color: '#aebdc8', emissive: '#fff6dc', emissiveIntensity: .12, roughness: .06, metalness: .35, clearcoat: 1 }); const red = plastic('#b3131b', .2, { emissive: '#7a0a10', emissiveIntensity: .5, clearcoat: 1 });
  [1, -1].forEach((k) => { const l = box(.3, .14, .2, lamp, .05); l.position.set(2.29, .87, k * .6); l.rotation.y = -k * .42; l.rotation.z = -.22; car.add(l); const t = box(.05, .5, .1, red, .02); t.position.set(-2.21, 1.12, k * .74); car.add(t); const arm = box(.1, .2, .17, black, .05); arm.position.set(1.46, 1.28, k * .97); car.add(arm); });
  const bumper = box(.16, .26, 1.5, black, .06); bumper.position.set(2.34, .5, 0); car.add(bumper); const grille = box(.04, .1, .8, black, .02); grille.position.set(2.39, .78, 0); car.add(grille);
  const wheels = []; [F, B].forEach((x) => [1, -1].forEach((k) => { const w = wheel(); w.position.set(x, .36, k * .73); if (k < 0) w.rotation.y = Math.PI; w.userData.k = k; wheels.push(w); scene.add(w); }));
  scene.add(car);

  // The road and the street go by; van and camera stay
  const asphalt = canvasOf(512, 512, (g, W, H) => { const img = g.createImageData(W, H); let q = 77; for (let i = 0; i < W * H; i += 1) { q = (q * 16807) % 2147483647; const v = 74 + (q / 2147483647) * 34 + fbm((i % W) / 60, Math.floor(i / W) / 60) * 16; img.data.set([v, v + 3, v + 7, 255], i * 4); } g.putImageData(img, 0, 0); });
  const roadMap = texture(asphalt, { repeat: [10, 6] }); const road = new THREE.Mesh(new THREE.PlaneGeometry(40, 24), new THREE.MeshStandardMaterial({ map: roadMap, roughness: .93 })); road.rotation.x = -Math.PI / 2; road.position.z = 7.9; road.receiveShadow = true; scene.add(road);
  const marks = new THREE.Group(); const white = plastic('#eef1f2', .8); for (let i = -6; i < 7; i += 1) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.6, .13), white); m.rotation.x = -Math.PI / 2; m.position.set(i * 3.4, .004, 1.72); m.receiveShadow = true; marks.add(m); } scene.add(marks);
  const kerb = box(40, .16, 2.4, plastic('#c3c8c9', .9), .03); kerb.position.set(0, .05, -3.3); scene.add(kerb);
  const near = texture(street(11, ['#d8cdbd', '#c2cfd6', '#e3ddd2', '#b9c4c9', '#d5bfa8'], false), { repeat: [1.6, 1] }); const back = texture(street(5, ['#b5ccd9', '#c6d8e1', '#a9c3d2'], true), { repeat: [1.3, 1] });
  const n = new THREE.Mesh(new THREE.PlaneGeometry(30, 6), new THREE.MeshBasicMaterial({ map: near, transparent: true, toneMapped: false })); n.position.set(0, 3, -6.4); scene.add(n);
  const f = new THREE.Mesh(new THREE.PlaneGeometry(52, 14), new THREE.MeshBasicMaterial({ map: back, toneMapped: false })); f.position.set(0, 6, -13); scene.add(f);
  const day = sun('#fff1da', 3, [3.5, 6.5, 4.5], 5, 5); day.shadow.autoUpdate = false; day.shadow.needsUpdate = true;
  scene.add(day, new THREE.HemisphereLight('#e8f5ff', '#7f8a90', .7));
  let t = 0; const SPEED = 6.4; camera.position.set(6.6, 1.75, 9.4); const look = V(.06, 1.02, 0);
  const place = () => { camera.position.set(6.7 + Math.sin(t * .35) * .5, 1.72 + Math.sin(t * .5) * .06, 9.6 + Math.cos(t * .31) * .3); camera.lookAt(look); };
  place();
  return { scene, camera, exposure: .95, fit: (k) => { camera.fov = Math.min(38, 25 / Math.min(1.1, k)); }, step: (dt) => {
    t += dt; const go = SPEED * dt; wheels.forEach((w) => { w.userData.rim.rotation.z -= (go / w.userData.r) * w.userData.k; }); roadMap.offset.x += (go / 40) * 10; marks.position.x = -((t * SPEED) % 3.4); near.offset.x += (go / 30) * 1.6; back.offset.x += (go / 52) * 1.3 * .55;
    const bump = fbm(t * 2.4, 3) * .018; car.position.y = bump + Math.sin(t * 7.3) * .0025; car.rotation.z = fbm(t * 1.7, 9) * .006; car.rotation.x = fbm(t * 1.3, 5) * .006; place();
  } };
};

// ===== The washing machine at work =====

export const washer = (env) => {
  const scene = start(env, '#d5dfe6', .8); const camera = new THREE.PerspectiveCamera(26, 1.25, .1, 30); camera.position.set(0, .1, 7.2);
  const enamel = plastic('#f1f4f6', .3, { clearcoat: .8, clearcoatRoughness: .12 }); const front = new THREE.Mesh(new THREE.PlaneGeometry(9, 5), enamel); front.receiveShadow = true;
  const hole = new THREE.Shape(); hole.moveTo(-4.5, -2.5); hole.lineTo(4.5, -2.5); hole.lineTo(4.5, 2.5); hole.lineTo(-4.5, 2.5); hole.closePath(); hole.holes.push(new THREE.Path().absarc(0, 0, 1.24, 0, 6.2832, true)); front.geometry = new THREE.ShapeGeometry(hole, 90); scene.add(front);
  const CY = -.26; const spin = (pts, mat, n = 120) => { const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), n), mat); m.rotation.x = Math.PI / 2; m.castShadow = m.receiveShadow = true; return m; };
  front.position.y = CY; const door = new THREE.Group(); door.position.y = CY; scene.add(door);
  door.add(spin([[1.2, .0], [1.3, .02], [1.42, .1], [1.44, .17], [1.4, .235], [1.3, .26], [1.2, .245], [1.13, .19], [1.11, .12]], metal('#dde3e8', .13)));
  door.add(spin([[1.13, .17], [1.08, .15], [1.03, .06], [1, -.05], [.98, -.2]], plastic('#23282d', .55)));
  door.add(spin([[1.02, -.02], [1.0, -.16], [1.05, -.26], [1.09, -.42], [1.04, -.5]], plastic('#5d666d', .75))); // rubber seal
  const handle = box(.13, .56, .12, metal('#cfd6dc', .2), .05); handle.position.set(1.33, 0, .27); door.add(handle);

  const steel = canvasOf(1024, 256, (g, W, H) => { g.fillStyle = '#c3cbd2'; g.fillRect(0, 0, W, H); for (let i = 0; i < 900; i += 1) { g.fillStyle = `rgba(${i % 2 ? '255,255,255' : '60,70,80'},.05)`; g.fillRect(0, (i * 37.7) % H, W, 1); } for (let y = 0; y < 8; y += 1) for (let x = 0; x < 40; x += 1) { const X = (x + (y % 2) * .5) * 25.6; g.fillStyle = '#15191d'; g.beginPath(); g.arc(X + 6, y * 32 + 16, 4.6, 0, 7); g.fill(); g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1.2; g.beginPath(); g.arc(X + 6, y * 32 + 17, 5.4, .4, 2.7); g.stroke(); } });
  const drum = new THREE.Group(); drum.position.set(0, CY, -.42); scene.add(drum); const inox = new THREE.MeshStandardMaterial({ map: texture(steel, { repeat: [2, 1] }), metalness: .85, roughness: .34, side: THREE.BackSide });
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.12, 1.5, 90, 1, true), inox); wall.rotation.x = Math.PI / 2; wall.position.z = -.75; wall.receiveShadow = true; drum.add(wall);
  const disc = canvasOf(512, 512, (g) => { g.fillStyle = '#b7c0c8'; g.fillRect(0, 0, 512, 512); for (let q = 1; q < 11; q += 1) for (let i = 0; i < q * 6; i += 1) { const a = (i / (q * 6)) * 6.2832; g.fillStyle = '#15191d'; g.beginPath(); g.arc(256 + Math.cos(a) * q * 24, 256 + Math.sin(a) * q * 24, 4.5, 0, 7); g.fill(); } });
  const end = new THREE.Mesh(new THREE.CircleGeometry(1.12, 70), new THREE.MeshStandardMaterial({ map: texture(disc), metalness: .8, roughness: .36 })); end.position.z = -1.48; end.receiveShadow = true; drum.add(end);
  const rib = metal('#d4dbe0', .25); for (let i = 0; i < 3; i += 1) { const r = new THREE.Mesh(new THREE.CapsuleGeometry(.13, 1.05, 8, 18), rib); r.scale.set(1, 1, .9); r.rotation.x = Math.PI / 2; const h = new THREE.Group(); h.rotation.z = (i / 3) * 6.2832; r.position.set(0, 1.1, -.76); r.castShadow = true; h.add(r); drum.add(h); }

  // Laundry: crumpled pieces that fall, slide and soak
  const sim = new Tumble(); const load = new THREE.Group(); load.position.copy(drum.position); scene.add(load);
  const pieces = sim.p.map((p, i) => {
    const g = new THREE.IcosahedronGeometry(1, 20); const a = g.attributes.position; const v = V();
    for (let k = 0; k < a.count; k += 1) { v.fromBufferAttribute(a, k); const wx = fbm(v.x * .9 + i * 3, v.y * .9, v.z * .9, 2) * 1.5; const wy = fbm(v.x * .9, v.y * .9 + i * 5, v.z * .9, 2) * 1.5; const ridge = (n, soft) => 1 - Math.sqrt(n * n + soft * soft);
      const big = ridge(noise((v.x + wx) * 1.5 + i * 9, (v.y + wy) * .8, v.z * 1.3), .12); const mid = ridge(noise((v.x + wy) * 2.9 + i * 5, (v.y + wx) * 1.6, v.z * 2.5), .16);
      v.multiplyScalar(.66 + .3 * big * big + .14 * mid * mid + fbm(v.x * .7 + i * 3, v.y * .7, v.z * .7, 2) * .55); a.setXYZ(k, v.x * 1.2, v.y, v.z * .85); }
    g.computeVertexNormals(); const m = new THREE.Mesh(g, cloth(p.c, { repeat: [7, 7], threads: 18, bump: .8 })); m.material.roughness = .8; m.castShadow = m.receiveShadow = true; m.position.z = -.52 - (i % 3) * .3; load.add(m); return m;
  });
  // Water behind the glass, with suds along its edge
  const water = new THREE.Mesh(new THREE.CircleGeometry(1.1, 80), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, lean: { value: 0 } },
    vertexShader: 'varying vec2 p; void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 p; uniform float t, lean;
      float h(vec2 a){ return fract(sin(dot(a, vec2(127.1, 311.7))) * 43758.5453); }
      float suds(vec2 q, out vec3 n){ vec2 g = floor(q); float best = 9.; n = vec3(0,0,1); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 c = g + vec2(x,y); vec2 o = vec2(h(c), h(c+7.)) * .7 + .15 + .06 * sin(t*1.5 + 6.28*vec2(h(c+3.), h(c+4.))); float r = .32 + .3*h(c+9.); vec2 d = q - c - o; float l = length(d)/r; if(l < best){ best = l; n = vec3(d/r, sqrt(max(0., 1.-l*l))); } } return best; }
      void main(){
        float line = -.34 + .035*sin(p.x*5.+t*3.1) + .022*sin(p.x*9.-t*4.3) + .012*sin(p.x*17.+t*6.) - p.x*lean; float under = line - p.y;
        vec3 n; float b = suds(p*17. + vec2(sin(t*.5)*.6, 0.), n); vec3 n2; float b2 = suds(p*31. + vec2(-t*.25, 3.), n2);
        float band = smoothstep(-.16, -.03, under - .05*sin(p.x*7.+t)) * (1. - smoothstep(.02, .17, under + .05*sin(p.x*4.-t*.7)));
        float depth = clamp(under*1.2, 0., 1.); vec3 col = mix(vec3(.2,.5,.66), vec3(.015,.14,.3), depth); float a = smoothstep(-.004, .006, under) * (.34 + .4*depth);
        float glint = pow(max(0., sin(p.x*22. + sin(p.y*30.+t*3.)*1.6 + t*2.)), 6.) * (1.-depth); col += glint*.05*step(0., under);
        float rim = smoothstep(.62, 1., b) * (1.-smoothstep(1., 1.05, b)); float spec = pow(max(0., dot(n, normalize(vec3(-.45,.55,.7)))), 26.);
        vec3 foam = vec3(.72,.82,.88) + rim*.22 + spec*.5; float fa = b < 1. ? .5 + .4*rim + spec : 0.; float rim2 = smoothstep(.6, 1., b2)*(1.-smoothstep(1.,1.06,b2)); fa = max(fa, b2 < 1. ? .55 + .3*rim2 : .35);
        fa *= band; col = mix(col, foam, clamp(fa, 0., 1.)); a = max(a, fa*.92); gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
      }` })); water.position.set(0, CY, -.33); water.renderOrder = 2; scene.add(water);
  const bowl = new THREE.Mesh(new THREE.SphereGeometry(1.5, 60, 30, 0, 6.2832, 0, .74), new THREE.MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: .13, roughness: .02, metalness: 0, clearcoat: 1, clearcoatRoughness: .01, envMapIntensity: 2.6, specularIntensity: 1, depthWrite: false })); bowl.rotation.x = Math.PI / 2; bowl.position.set(0, CY, -.96); bowl.renderOrder = 3; scene.add(bowl);

  // Panel above the door
  const panel = box(9, .62, .1, plastic('#e6ebee', .35, { clearcoat: .7 }), .02); panel.position.set(0, 1.56, .04); scene.add(panel);
  const show = canvasOf(320, 96, () => {}); const showMap = texture(show); const display = box(1, .32, .03, plastic('#06131f', .1, { clearcoat: 1 }), .06); display.position.set(0, 1.52, .1); scene.add(display); const lit = new THREE.Mesh(new THREE.PlaneGeometry(.9, .27), new THREE.MeshBasicMaterial({ map: showMap, transparent: true, toneMapped: false })); lit.position.set(0, 1.52, .121); scene.add(lit);
  const knob = new THREE.Group(); const kn = new THREE.Mesh(new THREE.CylinderGeometry(.15, .165, .14, 60), metal('#d9dfe4', .22)); kn.rotation.x = Math.PI / 2; kn.castShadow = true; knob.add(kn); const dot = box(.02, .08, .01, plastic('#0080d0', .4), .008); dot.position.set(0, .09, .072); knob.add(dot); knob.position.set(1.42, 1.52, .15); knob.rotation.z = -.7; scene.add(knob);
  const drawer = box(.95, .36, .05, plastic('#eef2f4', .35, { clearcoat: .7 }), .05); drawer.position.set(-1.42, 1.52, .1); scene.add(drawer); const lip = box(.4, .05, .04, plastic('#aeb8bf', .5), .02); lip.position.set(-1.42, 1.43, .13); scene.add(lip);
  scene.add(sun('#ffffff', 1.9, [-3, 5, 6], 4, 6)); const inside = new THREE.PointLight('#f4fbff', 2.6, 5, 1.7); inside.position.set(.3, CY + .75, -.35); scene.add(inside); const fill = new THREE.PointLight('#ffffff', 2.2, 8, 1.8); fill.position.set(-.6, .2, 2.6); scene.add(fill);
  let shown = -1; const q = new THREE.Quaternion(); const e = new THREE.Euler();
  const paint = () => {
    drum.rotation.z = -sim.a; water.material.uniforms.t.value = sim.t; water.material.uniforms.lean.value = -.09 * Math.sin((sim.t * 6.2832) / 18);
    pieces.forEach((m, i) => { const p = sim.p[i]; m.position.x = p.x; m.position.y = -p.y; e.set(Math.sin(p.q * .7 + i) * .7, Math.cos(p.q * .5 + i * 2) * .7, -p.q); m.quaternion.slerp(q.setFromEuler(e), .6); const k = Math.min(.25, Math.hypot(p.vx, p.vy) * .06); const r = p.r * 1.12; m.scale.set(r * (1 + k), r * (1 - k * .6), r); });
    const left = 1799 - (Math.floor(sim.t) % 1799); if (left !== shown) { shown = left; const g = show.getContext('2d'); g.clearRect(0, 0, 320, 96); g.fillStyle = '#6fe3ff'; g.shadowColor = '#22b8e6'; g.shadowBlur = 10; g.font = '500 58px Rubik, sans-serif'; g.textAlign = 'center'; g.fillText(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`, 160, 68); showMap.needsUpdate = true; }
  };
  for (let i = 0; i < 260; i += 1) sim.step(1 / 60); paint();
  return { scene, camera, exposure: .92, fit: (k) => { camera.fov = k < 1.05 ? 33 / Math.max(.9, k) : 27; }, step: (dt) => { sim.step(dt / 2); sim.step(dt / 2); paint(); camera.position.x = Math.sin(sim.t * .3) * .14; camera.lookAt(0, .07, 0); } };
};

// ===== Clean laundry at the customer's door =====

export const door = (env) => {
  const scene = start(env, '#c9d4d2', .42); const camera = new THREE.PerspectiveCamera(30, .85, .1, 40);
  const wallMap = texture(grain(60, .8), { color: false, repeat: [5, 5] }); const wallMat = plastic('#dfe5e1', .95, { bumpMap: wallMap, bumpScale: 1.2 }); const trim = plastic('#f7f8f6', .45);
  const W = 1.06; const H = 2.16; const hole = new THREE.Shape(); hole.moveTo(-6, 0); hole.lineTo(6, 0); hole.lineTo(6, 5); hole.lineTo(-6, 5); hole.closePath(); const o = new THREE.Path(); o.moveTo(-W / 2, 0); o.lineTo(-W / 2, H); o.lineTo(W / 2, H); o.lineTo(W / 2, 0); o.closePath(); hole.holes.push(o);
  const wall = new THREE.Mesh(new THREE.ExtrudeGeometry(hole, { depth: .24, bevelEnabled: false }), wallMat); wall.position.z = -.24; wall.receiveShadow = wall.castShadow = true; scene.add(wall);
  [[-W / 2 - .055, H / 2 + .02, .12, H + .04], [W / 2 + .055, H / 2 + .02, .12, H + .04]].forEach(([x, y, w, h]) => { const b = box(w, h, .06, trim, .012); b.position.set(x, y, .02); scene.add(b); }); const head = box(W + .3, .14, .08, trim, .012); head.position.set(0, H + .09, .03); scene.add(head);
  [[-W / 2 + .006, H / 2, .012, H], [W / 2 - .006, H / 2, .012, H], [0, H - .006, W, .012]].forEach(([x, y, w, h]) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, .26), trim); m.position.set(x, y, -.12); m.receiveShadow = true; scene.add(m); });
  const paving = canvasOf(512, 512, (g, S) => { g.fillStyle = '#8f9593'; g.fillRect(0, 0, S, S); for (let y = 0; y < 4; y += 1) for (let x = 0; x < 4; x += 1) { const v = 158 + ((x * 7 + y * 13) % 5) * 7; g.fillStyle = `rgb(${v},${v + 1},${v - 5})`; g.fillRect(x * 128 + 3 + (y % 2) * 0, y * 128 + 3, 122, 122); } for (let i = 0; i < 9000; i += 1) { g.fillStyle = `rgba(${i % 2 ? 255 : 40},${i % 2 ? 255 : 45},${i % 2 ? 250 : 45},.09)`; g.fillRect((Math.sin(i * 12.9) * 43758.5 % 1 + 1) % 1 * S, (Math.sin(i * 78.2) * 12543.1 % 1 + 1) % 1 * S, 2, 2); } });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(12, 6), new THREE.MeshStandardMaterial({ map: texture(paving, { repeat: [5, 2.5] }), roughness: .92 })); ground.rotation.x = -Math.PI / 2; ground.position.z = 3; ground.receiveShadow = true; scene.add(ground);
  const stepStone = box(1.5, .1, .56, plastic('#c4c8c4', .9, { bumpMap: wallMap, bumpScale: .6 }), .02); stepStone.position.set(0, .05, .28); scene.add(stepStone);

  // The hall behind: warm light on a wooden floor
  const wood = canvasOf(512, 512, (g, S) => { for (let i = 0; i < 8; i += 1) { const v = (i * 37) % 26; g.fillStyle = `rgb(${168 + v},${118 + v},${72 + v * .8})`; g.fillRect(i * 64, 0, 62, S); g.fillStyle = '#6b4527'; g.fillRect(i * 64 + 62, 0, 2, S); for (let k = 0; k < 26; k += 1) { g.strokeStyle = `rgba(90,55,25,${.05 + (k % 5) * .025})`; g.beginPath(); const x = i * 64 + ((k * 23) % 60); g.moveTo(x, 0); g.bezierCurveTo(x + 5, 170, x - 5, 340, x + 2, S); g.stroke(); } } });
  const hall = new THREE.Group(); const warm = plastic('#eadcc4', .95); const put = (w, h, x, y, z, ry, mat, rx = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); m.receiveShadow = true; hall.add(m); return m; };
  put(3.4, 3.6, 0, .1, -2, 0, new THREE.MeshStandardMaterial({ map: texture(wood, { repeat: [2.4, 2.4] }), roughness: .42 }), -Math.PI / 2); put(3.4, 2.9, 0, 1.5, -3.6, 0, warm); put(3.5, 2.9, -1.35, 1.5, -1.95, Math.PI / 2, warm); put(3.5, 2.9, 1.35, 1.5, -1.95, -Math.PI / 2, warm); put(3.4, 3.6, 0, 2.7, -2, 0, plastic('#f4ecdd', .95), Math.PI / 2);
  const table2 = box(.95, .05, .34, plastic('#7b5233', .5), .012); table2.position.set(.3, .86, -3.38); hall.add(table2); [-.1, .7].forEach((x) => { const l = box(.045, .76, .28, plastic('#6c4629', .5), .01); l.position.set(x, .47, -3.38); hall.add(l); });
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(.11, .17, .22, 40, 1, true), new THREE.MeshStandardMaterial({ color: '#ffe9c2', emissive: '#ffc877', emissiveIntensity: 1.5, side: THREE.DoubleSide })); shade.position.set(.52, 1.3, -3.36); hall.add(shade); const stem = new THREE.Mesh(new THREE.CylinderGeometry(.02, .055, .32, 24), plastic('#ece7dd', .3)); stem.position.set(.52, 1.04, -3.36); hall.add(stem);
  const art = box(.52, .68, .03, plastic('#3b2c20', .5), .01); art.position.set(-.15, 1.62, -3.57); hall.add(art); const print = new THREE.Mesh(new THREE.PlaneGeometry(.44, .6), new THREE.MeshStandardMaterial({ map: texture(canvasOf(220, 300, (g) => { g.fillStyle = '#f3efe6'; g.fillRect(0, 0, 220, 300); g.fillStyle = '#1d6f86'; g.beginPath(); g.arc(110, 118, 52, 0, 7); g.fill(); g.fillStyle = '#d99b57'; g.fillRect(28, 176, 164, 66); g.fillStyle = '#214b5c'; g.beginPath(); g.moveTo(28, 242); g.lineTo(100, 150); g.lineTo(192, 242); g.fill(); })), roughness: .8 })); print.position.set(-.15, 1.62, -3.552); hall.add(print);
  scene.add(hall); const bulb = new THREE.PointLight('#ffca86', 9, 7, 1.6); bulb.position.set(.45, 1.55, -3); hall.add(bulb); const top = new THREE.SpotLight('#ffd9a0', 34, 9, .75, .8, 1.5); top.position.set(0, 2.6, -2.7); top.target.position.set(0, .1, .9); top.castShadow = true; top.shadow.mapSize.set(1024, 1024); top.shadow.radius = 6; top.shadow.bias = -.0006; top.shadow.normalBias = .03; scene.add(top, top.target);

  // The door itself, on its hinges
  const hinge = new THREE.Group(); hinge.position.set(W / 2 - .01, .1, -.12); const paintMat = plastic('#0a6f66', .38, { clearcoat: .5, clearcoatRoughness: .25 }); const leaf = new THREE.Group(); leaf.position.set(-(W - .03) / 2, (H - .12) / 2, 0); hinge.add(leaf); leaf.add(box(W - .03, H - .12, .05, paintMat, .008));
  [[.52, .74], [-.44, .92]].forEach(([y, h]) => [-1, 1].forEach((k) => { const x = k * .235; const f = box(.37, h, .02, paintMat, .01); f.position.set(x, y, .028); leaf.add(f); const i = box(.27, h - .1, .02, paintMat, .02); i.position.set(x, y, .04); leaf.add(i); }));
  const brass = metal('#c9a35a', .24); const plate = box(.05, .22, .012, brass, .012); plate.position.set(-.44, -.02, .034); leaf.add(plate); const bar = new THREE.Mesh(new THREE.CapsuleGeometry(.011, .1, 6, 14), brass); bar.rotation.z = Math.PI / 2; bar.position.set(-.385, .02, .075); leaf.add(bar); const stub = new THREE.Mesh(new THREE.CylinderGeometry(.012, .012, .05, 16), brass); stub.rotation.x = Math.PI / 2; stub.position.set(-.44, .02, .055); leaf.add(stub); scene.add(hinge);

  // On the step: a mat, and the basket with today's order
  const mat = new THREE.Mesh(new THREE.BoxGeometry(1.02, .022, .46), cloth('#7d6a50', { repeat: [14, 7], threads: 12, bump: 2 })); mat.position.set(0, .11, .29); mat.castShadow = mat.receiveShadow = true; scene.add(mat);
  const wicker = canvasOf(256, 256, (g, S) => { g.fillStyle = '#6d4a28'; g.fillRect(0, 0, S, S); for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) { const up = (x + y) % 2; const q = g.createLinearGradient(0, y * 32, 0, y * 32 + 32); q.addColorStop(0, up ? '#8f6637' : '#a97f4c'); q.addColorStop(.4, up ? '#cfa56b' : '#e2bd86'); q.addColorStop(1, '#7a5530'); g.fillStyle = q; g.beginPath(); g.roundRect(x * 32 + 1, y * 32 + 2, up ? 30 : 31, 28, 9); g.fill(); } });
  const cane = new THREE.MeshStandardMaterial({ map: texture(wicker, { repeat: [7, 1.4] }), bumpMap: texture(wicker, { color: false, repeat: [7, 1.4] }), bumpScale: 2.4, roughness: .75, side: THREE.DoubleSide });
  const basket = new THREE.Group(); const ring = (w, d, y) => { const pts = []; for (let i = 0; i <= 96; i += 1) { const a = (i / 96) * 6.2832; const c = Math.cos(a); const s = Math.sin(a); const k = (Math.abs(c) ** 5 + Math.abs(s) ** 5) ** (-1 / 5); pts.push(V((c * k * w) / 2, y, (s * k * d) / 2)); } return pts; };
  { const rows = [[.6, .42, 0], [.62, .435, .07], [.645, .45, .14], [.665, .465, .2]].map((r) => ring(...r)); const pos = []; const uv = []; const ix = []; rows.forEach((r, j) => r.forEach((v, i) => { pos.push(v.x, v.y, v.z); uv.push(i / 96, j / 3); })); for (let j = 0; j < 3; j += 1) for (let i = 0; i < 96; i += 1) { const a = j * 97 + i; ix.push(a, a + 97, a + 1, a + 1, a + 97, a + 98); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); const m = new THREE.Mesh(g, cane); m.castShadow = m.receiveShadow = true; basket.add(m); }
  { const rim = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ring(.67, .47, .205), true), 160, .014, 10), new THREE.MeshStandardMaterial({ map: texture(wicker, { repeat: [40, 1] }), roughness: .7 })); rim.castShadow = true; basket.add(rim); }
  const clothes = pile(['#dfe7ee', '#ffffff', '#4aa8dc', '#ffffff', '#f0dfc8', '#17877d', '#ffffff'], { w: .54, d: .37, seed: 3 }); clothes.scale.set(1, .62, 1); clothes.children.slice(0, 3).forEach((m) => { m.scale.set(.84, 1, .82); }); clothes.position.y = .03; basket.add(clothes); basket.position.set(-.05, .122, .3); basket.rotation.y = .16; scene.add(basket);
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(.17, .125, .32, 48), plastic('#eceae4', .6)); pot.position.set(-.98, .16, .36); pot.castShadow = pot.receiveShadow = true; scene.add(pot);
  const leafGeo = new THREE.PlaneGeometry(.085, .62, 4, 14); { const p = leafGeo.attributes.position; for (let i = 0; i < p.count; i += 1) { const v = p.getY(i) / .62 + .5; const x = p.getX(i) * Math.sin(Math.min(1, v * 1.05) * 2.75 + .25) * 1.15; p.setXYZ(i, x, v * .62, v * v * .3 - Math.abs(x) * .5); } leafGeo.computeVertexNormals(); }
  const greens = ['#2f6b45', '#3d7f52', '#28593a'].map((c) => plastic(c, .5, { side: THREE.DoubleSide, clearcoat: .3 })); for (let i = 0; i < 24; i += 1) { const l = new THREE.Mesh(leafGeo, greens[i % 3]); l.position.set(-.98, .3, .36); l.rotation.set(-.12 - (i % 4) * .13, i * 2.4, 0, 'YXZ'); l.scale.setScalar(.7 + ((i * 7) % 5) * .11); l.castShadow = true; scene.add(l); }
  const key = sun('#e6f0ff', 1.5, [-3.2, 4.2, 5], 3, 7); scene.add(key, new THREE.HemisphereLight('#e2edf5', '#8d918c', .55));
  let t = 2.6; const LONG = 11;
  const place = () => {
    const c = t % LONG; const open = ease((c - .8) / 2) - ease((c - 8.6) / 1.7); hinge.rotation.y = -open * 1.42; bulb.intensity = 9; top.intensity = 34 * Math.min(1, open * 1.6);
    const near = .5 - .5 * Math.cos((c / LONG) * 6.2832); camera.position.set(-.72 + near * .2, 1.12 + near * .03, 4.25 - near * .3); camera.lookAt(-.02, .93, 0);
  };
  place(); return { scene, camera, exposure: 1, fit: (k) => { camera.fov = Math.min(44, 31 / Math.min(1, k + .12)); }, step: (dt) => { t += dt; place(); } };
};
