// The page: open a photo, see it drawn in moving strokes, and adjust it.
//   ?photo=river  open on an example from photos/scenes.json
//   ?cell=6x8     size of the strokes' cells, in pixels
//   ?t=0.25       freeze at a point in the loop (0 to 1)
// Keys: Ctrl+Z and Ctrl+Y undo and redo in the editor, + and - zoom, X and C change the stroke width and height (with shift, down), W the
// wind, B shows it without strokes, M the material map, E edits it (Esc when done), H
// hides the controls.
import { Painter } from './gl.js';
import { StrokeLayer, readCell, cellKey, LEAST, MOST } from './strokes.js';
import { makeBackdrop } from './backdrop.js';
import { listScenes, openScene, bestExposure } from './scenes.js';
import { mapToCanvas } from './map.js';
import { makeEditor } from './paint.js';
import { makeCropper } from './crop.js';
import { recordVideo, videoSize } from './video.js';
import { loadModel } from './recognise.js';
import { countVisit, countVideo } from './count.js';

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
let seconds = 6;   // how long a video to save; 0 is a still image

// the part of the photo in use: all of it, unless it has been cropped
const cutOf = () => scene.cut || { x: 0, y: 0, w: scene.img.width, h: scene.img.height };

// The picture's size in its own pixels. Each covers a whole number of screen
// pixels, so strokes stay even on displays set to 125% and the like.
function room() {
  const ratio = devicePixelRatio || 1, base = Math.max(1, Math.round(ratio)) / ratio;
  let each = base, w = innerWidth / each, h = innerHeight / each;
  // on a phone the editor takes the lower half, so all of the photo goes above it
  const above = editor.open && innerWidth <= 640;
  if (above) h *= 0.52;
  if (whole || above) {
    const cut = cutOf(), k = Math.min(w / cut.w, h / cut.h);
    w = cut.w * k; h = cut.h * k;
  } else { each *= lens; w /= lens; h /= lens; }
  return { w: Math.max(48, Math.floor(w)), h: Math.max(48, Math.floor(h)), each, base, above };
}

// A photo that fills the screen can be dragged about. It is drawn
// larger than the screen, and `pan` says how far the screen is into it, in CSS
// pixels: { x, y, mostX, mostY, vx, vy }. null when it is not that large.
// Zooming is of two kinds. `closer` draws the photo larger, in more strokes, and
// 1 is where it fills the screen. `lens` only makes what is drawn look larger,
// strokes and all.
let closer = 1, lens = 1, zoomKind = 'lens';
let zooming = null;   // while it lasts: { k, to }, how far the picture is stretched, and where the fingers or the mouse are
let pan = null, centre = null;   // centre: what the middle of the screen shows, as shares of the photo
// The controls lie over the bottom of a small screen, or its left when it is on
// its side. Pictures are framed in what they leave clear, so a photo can go
// further up than its own end, by as much as they cover.
let cover = { left: 0, bottom: 0 }, share = [0.5, 0.5];   // share: how far it has been dragged, of how far it can be
function covered() {   // 14: the controls' round corners, which the picture goes behind
  const box = $('controls');
  if (!small.matches || box.hidden || editor.open) return { left: 0, bottom: 0 };
  return innerWidth > 640 ? { left: box.offsetWidth, bottom: 0 } : { left: 0, bottom: box.offsetHeight - 14 };
}
const between = (v, least, most) => Math.min(most, Math.max(least, v));

// What gets saved is the whole photo, or all of its crop, whatever the screen
// shows. The strokes are as large in it as on screen, within limits on its longer
// side: a small screen must not cost it detail, nor a large one make a video
// that is hard to play.
const SHORTEST = 960, LONGEST = 1920;
function savedSize() {
  const cut = cutOf(), long = Math.max(cut.w, cut.h), scale = between(view.plain, SHORTEST / long, LONGEST / long);
  return { w: Math.max(48, Math.round(cut.w * scale)), h: Math.max(48, Math.round(cut.h * scale)) };
}

