// Which way the flowing water in a map runs. It is a smooth field: water follows
// its channels, splits round rocks and fans out, and never meets head on unless
// it is painted to.
import { soften } from './direction.js';
import { material } from './materials.js';

const FULL = 110;   // how the map stores a direction of length 1

// Gives water with no direction the direction of the water around it.
export function settleFlow(map) {
  const { w, h, kind, fx, fy } = map, n = w * h, k = material('stream');
  let missing = false;
  for (let i = 0; i < n; i++) { if (kind[i] !== k) fx[i] = fy[i] = 0; else if (!fx[i] && !fy[i]) missing = true; }
  if (!missing) return;
  const X = new Float32Array(n), Y = new Float32Array(n), W = new Float32Array(n);
  for (const [r, weight] of [[4, 1], [24, 0.01], [120, 0.0001]]) {
    const x = soften(Float32Array.from(fx), w, h, r, 2), y = soften(Float32Array.from(fy), w, h, r, 2);
    for (let i = 0; i < n; i++) { X[i] += x[i] * weight; Y[i] += y[i] * weight; W[i] += weight; }
  }
  for (let i = 0; i < n; i++) if (kind[i] === k && !fx[i] && !fy[i]) {
    const l = Math.hypot(X[i], Y[i]);
    fx[i] = l > 1e-9 ? Math.round((X[i] / l) * FULL) : 33; fy[i] = l > 1e-9 ? Math.round((Y[i] / l) * FULL) : 105;
  }
}

// Works the flow out from the picture. Water runs along its banks and its own
// streaks. That gives a line but not which end is downstream, so of the two
// ways it takes the one nearer to the photo's overall downhill direction.
export function guessFlow(map, img) {
  const { w, h, kind, fx, fy } = map, n = w * h, k = material('stream');
  if (!kind.includes(k)) return;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data, wet = Float32Array.from(kind, (v) => (v === k ? 1 : 0));
  const light = soften(Float32Array.from({ length: n }, (_, i) => (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255), w, h, 2, 2);
  const banks = soften(wet, w, h, 5, 2), deep = soften(wet, w, h, 3, 1);
  const lines = (a, scale, use) => {
    const c = new Float32Array(n), s = new Float32Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!use(i)) continue;
      const dx = (a[i + 1] - a[i - 1]) * scale, dy = (a[i + w] - a[i - w]) * scale;
      c[i] = dy * dy - dx * dx; s[i] = -2 * dx * dy;
    }
    return [c, s];
  };
  const [bc, bs] = lines(banks, 1, (i) => banks[i] > 0.02), [lc, ls] = lines(light, 1, (i) => deep[i] > 0.98);
  // give banks and streaks an equal say however strong each happens to be
  const power = (c, s) => { let p = 0; for (let i = 0; i < n; i++) p += Math.hypot(c[i], s[i]); return p || 1; };
  const kb = 1e6 / power(bc, bs), kl = 1e6 / power(lc, ls);
  const C = bc.map((v, i) => v * kb + lc[i] * kl), S = bs.map((v, i) => v * kb + ls[i] * kl);

  // the photo's overall direction, leaning downhill
  let c = 0, s = 0;
  for (let i = 0; i < n; i++) { c += C[i]; s += S[i]; }
  const a = 0.5 * Math.atan2(s, c);
  let mx = Math.cos(a), my = Math.sin(a);
  if (my < -0.12 || (Math.abs(my) <= 0.12 && mx < 0)) { mx = -mx; my = -my; }
  my += 0.6;

  // the line of flow around each spot, near things counting most
  const X = new Float32Array(n), Y = new Float32Array(n);
  for (const [r, weight] of [[9, 1], [26, 0.6]]) {
    const cc = soften(C, w, h, r, 2), ss = soften(S, w, h, r, 2);
    for (let i = 0; i < n; i++) { X[i] += cc[i] * weight; Y[i] += ss[i] * weight; }
  }
  let vx = new Float32Array(n), vy = new Float32Array(n);
  const top = Math.floor(kind.indexOf(k) / w), foot = Math.floor(kind.lastIndexOf(k) / w);
  for (let i = 0; i < n; i++) if (wet[i]) {
    const t = 0.5 * Math.atan2(Y[i], X[i]), x = Math.cos(t), y = Math.sin(t), way = x * mx + y * my < 0 ? -1 : 1;
    // Seen from the bank, near water runs down the picture and far water across
    // it, so lean downwards more and more towards the foot of the stream.
    const near = (((i / w) | 0) - top) / Math.max(1, foot - top);
    vx[i] = x * way; vy[i] = Math.max(-0.05, y * way) + 0.08 + 1.1 * near * near;
  }
  vx = soften(vx, w, h, 8, 2); vy = soften(vy, w, h, 8, 2);   // no sudden turns
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(vx[i], vy[i]) || 1;
    fx[i] = wet[i] ? Math.round((vx[i] / l) * FULL) : 0; fy[i] = wet[i] ? Math.round((vy[i] / l) * FULL) : 0;
  }
}

// Bends the flow along a drag from [x0, y0] to [x1, y1], in map pixels. The pull
// is strongest beside the drag and fades out over `reach`; with no reach, all
// the water turns the same way.
export function bendFlow(map, [x0, y0], [x1, y1], reach) {
  const { w, kind, fx, fy } = map, k = material('stream'), dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy);
  if (!l) return;
  settleFlow(map);
  for (let i = 0; i < kind.length; i++) {
    if (kind[i] !== k) continue;
    const x = i % w, y = (i / w) | 0;
    const t = Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / (l * l)));
    const d = Math.hypot(x - x0 - dx * t, y - y0 - dy * t) / (reach || 1);
    const pull = reach ? Math.exp(-(d ** 4)) : 1;
    let vx = (fx[i] / FULL) * (1 - pull) + (dx / l) * pull, vy = (fy[i] / FULL) * (1 - pull) + (dy / l) * pull;
    const m = Math.hypot(vx, vy);
    if (m < 0.05) { vx = dx / l; vy = dy / l; } else { vx /= m; vy /= m; }
    fx[i] = Math.round(vx * FULL); fy[i] = Math.round(vy * FULL);
  }
}
