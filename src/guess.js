// A first guess at a photo's material map, from colour, texture and place. It is
// meant to be put right by hand (see paint.js), not to be perfect.
import { soften } from './direction.js';
import { emptyMap } from './map.js';
import { guessFlow } from './flow.js';
import { material } from './materials.js';

// groups of touching pixels for which test(i) holds: [{ list, touchesTop }]
function groups(w, h, test) {
  const seen = new Uint8Array(w * h), out = [];
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || !test(s)) continue;
    const list = [s];
    seen[s] = 1;
    for (let k = 0; k < list.length; k++) {
      const i = list[k], x = i % w;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !seen[j] && test(j)) { seen[j] = 1; list.push(j); }
    }
    out.push({ list, touchesTop: list[0] < w });
  }
  return out;
}

export function guessMap(img) {
  const map = emptyMap(img), { w, h, kind } = map, n = w * h;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const [R, G, B] = [0, 1, 2].map((c) => soften(Float32Array.from({ length: n }, (_, i) => px[i * 4 + c] / 255), w, h, 2, 2));
  const L = Float32Array.from({ length: n }, (_, i) => (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255);
  const smooth = soften(L, w, h, 3, 1), rough = soften(L.map((v, i) => Math.abs(v - smooth[i])), w, h, 4, 2);
  const cool = (i) => B[i] - R[i];

  // sky: bright or blue, smooth, and joined to the top of the picture
  const sky = (i) => rough[i] < 0.045 && (smooth[i] > 0.5 || (B[i] > 0.35 && cool(i) > 0.08));
  for (const s of groups(w, h, sky)) if (s.touchesTop && s.list.length > n * 0.004) for (const i of s.list) kind[i] = material('cloud');
  let skyEnd = 0;
  for (let i = 0; i < n; i++) if (kind[i]) skyEnd = Math.max(skyEnd, i / n);

  // plants: green, or yellow-green
  let green = 0;
  for (let i = 0; i < n; i++) if (!kind[i] && G[i] - B[i] > 0.055 && G[i] > R[i] - 0.012) { kind[i] = material('leaves'); green++; }
  if (green > n * 0.6) for (let i = 0; i < n; i++) if (kind[i] === material('leaves')) kind[i] = material('grass');

  // water: neutral to blue, below the sky, and not just a pale stone
  const wet = (i) => !kind[i] && cool(i) > -0.036 && smooth[i] > (cool(i) > 0.03 ? 0.08 : 0.3);
  for (const s of groups(w, h, wet)) {
    if (s.list.length < n * 0.0016) continue;
    let low = 0, left = w, right = 0;
    for (const i of s.list) { if (i / n > Math.max(0.45, skyEnd * 0.8)) low++; left = Math.min(left, i % w); right = Math.max(right, i % w); }
    if (low < s.list.length * 0.5) continue;
    // open water fills the width under a level top edge
    const top = new Int32Array(w).fill(h);
    for (const i of s.list) top[i % w] = Math.min(top[i % w], (i / w) | 0);
    const tops = [...top].filter((y) => y < h).sort((a, b) => a - b), level = tops[Math.floor(tops.length * 0.85)] - tops[Math.floor(tops.length * 0.15)];
    const k = right - left > w * 0.9 && level < h * 0.03 ? 'sea' : 'stream';
    for (const i of s.list) kind[i] = material(k);
  }
  // open water also has dark troughs, so it takes everything below its horizon
  // that is not a plant
  const sea = material('sea');
  if (kind.includes(sea)) {
    const first = kind.indexOf(sea), row = Math.floor(first / w);
    for (let i = row * w; i < n; i++) if (!kind[i] || kind[i] === material('stream')) kind[i] = sea;
  }

  // tidy: every spot takes the commonest material around it, then specks go
  const best = new Float32Array(n), pick = new Uint8Array(n);
  for (const k of new Set(kind)) {
    const soft = soften(Float32Array.from(kind, (v) => (v === k ? 1 : 0)), w, h, 2, 2);
    for (let i = 0; i < n; i++) if (soft[i] > best[i]) { best[i] = soft[i]; pick[i] = k; }
  }
  kind.set(pick);
  for (const k of new Set(pick)) for (const s of groups(w, h, (i) => pick[i] === k)) {
    if (s.list.length > n * 0.0009) continue;
    const i = s.list[0], next = i % w ? pick[i - 1] : pick[i + 1];
    for (const j of s.list) kind[j] = next;
  }

  guessFlow(map, img);
  return map;
}
