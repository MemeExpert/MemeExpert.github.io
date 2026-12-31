// The map editor: a panel of materials and a brush, drawn over the scene.
//   drag         paint. New flowing water follows the water around it.
//   shift+click  fill the whole patch under the pointer
// With Bend flow pressed, a drag turns the water near it to run that way, and
// shift+drag turns all of it.
import { MATERIALS, material } from './materials.js';
import { copyMap, has } from './map.js';
import { bendFlow, guessFlow, settleFlow } from './flow.js';
import { guessMap } from './guess.js';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const TINTS = MATERIALS.map((m) => rgb(m.tint));

// page: { canvas, scene() -> { img, map, settings }, view() -> { backdrop }, closed(), save() or null }
export function makeEditor(page) {
  let open = false, showing = false, chosen = material('stream'), size = 26, undo = [], aiming = false, aim = null;
  const tint = document.createElement('canvas'), g = tint.getContext('2d');
  tint.id = 'tint'; tint.hidden = true;
  page.canvas.after(tint);

  const panel = document.createElement('div');
  panel.id = 'paint'; panel.hidden = true;
  const swatches = MATERIALS.map((m, i) => {
    const b = document.createElement('button');
    b.className = 'swatch';
    b.append(Object.assign(document.createElement('i'), { style: `background:${m.tint}` }), m.name);
    b.onclick = () => { chosen = i; mark(); };
    panel.append(b);
    return b;
  });
  const mark = () => { aiming = false; aim?.setAttribute('aria-pressed', false); swatches.forEach((b, i) => b.setAttribute('aria-pressed', i === chosen)); };
  const brush = Object.assign(document.createElement('input'), { type: 'range', min: 4, max: 120, value: size, ariaLabel: 'Brush size' });
  brush.oninput = () => { size = Number(brush.value); };
  const label = document.createElement('label');
  label.append('Brush size', brush);
  const note = Object.assign(document.createElement('p'), { textContent: '' });
  const tool = (text, run) => { const b = document.createElement('button'); b.textContent = text; b.onclick = run; return b; };
  aim = tool('Bend flow', () => { aiming = !aiming; aim.setAttribute('aria-pressed', aiming); });
  aim.className = 'aim';
  const row = document.createElement('div');
  row.className = 'pair';
  row.append(
    tool('Undo', () => { const was = undo.pop(); if (was) { Object.assign(page.scene().map, was); done(); } }),
    tool('Guess flow', () => { keep(); guessFlow(page.scene().map, page.scene().img); done(); }),
    tool('Guess all', () => { keep(); Object.assign(page.scene().map, guessMap(page.scene().img)); done(); }),
    ...(page.save ? [tool('Save', async () => { note.textContent = 'Saving'; try { note.textContent = await page.save(); } catch (e) { note.textContent = e.message; } })] : []),
    tool('Done', () => { api.toggle(); }),
  );
  panel.append(label, aim, row, Object.assign(document.createElement('p'), { textContent: 'Pick what something is made of, then paint over it. To turn water, press Bend flow and drag along it. Shift+click fills a patch.' }), note);
  document.body.append(panel);
  mark();

  const keep = () => { undo.push(copyMap(page.scene().map)); if (undo.length > 20) undo.shift(); };
  const done = () => { settleFlow(page.scene().map); page.view().backdrop.refreshMap(); draw(); note.textContent = ''; };

  function draw() {
    tint.hidden = !showing;
    const view = page.view();
    if (!showing || !view) return;
    const { map, img } = page.scene(), { crop, w, h } = view.backdrop;
    tint.width = w; tint.height = h;
    for (const k of ['width', 'height', 'left', 'top']) tint.style[k] = page.canvas.style[k];
    const small = document.createElement('canvas');
    small.width = map.w; small.height = map.h;
    const sg = small.getContext('2d'), d = sg.createImageData(map.w, map.h);
    for (let i = 0; i < map.kind.length; i++) {
      const c = TINTS[map.kind[i]];
      d.data[i * 4] = c[0]; d.data[i * 4 + 1] = c[1]; d.data[i * 4 + 2] = c[2]; d.data[i * 4 + 3] = map.kind[i] ? 150 : 60;
    }
    sg.putImageData(d, 0, 0);
    const k = map.w / img.width;
    g.imageSmoothingEnabled = false;
    g.drawImage(small, crop.x * k, crop.y * k, crop.w * k, crop.h * k, 0, 0, w, h);
    // arrows on the water show which way it runs
    const gap = Math.max(22, w / 26), stream = material('stream');
    for (let y = gap / 2; y < h; y += gap) for (let x = gap / 2; x < w; x += gap) {
      const i = Math.floor((crop.y + (y / h) * crop.h) * k) * map.w + Math.floor((crop.x + (x / w) * crop.w) * k);
      if (map.kind[i] !== stream) continue;
      const l = Math.hypot(map.fx[i], map.fy[i]);
      if (l) arrow(x, y, [map.fx[i] / l, map.fy[i] / l], gap * 0.36);
    }
  }
  function arrow(x, y, [dx, dy], r) {
    const p = new Path2D(), tx = x + dx * r, ty = y + dy * r;
    p.moveTo(x - dx * r, y - dy * r); p.lineTo(tx, ty);
    p.moveTo(tx - (dx - dy * 0.7) * r * 0.55, ty - (dy + dx * 0.7) * r * 0.55); p.lineTo(tx, ty);
    p.lineTo(tx - (dx + dy * 0.7) * r * 0.55, ty - (dy - dx * 0.7) * r * 0.55);
    g.lineCap = 'round';
    for (const [c, s] of [['#0b0d10', 0.3], ['#ffffff', 0.13]]) { g.strokeStyle = c; g.lineWidth = Math.max(1, r * s); g.stroke(p); }
  }

  // pointer position in map pixels
  const spot = (e) => {
    const { map, img } = page.scene(), { crop } = page.view().backdrop, box = page.canvas.getBoundingClientRect(), k = map.w / img.width;
    return [(crop.x + ((e.clientX - box.left) / box.width) * crop.w) * k, (crop.y + ((e.clientY - box.top) / box.height) * crop.h) * k, (crop.w * k) / box.width];
  };
  function stamp(x, y, r) {
    const { map } = page.scene(), stream = material('stream');
    for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(map.h - 1, y + r); j++) for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(map.w - 1, x + r); i++) {
      if ((i - x) ** 2 + (j - y) ** 2 > r * r) continue;
      const at = j * map.w + i;
      // new water has no direction yet; it takes one from its surroundings
      if (map.kind[at] !== chosen || chosen !== stream) map.fx[at] = map.fy[at] = 0;
      map.kind[at] = chosen;
    }
  }
  function fill(x, y) {
    const { map } = page.scene(), start = Math.floor(y) * map.w + Math.floor(x), was = map.kind[start];
    if (was === undefined || was === chosen) return;
    const list = [start];
    map.kind[start] = chosen;
    for (let k = 0; k < list.length; k++) {
      const i = list[k], cx = i % map.w;
      map.fx[i] = map.fy[i] = 0;
      for (const j of [cx ? i - 1 : -1, cx < map.w - 1 ? i + 1 : -1, i - map.w, i + map.w]) if (map.kind[j] === was) { map.kind[j] = chosen; list.push(j); }
    }
  }

  let last = null, from = null;
  tint.addEventListener('pointerdown', (e) => {
    if (!open || e.button) return;
    e.preventDefault();
    keep();
    const [x, y, k] = spot(e);
    if (aiming) { tint.setPointerCapture(e.pointerId); from = [x, y, x, y]; return; }
    if (e.shiftKey) { fill(x, y); done(); return; }
    tint.setPointerCapture(e.pointerId);
    last = [x, y];
    stamp(x, y, size * k); draw();
  });
  tint.addEventListener('pointermove', (e) => {
    if (from) {
      const [x, y, k] = spot(e), { crop } = page.view().backdrop, z = page.scene().map.w / page.scene().img.width, s = tint.width / (crop.w * z);
      from[2] = x; from[3] = y;
      draw();
      const ax = (from[0] - crop.x * z) * s, ay = (from[1] - crop.y * z) * s, bx = (x - crop.x * z) * s, by = (y - crop.y * z) * s, l = Math.hypot(bx - ax, by - ay);
      if (l > 4) arrow((ax + bx) / 2, (ay + by) / 2, [(bx - ax) / l, (by - ay) / l], l / 2);
      return;
    }
    if (!last) return;
    const [x, y, k] = spot(e), dx = x - last[0], dy = y - last[1], far = Math.hypot(dx, dy);
    if (far < 2) return;
    const steps = Math.ceil(far / Math.max(1, size * k * 0.4));
    for (let i = 1; i <= steps; i++) stamp(last[0] + (dx * i) / steps, last[1] + (dy * i) / steps, size * k);
    last = [x, y];
    draw();
  });
  const end = (e) => {
    if (from) {
      const dx = from[2] - from[0], dy = from[3] - from[1], l = Math.hypot(dx, dy);
      const [x0, y0, x1, y1] = from, { map } = page.scene();
      from = null;
      // a longer drag reaches further to each side
      if (l > 4) bendFlow(map, [x0, y0], [x1, y1], e.shiftKey ? 0 : Math.max(map.w * 0.035, l * 0.45)); else undo.pop();
      done();
      if (!has(page.scene().map, 'stream')) note.textContent = 'There is no flowing water in this map yet.';
      return;
    }
    if (last) { last = null; done(); }
  };
  tint.addEventListener('pointerup', end);
  tint.addEventListener('pointercancel', end);

  const api = {
    draw,
    toggleMap() { showing = !showing || open; draw(); },
    toggle() { open = !open; showing = open; panel.hidden = !open; tint.style.cursor = open ? 'crosshair' : ''; tint.style.pointerEvents = open ? 'auto' : 'none'; draw(); if (!open) page.closed(); return open; },
    forget() { undo = []; note.textContent = ''; },
    get open() { return open; },
  };
  return api;
}
