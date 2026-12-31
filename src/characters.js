// Characters page: one walker in several foreground styles over the river.
//   0        all styles side by side      1 to 5  one style, walking
//   A, D     walk (it walks by itself until you press one)
//   B        strokes / the plain scene     X, C  wider, taller cells (shift: smaller)
//   H        hide the text
//   ?style=2 opens on one style
import { Painter } from './gl.js';
import { StrokeLayer, readCell, cellKey } from './strokes.js';
import { makeBackdrop } from './backdrop.js';
import { OUTPUT } from './glsl.js';
import { listScenes, openScene } from './scenes.js';
import { walker, ledge, groundAt } from './walker.js';
import { STYLES } from './styles.js';

const LOOP = 12, SPEED = 66;   // seconds; units per second
const query = new URLSearchParams(location.search);
const back = document.getElementById('back'), front = document.getElementById('front'), info = document.getElementById('info');
const ctx = front.getContext('2d');

// lays the walker's colours and stroke directions over the scene
const PLACE = `
  ${OUTPUT}
  uniform sampler2D tColour, tAngles;
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    vec4 c = texelFetch(tColour, p, 0), a = texelFetch(tAngles, p, 0);
    if (c.a < 0.5) discard;
    outColor = vec4(c.rgb, 1.0);
    outDirection = a.a > 0.5 ? vec4(a.rgb, 1.0) : vec4(0.5, 0.5, 0.0, 1.0);
  }`;

let painter, place;
try { painter = new Painter(back); place = painter.program(PLACE); } catch (e) { info.textContent = e.message; throw e; }

let only = Number(query.get('style')) || 0;
let cell = readCell(query.get('cell')), strokes = true, view = null, river = null;
const me = { x: 0, face: 1, phase: 0, stride: 0, auto: true }, keys = new Set();

function layerCanvas(w, h) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  return cv;
}

async function build() {
  const W = Math.max(64, innerWidth), H = Math.max(64, innerHeight);
  // sit a little higher in the photo than the photo page does, as the ledge covers the bottom
  river ??= await openScene({ ...(await listScenes()).find((x) => x.id === 'river'), focus: [0.5, 0.55] });
  const backdrop = makeBackdrop(painter, river, W, H), old = view;
  painter.resize(W, H);
  front.width = W; front.height = H;
  const colour = layerCanvas(W, H), angles = layerCanvas(W, H);
  const u = Math.min(H * 0.0036, W / 5 / 62);   // pixels per unit
  view = {
    W, H, u, backdrop, layer: new StrokeLayer(painter, W, H, { cell }), colour, angles, held: STYLES.map(() => null),
    base: H - 22 * u, wide: W / u,
    tColour: painter.fromImage(colour, { photo: true }), tAngles: painter.fromImage(angles),
  };
  if (old) { old.layer.free(); old.backdrop.free(); painter.free(old.tColour, old.tAngles); }
}
let building = false, again = false;
async function rebuild() {
  if (building) { again = true; return; }
  building = true;
  do { again = false; try { await build(); } catch (e) { console.error(e); info.textContent = e.message; } } while (again);
  building = false;
}

// Draw one style in the columns from x0 to x1 (screen pixels), walker at x.
function paintStyle(i, x0, x1, x, pose) {
  const { u, base, H } = view, style = STYLES[i];
  const place = (g, shapes, face, at, down, room, angles) => {
    for (const c of angles ? [g, angles] : [g]) { c.save(); c.beginPath(); c.rect(x0, 0, x1 - x0, H); c.clip(); c.translate(at, down); }
    style.paint(g, shapes, u, face, room, angles);
    g.restore(); angles?.restore();
  };
  const both = (g, angles) => {
    const pad = 12;
    // the ledge overlaps its column so no edge shows
    const ground = ledge(-pad, (x1 - x0) / u + pad, 40);
    place(g, ground, 1, x0, base, { x: pad * u, y: 8 * u, w: x1 - x0 + 2 * pad * u, h: 40 * u }, angles);
    const y = base + groundAt((x - x0) / u) * u;
    place(g, walker(pose.time, pose.stride, pose.phase), pose.face, x, y, { x: 60 * u, y: 112 * u, w: 120 * u, h: 122 * u }, angles);
  };
  if (style.inScene) both(view.colour.getContext('2d'), view.angles.getContext('2d'));
  else both(ctx);
}

