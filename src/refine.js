// Corrections to a material map from the photo itself, for places where a map's
// outline is too rough: foliage round a waterfall, and treetops against the sky.
// They hold for any photo, whether its map was recognised or drawn by hand.
import { soften } from './direction.js';
import { material } from './materials.js';
import { groups } from './guess.js';

const SIDE = 0.07;   // how far to each side of a fall leaves are calmed, against the width

// The water in a map that falls, rather than runs along the ground: it flows
// down the picture and its streaks stand upright.
function falling({ w, h, kind, fx, fy }, light) {
  const n = w * h, stream = material('stream'), C = new Float32Array(n), P = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (kind[i] !== stream) continue;
    const dx = light[i + 1] - light[i - 1], dy = light[i + w] - light[i - w];
    C[i] = dx * dx - dy * dy; P[i] = dx * dx + dy * dy;
  }
  const c = soften(C, w, h, 9, 2), p = soften(P, w, h, 9, 2), out = new Uint8Array(n);
  const down = (i) => kind[i] === stream && fy[i] > 0.85 * Math.hypot(fx[i], fy[i]) && c[i] > 0.35 * p[i];
  for (const { list } of groups(w, h, down)) {
    let top = h, foot = 0;
    for (const i of list) { const y = (i / w) | 0; top = Math.min(top, y); foot = Math.max(foot, y); }
    if (foot - top > h * 0.08) for (const i of list) out[i] = 1;
  }
  if (!out.includes(1)) return null;
  // leaves in front of a fall break up its streaks, so take in the water round it
  const near = soften(Float32Array.from(out), w, h, 12, 2);
  for (let i = 0; i < n; i++) if (kind[i] === stream && near[i] > 0.08) out[i] = 1;
  return out;
}

// Leaves hang in front of a waterfall and show through it. Only what has the
// colour of the water should fall, and leaves beside it should not vie with it,
// so the first become 'covered', which the water runs over, and the others 'veiled',
// which stir softly.
function calmFoliage(map, px, light) {
  const { w, h, kind, fx, fy } = map, stream = material('stream'), leaves = material('leaves'), veiled = material('veiled'), covered = material('covered'), n = w * h;
  const fall = falling(map, light), veil = new Uint8Array(n);
  if (!fall) return;
  const more = (c) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = (px[i * 4 + 1] - px[i * 4 + c]) / 255; return soften(a, w, h, 2, 1); };
  const overRed = more(0), overBlue = more(2);
  // how green each spot is, against what is usual for this water: some water is
  // blue, some white, and some as green as the moss round it
  for (const { list } of groups(w, h, (i) => fall[i] === 1)) {
    const usual = Float32Array.from(list, (i) => overBlue[i]).sort()[Math.floor(list.length * 0.4)];
    const leaf = new Uint8Array(n);
    for (const i of list) if (overBlue[i] > Math.max(0.03, usual + 0.035) && overRed[i] > -0.03) leaf[i] = 1;
    for (const s of groups(w, h, (i) => leaf[i] === 1)) {
      if (s.list.length < 6) continue;
      // and a little round it, or its green rim would still be carried down
      for (const i of s.list) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
        const X = (i % w) + x, Y = ((i / w) | 0) + y, j = Y * w + X;
        if (X >= 0 && X < w && Y >= 0 && Y < h && kind[j] === stream) veil[j] = 1;
      }
    }
  }
  // leaves level with a fall and close to it; those above its lip are left alone
  const reach = Math.round(w * SIDE);
  for (let y = 0; y < h; y++) for (const step of [1, -1]) {
    let near = -1;
    for (let k = 0; k < w; k++) {
      const i = y * w + (step > 0 ? k : w - 1 - k);
      if (fall[i]) near = reach; else if (near >= 0) near--;
      if (near >= 0 && kind[i] === leaves) veil[i] = 2;
    }
  }
  for (let i = 0; i < n; i++) if (veil[i]) { kind[i] = veil[i] === 1 ? covered : veiled; fx[i] = fy[i] = 0; }
}

// A treetop or a mast that sticks up into the sky and was taken for cloud. It is
// much darker than the sky right round it, small, and joined to something below
// that is not sky. Being judged against its own sky, a night sky stays sky, and
// so do storm clouds, which are large or fade into what is round them.
function clearSky(map, light) {
  const { w, h, kind } = map, n = w * h, cloud = material('cloud'), r = Math.round(w * 0.045);
  const sky = Float32Array.from(kind, (k) => (k === cloud ? 1 : 0)), share = soften(sky, w, h, r, 2), sum = soften(sky.map((v, i) => v * light[i]), w, h, r, 2);
  const dark = (i) => kind[i] === cloud && light[i] < 0.62 * (sum[i] / share[i]) && sum[i] / share[i] - light[i] > 0.09;
  // a little round each dark spot too, which takes in its soft rim and joins fine
  // branches to their trunk
  const round = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (dark(i)) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
    const X = (i % w) + x, Y = ((i / w) | 0) + y;
    if (X >= 0 && X < w && Y >= 0 && Y < h && kind[Y * w + X] === cloud) round[Y * w + X] = 1;
  }
  const found = groups(w, h, (i) => round[i] === 1);
  for (const { list } of found) {
    if (list.length < 30 || list.length > n * 0.04) continue;
    const beside = {};
    let joined = 0;
    for (const i of list) for (const j of [i % w ? i - 1 : -1, i % w < w - 1 ? i + 1 : -1, i + w]) if (j >= 0 && j < n && kind[j] !== cloud && !round[j]) { beside[kind[j]] = (beside[kind[j]] || 0) + 1; joined++; }
    if (joined < 3) continue;
    const k = Number(Object.keys(beside).sort((a, b) => beside[b] - beside[a])[0]);
    for (const i of list) kind[i] = k;
  }
}

export function refine(map, img) {
  const { w, h, kind } = map, water = kind.includes(material('stream')), sky = kind.includes(material('cloud'));
  if (!water && !sky) return map;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data, light = new Float32Array(w * h);
  for (let i = 0; i < light.length; i++) light[i] = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255;
  if (water) calmFoliage(map, px, light);
  if (sky) clearSky(map, light);
  return map;
}
