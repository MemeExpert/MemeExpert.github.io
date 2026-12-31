// A material map: for every spot in a photo, which material is there (its place
// in MATERIALS) and, for flowing water, which way it was painted to flow. `falls`
// says whether there is rain or snow in the air, in front of all of it.
//
// Kept as a PNG beside the photo: red is the material times 20 (plus 5 if it falls), green and blue
// are the flow direction (128, 128 = not painted). y runs down, as in the photo.
import { soften } from './direction.js';
import { MATERIALS, material } from './materials.js';

const MAP_WIDTH = 800, MAP_AREA = 480000;
const STEP = 20;

export function emptyMap(img) {
  // tall photos get a narrower map, so that all take about as long to study
  const w = Math.round(Math.min(MAP_WIDTH, Math.sqrt((MAP_AREA * img.width) / img.height))), h = Math.max(1, Math.round((w * img.height) / img.width));
  return { w, h, kind: new Uint8Array(w * h), fx: new Int8Array(w * h), fy: new Int8Array(w * h), falls: false };
}
export const copyMap = (m) => ({ falls: m.falls, w: m.w, h: m.h, kind: m.kind.slice(), fx: m.fx.slice(), fy: m.fy.slice() });

export function mapToCanvas(map) {
  const cv = document.createElement('canvas');
  cv.width = map.w; cv.height = map.h;
  const g = cv.getContext('2d'), d = g.createImageData(map.w, map.h);
  for (let i = 0; i < map.kind.length; i++) {
    d.data[i * 4] = map.kind[i] * STEP + (map.falls ? 5 : 0); d.data[i * 4 + 1] = 128 + map.fx[i]; d.data[i * 4 + 2] = 128 + map.fy[i]; d.data[i * 4 + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  return cv;
}
export function mapFromImage(img) {
  const cv = document.createElement('canvas');
  cv.width = img.width; cv.height = img.height;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, img.width, img.height).data, n = img.width * img.height;
  const map = { w: img.width, h: img.height, kind: new Uint8Array(n), fx: new Int8Array(n), fy: new Int8Array(n), falls: d[0] % STEP === 5 };
  for (let i = 0; i < n; i++) {
    const k = Math.round(d[i * 4] / STEP);
    map.kind[i] = k < MATERIALS.length ? k : 0; map.fx[i] = d[i * 4 + 1] - 128; map.fy[i] = d[i * 4 + 2] - 128;
  }
  return map;
}

export const has = (map, id) => map.kind.includes(material(id));

// Height of the horizon as a share of the photo, y down: the top of the open water.
export function horizonOf(map) {
  const k = material('sea');
  let seen = 0;
  for (let y = 0; y < map.h; y++) {
    seen = 0;
    for (let x = 0; x < map.w; x++) if (map.kind[y * map.w + x] === k) seen++;
    if (seen > map.w * 0.05) return y / map.h;
  }
  return 0;
}

// What the shader reads: the materials with the distance inside each border, and
// a smooth flow direction that spreads out from wherever it was painted.
export function mapTextures(painter, map) {
  const { w, h, kind } = map, n = w * h, inside = new Float32Array(n), r = 2;
  for (const k of new Set(kind)) {
    if (!k) continue;
    const soft = soften(Float32Array.from(kind, (v) => (v === k ? 1 : 0)), w, h, r, 2);
    for (let i = 0; i < n; i++) if (kind[i] === k) inside[i] = Math.min(1, Math.max(0, (soft[i] - 0.45) * 2.4));
  }
  const bytes = new Uint8Array(n * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, o = ((h - 1 - y) * w + x) * 4;   // bottom row first
    bytes[o] = kind[i]; bytes[o + 1] = inside[i] * 255; bytes[o + 3] = 255;
  }

  const S = 10, cw = Math.ceil(w / S), ch = Math.ceil(h / S), m = cw * ch;
  let vx = new Float32Array(m), vy = new Float32Array(m), sum = new Float32Array(m);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, o = (ch - 1 - ((y / S) | 0)) * cw + ((x / S) | 0);
    if (map.fx[i] || map.fy[i]) { vx[o] += map.fx[i]; vy[o] -= map.fy[i]; sum[o] += 110; }
  }
  // near strokes count far more than distant ones; with none at all, downhill
  let ax = new Float32Array(m), ay = new Float32Array(m), as = new Float32Array(m);
  for (const [reach, weight] of [[1, 1], [4, 0.02], [14, 0.0004]]) {
    const [sx, sy, ss] = [vx, vy, sum].map((a) => soften(a, cw, ch, reach, 2));
    for (let i = 0; i < m; i++) { ax[i] += sx[i] * weight; ay[i] += sy[i] * weight; as[i] += ss[i] * weight; }
  }
  const flow = new Uint8Array(m * 4);
  for (let i = 0; i < m; i++) {
    const x = ax[i] + 0.3e-3, y = ay[i] - 1e-3, l = Math.hypot(x, y) || 1;
    flow[i * 4] = 127.5 + 127 * (x / l); flow[i * 4 + 1] = 127.5 + 127 * (y / l); flow[i * 4 + 3] = 255;
  }
  return { tMap: painter.fromBytes(w, h, bytes), tCurrent: painter.fromBytes(cw, ch, flow, { smooth: true }) };
}
