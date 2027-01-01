// The page: open a photo, see it drawn in moving strokes, and adjust it.
//   ?photo=river  open on an example from photos/scenes.json
//   ?cell=6x8     size of the strokes' cells, in pixels
//   ?t=0.25       freeze at a point in the loop (0 to 1)
// Keys: Ctrl+Z and Ctrl+Y undo and redo in the editor, X and C change the stroke width and height (with shift, down), W the
// wind, B shows it without strokes, M the material map, E edits it (Esc when done), H
// hides the controls.
import { Painter } from './gl.js';
import { StrokeLayer, readCell, cellKey, LEAST, MOST } from './strokes.js';
import { makeBackdrop } from './backdrop.js';
import { listScenes, openScene, bestExposure } from './scenes.js';
import { mapToCanvas } from './map.js';
import { makeEditor } from './paint.js';
import { recordVideo, videoSize } from './video.js';
import { loadModel } from './recognise.js';

const LOOP = 12;   // seconds
const query = new URLSearchParams(location.search), $ = (id) => document.getElementById(id);
const canvas = $('view');
// a phone, either way up; style.css asks the same
const small = matchMedia('(max-width: 640px), (max-height: 500px)');
// the local server can save maps into the project; on the web there is nowhere to
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);

let hush;
function say(text, stay = false) {
  clearTimeout(hush);
  $('message').textContent = text; $('message').hidden = !text;
  if (text && !stay) hush = setTimeout(() => say(''), 6000);
}

let painter;
try { painter = new Painter(canvas); } catch (e) { say(e.message, true); throw e; }

let scenes = [], scene = null, view = null, recording = null;
let cell = readCell(query.get('cell')), strokes = true, gust = 1, exposure = 1, whole = false;
let seconds = 6;

// The picture's size in its own pixels. Each covers a whole number of screen
// pixels, so strokes stay even on displays set to 125% and the like.
function room() {
  const ratio = devicePixelRatio || 1, each = Math.max(1, Math.round(ratio)) / ratio;
  let w = innerWidth / each, h = innerHeight / each;
  // on a phone the editor takes the lower half, so all of the photo goes above it
  const above = editor.open && innerWidth <= 640;
  if (above) h *= 0.52;
  if (whole || above) {
    const k = Math.min(w / scene.img.width, h / scene.img.height);
    w = scene.img.width * k; h = scene.img.height * k;
  }
  return { w: Math.max(48, Math.floor(w)), h: Math.max(48, Math.floor(h)), each, above };
}

function build() {
  const { w, h, each, above } = room();
  // showing the whole photo leaves no room for an example's own zoom
  const backdrop = makeBackdrop(painter, whole || above ? { ...scene, settings: { ...scene.settings, zoom: 1 } } : scene, w, h), old = view;
  painter.resize(w, h);
  Object.assign(canvas.style, { width: `${w * each}px`, height: `${h * each}px`, left: `${Math.max(0, (innerWidth - w * each) / 2)}px`, top: `${Math.max(0, (innerHeight * (above ? 0.52 : 1) - h * each) / 2)}px` });
  view = { w, h, backdrop, layer: new StrokeLayer(painter, w, h, { cell }) };
  if (old) { old.layer.free(); old.backdrop.free(); }
  editor.draw();
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));

// only the latest request to open something counts
let asked = 0;
async function open(settings) {
  const mine = ++asked;
  say(settings.url ? 'Working out what is in your photo' : `Opening ${settings.name}`, true);
  await nextFrame();   // let the message show before the heavy work
  try {
    const next = await openScene(settings);
    if (mine !== asked) return;
    scene = next;
    whole = Boolean(settings.url);
    exposure = settings.exposure ?? bestExposure(scene.img);
    editor.forget();
    build();
    showState();
    say(!settings.url ? '' : scene.by === 'colour' ? 'Sorted by colour only, so expect mistakes. Fix them with Edit flow.' : 'Is the wrong thing moving? Fix it with Edit flow.');
  } catch (e) { console.error(e); if (mine === asked) say(e.message); }
}

function openFile(file) {
  if (!file || recording) return;
  if (file.type && !file.type.startsWith('image/')) { say('That file is not a photo.'); return; }
  const url = URL.createObjectURL(file), name = file.name.replace(/\.[^.]+$/, '') || 'photo';
  let id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'photo';
  for (let n = 2, base = id; scenes.some((s) => s.id === id); n++) id = `${base.slice(0, 36)}-${n}`;
  open({ id, name, url }).finally(() => { if (scene?.settings.url !== url) URL.revokeObjectURL(url); });
}

