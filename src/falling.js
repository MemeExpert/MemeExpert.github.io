// Rain and snow that are in the photo itself. They are small bright specks, so
// they can be found, lifted off the photo, and set falling in front of it.
import { OUTPUT, NOISE } from './glsl.js';
import { soften } from './direction.js';
import { emptyMap } from './map.js';
import { groups } from './guess.js';

function read(source, w, h) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(source, 0, 0, w, h);
  const data = g.getImageData(0, 0, w, h), px = data.data;
  return { cv, g, data, light: Float32Array.from({ length: w * h }, (_, i) => (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255) };
}

// Is there rain or snow in the air? Looks at the photo in tiles. Falling drops
// are bright specks with no dark ones to match, several to a tile, over much of
// the picture whatever is behind them. Leaves and stones are flecked both ways,
// sunlit leaves add colour where drops add white, and city lights are too few.
export function isFalling(img) {
  const { w, h } = emptyMap(img), { light, data } = read(img, w, h), base = soften(light, w, h, 4, 2);
  const [red, green, blue] = [0, 1, 2].map((c) => { const a = Float32Array.from(light, (_, i) => data.data[i * 4 + c] / 255), b = soften(a, w, h, 4, 2); return a.map((v, i) => v - b[i]); });
  const T = 40, cols = Math.floor(w / T), rows = Math.floor(h / T), v = new Float32Array(T * T), counts = [];
  let good = 0;
  for (let ty = 0; ty < rows; ty++) for (let tx = 0; tx < cols; tx++) {
    let two = 0, three = 0;
    for (let k = 0; k < v.length; k++) {
      const i = (ty * T + ((k / T) | 0)) * w + tx * T + (k % T), d = v[k] = light[i] - base[i];
      two += d * d; three += d * d * d;
    }
    const lopsided = three / v.length / (two / v.length + 1e-6) ** 1.5;
    const limit = Math.max(0.035, 4 * v.map(Math.abs).sort()[v.length >> 1]);
    let bright = 0, dark = 0;
    for (let y = 6; y < T - 6; y++) for (let x = 6; x < T - 6; x++) {
      const i = y * T + x, sign = Math.sign(v[i]), a = sign * v[i];
      // narrow from side to side; rain may be long from top to bottom
      if (a < limit || sign * v[i - 5] >= limit * 0.5 || sign * v[i + 5] >= limit * 0.5) continue;
      let peak = true;
      for (let j = -2; j <= 2 && peak; j++) for (let k = -2; k <= 2; k++) if (sign * v[i + j * T + k] > a) { peak = false; break; }
      if (!peak) continue;
      if (sign < 0) { dark++; continue; }
      const o = (ty * T + y) * w + tx * T + x, most = Math.max(red[o], green[o], blue[o]);
      if (most - Math.min(red[o], green[o], blue[o]) < most * 0.45) bright++;
    }
    counts.push(bright);
    if (bright >= 3 && bright >= 2.5 * dark && lopsided > 0.6) good++;
  }
  counts.sort((a, b) => a - b);
  return good > cols * rows * 0.26 && counts[counts.length >> 1] >= 3;
}

// The photo as its map sees it, without the specks, which look like texture.
export function withoutFalling(img) {
  const { w, h } = emptyMap(img);
  return liftFalling(read(img, w, h).cv, 1).clean;
}

const linear = (v) => v ** 2.2;

