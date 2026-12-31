// A guess at a photo's material map from colour, texture and place alone. It
// stands in for the recogniser (see recognise.js) when that can't be had, and
// finds detail too fine for it, such as thin channels of water.
import { soften } from './direction.js';
import { emptyMap } from './map.js';
import { guessFlow } from './flow.js';
import { material } from './materials.js';

// groups of touching pixels for which test(i) holds: [{ list, touchesTop }]
export function groups(w, h, test) {
  const n = w * h, seen = new Uint8Array(n), all = new Int32Array(n), out = [];
  let end = 0;
  for (let s = 0; s < n; s++) {
    if (seen[s] || !test(s)) continue;
    const start = end;
    seen[s] = 1; all[end++] = s;
    for (let k = start; k < end; k++) {
      const i = all[k], x = i % w;
      if (x && !seen[i - 1] && test(i - 1)) { seen[i - 1] = 1; all[end++] = i - 1; }
      if (x < w - 1 && !seen[i + 1] && test(i + 1)) { seen[i + 1] = 1; all[end++] = i + 1; }
      if (i >= w && !seen[i - w] && test(i - w)) { seen[i - w] = 1; all[end++] = i - w; }
      if (i < n - w && !seen[i + w] && test(i + w)) { seen[i + w] = 1; all[end++] = i + w; }
    }
    out.push({ list: all.subarray(start, end), touchesTop: s < w });
  }
  return out;
}

// What the rules go by, for each pixel: colour, brightness, how rough it is, and
// how cool (blue minus red).
export function facts(img, w, h) {
  const n = w * h, cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const [R, G, B] = [0, 1, 2].map((c) => soften(Float32Array.from({ length: n }, (_, i) => px[i * 4 + c] / 255), w, h, 2, 2));
  const light = Float32Array.from({ length: n }, (_, i) => (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255);
  const smooth = soften(light, w, h, 3, 1), rough = soften(light.map((v, i) => Math.abs(v - smooth[i])), w, h, 4, 2);
  return { px, R, G, B, light, smooth, rough, cool: (i) => B[i] - R[i] };
}

// Does this patch fill the picture's width under a level top edge, as a lake or
// the sea does?
export function isOpen(list, w, h) {
  const top = new Int32Array(w).fill(h);
  for (const i of list) top[i % w] = Math.min(top[i % w], (i / w) | 0);
  const tops = [...top].filter((y) => y < h).sort((a, b) => a - b);
  return tops.length > w * 0.9 && tops[Math.floor(tops.length * 0.85)] - tops[Math.floor(tops.length * 0.15)] < h * 0.03;
}

// Every spot takes the commonest material around it, then specks go.
export function tidy({ w, h, kind }) {
  const n = w * h, best = new Float32Array(n), pick = new Uint8Array(n);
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
}

// flow: also work out which way the water runs
export function guessMap(img, flow = true) {
  const map = emptyMap(img), { w, h, kind } = map, n = w * h, { R, G, B, smooth, rough, cool } = facts(img, w, h);

  // sky: bright and not sandy, or blue; smooth, and joined to the top of the picture
  const sky = (i) => rough[i] < 0.045 && ((smooth[i] > 0.5 && (cool(i) > -0.12 || smooth[i] > 0.78)) || (B[i] > 0.35 && cool(i) > 0.08));
  for (const s of groups(w, h, sky)) if (s.touchesTop && s.list.length > n * 0.004) for (const i of s.list) kind[i] = material('cloud');
  let skyEnd = 0;
  for (let i = 0; i < n; i++) if (kind[i]) skyEnd = Math.max(skyEnd, i / n);

  // plants: green, or yellow-green. Colour can't tell grass from leaves.
  for (let i = 0; i < n; i++) if (!kind[i] && G[i] - B[i] > 0.055 && G[i] > R[i] - 0.012) kind[i] = material('leaves');

  // How cool the ground is in this photo: in shade or haze, rock and soil look as
  // cool as water, so water has to stand out from what is around it. A black
  // and white photo has no colour to go by, so nothing in it is taken for water.
  const ground = [];
  let colour = 0;
  for (let i = 0; i < n; i += 7) { colour += Math.max(R[i], G[i], B[i]) - Math.min(R[i], G[i], B[i]); if (!kind[i]) ground.push(cool(i)); }
  ground.sort((a, b) => a - b);
  const usual = ground.length ? ground[Math.floor(ground.length * 0.4)] : 0, grey = colour / (n / 7) < 0.02;

  // water: neutral to blue, below the sky, and not just a pale stone
  const wet = (i) => !kind[i] && cool(i) > -0.036 && smooth[i] > (cool(i) > 0.03 ? 0.08 : 0.3);
  if (!grey) for (const s of groups(w, h, wet)) {
    if (s.list.length < n * 0.0016) continue;
    let low = 0, blue = 0;
    for (const i of s.list) { blue += cool(i) / s.list.length; if (i / n > Math.max(0.45, skyEnd * 0.8)) low++; }
    if (low < s.list.length * 0.5) continue;
    const open = isOpen(s.list, w, h);
    // clearly blue, or clearly cooler than the ground; when unsure, leave it still
    if (!(blue > 0.07 || blue - usual > 0.05 || (open && blue > 0.03))) continue;
    const k = open ? 'sea' : 'stream';
    for (const i of s.list) kind[i] = material(k);
  }
  // open water also has dark troughs, so it takes everything below its horizon
  // that is not a plant
  const sea = material('sea');
  if (kind.includes(sea)) {
    const first = kind.indexOf(sea), row = Math.floor(first / w);
    for (let i = row * w; i < n; i++) if (!kind[i] || kind[i] === material('stream')) kind[i] = sea;
  }

  tidy(map);
  if (flow) guessFlow(map, img);
  return map;
}
