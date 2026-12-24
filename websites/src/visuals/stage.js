import { NeutralToneMapping, PCFShadowMap, PMREMGenerator, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as scenes from './scenes.js';

/**
 * All moving scenes share one 3D renderer: each is drawn there and copied to its own canvas on the page, 30 times a
 * second and only while it is on the screen.
 */
let gl = null; let env = null; let broken = false; const playing = new Set(); let frame = 0; let last = 0; let turn = 0; let cost = 0; let building = Promise.resolve();
const renderer = () => {
  if (gl || broken) return gl;
  try {
    gl = new WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    gl.toneMapping = NeutralToneMapping; gl.shadowMap.enabled = true; gl.shadowMap.type = PCFShadowMap;
    const maker = new PMREMGenerator(gl); env = maker.fromScene(new RoomEnvironment(), .03).texture; maker.dispose();
    gl.domElement.addEventListener('webglcontextlost', () => { broken = true; playing.forEach((p) => p.canvas.parentElement?.classList.remove('on')); playing.clear(); });
  } catch { broken = true; gl = null; }
  return gl;
};

export const drawTo = (p) => {
  const w = p.canvas.clientWidth; const h = p.canvas.clientHeight; if (!w || !h) return;
  const z = Math.min(2, window.devicePixelRatio || 1); const W = Math.round(w * z); const H = Math.round(h * z);
  if (p.canvas.width !== W || p.canvas.height !== H) { p.canvas.width = W; p.canvas.height = H; p.scene.camera.aspect = W / H; p.scene.fit?.(W / H); p.scene.camera.updateProjectionMatrix(); }
  const dom = gl.domElement;
  if (dom.width < W || dom.height < H) gl.setSize(Math.max(dom.width, W), Math.max(dom.height, H), false);
  gl.setViewport(0, dom.height - H, W, H); gl.setScissor(0, dom.height - H, W, H); gl.setScissorTest(true);
  gl.toneMappingExposure = p.scene.exposure || 1;
  gl.render(p.scene.scene, p.scene.camera);
  p.ctx.drawImage(dom, 0, 0, W, H, 0, 0, W, H);
};
const loop = (now) => {
  frame = playing.size ? requestAnimationFrame(loop) : 0;
  const dt = (now - last) / 1000; if (dt < .031) return; last = now;
  if (document.hidden || broken) return;
  // On a slow device the scenes take turns, so the page itself stays smooth
  const all = [...playing].filter((p) => p.visible && !(p.still && p.drawn)); const share = cost > 26 ? 3 : cost > 13 ? 2 : 1; const began = performance.now(); turn += 1;
  all.forEach((p, i) => {
    p.waited = (p.waited || 0) + dt; if (share > 1 && all.length > 1 && (i + turn) % Math.min(share, all.length)) return;
    if (!p.still) p.scene.step(Math.min(.1, p.waited)); p.waited = 0; drawTo(p); if (!p.drawn) { p.drawn = true; p.ready(); }
  });
  if (all.length) { gl.getContext().flush(); const spent = Math.max(performance.now() - began, dt * 1000 - 34); cost = cost * .95 + Math.min(80, spent * share) * .05; }
};

/** One after another, with a pause for the page between them */
export const queue = (name, canvas, ready, wanted) => { const next = building.then(() => new Promise((ok) => { setTimeout(() => ok(wanted() ? play(name, canvas, ready) : null), 60); })); building = next.catch(() => {}); return next; };
export const play = (name, canvas, ready = () => {}) => {
  if (!renderer() || !scenes[name]) return null;
  const scene = scenes[name](env);
  const p = { canvas, ctx: canvas.getContext('2d'), scene, visible: true, still: false, drawn: false, ready };
  playing.add(p); if (!frame) { last = 0; frame = requestAnimationFrame(loop); }
  return {
    scene, seen: (on) => { p.visible = on; }, pause: (on) => { p.still = on; },
    stop: () => { playing.delete(p); scene.scene.traverse((o) => { o.geometry?.dispose(); [].concat(o.material || []).forEach((m) => { Object.values(m).forEach((v) => { if (v?.isTexture && v !== env) v.dispose(); }); m.dispose(); }); }); },
  };
};