const asDataUrl = (blob) => new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result); r.onerror = () => fail(r.error); r.readAsDataURL(blob); });
// writes the map, and for a photo of your own the photo and its entry in scenes.json too
async function save() {
  const { settings, map } = scene, send = { id: settings.id, map: mapToCanvas(map).toDataURL('image/png') };
  if (settings.url) Object.assign(send, { image: await asDataUrl(await (await fetch(settings.url)).blob()), name: settings.name });
  const r = await fetch('save-scene', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(send) });
  if (!r.ok) throw new Error(await r.text() || 'Could not save.');
  scenes = await listScenes();
  if (settings.url) { URL.revokeObjectURL(settings.url); scene.settings = scenes.find((s) => s.id === settings.id); showExamples(); }
  return 'Saved.';
}

const editor = makeEditor({ canvas, scene: () => scene, view: () => view, save: LOCAL ? save : null, closed: () => { $('controls').hidden = false; if (innerWidth <= 640) build(); } });

function render(t) {
  view.backdrop.draw(t, { gust, exposure, grain: cell[0] });
  if (strokes) view.layer.render(view.backdrop.scene); else painter.show(view.backdrop.scene.textures[0]);
}

// for the console: strokesPage.t = 0.25 freezes the loop there, null lets it run
const page = window.strokesPage = { t: query.has('t') ? Number(query.get('t')) : null, painter, render, get view() { return view; }, get scene() { return scene; } };
const started = performance.now();
const now = () => page.t ?? (Math.max(0, performance.now() - started) / 1000 / LOOP) % 1;
function frame() {
  gust += (Number($('wind').value) / 100 - gust) * 0.03;   // the wind picks up and drops gradually
  if (view && !recording) render(now());
  requestAnimationFrame(frame);
}