// saving: the picture as it is to be saved, whatever the screen shows
// hold: { at, to }, a point of the photo (as shares) to have at a point of the screen
function build(saving = false, hold = null) {
  const screen = room(), { above } = screen, cut = cutOf();
  let { w, h, each } = screen, x = 0, y = 0, scale = 0;   // x, y: the picture's corner, in the photo as drawn at `scale`
  pan = null;
  if (saving) {
    ({ w, h } = savedSize());
    each *= Math.min(1, innerWidth / (w * each), innerHeight / (h * each));
  }
  if (saving || whole || above) {
    scale = Math.max(w / cut.w, h / cut.h);
    x = (cut.w * scale - w) / 2; y = (cut.h * scale - h) / 2;
  } else {
    // an example's own zoom is for the photo as it came
    const zoom = scene.cut ? 1 : scene.settings.zoom ?? 1, [fx, fy] = scene.cut ? [0.5, 0.5] : scene.settings.focus || [0.5, 0.5];
    const w1 = Math.floor(innerWidth / screen.base), h1 = Math.floor(innerHeight / screen.base);   // the screen without the lens, which changes nothing of what is drawn
    scale = Math.max(w1 / cut.w, h1 / cut.h) * zoom * closer;   // picture pixels for each of the photo's
    const W = cut.w * scale, H = cut.h * scale;
    const spare = (size, span, f, c) => between(c === undefined ? (size - span) * f : c * size - span / 2, 0, Math.max(0, size - span));
    // where the screen's corner is in the whole photo
    const from = hold ? [0, 1].map((i) => hold.at[i] + ([w, h][i] / 2 - hold.to[i] / each) / [W, H][i]) : centre;
    const left = x = spare(W, w, fx, from?.[0]), top = y = spare(H, h, fy, from?.[1]);
    if (editor.open) { w = Math.min(w, Math.floor(W)); h = Math.min(h, Math.floor(H)); } else {
      // as much of the photo round that as is sensible. Movement is sized by the
      // picture's height, so a zoomed example only slides sideways.
      const near = closer > 1;   // then it is redrawn on reaching the end of what is drawn
      let wide = Math.floor(Math.min(W, w1 * (near && !small.matches ? 2 : 4))), tall = zoom > 1 && closer === 1 ? h1 : Math.floor(Math.min(H, h1 * (near ? 2 : 4)));
      // nor more than a graphics chip should be asked to hold
      const most = Math.max(1.5 * w1 * h1, 1e7);
      if (wide * tall > most) { if (tall > h1) tall = Math.max(h1, Math.floor(most / wide)); else wide = Math.max(w1, Math.floor(most / tall)); }
      if (!small.matches && closer === 1 && lens === 1 && wide - w <= 8 && tall - h <= 8) { wide = w; tall = h; }
      x = between(left + w / 2 - wide / 2, 0, W - wide); y = between(top + h / 2 - tall / 2, 0, H - tall);
      if (small.matches || closer !== 1 || lens !== 1 || wide > w || tall > h) pan = { x: (left - x) * each, y: (top - y) * each, mostX: (wide - w) * each, mostY: (tall - h) * each, vx: 0, vy: 0, from: [x, y], scale };
      if (pan?.mostX > 1) share[0] = pan.x / pan.mostX;
      if (pan?.mostY > 1) share[1] = pan.y / pan.mostY;
      w = wide; h = tall;
    }
  }
  const plain = saving || whole || above ? scale : scale / closer;
  const crop = { x: cut.x + x / scale, y: cut.y + y / scale, w: w / scale, h: h / scale };
  const backdrop = makeBackdrop(painter, scene, w, h, crop), old = view;
  painter.resize(w, h);
  cover = covered();
  view = { w, h, each, scale, plain, screen, backdrop, layer: new StrokeLayer(painter, w, h, { cell }) };
  show(hold);
  if (old) { old.layer.free(); old.backdrop.free(); }
  editor.draw();
}

