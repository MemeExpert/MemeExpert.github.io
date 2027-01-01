// The crop tool: the plain photo with a box over it to move and resize.
// Arrow keys move the box, and with shift they resize it. Nothing is cut from
// the photo itself, so a crop can always be changed or undone.

// name, width over height, and that in words
const SHAPES = [['Free', 0, 'Any shape'], ['Square', 1, '1:1'], ['Instagram', 4 / 5, '4:5'], ['Story/TikTok', 9 / 16, '9:16'], ['YouTube', 16 / 9, '16:9']];
const between = (v, least, most) => Math.min(most, Math.max(least, v));

// page: { scene() -> { img, cut }, closed(cut), or closed(undefined) if nothing changed }.
// A cut is { x, y, w, h } in pixels of the photo, or null for all of it.
export function makeCropper(page) {
  const make = (tag, set = {}, ...inside) => { const e = Object.assign(document.createElement(tag), set); e.append(...inside); return e; };
  const photo = make('canvas'), box = make('div', { className: 'box', tabIndex: 0, ariaLabel: 'The part to keep. Arrow keys move it, shift and arrow keys resize it.' });
  box.setAttribute('role', 'group');
  for (const at of ['n', 'e', 's', 'w', 'nw', 'ne', 'se', 'sw']) { const grip = make('i', { className: at }); grip.dataset.at = at; box.append(grip); }
  const stage = make('div', { className: 'stage' }, photo, box);
  const shapes = SHAPES.map(([name, ratio, words]) => make('button', { type: 'button', onclick: () => reshape(ratio) }, name, make('small', { textContent: words })));
  const button = (text, run, className = '') => make('button', { type: 'button', textContent: text, onclick: run, className });
  const row = make('div', { className: 'shapes' }, ...shapes);
  row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Shape');
  const bar = make('div', { className: 'bar' }, row, make('div', { className: 'both' }, button('Reset', () => { all(); reshape(0); }), button('Cancel', () => close()), button('Done', () => close(true), 'main')));
  const panel = make('div', { id: 'crop', hidden: true }, stage, bar);
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Crop');
  document.body.append(panel);

  let r = null, img = null, shape = 0, scale = 1, held = null;   // r: the box, in the photo's pixels
  const all = () => { r = { x: 0, y: 0, w: img.width, h: img.height }; };
  const least = () => Math.max(24, Math.min(img.width, img.height) * 0.1);

  function place() {
    Object.assign(box.style, { left: `${r.x * scale}px`, top: `${r.y * scale}px`, width: `${r.w * scale}px`, height: `${r.h * scale}px` });
    box.classList.toggle('set', Boolean(shape));   // a set shape is resized by its corners
    shapes.forEach((b, i) => b.setAttribute('aria-pressed', SHAPES[i][1] === shape));
  }
  function layout() {
    if (panel.hidden) return;
    const style = getComputedStyle(panel), w = panel.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), h = panel.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - bar.offsetHeight - 16;
    scale = Math.min(w / img.width, Math.max(60, h) / img.height);
    const each = devicePixelRatio || 1, W = img.width * scale, H = img.height * scale;
    Object.assign(stage.style, { width: `${W}px`, height: `${H}px` });
    photo.width = Math.max(1, Math.round(W * each)); photo.height = Math.max(1, Math.round(H * each));
    const g = photo.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, photo.width, photo.height);
    place();
  }
  // the largest box of this shape, as near as it can be to where the box was
  function reshape(ratio) {
    shape = ratio;
    if (ratio) {
      const w = Math.min(img.width, img.height * ratio), h = w / ratio, cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      r = { x: between(cx - w / 2, 0, img.width - w), y: between(cy - h / 2, 0, img.height - h), w, h };
    }
    place();
  }
  const move = (from, dx, dy) => { r = { ...from, x: between(from.x + dx, 0, img.width - from.w), y: between(from.y + dy, 0, img.height - from.h) }; };
  function resize(from, at, dx, dy) {
    let x0 = from.x, y0 = from.y, x1 = from.x + from.w, y1 = from.y + from.h;
    const small = least(), west = at.includes('w'), north = at.includes('n');
    if (west) x0 = between(x0 + dx, 0, x1 - small);
    if (at.includes('e')) x1 = between(x1 + dx, x0 + small, img.width);
    if (north) y0 = between(y0 + dy, 0, y1 - small);
    if (at.includes('s')) y1 = between(y1 + dy, y0 + small, img.height);
    if (shape) {
      // the corner across from the one being dragged stays where it is
      const roomX = west ? x1 : img.width - x0, roomY = north ? y1 : img.height - y0;
      const w = Math.min(Math.max(x1 - x0, (y1 - y0) * shape), roomX, roomY * shape), h = w / shape;
      if (west) x0 = x1 - w; else x1 = x0 + w;
      if (north) y0 = y1 - h; else y1 = y0 + h;
    }
    r = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  box.addEventListener('pointerdown', (e) => {
    if (held || e.button) return;
    e.preventDefault(); box.focus({ preventScroll: true });
    held = { id: e.pointerId, x: e.clientX, y: e.clientY, from: r, at: e.target.dataset.at };
    box.setPointerCapture(e.pointerId);
  });
  box.addEventListener('pointermove', (e) => {
    if (e.pointerId !== held?.id) return;
    const dx = (e.clientX - held.x) / scale, dy = (e.clientY - held.y) / scale;
    if (held.at) resize(held.from, held.at, dx, dy); else move(held.from, dx, dy);
    place();
  });
  const letGo = (e) => { if (e.pointerId === held?.id) held = null; };
  box.addEventListener('pointerup', letGo); box.addEventListener('pointercancel', letGo);
  box.addEventListener('keydown', (e) => {
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!way) return;
    e.preventDefault();
    const [dx, dy] = way.map((v) => v * 10 / scale);
    if (e.shiftKey) resize(r, 'se', dx, shape ? dx / shape + dy : dy); else move(r, dx, dy);
    place();
  });
  addEventListener('resize', layout);

  function close(keep = false) {
    if (panel.hidden) return;
    panel.hidden = true; held = null;
    let cut;
    if (keep) {
      const x = Math.round(r.x), y = Math.round(r.y);
      cut = { x, y, w: Math.min(img.width - x, Math.round(r.w)), h: Math.min(img.height - y, Math.round(r.h)) };
      if (cut.w >= img.width - 1 && cut.h >= img.height - 1) cut = null;
    }
    page.closed(cut);
  }
  return {
    show() {
      const scene = page.scene();
      img = scene.img; shape = 0;
      if (scene.cut) r = { ...scene.cut }; else all();
      panel.hidden = false;
      layout(); box.focus({ preventScroll: true });
    },
    close,
    get open() { return !panel.hidden; },
  };
}
