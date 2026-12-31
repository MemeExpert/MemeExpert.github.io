// The foreground style: flat-toned pixel sprites with a dark rim, lit from
// the upper left, drawn at a coarser pixel size than the strokes. Every
// sprite is generated here (no image files) and drawn on a plain 2D canvas
// laid over the WebGL background.

const RIM = [20, 18, 28];

const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];

// fn(x, y) returns '#rrggbb' or null. A one-pixel dark rim is added round
// the shape, so the canvas is 2 px larger each way than w × h.
function make(w, h, fn) {
  const cv = document.createElement('canvas');
  cv.width = w + 2; cv.height = h + 2;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(w + 2, h + 2);
  const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && fn(x, y);
  for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) {
    const c = solid(x, y);
    const rim = !c && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1));
    if (!c && !rim) continue;
    const o = ((y + 1) * (w + 2) + x + 1) * 4;
    const rgb = c ? hex(c) : RIM;
    img.data[o] = rgb[0]; img.data[o + 1] = rgb[1]; img.data[o + 2] = rgb[2]; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

const fromRows = (rows, pal) => make(rows[0].length, rows.length, (x, y) => pal[rows[y][x]] || null);

const hash = (x, y) => {
  let n = (Math.imul(x | 0, 1618033989) + Math.imul(y | 0, 577215665)) >>> 0;
  n = Math.imul(n ^ (n >>> 15), 1732050807) >>> 0;
  n ^= n >>> 13;
  return (n & 0xffffff) / 16777216;
};
export { hash };

const PERSON_PAL = { h: '#5a3420', s: '#f0c090', e: '#2a1c18', j: '#e0642c', d: '#a8401c', p: '#2c3a6a', b: '#3a2618' };
const HEAD = [
  '....hhhh....',
  '...hhhhhh...',
  '...hhhhhh...',
  '...hsssss...',
  '...hsesse...',
  '...ssssss...',
  '....ssss....',
];
const BODY = [
  '...jjjjjj...',
  '..jjjjjjjj..',
  '..jjjdjjjj..',
  '.sjjjdjjjjs.',
  '.sjjjdjjjjs.',
  '..jjjjjjjj..',
];
const LEGS_STAND = ['...pppppp...', '...pp..pp...', '...pp..pp...', '...pp..pp...', '...bb..bb...'];
const LEGS_A = ['...pppppp...', '...pp..pp...', '...pp..pp...', '...bb..pp...', '.......bb...'];
const LEGS_B = ['...pppppp...', '...pp..pp...', '...pp..pp...', '...pp..bb...', '...bb.......'];

function tree() {
  const cx = 13, cy = 12;
  return make(26, 34, (x, y) => {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
    const r = 11 + 1.4 * Math.sin(Math.atan2(dy, dx) * 5 + 1);
    if (dx * dx + dy * dy <= r * r) {
      const l = (-dx - dy) / 11 + (hash(x >> 1, y >> 1) - 0.5) * 0.9;
      return l > 0.55 ? '#74c24c' : l > -0.35 ? '#2f8a3a' : '#1c5630';
    }
    if (y >= 20 && y < 34 && x >= 11 && x < 15) return x < 12 ? '#946236' : '#6b4424';
    return null;
  });
}

function rock() {
  return make(20, 13, (x, y) => {
    const dx = (x + 0.5 - 10) / 9.5, dy = (y + 0.5 - 7) / 6;
    if (dx * dx + dy * dy > 1) return null;
    const l = -dx - dy * 1.2 + (hash(x >> 1, y >> 1) - 0.5) * 0.5;
    return l > 0.5 ? '#c2c6d0' : l > -0.4 ? '#8a8f9c' : '#585c68';
  });
}

function crate() {
  return make(14, 14, (x, y) => {
    if (x === 0 || y === 0 || x === 13 || y === 13) return x === 0 || y === 0 ? '#d8a45c' : '#7a4f22';
    if (y === 4 || y === 9) return '#7a4f22';
    return '#b07a3a';
  });
}

function shadow(w, h) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = 'rgba(6, 8, 18, 0.42)';
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (x + 0.5 - w / 2) / (w / 2), dy = (y + 0.5 - h / 2) / (h / 2);
    if (dx * dx + dy * dy <= 1) ctx.fillRect(x, y, 1, 1);
  }
  return cv;
}

export function makeSprites() {
  return {
    person: [LEGS_STAND, LEGS_A, LEGS_STAND, LEGS_B].map((legs) => fromRows([...HEAD, ...BODY, ...legs], PERSON_PAL)),
    tree: tree(), rock: rock(), crate: crate(),
    shadows: { person: shadow(12, 4), tree: shadow(22, 7), rock: shadow(20, 5), crate: shadow(16, 5) },
  };
}

// Draw a sprite with its feet (bottom centre) at screen pixel (sx, sy), each
// sprite pixel shown as P × P screen pixels.
export function drawSprite(ctx, cv, sx, sy, P, flip = false) {
  const w = cv.width * P, h = cv.height * P;
  const x = Math.round(sx - w / 2), y = Math.round(sy - h + P);
  if (flip) {
    ctx.save();
    ctx.translate(x + w, y); ctx.scale(-1, 1);
    ctx.drawImage(cv, 0, 0, w, h);
    ctx.restore();
  } else {
    ctx.drawImage(cv, x, y, w, h);
  }
}