function render(now) {
  const { W, H, backdrop, layer, u, wide } = view;
  ctx.clearRect(0, 0, front.width, front.height);
  for (const cv of [view.colour, view.angles]) cv.getContext('2d').clearRect(0, 0, W, H);
  const shown = STYLES[only - 1] ? [only - 1] : STYLES.map((_, i) => i), each = front.width / shown.length;
  shown.forEach((i, n) => {
    // hold the pose between a style's own frames
    const beat = Math.floor((now / 1000) * STYLES[i].fps);
    const pose = { time: now / 1000, stride: only ? me.stride : 0, phase: me.phase, face: only ? me.face : 1, x: me.x };
    if (!view.held[i] || view.held[i].beat !== beat) view.held[i] = { beat, ...pose };
    const h = view.held[i];
    paintStyle(i, Math.round(n * each), Math.round((n + 1) * each), only ? (wide / 2 + h.x) * u : (n + 0.52) * each, h);
  });
  backdrop.draw((now / 1000 / LOOP) % 1);
  if (shown.some((i) => STYLES[i].inScene)) {
    painter.refresh(view.tColour, view.colour, { photo: true });
    painter.refresh(view.tAngles, view.angles);
    painter.draw(place, backdrop.scene, { tColour: view.tColour, tAngles: view.tAngles });
  }
  if (strokes) layer.render(backdrop.scene); else painter.show(backdrop.scene.textures[0]);
  if (!only && !info.hidden) {
    ctx.font = `600 ${Math.round(13 + front.width / 400)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    shown.forEach((i, n) => {
      const text = `${i + 1}  ${STYLES[i].name}`, x = (n + 0.5) * each, w = ctx.measureText(text).width;
      ctx.fillStyle = '#0b0d10cc'; ctx.fillRect(x - w / 2 - 9, 52, w + 18, 28);
      ctx.fillStyle = '#f2f4f7'; ctx.fillText(text, x, 71);
    });
  }
}

let last = performance.now(), frameMs = 16.7;
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  frameMs += (now - last - frameMs) * 0.05;
  last = now;
  if (view) {
    const half = view.wide / 2 - 30;
    let go = 0;
    if (me.auto) { if (Math.abs(me.x) > half) me.face = -Math.sign(me.x); go = me.face; } else go = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    if (go) me.face = go;
    me.stride += ((go ? 1 : 0) - me.stride) * Math.min(1, dt * 10);
    me.x = Math.max(-half - 1, Math.min(half + 1, me.x + go * SPEED * dt));
    me.phase += dt * 6.4 * me.stride;
    render(now);
    info.textContent = `${only ? STYLES[only - 1].name : 'all styles'}, ${view.W}x${view.H}, ${Math.round(1000 / Math.max(frameMs, 1))} fps\n`
      + `[0] all   ${STYLES.map((s, i) => `[${i + 1}] ${s.name}`).join('   ')}\n`
      + `[A D] walk   [B] ${strokes ? 'strokes' : 'photo'}   [X] [C] cell ${cell.join('x')} (shift: smaller)   [H] hide this`;
  }
  requestAnimationFrame(frame);
}

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (['a', 'd', 'arrowleft', 'arrowright'].includes(k)) { keys.add(k); me.auto = false; e.preventDefault(); }
  if (k === '0' || STYLES[Number(k) - 1]) { only = Number(k); if (view) view.held = STYLES.map(() => null); }
  if (k === 'b') strokes = !strokes;
  const size = cellKey(cell, e);
  if (size) { cell = size; if (view) { view.layer.free(); view.layer = new StrokeLayer(painter, view.W, view.H, { cell }); } }
  if (k === 'h') info.hidden = document.querySelector('nav').hidden = !info.hidden;
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
let timer;
addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(rebuild, 200); });
window.charactersPage = { me, render, get view() { return view; } };
rebuild();
requestAnimationFrame(frame);
