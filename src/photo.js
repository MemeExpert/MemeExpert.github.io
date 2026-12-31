// Photo page: a still photo set moving by its material map and drawn in strokes.
//   ?photo=river  which scene in photos/scenes.json
//   ?cell=6x8     size of the stroke cells, in pixels
//   ?t=0.25       freeze at a point in the loop (0 to 1)
// Drop an image file on the page to try it; E edits its map.
import { Painter } from './gl.js';
import { StrokeLayer, readCell, cellKey } from './strokes.js';
import { makeBackdrop } from './backdrop.js';
import { listScenes, openScene } from './scenes.js';
import { mapToCanvas } from './map.js';
import { makeEditor } from './paint.js';

const LOOP = 12;   // seconds
const WINDS = [['breeze', 1], ['strong wind', 1.8], ['calm', 0.25]];
const query = new URLSearchParams(location.search);
const canvas = document.getElementById('view'), info = document.getElementById('info');
let painter;
try { painter = new Painter(canvas); } catch (e) { info.textContent = e.message; throw e; }

let scenes = [], scene = null, view = null, problem = '';
let cell = readCell(query.get('cell')), strokes = true, wind = 0, gust = 1, unsaved = false;

function build() {
  const W = Math.max(64, innerWidth), H = Math.max(64, innerHeight);
  const backdrop = makeBackdrop(painter, scene, W, H), old = view;
  painter.resize(W, H);
  view = { W, H, backdrop, scene: backdrop.scene, layer: new StrokeLayer(painter, W, H, { cell }) };
  if (old) { old.layer.free(); old.backdrop.free(); }
  editor.draw();
}

// only the latest request to open a scene counts
let asked = 0;
async function open(settings) {
  const mine = ++asked;
  try {
    const next = await openScene(settings);
    if (mine !== asked) return;
    scene = next; unsaved = false; problem = '';
    editor.forget();
    build();
  } catch (e) { console.error(e); if (mine === asked) problem = e.message; }
}

const asDataUrl = (blob) => new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result); r.onerror = () => fail(r.error); r.readAsDataURL(blob); });
const editor = makeEditor({
  canvas, scene: () => scene, view: () => view,
  changed() { unsaved = true; },
  // writes the map, and for a dropped photo the photo and its entry in scenes.json too
  async save() {
    const { settings, map } = scene, send = { id: settings.id, map: mapToCanvas(map).toDataURL('image/png') };
    if (settings.url) {
      const file = await (await fetch(settings.url)).blob();
      Object.assign(send, { image: await asDataUrl(file), name: settings.name });
    }
    let r;
    try { r = await fetch('save-scene', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(send) }); } catch { r = { status: 404 }; }
    if (r.status === 404 || r.status === 405) {   // on the web there is nowhere to save to
      Object.assign(document.createElement('a'), { href: send.map, download: `${settings.id}.map.png` }).click();
      unsaved = false;
      return 'Downloaded the map. Put it in the photos folder of your own copy to keep it.';
    }
    if (!r.ok) throw new Error(await r.text() || 'Could not save.');
    scenes = await listScenes();
    if (settings.url) { URL.revokeObjectURL(settings.url); scene.settings = scenes.find((s) => s.id === settings.id); }
    unsaved = false;
    return 'Saved.';
  },
});

function render(t) {
  view.backdrop.draw(t, gust);
  if (strokes) view.layer.render(view.scene); else painter.show(view.scene.textures[0]);
}

// for the console: photoPage.t = 0.25 freezes the loop there, null lets it run
const page = window.photoPage = { t: query.has('t') ? Number(query.get('t')) : null, painter, render, get view() { return view; }, get scene() { return scene; } };
const started = performance.now();
let last = started, frameMs = 16.7;
function frame(now) {
  frameMs += (now - last - frameMs) * 0.05;
  last = now;
  gust += (WINDS[wind][1] - gust) * 0.02;   // the wind picks up and drops gradually
  if (view) {
    render(page.t ?? (Math.max(0, now - started) / 1000 / LOOP) % 1);
    info.textContent = `${problem ? problem + '\n' : ''}${scene.settings.name}${unsaved ? ' (map not saved)' : ''}, ${view.W}x${view.H}, ${Math.round(1000 / Math.max(frameMs, 1))} fps\n`
      + `${scenes.map((s, i) => `[${i + 1}] ${s.name}`).join('   ')}\n`
      + `[E] edit map   [M] show map   [W] ${WINDS[wind][0]}   [B] ${strokes ? 'strokes' : 'photo'}   [X] [C] cell ${cell.join('x')} (shift: smaller)   [H] hide this\ndrop an image here to try it`;
  } else if (problem) info.textContent = problem;
  requestAnimationFrame(frame);
}

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase(), pick = scenes[Number(k) - 1];
  if (pick) open(pick);
  if (k === 'e' && view) editor.toggle();
  if (k === 'm' && view) editor.toggleMap();
  const size = cellKey(cell, e);
  if (size) { cell = size; if (view) { view.layer.free(); view.layer = new StrokeLayer(painter, view.W, view.H, { cell }); } }
  if (k === 'w') wind = (wind + 1) % WINDS.length;
  if (k === 'b') strokes = !strokes;
  if (k === 'h') info.hidden = document.querySelector('nav').hidden = !info.hidden;
});
// a tap on a phone, which has no keys, moves on to the next scene
canvas.addEventListener('pointerup', (e) => {
  if (e.pointerType === 'touch' && scene && scenes.length) open(scenes[(scenes.findIndex((s) => s.id === scene.settings.id) + 1) % scenes.length]);
});
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (!f?.type.startsWith('image/')) return;
  const name = f.name.replace(/\.[^.]+$/, '');
  let id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'photo';
  for (let n = 2, base = id; scenes.some((s) => s.id === id); n++) id = `${base.slice(0, 36)}-${n}`;
  open({ id, name, url: URL.createObjectURL(f) });
});
let timer;
addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(() => { if (scene) build(); }, 200); });

try {
  scenes = await listScenes();
  await open(scenes.find((s) => s.id === query.get('photo')) || scenes.find((s) => s.first) || scenes[0]);
} catch (e) { problem = e.message; }
requestAnimationFrame(frame);