// Puts the picture somewhere on the screen, at some size, in CSS pixels. Usually
// the canvas is just as large as the picture. One seen enlarged is drawn on a
// canvas that covers the screen instead, in its finest pixels, so each of the picture's can be any size.
function place(left, top, width, height) {
  view.at = { left, top, width, height };
  const ratio = devicePixelRatio || 1, large = Boolean(zooming || (pan && lens > 1));
  const on = large ? { left: 0, top: 0, width: innerWidth, height: innerHeight } : view.at;
  const [w, h] = large ? [Math.round(innerWidth * ratio), Math.round(innerHeight * ratio)] : [view.w, view.h];
  if (canvas.width !== w || canvas.height !== h) painter.resize(w, h);
  for (const k of ['left', 'top', 'width', 'height']) { canvas.style[k] = `${on[k]}px`; $('tint').style[k] = `${view.at[k]}px`; }
  const per = view.w / (width * ratio);
  view.lens = large ? { per, from: [-left * ratio * per, (top + height - innerHeight) * ratio * per] } : null;
  painter.part = null;
  if (!pan && !zooming) return;
  // only what shows is drawn, and some way past the edges, which movement draws on
  const more = (72 * width) / (view.w * view.screen.base);
  painter.part = [(-left - more) / width, 1 - (innerHeight - top + more) / height, (innerWidth - left + more) / width, 1 - (-top - more) / height].map((v) => between(v, 0, 1));
}
// Gives the picture its size on screen, and its place.
function show(hold = null) {
  const { w, h, each, backdrop: { crop } } = view, cut = cutOf();
  canvas.style.cursor = pan ? 'grab' : '';
  if (pan && hold) {
    const { left, bottom } = cover, farX = pan.mostX + left, farY = pan.mostY + bottom;
    if (farX > 1) share[0] = between((((hold.at[0] * cut.w + cut.x - crop.x) / crop.w) * w * each - hold.to[0] + left) / farX, 0, 1);
    if (farY > 1) share[1] = between((((hold.at[1] * cut.h + cut.y - crop.y) / crop.h) * h * each - hold.to[1]) / farY, 0, 1);
  }
  slide();
  if (pan && hold) rememberCentre();
}