// Takes the specks off a picture. scale is its size against the photo's map,
// which is also the size to look for them at.
// Returns { clean, specks, w, h, lean, rain }: the picture without them, the bytes of a
// w by h texture of the specks alone (small ones in red, large in green), how far they move sideways
// for each step down, and whether they are streaks of rain or flakes.
export function liftFalling(picture, scale) {
  const w = Math.round(picture.width / scale), h = Math.round(picture.height / scale), n = w * h, { cv, g, data, light } = read(picture, w, h), px = data.data;
  const base = soften(light, w, h, 4, 2), over = light.map((v, i) => v - base[i]), usual = soften(over.map(Math.abs), w, h, 20, 2);
  const limit = usual.map((v) => Math.max(0.045, 2.8 * v)), specks = new Uint8Array(n * 4), lifted = new Float32Array(n);
  let xx = 0, xy = 0, yy = 0;
  const drops = [];
  for (const { list } of groups(w, h, (i) => over[i] > limit[i] * 0.5)) {
    let left = w, right = 0, top = h, bottom = 0, most = 0, peak = list[0], mx = 0, my = 0;
    for (const i of list) {
      const x = i % w, y = (i / w) | 0;
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      most = Math.max(most, over[i] / limit[i]); if (over[i] > over[peak]) peak = i; mx += x / list.length; my += y / list.length;
    }
    if (most < 1 || right - left > 14 || bottom - top > 45) continue;
    // a drop stands out from both sides of it, and from above and below; the edge
    // of a wall or a branch does not
    const mid = peak % w, py = (peak / w) | 0, at = (x, y) => light[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
    if (light[peak] - Math.max(at(left - 2, py), at(right + 2, py), at(mid, top - 2), at(mid, bottom + 2)) < over[peak] * 0.7) continue;
    let a = 0, b = 0, c = 0;
    for (const i of list) { const x = (i % w) - mx, y = ((i / w) | 0) - my; a += x * x; b += x * y; c += y * y; }
    if (a + c > 0) { xx += a / (a + c); xy += b / (a + c); yy += c / (a + c); }
    drops.push({ list, tall: bottom - top });
  }
  // rain where most are long and nearer upright than level
  const clear = Math.hypot(xx - yy, 2 * xy) / (xx + yy + 1e-6), rain = clear > 0.35 && yy > xx, angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  for (const { list, tall } of drops) {
    if (!rain && tall > 12) continue;   // no flake is so tall: a window bar, say
    const large = list.length > 14 ? 1 : 0;
    for (const i of list) {
      lifted[i] = 1;
      specks[((h - 1 - ((i / w) | 0)) * w + (i % w)) * 4 + large] = 255 * Math.min(1, linear(light[i]) - linear(Math.max(0, base[i])));   // bottom row first
    }
  }
  // fill in behind them from what is around
  const hole = soften(lifted, w, h, 1, 1).map((v) => (v > 0.05 ? 1 : 0)), there = soften(hole.map((v) => 1 - v), w, h, 5, 2);
  for (let c = 0; c < 3; c++) {
    const around = soften(Float32Array.from(hole, (v, i) => (v ? 0 : px[i * 4 + c])), w, h, 5, 2);
    for (let i = 0; i < n; i++) if (hole[i] && there[i] > 0.01) px[i * 4 + c] = around[i] / there[i];
  }
  for (let i = 0; i < n; i++) px[i * 4 + 3] = 255 * hole[i];   // only the patches, to lay over the picture
  g.putImageData(data, 0, 0);
  const clean = document.createElement('canvas'), cg = clean.getContext('2d', { willReadFrequently: true });
  clean.width = picture.width; clean.height = picture.height;
  cg.drawImage(picture, 0, 0); cg.drawImage(cv, 0, 0, clean.width, clean.height);
  return { clean, specks, w, h, rain, lean: rain ? Math.max(-1, Math.min(1, Math.cos(angle) / (Math.sin(angle) || 1e-3))) : 0.12 };
}

// Draws them over a finished scene. Everything falls the picture's height a whole
// number of times in a loop, so it repeats; large ones are nearer and fall faster.
const FALLING = /* glsl */`
  ${OUTPUT} ${NOISE}
  uniform sampler2D tColor, tDirection, tFalling;
  uniform vec2 uRes, uTimes;
  uniform float uT, uGust, uExposure, uGrain, uLean, uSway;
  float specks(vec2 at, float times, int which) {
    float from = fract(at.y / uRes.y + times * uT) * uRes.y;
    float lean = uLean + 0.25 * (uGust - 1.0);
    float x = at.x - lean * (from - at.y) + uSway * uRes.y * 0.012 * sin(TAU * (3.0 * uT + 2.0 * at.y / uRes.y + at.x / uRes.x));
    // at least as wide as a stroke's cell, or most would be lost between them
    float most = 0.0;
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) most = max(most, texture(tFalling, vec2(fract((x + float(i) * uGrain * 0.35) / uRes.x), (from + float(j) * uGrain * 0.35) / uRes.y))[which]);
    return most;
  }
  void main() {
    ivec2 at = ivec2(gl_FragCoord.xy);
    vec2 run = texelFetch(tDirection, at, 0).rg * 2.0 - 1.0;
    float add = max(specks(gl_FragCoord.xy, uTimes.x, 0), specks(gl_FragCoord.xy, uTimes.y, 1));
    if (add > 0.04) {
      float a = 2.0 * atan(-1.0, uLean);
      run = uSway > 0.0 ? vec2(0.0) : vec2(cos(a), sin(a));   // flakes are dots, rain is strokes
    }
    outColor = vec4(texelFetch(tColor, at, 0).rgb + add * uExposure, 1.0);
    outDirection = vec4(run * 0.5 + 0.5, min(1.0, length(run)), 1.0);
  }`;
export const fallingProgram = (painter) => painter.program(FALLING);
export const fallingInputs = ({ rain, lean }) => ({ uLean: lean, uSway: rain ? 0 : 1, uTimes: rain ? [11, 15] : [2, 3] });