// ---- controls
function showExamples() {
  $('examples').replaceChildren(...scenes.map((s) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: s.short || s.name });
    b.onclick = () => open(s);
    b.dataset.id = s.id;
    return b;
  }));
}
const steppers = document.querySelectorAll('.stepper button');
let shownId = null;   // the example last swiped into view
function showState() {
  $('light').value = Math.round(exposure * 100);
  $('wideNow').value = cell[0]; $('tallNow').value = cell[1]; $('lightNow').value = $('light').value;
  $('windNow').value = $('wind').value;
  for (const b of steppers) { const v = cell[b.dataset.side === 'wide' ? 0 : 1] + Number(b.dataset.by); b.disabled = v < LEAST || v > MOST; }
  $('fit').setAttribute('aria-pressed', whole); $('fill').setAttribute('aria-pressed', !whole);
  for (const b of $('length').children) b.setAttribute('aria-pressed', Number(b.dataset.value) === seconds);
  if (view) $('weight').textContent = `About ${Math.max(1, Math.round(videoSize(canvas, seconds)))} MB.`;
  $('compare').setAttribute('aria-pressed', !strokes);
  for (const b of $('examples').children) b.setAttribute('aria-pressed', b.dataset.id === scene?.settings.id);
  if (small.matches && shownId !== scene?.settings.id) {
    shownId = scene?.settings.id;
    const row = $('examples'), b = row.querySelector('[aria-pressed="true"]');
    if (b) row.scrollTo({ left: b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' });
  }
}
let later = 0;
function resizeStrokes(next) {
  cell = next;
  showState();
  // a new size means new shaders, so do it at most once a frame
  if (view && !later) later = requestAnimationFrame(() => { later = 0; view.layer.free(); view.layer = new StrokeLayer(painter, view.w, view.h, { cell }); });
}
function hideControls(hide) { $('controls').hidden = hide; $('show').hidden = !hide; }
function edit() {
  if (!view) return;
  if (editor.toggle()) {
    $('controls').hidden = true; $('show').hidden = true;
    if (innerWidth <= 640) build();
  }
}

// fetch the recogniser while they pick a photo, and not for those who only look
const early = () => loadModel().catch(() => {});
$('file').onclick = early;
$('file').onchange = (e) => { openFile(e.target.files[0]); e.target.value = ''; };
for (const b of steppers) b.onclick = () => { const by = Number(b.dataset.by); resizeStrokes(b.dataset.side === 'wide' ? [cell[0] + by, cell[1]] : [cell[0], cell[1] + by]); };
$('light').oninput = (e) => { exposure = Number(e.target.value) / 100; showState(); };
$('wind').oninput = showState;
const setWhole = (v) => { if (!scene || whole === v) return; whole = v; build(); showState(); };
$('fit').onclick = () => setWhole(true);
$('fill').onclick = () => setWhole(false);
$('compare').onclick = () => { strokes = !strokes; showState(); };
$('edit').onclick = edit;
$('length').onclick = (e) => { if (e.target.dataset.value) { seconds = Number(e.target.dataset.value); showState(); } };
// Settings are only put away on small screens, where one drawer is open at a time
function drawer(name, open) {
  if (name === 'save') $('save').hidden = !open; else $('settings').classList.toggle('open', open);
  $(name === 'save' ? 'saving' : 'setting').setAttribute('aria-expanded', open);
  $('controls').classList.toggle('deep', !$('save').hidden || $('settings').classList.contains('open'));
}
$('saving').onclick = () => {
  const open = $('save').hidden;
  drawer('save', open);
  if (small.matches) drawer('settings', false);
  if (open) $('save').scrollIntoView({ block: 'nearest' });
};
$('setting').onclick = () => { drawer('settings', !$('settings').classList.contains('open')); drawer('save', false); };
// on a small screen a tap on the picture clears the controls away, or brings them back
canvas.onclick = () => { if (small.matches && !editor.open && !recording) hideControls(!$('controls').hidden); };
// the i shows its note on hover; a click or tap keeps it open until the next one
const explain = (on) => $('why').setAttribute('aria-expanded', on);
$('why').onclick = () => explain($('why').getAttribute('aria-expanded') !== 'true');
addEventListener('pointerdown', (e) => { if (!$('why').contains(e.target)) explain(false); });
$('hide').onclick = () => { hideControls(true); $('show').focus(); };
$('show').onclick = () => { hideControls(false); $('hide').focus(); };
$('picture').onclick = () => {
  if (!view) return;
  render(now());   // the canvas can only be read straight after drawing
  canvas.toBlob((blob) => {
    if (blob) download(blob, 'png'); else say('The image could not be saved.');
  });
};
function download(blob, ending) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: `${scene.settings.id}-hatchii.${ending}` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
$('cancel').onclick = () => recording?.abort();
$('video').onclick = async () => {
  if (!view || recording) return;
  recording = new AbortController();
  gust = Number($('wind').value) / 100;   // no wind still picking up, or the ends would not meet
  $('controls').inert = true; $('busy').hidden = false; $('cancel').focus();
  const progress = (share) => { $('bar').value = share; $('done').value = `${Math.floor(share * 100)}%`; };
  progress(0);
  try {
    const { blob, type } = await recordVideo(painter, render, seconds, LOOP, { progress, signal: recording.signal });
    download(blob, type);
    say(`Saved a ${seconds} second video.`);
  } catch (e) { if (e.name !== 'AbortError') { console.error(e); say(`The video could not be saved. ${e.message}`); } }
  recording = null;
  $('controls').inert = false; $('busy').hidden = true; $('video').focus();
  if (resized) { resized = false; build(); }
};

addEventListener('keydown', (e) => {
  if (e.key === 'Escape') explain(false);
  if (!view || recording) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && !e.altKey && editor.open && (k === 'z' || k === 'y')) {
    e.preventDefault();
    if (k === 'y' || e.shiftKey) editor.redo(); else editor.undo();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (k === 'escape' && editor.open) edit();   // the same as Done
  const size = cellKey(cell, e);
  if (size) resizeStrokes(size);
  if (k === 'b') $('compare').click();
  if (k === 'e') edit();
  if (k === 'm') editor.toggleMap();
  if (k === 'w') { const v = Number($('wind').value); $('wind').value = v < 50 ? 100 : v < 150 ? 200 : 0; showState(); }
  if (k === 'h' && !editor.open) hideControls(!$('controls').hidden);
});
addEventListener('paste', (e) => openFile([...e.clipboardData.files][0]));
let over = 0;
addEventListener('dragenter', (e) => { e.preventDefault(); over++; $('drop').hidden = false; early(); });
addEventListener('dragleave', () => { if (--over <= 0) { over = 0; $('drop').hidden = true; } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); over = 0; $('drop').hidden = true; openFile(e.dataTransfer.files[0]); });
let timer, resized = false;
addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(() => { if (recording) resized = true; else if (scene) { shownId = null; build(); showState(); } }, 200); });

showState();
requestAnimationFrame(frame);
try {
  scenes = await listScenes();
  showExamples();
  await open(scenes.find((s) => s.id === query.get('photo')) || scenes[0]);
} catch (e) { say(e.message, true); }