// Puts the picture where it belongs, or after a drag where that has `moved` it
// to, and has only what shows drawn.
function slide(moved = false) {
  const ratio = devicePixelRatio || 1, even = (v) => Math.round(v * ratio) / ratio;   // on whole pixels, or strokes blur
  const { left, bottom } = cover;
  const width = view.w * view.each, height = view.h * view.each;
  if (!pan) {
    const high = innerHeight * (view.screen.above ? 0.52 : 1);
    place(even(Math.max(0, Math.min(innerWidth - width, (innerWidth + left - width) / 2))), even(Math.max(0, (high - bottom - height) / 2)), width, height);
    return;
  }
  const farX = pan.mostX + left, farY = pan.mostY + bottom;
  if (moved) {
    if (farX > 1) share[0] = between((pan.x + left) / farX, 0, 1);
    if (farY > 1) share[1] = between(pan.y / farY, 0, 1);
  }
  // one that is narrower or lower than the space sits in the middle of it
  pan.x = (farX > 0 ? share[0] * farX : farX / 2) - left; pan.y = farY > 0 ? share[1] * farY : farY / 2;
  place(even(-pan.x), even(-pan.y), width, height);
}
// as it is with the controls away
function rememberCentre() {
  const { each, screen } = view, { from, scale } = pan;
  centre = [(from[0] + share[0] * pan.mostX / each + screen.w / 2) / (cutOf().w * scale), (from[1] + share[1] * pan.mostY / each + screen.h / 2) / (cutOf().h * scale)];
}
// ---- zooming
// While it lasts, the drawn picture is only stretched, which is instant. With the
// lens that is all there is to it. Otherwise it is then drawn anew.
let settled = 0;
function zoomLimits() {
  const { screen } = view, cut = cutOf(), w = innerWidth / screen.base, h = innerHeight / screen.base, fill = Math.max(w / cut.w, h / cut.h);
  return { least: Math.min(w / cut.w, h / cut.h), most: Math.max(5 * fill, 1.5), fill: fill * (scene.cut ? 1 : scene.settings.zoom ?? 1) };
}
// by: how many times larger. to: the point to zoom at, which was at `from` before
function zoomBy(by, to, from = to) {
  if (!view || recording || editor.open || cropper.open || ready) return;
  const { least, most } = zoomLimits(), was = zooming || { k: 1 };
  const on = view.each / view.screen.base, top = zoomKind === 'lens' ? 8 / on : most / view.scale;   // on: the lens in use
  const k = between(was.k * by, least / view.scale / on, Math.max(1, top)), { left, top: high, width, height } = view.at, by2 = k / was.k;
  zooming = { k, to };
  if (pan) pan.vx = pan.vy = 0;
  if (!draggedOnce) { draggedOnce = true; say(''); }
  place(to[0] - (from[0] - left) * by2, to[1] - (from[1] - high) * by2, width * by2, height * by2);
  if (zoomKind === 'lens' ? on * k < 0.55 : k < 0.55 || k > 1.9) settle();   // stretched too far to look right
}
function settle() {
  clearTimeout(settled);
  if (!zooming) return;
  const { k, to } = zooming, { left, top, width, height } = view.at, { crop } = view.backdrop, cut = cutOf(), { least, fill } = zoomLimits(), on = view.each / view.screen.base;
  const at = [(crop.x - cut.x + ((to[0] - left) / width) * crop.w) / cut.w, (crop.y - cut.y + ((to[1] - top) / height) * crop.h) / cut.h];
  zooming = null;
  const before = view.scale;
  let scale = before;
  lens = on;
  if (zoomKind === 'lens') {
    lens *= k;
    if (lens < 1.04) { scale *= lens; lens = 1; }   // nothing left to make smaller but the photo
  } else scale *= k;
  whole = scale * lens <= least * 1.03;
  if (whole) closer = lens = 1; else closer = scale / fill;
  if (Math.abs(closer - 1) < 0.02) closer = 1;
  if (scale === before && !whole) magnify({ at, to }); else build(false, { at, to });
  showState();
}
// The same picture through a stronger or weaker lens: nothing is drawn anew.
function magnify(hold) {
  const { w, h, scale, screen, backdrop: { crop } } = view, cut = cutOf(), each = screen.base * lens;
  Object.assign(view, { each, screen: { ...screen, each, w: innerWidth / each, h: innerHeight / each } });
  pan = { x: 0, y: 0, mostX: w * each - innerWidth, mostY: h * each - innerHeight, vx: 0, vy: 0, from: [(crop.x - cut.x) * scale, (crop.y - cut.y) * scale], scale };
  cover = covered();
  show(hold);
}
// Dragged to the end of what is drawn, though the photo goes on: draw the next part.
function further() {
  if (!pan || zooming || (closer <= 1 && lens === 1)) return;
  const { crop } = view.backdrop, cut = cutOf(), { left, bottom } = cover;
  const more = [pan.mostX > 1 && ((share[0] < 0.01 && crop.x > cut.x + 1) || (share[0] > 0.99 && crop.x + crop.w < cut.x + cut.w - 1)), pan.mostY > 1 && ((share[1] < 0.01 && crop.y > cut.y + 1) || (share[1] > 0.99 && crop.y + crop.h < cut.y + cut.h - 1))];
  if (!more[0] && !more[1]) return;
  const to = [(innerWidth + left) / 2, (innerHeight - bottom) / 2];
  build(false, { at: [(crop.x - cut.x + (to[0] + pan.x) / (view.w * view.each) * crop.w) / cut.w, (crop.y - cut.y + (to[1] + pan.y) / (view.h * view.each) * crop.h) / cut.h], to });
}
canvas.addEventListener('wheel', (e) => {
  if (!view || recording || editor.open) return;
  e.preventDefault();
  const turn = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? innerHeight : 1);
  zoomBy(Math.exp(-between(turn, -240, 240) * (e.ctrlKey ? 0.01 : 0.0016)), [e.clientX, e.clientY]);   // a pinch on a touchpad comes with ctrl
  clearTimeout(settled); settled = setTimeout(settle, 180);
}, { passive: false });
const hint = () => (small.matches ? 'Drag to look around, and pinch to zoom.' : 'Drag to look around, and scroll to zoom.');

