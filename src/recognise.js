// Works out what a photo shows with a small image-recognition model (see
// recogniser/README.md). It runs in the browser: the photo goes nowhere.
import { soften } from './direction.js';
import { emptyMap } from './map.js';
import { isFalling, withoutFalling } from './falling.js';
import { refine } from './refine.js';
import { findFalls } from './whitewater.js';
import { material } from './materials.js';
import { guessFlow } from './flow.js';
import { guessMap, facts, groups, tidy, isOpen } from './guess.js';

const SIDE = 512;   // the model looks at a square of this size
// its labels, in order, and what each is made of; the rest stay still
const LABELS = 'none wall building sky floor tree ceiling road bed window grass cabinet sidewalk person earth door table mountain plant curtain chair car water painting sofa shelf house sea mirror rug field armchair'.split(' ');
const MADE_OF = { sky: 'cloud', tree: 'leaves', plant: 'leaves', grass: 'grass', field: 'grass', water: 'stream', sea: 'sea' };

let loading = null;
// Fetches the model, about 7 MB, once. Safe to call early and often.
export function loadModel() {
  loading ??= (async () => {
    const kit = await import('../recogniser/litert.js');
    await kit.loadLiteRt(new URL('../recogniser/', import.meta.url).href);
    return { kit, model: await kit.loadAndCompile(new URL('../recogniser/scenes.tflite', import.meta.url).href, { accelerator: 'wasm' }) };
  })();
  loading.catch(() => { loading = null; });   // try afresh next time
  return loading;
}

// The model's label for each spot of the photo, SIDE by SIDE.
async function label(img) {
  const { kit, model } = await loadModel();
  const cv = document.createElement('canvas');
  cv.width = cv.height = SIDE;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, SIDE, SIDE);
  const px = g.getImageData(0, 0, SIDE, SIDE).data, input = new Int8Array(SIDE * SIDE * 3);
  for (let i = 0, j = 0; i < px.length; i += 4) for (let c = 0; c < 3; c++) input[j++] = px[i + c] - 128;
  const given = new kit.Tensor(input, [1, SIDE, SIDE, 3]), results = await model.run(given), result = Array.isArray(results) ? results[0] : Object.values(results)[0];
  const labels = Uint8Array.from(await result.data());
  given.delete(); result.delete();
  return labels;
}

// The model's outlines are rough, so pull them onto the edges in the photo: near
// each spot, find how brightness goes with membership, and follow that.
function follow(light, member, w, h) {
  const r = 7, mean = (a) => soften(a, w, h, r, 1), by = (a, b) => a.map((v, i) => v * b[i]);
  const ml = mean(light), mm = mean(member), var_ = mean(by(light, light)), cov = mean(by(light, member));
  const a = new Float32Array(light.length), b = new Float32Array(light.length);
  for (let i = 0; i < a.length; i++) { a[i] = (cov[i] - ml[i] * mm[i]) / (var_[i] - ml[i] * ml[i] + 0.0015); b[i] = mm[i] - a[i] * ml[i]; }
  const ma = mean(a), mb = mean(b);
  return light.map((v, i) => ma[i] * v + mb[i]);
}

