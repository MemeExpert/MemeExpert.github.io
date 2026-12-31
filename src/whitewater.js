// Waterfalls by their look. The recogniser has no word for one and calls it part
// of the rock or the trees behind, and most are white, so colour does not give
// them away either. But they are brighter than what is round them, nearly without
// colour, and streaked from top to bottom.
import { soften } from './direction.js';
import { groups } from './guess.js';

// what the recogniser may take a waterfall for, and what it never is
const LAND = new Set(['mountain', 'water', 'tree', 'earth']), MAYBE = new Set([...LAND, 'wall', 'curtain', 'none', 'person']);
// a photo with much of these is of a town or a room
const BUILT = new Set(['wall', 'building', 'road', 'floor', 'ceiling', 'door', 'window', 'house', 'sidewalk']);

// px: the photo at the map's size; light: its brightness; at(i): the recogniser's
// word for a spot. Returns 1 where a waterfall is, or null if there is none.
export function findFalls(px, light, w, h, at) {
  const n = w * h;
  let built = 0, car = 0, wild = 0, looked = 0;
  for (let i = 0; i < n; i += 11) { const k = at(i); looked++; if (BUILT.has(k)) built++; else if (k === 'car') car++; else if (k === 'water' || k === 'mountain') wild++; }
  // with no water or rock at all, it is more likely sunbeams in a wood
  if (built > looked * 0.25 || car > looked * 0.025 || wild < looked * 0.02) return null;
  const tint = new Float32Array(n), C = new Float32Array(n), P = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2], most = Math.max(r, g, b);
    tint[i] = (most - Math.min(r, g, b)) / (most + 25);
  }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, dx = light[i + 1] - light[i - 1], dy = light[i + w] - light[i - w];
    C[i] = dx * dx - dy * dy; P[i] = dx * dx + dy * dy;
  }
  const near = soften(light, w, h, 3, 1), pale = soften(tint, w, h, 3, 1), round = soften(light, w, h, Math.round(w * 0.09), 2);
  const c = soften(C, w, h, 7, 2), p = soften(P, w, h, 7, 2);

  // the surest parts: bright, pale and clearly streaked downwards
  const sure = new Float32Array(n);
  for (let i = 0; i < n; i++) if (near[i] > 0.28 && near[i] > 1.25 * round[i] && pale[i] < 0.32 && c[i] > 0.25 * p[i] && p[i] > 0.0006) sure[i] = 1;
  const closed = soften(sure, w, h, 4, 2), seed = new Uint8Array(n), seeds = [];
  let top = h, foot = 0;
  for (const { list } of groups(w, h, (i) => closed[i] > 0.4)) {
    let t = h, f = 0, cc = 0, pp = 0, fits = 0, bright = 0, stands = 0, land = 0;
    for (const i of list) {
      const y = (i / w) | 0;
      t = Math.min(t, y); f = Math.max(f, y); cc += C[i]; pp += P[i];
      const k = at(i);
      if (MAYBE.has(k)) fits++;
      if (LAND.has(k)) land++;
      bright += near[i] / list.length; stands += near[i] / round[i] / list.length;
    }
    if (list.length < n * 0.003 || f - t < h * 0.07 || cc < 0.36 * pp || stands < (bright < 0.45 ? 1.6 : 1.35) || fits < list.length * 0.85 || land < list.length * 0.5) continue;
    for (const i of list) seed[i] = 1;
    seeds.push({ size: list.length, bright });
    top = Math.min(top, t); foot = Math.max(foot, f);
  }
  if (!seeds.length) return null;

  // then the rest of the white water joined to them, as long as there are
  // streaks about, which there are not on snow, spray or cloud
  const all = seeds.reduce((s, v) => s + v.size, 0), bright = seeds.reduce((s, v) => s + (v.bright * v.size) / all, 0);
  const wideC = soften(C, w, h, 13, 2), wideP = soften(P, w, h, 13, 2), slack = Math.round(h * 0.06), out = new Uint8Array(n);
  // how much falling water there is about
  const falls = soften(Float32Array.from(c, (v, i) => (v > 0.25 * p[i] && p[i] > 0.0006 && near[i] > 0.55 * bright && near[i] > 1.02 * round[i] ? 1 : 0)), w, h, Math.round(w * 0.05), 2);
  const white = (i) => {
    if (seed[i]) return true;
    const y = (i / w) | 0;
    return y > top - slack && y < foot + slack && light[i] > 0.24 && near[i] > 0.55 * bright && near[i] > 1.02 * round[i] && pale[i] < 0.36 && at(i) !== 'sky' &&
      // falls that come down in steps are crossed by ledges, but always busy
      (wideC[i] > 0.08 * wideP[i] || (wideP[i] > 0.004 && wideC[i] > -0.35 * wideP[i] && falls[i] > 0.02));
  };
  for (const { list } of groups(w, h, white)) if (list.some((i) => seed[i])) for (const i of list) out[i] = 1;
  // close the gaps between streaks
  const full = soften(Float32Array.from(out), w, h, 3, 2);
  for (let i = 0; i < n; i++) out[i] = full[i] > 0.42 ? 1 : 0;
  return out;
}