// when the controls open, close or change height, the picture follows
function follow() {
  const to = covered(), dx = to.left - cover.left, dy = to.bottom - cover.bottom;
  if (!dx && !dy) return;
  const near = Math.abs(dx) + Math.abs(dy) < 1;
  cover = near ? to : { left: cover.left + dx * 0.2, bottom: cover.bottom + dy * 0.2 };
  slide();
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));

// only the latest request to open something counts
let asked = 0, draggedOnce = false;
async function open(settings) {
  const mine = ++asked;
  say(settings.url ? 'Working out what is in your photo' : `Opening ${settings.name}`, true);
  await nextFrame();   // let the message show before the heavy work
  try {
    const next = await openScene(settings);
    if (mine !== asked) return;
    scene = next;
    // a photo of your own is shown whole, except on a phone, where most would be a thin strip
    const own = Boolean(settings.url);
    whole = own && !small.matches;
    exposure = settings.exposure ?? bestExposure(scene.img);
    editor.forget();
    closer = lens = 1; zooming = null; fingers.clear(); held = null;
    centre = null; share = [...(settings.focus || [0.5, 0.5])];
    $('controls').classList.toggle('away', own);   // the examples matter less now
    build();
    showState();
    if (!draggedOnce && !own) say(hint());
    else say(!own ? '' : scene.by === 'colour' ? 'Sorted by colour only, so expect mistakes. Fix them with Edit flow.' : `${pan && !draggedOnce ? `${hint()} ` : ''}Is the wrong thing moving? Fix it with Edit flow.`);
  } catch (e) { console.error(e); if (mine === asked) say(e.message); }
}