function mapFromLabels(img, labels) {
  const map = emptyMap(img), { w, h, kind } = map, n = w * h, share = {};
  for (const k of labels) share[LABELS[k]] = (share[LABELS[k]] || 0) + 1 / labels.length;
  const seen = facts(img, w, h), [stream, sea, grass, leaves] = ['stream', 'sea', 'grass', 'leaves'].map(material);

  const at = (i) => LABELS[labels[Math.floor((((i / w) | 0) + 0.5) / h * SIDE) * SIDE + Math.floor(((i % w) + 0.5) / w * SIDE)]];
  const rough = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rough[y * w + x] = Math.max(0, material(MADE_OF[at(y * w + x)]));
  const best = new Float32Array(n).fill(-1);
  for (const k of new Set(rough)) {
    const member = follow(seen.light, Float32Array.from(rough, (v) => (v === k ? 1 : 0)), w, h);
    for (let i = 0; i < n; i++) if (member[i] > best[i]) { best[i] = member[i]; kind[i] = k; }
  }

  const colours = guessMap(img, false).kind;

  // The model has no word for a waterfall and calls it part of the mountain. Take
  // one to be there where colour finds water on a rock face and its streaks run
  // straight down, which those of snow and pale rock do not. White ones, which
  // colour misses, are found by their look further on.
  for (const s of groups(w, h, (i) => colours[i] === stream && kind[i] === 0)) {
    if (s.list.length < n * 0.004) continue;
    let rock = 0, c = 0, d = 0, all = 0;
    for (const i of s.list) {
      const x = i % w, label = at(i);
      if (label === 'mountain' || label === 'earth') rock++;
      if (!x || x === w - 1 || i < w || i >= n - w) continue;
      const dx = seen.light[i + 1] - seen.light[i - 1], dy = seen.light[i + w] - seen.light[i - w];
      c += dy * dy - dx * dx; d -= 2 * dx * dy; all += dx * dx + dy * dy;
    }
    // c is near -all when every streak is upright
    if (rock > s.list.length * 0.55 && -c > all * 0.3 && Math.abs(d) < -c) for (const i of s.list) kind[i] = stream;
  }

  const falls = findFalls(seen.px, seen.light, w, h, at);

  // A stream is finer than the model can see, with rocks in it and side channels
  // round them. Colour is good at that once we know there is water, and what
  // colour it is here.
  const wet = [];
  for (let i = 0; i < n; i += 5) if (kind[i] === stream) wet.push(seen.cool(i));
  if (wet.length > n / 5 * 0.01) {
    wet.sort((a, b) => a - b);
    const usual = wet[Math.floor(wet.length * 0.6)], by = colours;
    const near = soften(Float32Array.from(kind, (v) => (v === stream ? 1 : 0)), w, h, Math.round(w * 0.045), 2);
    for (let i = 0; i < n; i++) {
      if (kind[i] === stream) { if (seen.cool(i) < usual - 0.055 && by[i] !== stream) kind[i] = by[i] === leaves ? leaves : 0; }
      else if (by[i] === stream && near[i] > 0.02) kind[i] = stream;
    }
  }

  // after the colour of the streams is settled, which white water would upset
  if (falls) for (let i = 0; i < n; i++) if (falls[i]) kind[i] = stream;

  // a lake is labelled water like a river, but fills the width under a level edge
  for (const s of groups(w, h, (i) => kind[i] === stream)) if (s.list.length > n * 0.05 && isOpen(s.list, w, h)) for (const i of s.list) kind[i] = sea;

  // Blades seen close up: nearly all grass or plants, no trees, and little fine
  // texture, because each blade is large.
  const { grass: g = 0, field = 0, plant = 0, tree = 0 } = share;
  if (g + field + plant > 0.8 && g + field > 0.04 && tree < 0.05) {
    const [a, b, c] = [[1, 2], [4, 2], [12, 2]].map(([r, t]) => soften(seen.light, w, h, r, t));
    let fine = 0, all = 0;
    for (let i = 0; i < n; i++) { const f = Math.abs(seen.light[i] - a[i]); fine += f; all += f + Math.abs(a[i] - b[i]) + Math.abs(b[i] - c[i]); }
    if (fine < all * 0.34) for (let i = 0; i < n; i++) if (kind[i] === grass || kind[i] === leaves) kind[i] = material('blades');
  }

  tidy(map);
  guessFlow(map, img);
  return map;
}

// The material map for a photo: from the model, or from colour alone if the
// model can't be had, or not within `patience` milliseconds.
export async function detectMap(img, patience) {
  const falls = isFalling(img), seen = falls ? withoutFalling(img) : img, found = await sortOut(seen, patience);
  refine(found.map, seen);
  found.map.falls = falls;
  return found;
}
async function sortOut(img, patience = 25000) {
  try {
    const late = new Promise((_, fail) => { setTimeout(() => fail(new Error('The recogniser is taking too long.')), patience); });
    await Promise.race([loadModel(), late]);
    return { map: mapFromLabels(img, await label(img)), by: 'model' };
  } catch (e) {
    console.warn('Going by colour alone:', e);
    return { map: guessMap(img), by: 'colour' };
  }
}
