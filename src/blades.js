// Finds the separate blades in a close-up photo of grass, so each can bend from
// its own root.
//
// Neighbouring pixels are joined into patches, most alike first. A patch stops
// growing when the next join would be a bigger jump in colour than it has
// inside it, which happens at the dark gaps and edges between blades. Each
// Blades that cross are kept apart by the way their texture runs, and slivers
// lying side by side along one blade are put back together. Each long, bright
// patch then counts as a blade; its darker end, down in the
// shade, is taken as the root.
import { soften } from './direction.js';

const WIDTH = 720, EASE = 220, SMALLEST = 45, LARGEST = 4200, TURN = 34;

// Returns a texture with, for every pixel: how far along its blade it is (0 at
// the root, 1 at the tip), the blade's own number, its length as a share of
// half the picture's height (0 = not a blade, stays put), and the way it points.
export function findBlades(image) {
  const w = WIDTH, h = Math.max(4, Math.round((WIDTH * image.height) / image.width)), n = w * h;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.translate(0, h); g.scale(1, -1);
  g.drawImage(image, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const rgb = [0, 1, 2].map((k) => soften(Float32Array.from({ length: n }, (_, i) => px[i * 4 + k]), w, h, 1, 1));

  // which way the texture runs at each pixel (see direction.js)
  let c2 = new Float32Array(n), s2 = new Float32Array(n), power = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, dx = rgb[1][i + 1] - rgb[1][i - 1], dy = rgb[1][i + w] - rgb[1][i - w];
    c2[i] = dy * dy - dx * dx; s2[i] = -2 * dx * dy; power[i] = dx * dx + dy * dy;
  }
  [c2, s2, power] = [c2, s2, power].map((a) => soften(a, w, h, 2, 2));
  for (let i = 0; i < n; i++) { c2[i] /= power[i] + 40; s2[i] /= power[i] + 40; }

  // every pair of neighbours, sorted by how different they are
  const steps = [1, w, w + 1, w - 1], from = new Uint32Array(n * 4), kind = new Uint8Array(n * 4), jump = new Uint16Array(n * 4);
  let m = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) {
    if ((k !== 1 && k !== 3 && x === w - 1) || (k > 0 && y === h - 1) || (k === 3 && x === 0)) continue;
    const i = y * w + x, j = i + steps[k];
    const d = Math.hypot(rgb[0][i] - rgb[0][j], rgb[1][i] - rgb[1][j], rgb[2][i] - rgb[2][j]) + TURN * Math.hypot(c2[i] - c2[j], s2[i] - s2[j]);
    from[m] = i; kind[m] = k; jump[m++] = Math.min(2047, d * 16);
  }
  const start = new Uint32Array(2049), order = new Uint32Array(m);
  for (let e = 0; e < m; e++) start[jump[e] + 1]++;
  for (let v = 0; v < 2048; v++) start[v + 1] += start[v];
  for (let e = 0; e < m; e++) order[start[jump[e]]++] = e;

  const parent = Uint32Array.from({ length: n }, (_, i) => i), size = new Uint32Array(n).fill(1), inside = new Float32Array(n);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const join = (a, b, d) => { if (size[a] < size[b]) [a, b] = [b, a]; parent[b] = a; size[a] += size[b]; inside[a] = Math.max(inside[a], inside[b], d); };
  for (const e of order) {
    const a = find(from[e]), b = find(from[e] + steps[kind[e]]), d = jump[e] / 16;
    if (a !== b && size[a] + size[b] < LARGEST && d <= Math.min(inside[a] + EASE / size[a], inside[b] + EASE / size[b])) join(a, b, d);
  }
  for (const e of order) {   // sweep crumbs into whichever neighbour they match best
    const a = find(from[e]), b = find(from[e] + steps[kind[e]]);
    if (a !== b && (size[a] < SMALLEST || size[b] < SMALLEST)) join(a, b, 0);
  }

  // middle, long axis and brightness of each patch
  const at = new Uint32Array(n);
  const measure = () => {
    const patches = new Map();
    for (let i = 0; i < n; i++) {
      const r = at[i] = find(i), x = i % w, y = (i / w) | 0;
      let p = patches.get(r);
      if (!p) patches.set(r, p = { n: 0, x: 0, y: 0, xx: 0, yy: 0, xy: 0, l: 0, lo: 1e9, hi: -1e9, l0: 0, n0: 0, l1: 0, n1: 0 });
      p.n++; p.x += x; p.y += y; p.xx += x * x; p.yy += y * y; p.xy += x * y;
      p.l += (0.2126 * rgb[0][i] + 0.7152 * rgb[1][i] + 0.0722 * rgb[2][i]) / 255;
    }
    for (const p of patches.values()) {
      p.x /= p.n; p.y /= p.n; p.l /= p.n;
      const vx = p.xx / p.n - p.x * p.x, vy = p.yy / p.n - p.y * p.y, vxy = p.xy / p.n - p.x * p.y;
      const a = 0.5 * Math.atan2(2 * vxy, vx - vy), root = Math.hypot(vx - vy, 2 * vxy);
      p.c = Math.cos(a); p.s = Math.sin(a);
      p.long = Math.sqrt(6 * (vx + vy + root)); p.wide = Math.sqrt(6 * Math.max(0.1, vx + vy - root));
    }
    return patches;
  };
  // put slivers of one blade back together: side by side, and pointing the same way
  for (let round = 0; round < 3; round++) {
    const patches = measure(), shared = new Map();
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) for (const j of [1, w]) {
      const i = y * w + x, p = at[i], q = at[i + j];
      if (p !== q) { const key = Math.min(p, q) * n + Math.max(p, q); shared.set(key, (shared.get(key) || 0) + 1); }
    }
    for (const [key, border] of [...shared].sort((p, q) => q[1] - p[1])) {
      const ka = Math.floor(key / n), kb = key % n, p = patches.get(ka), q = patches.get(kb);
      if (find(ka) !== ka || find(kb) !== kb || p.done || q.done) continue;
      const same = Math.abs(p.c * q.c + p.s * q.s), thin = Math.min(p.wide, q.wide), shorter = Math.min(p.long, q.long);
      if (same > 0.96 && thin < 7 && p.wide + q.wide < 24 && border > 0.55 * shorter && Math.min(p.l, q.l) > 0.12) { join(ka, kb, 0); p.done = q.done = true; }
    }
  }
  const patches = measure();
  let number = 0;
  for (const p of patches.values()) p.id = 1 + (number++ * 97) % 255;   // neighbours in the list get very different numbers
  const along = (p, i) => ((i % w) - p.x) * p.c + (((i / w) | 0) - p.y) * p.s;
  for (let i = 0; i < n; i++) { const p = patches.get(at[i]), t = along(p, i); if (t < p.lo) p.lo = t; if (t > p.hi) p.hi = t; }
  for (let i = 0; i < n; i++) {
    const p = patches.get(at[i]), f = (along(p, i) - p.lo) / Math.max(1, p.hi - p.lo), l = rgb[1][i];
    if (f < 0.3) { p.l0 += l; p.n0++; } else if (f > 0.7) { p.l1 += l; p.n1++; }
  }
  let blades = 0;
  for (const p of patches.values()) {
    p.long = p.hi - p.lo + 1;
    p.flip = p.l0 / Math.max(1, p.n0) > p.l1 / Math.max(1, p.n1);   // brighter end is the tip
    p.blade = p.l > 0.16 && p.long > 2.2 * p.wide && p.long > 14;
    if (p.blade) blades++;
    p.angle = (Math.atan2(p.s, p.c) / (Math.PI * 2) + (p.flip ? 0.5 : 0) + 1) % 1;
  }
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const p = patches.get(at[i]);
    let f = (along(p, i) - p.lo) / Math.max(1, p.hi - p.lo);
    if (p.flip) f = 1 - f;
    data[i * 4] = f * 255; data[i * 4 + 1] = p.id;
    data[i * 4 + 2] = p.blade ? Math.max(1, Math.min(255, (p.long / (h / 2)) * 255)) : 0;
    data[i * 4 + 3] = p.angle * 255;
  }
  return { bytes: data, w, h };
}

// The same blades for a part of that picture. `part` is { x, y, w, h } as shares
// of it, y down.
export function bladesIn({ bytes, w, h }, part) {
  const W = WIDTH, H = Math.max(4, Math.round((WIDTH * part.h * h) / (part.w * w))), data = new Uint8Array(W * H * 4);
  const from = new Uint32Array(bytes.buffer), to = new Uint32Array(data.buffer);
  for (let y = 0; y < H; y++) {
    const row = Math.min(h - 1, Math.max(0, Math.floor((1 - part.y - part.h * (1 - (y + 0.5) / H)) * h))) * w;
    for (let x = 0; x < W; x++) to[y * W + x] = from[row + Math.min(w - 1, Math.max(0, Math.floor((part.x + (part.w * (x + 0.5)) / W) * w)))];
  }
  // a blade's length is a share of the picture's height
  for (let i = 2; i < data.length; i += 4) if (data[i]) data[i] = Math.max(1, Math.min(255, data[i] / part.h));
  return { bytes: data, w: W, h: H };
}