function openFile(file) {
  if (!file || recording || ready || cropper.open) return;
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

const editor = makeEditor({ canvas, scene: () => scene, view: () => view, save: LOCAL ? save : null, closed: () => { $('controls').hidden = false; if (small.matches || !whole) build(); } });

const cropper = makeCropper({
  scene: () => scene,
  closed(cut) {
    hideControls(false);
    if (cut === undefined) { build(); return; }
    // show all of the crop, and not what would fill the screen
    scene.cut = cut; whole = Boolean(cut) || whole; closer = lens = 1; centre = null; share = [0.5, 0.5];
    build(); showState();
  },
});
$('crop-open').onclick = $('crop-too').onclick = () => { if (!view) return; settle(); $('controls').hidden = true; cropper.show(); };

function render(t) {
  view.backdrop.draw(t, { gust, exposure, grain: cell[0] });
  view.layer.render(view.backdrop.scene, view.lens, !strokes);
}

// for the console: strokesPage.t = 0.25 freezes the loop there, null lets it run
const page = window.strokesPage = { t: query.has('t') ? Number(query.get('t')) : null, painter, render, get view() { return view; }, get scene() { return scene; } };
const started = performance.now();
const now = () => page.t ?? (Math.max(0, performance.now() - started) / 1000 / LOOP) % 1;
function frame() {
  gust += (Number($('wind').value) / 100 - gust) * 0.03;   // the wind picks up and drops gradually
  if (pan && !held && (pan.vx || pan.vy)) {
    // let go while moving, it glides to a stop
    pan.x += pan.vx; pan.y += pan.vy;
    pan.vx *= 0.9; pan.vy *= 0.9;
    if (Math.hypot(pan.vx, pan.vy) < 0.2) pan.vx = pan.vy = 0;
    slide(true); rememberCentre();
    if (!pan.vx && !pan.vy) further();
  }
  if (view && !recording && !cropper.open) { if (!zooming) follow(); render(now()); }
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
// whether this browser can hand a picture to the phone's own share menu
const canShare = Boolean(navigator.canShare?.({ files: [new File(['.'], 'a.png', { type: 'image/png' })] }));
let shownId = null;   // the example last swiped into view
function showState() {
  $('light').value = Math.round(exposure * 100);
  $('wideNow').value = cell[0]; $('tallNow').value = cell[1]; $('lightNow').value = $('light').value;
  $('windNow').value = $('wind').value;
  for (const b of steppers) { const v = cell[b.dataset.side === 'wide' ? 0 : 1] + Number(b.dataset.by); b.disabled = v < LEAST || v > MOST; }
  $('fit').setAttribute('aria-pressed', whole); $('fill').setAttribute('aria-pressed', !whole && closer === 1 && lens === 1);
  $('bigger').setAttribute('aria-pressed', zoomKind === 'lens'); $('more-strokes').setAttribute('aria-pressed', zoomKind !== 'lens');
  for (const b of $('length').children) b.setAttribute('aria-pressed', Number(b.dataset.value) === seconds);
  if (view) {
    const size = savedSize(), what = scene.cut ? 'Your crop' : 'The whole photo';
    $('weight').textContent = seconds ? `${what}, about ${Math.max(1, Math.round(videoSize({ width: size.w, height: size.h }, seconds)))} MB.` : `${what}, as a still picture.`;
  }
  $('compare').setAttribute('aria-pressed', !strokes);
  const sharing = small.matches && canShare;
  $('share').hidden = !sharing;
  $('keep').textContent = seconds ? 'Save video' : 'Save image'; $('share').textContent = seconds ? 'Share video' : 'Share image';
  $('saving').textContent = sharing ? 'Save & share' : 'Save';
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
  settle();
  if (editor.toggle()) {
    $('controls').hidden = true; $('show').hidden = true;
    if (small.matches || pan) build();   // still, so that it can be painted on
  }
}

// fetch the recogniser while they pick a photo, and not for those who only look
const early = () => loadModel().catch(() => {});
$('file').onclick = early;
$('file').onchange = (e) => { openFile(e.target.files[0]); e.target.value = ''; };
for (const b of steppers) b.onclick = () => { const by = Number(b.dataset.by); resizeStrokes(b.dataset.side === 'wide' ? [cell[0] + by, cell[1]] : [cell[0], cell[1] + by]); };
$('light').oninput = (e) => { exposure = Number(e.target.value) / 100; showState(); };
$('wind').oninput = showState;
const setWhole = (v) => { if (!scene || (whole === v && closer === 1 && lens === 1)) return; whole = v; closer = lens = 1; build(); showState(); if (pan && !draggedOnce) say(hint()); };
$('fit').onclick = () => setWhole(true);
$('fill').onclick = () => setWhole(false);
for (const [id, kind] of [['bigger', 'lens'], ['more-strokes', 'closer']]) $(id).onclick = () => {
  settle(); zoomKind = kind; showState();
  say(kind === 'lens' ? 'Zooming in now makes the same hatches bigger.' : 'Zooming in now redraws the photo in smaller, finer hatches.');
};
$('compare').onclick = () => { strokes = !strokes; showState(); };
$('edit').onclick = edit;
$('length').onclick = (e) => { if (e.target.dataset.value) { seconds = Number(e.target.dataset.value); showState(); } };
// On small screens each control is put away until its button is tapped. One
// thing is open at a time: a control, or Save.
let opened = null;
const tools = document.querySelectorAll('#tools [data-tool]');
function toggleTool(name) {
  opened = opened === name ? null : name;
  const tuning = opened && opened !== 'save';
  $('save').hidden = opened !== 'save';
  $('settings').className = tuning ? `settings open ${opened}` : 'settings';
  $('controls').classList.toggle('deep', Boolean(opened));
  $('saving').setAttribute('aria-expanded', opened === 'save');
  for (const b of tools) b.setAttribute('aria-expanded', b.dataset.tool === opened);
}
for (const b of tools) b.onclick = () => toggleTool(b.dataset.tool);
$('saving').onclick = () => { toggleTool('save'); if (opened) $('save').scrollIntoView({ block: 'nearest' }); };
$('back').onclick = () => {
  const from = opened === 'save' ? $('saving') : document.querySelector(`#tools [data-tool="${opened}"]`);
  toggleTool(opened);
  from.focus({ preventScroll: true });
};
$('flow').onclick = edit;
$('more').onclick = () => { $('controls').classList.remove('away'); $('examples').firstElementChild?.focus(); };
// dragging the photo about, with a finger or the mouse
let held = null, slid = false;   // the finger doing it, and whether it has moved enough not to be a tap
const fingers = new Map();   // all those on the picture; two of them zoom
const pinch = () => { const [a, b] = [...fingers.values()]; return { far: Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1])), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; };
canvas.addEventListener('pointerdown', (e) => {
  if (e.button) return;
  if (e.pointerType === 'touch') {
    if (fingers.size > 1) return;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 2) { held = null; slid = true; if (pan) pan.vx = pan.vy = 0; canvas.setPointerCapture(e.pointerId); return; }
  }
  if (held) return;
  slid = false;
  if (!pan || recording || editor.open) return;
  held = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp };
  pan.vx = pan.vy = 0;
  canvas.setPointerCapture(e.pointerId);
  canvas.style.cursor = 'grabbing';
});
canvas.addEventListener('pointermove', (e) => {
  if (fingers.size === 2 && fingers.has(e.pointerId)) {
    const was = pinch();
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    const is = pinch();
    zoomBy(is.far / was.far, is.mid, was.mid);
    return;
  }
  if (!pan || e.pointerId !== held?.id) return;
  const dx = e.clientX - held.x, dy = e.clientY - held.y;
  if (!slid && Math.hypot(dx, dy) < 8) return;
  if (!slid) { slid = true; if (!draggedOnce) say(''); draggedOnce = true; }
  const frames = Math.max(0.5, (e.timeStamp - held.at) / 16.7);
  pan.x -= dx; pan.y -= dy;
  pan.vx = between(-dx / frames, -35, 35); pan.vy = between(-dy / frames, -35, 35);
  Object.assign(held, { x: e.clientX, y: e.clientY, at: e.timeStamp });
  slide(true); rememberCentre();
});
const letGo = (e) => {
  if (fingers.delete(e.pointerId) && fingers.size === 1) {
    settle();
    // the finger still down goes on dragging
    const [[id, [x, y]]] = fingers;
    if (pan) held = { id, x, y, at: e.timeStamp };
    return;
  }
  if (e.pointerId !== held?.id) return;
  if (pan && e.timeStamp - held.at > 80) pan.vx = pan.vy = 0;   // held still first
  held = null;
  if (slid && pan && !pan.vx && !pan.vy) further();
  canvas.style.cursor = pan ? 'grab' : '';
};
canvas.addEventListener('pointerup', letGo);
canvas.addEventListener('pointercancel', letGo);
// on a small screen a tap on the picture clears the controls away, or brings them back
canvas.onclick = () => { if (slid) return; if (small.matches && !editor.open && !recording) hideControls(!$('controls').hidden); };
// the i shows its note on hover; a click or tap keeps it open until the next one
const explain = (on) => $('why').setAttribute('aria-expanded', on);
$('why').onclick = () => explain($('why').getAttribute('aria-expanded') !== 'true');
addEventListener('pointerdown', (e) => { if (!e.target.closest?.('#why, .last a')) explain(false); });
$('hide').onclick = () => { hideControls(true); $('show').focus(); };
$('show').onclick = () => { hideControls(false); $('hide').focus(); };
function takePicture(use) {
  if (!view) return;
  settle();
  build(true);
  render(now());
  // enlarged by a whole number if it is small, as a video is, which keeps strokes sharp
  const by = Math.max(1, Math.floor(LONGEST / Math.max(view.w, view.h))), copy = document.createElement('canvas');
  copy.width = view.w * by; copy.height = view.h * by;
  const g = copy.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.drawImage(canvas, 0, 0, copy.width, copy.height);   // it can only be read straight after drawing
  build();
  copy.toBlob((blob) => { if (blob) use(blob, 'png'); else say('The image could not be saved.'); });
}
const fileName = (ending) => `${scene.settings.id}-hatchii.${ending}`;
function download(blob, ending) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: fileName(ending) }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
// Opens the phone's share menu. Browsers allow that only soon after a tap, and a
// video takes longer than that to make, so then it waits behind a button.
let ready = null;   // { blob, ending }
async function shareFile(blob, ending) {
  const files = [new File([blob], fileName(ending), { type: `${ending === 'png' ? 'image' : 'video'}/${ending}` })];
  if (!navigator.canShare({ files })) {
    download(blob, ending);
    say('This browser cannot share that, so it was saved instead.');
    return true;
  }
  try { await navigator.share({ files }); } catch (e) {
    if (e.name === 'AbortError') return false;   // they closed the menu
    if (e.name === 'NotAllowedError' && !ready) offer(blob, ending);
    else { console.error(e); say('Sharing did not work. Try saving it instead.'); }
    return false;
  }
  return true;
}
function offer(blob, ending) {
  ready = { blob, ending };
  $('readyText').textContent = `Your ${ending === 'png' ? 'image' : 'video'} is ready.`;
  $('ready').hidden = false; $('controls').inert = true; $('shareNow').focus();
}
function putAway() { ready = null; $('ready').hidden = true; $('controls').inert = false; }
$('shareNow').onclick = async () => { if (ready && await shareFile(ready.blob, ready.ending)) putAway(); };
$('saveNow').onclick = () => { download(ready.blob, ready.ending); putAway(); };
$('closeReady').onclick = putAway;
$('cancel').onclick = () => recording?.abort();
async function makeVideo(use) {
  if (!view || recording) return;
  settle();
  recording = new AbortController();
  gust = Number($('wind').value) / 100;   // no wind still picking up, or the ends would not meet
  $('controls').inert = true; $('busy').hidden = false; $('cancel').focus();
  const progress = (share) => { $('bar').value = share; $('done').value = `${Math.floor(share * 100)}%`; };
  progress(0);
  build(true);
  let made = null;
  try {
    made = await recordVideo(painter, render, seconds, LOOP, { progress, signal: recording.signal });
    countVideo();
  } catch (e) { if (e.name !== 'AbortError') { console.error(e); say(`The video could not be made. ${e.message}`); } }
  recording = null;
  $('controls').inert = false; $('busy').hidden = true;
  resized = false; build();
  if (made) use(made.blob, made.type);
}
$('keep').onclick = async () => {
  if (!seconds) { takePicture(download); return; }
  await makeVideo((blob, type) => { download(blob, type); say(`Saved a ${seconds} second video.`); });
  $('keep').focus();
};
$('share').onclick = () => { if (seconds) makeVideo(offer); else takePicture(shareFile); };

addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { explain(false); if (ready) putAway(); }
  if (cropper.open) { if (e.key === 'Escape') cropper.close(); else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') cropper.close(true); return; }
  if (!view || recording || ready) return;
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
  if ('+=-'.includes(k)) { zoomBy(k === '-' ? 0.8 : 1.25, [innerWidth / 2, innerHeight / 2]); clearTimeout(settled); settled = setTimeout(settle, 180); }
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
addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(() => { if (recording) resized = true; else if (cropper.open) return; else if (scene) { shownId = null; build(); showState(); } }, 200); });

countVisit();
showState();
requestAnimationFrame(frame);
try {
  scenes = await listScenes();
  showExamples();
  await open(scenes.find((s) => s.id === query.get('photo')) || scenes[0]);
} catch (e) { say(e.message, true); }
