// People in a photo: hair and loose clothes move in the wind, and everyone
// breathes. Faces are only ever carried along, never bent.
import { OUTPUT, NOISE, WIND } from './glsl.js';
import { soften } from './direction.js';
import { material } from './materials.js';
import { groups } from './guess.js';

const [HAIR, CLOTHES, SKIN, FACE] = ['hair', 'clothes', 'skin', 'face'].map(material);
export const hasPeople = ({ kind }) => kind.some((k) => k >= HAIR && k <= FACE);

const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

// Where the heads are in a map w by h: { x, y, size }, size being about the height of a face.
function findHeads(kind, w, h) {
  const heads = [], n = w * h, is = (i) => kind[i] === HAIR || kind[i] === FACE;
  for (const { list } of groups(w, h, is)) {
    if (list.length < n * 0.0006) continue;
    const on = mark(list, n), faces = groups(w, h, (i) => kind[i] === FACE && on[i] === 1).filter((f) => f.list.length > Math.max(6, list.length * 0.08));
    for (const f of faces) heads.push({ ...middle(f.list, w), size: 1.31 * Math.sqrt(f.list.length) });
    if (faces.length) continue;
    // seen from behind: the head is at the top of the hair
    const size = 0.7 * Math.sqrt(list.length), top = (list.reduce((a, i) => Math.min(a, i), n) / w) | 0;
    heads.push({ x: middle(list.filter((i) => i / w < top + 1.5 * size), w).x, y: top + 0.8 * size, size });
  }
  // a body whose head is out of the picture
  for (const { list } of groups(w, h, (i) => kind[i] >= HAIR && kind[i] <= FACE)) {
    if (list.length < n * 0.01) continue;
    const on = mark(list, n);
    if (heads.some((p) => { const at = Math.round(p.y) * w + Math.round(p.x); return on[at] || on[at + Math.round(p.size) * w]; })) continue;
    let left = w, right = 0, top = h;
    for (const i of list) { left = Math.min(left, i % w); right = Math.max(right, i % w); top = Math.min(top, (i / w) | 0); }
    const size = Math.min(h * 0.5, (right - left) / 3);
    heads.push({ x: middle(list, w).x, y: top - size * 0.9, size });
  }
  return heads;
}
const mark = (list, n) => { const on = new Uint8Array(n); for (const i of list) on[i] = 1; return on; };
const middle = (list, w) => { let x = 0, y = 0; for (const i of list) { x += i % w; y += (i / w) | 0; } return { x: x / list.length, y: y / list.length }; };

// How each spot moves, for the shader: red how far hair sways, green how far
// clothes do, blue how far a breath lifts it, alpha how far one pushes it aside
// (128 = not at all). All fade out a little way into the background, which bends
// to make room. Returns the texture and the size of the largest head against the photo's height.
export function bodyTexture(painter, map) {
  const S = 3, w = Math.ceil(map.w / S), h = Math.ceil(map.h / S), n = w * h, kind = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) kind[y * w + x] = map.kind[Math.min(map.h - 1, y * S + 1) * map.w + Math.min(map.w - 1, x * S + 1)];
  const heads = findHeads(kind, w, h);
  if (!heads.length) return null;
  const most = Math.max(...heads.map((p) => p.size));
  const body = Float32Array.from(kind, (k) => (k >= HAIR && k <= FACE ? 1 : 0)), face = Float32Array.from(kind, (k) => (k === FACE ? 1 : 0));
  const r = Math.max(2, Math.round(most * 0.15)), inner = soften(body, w, h, r, 2);
  const [hair, cloth, rise, push] = [0, 1, 2, 3].map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    if (!body[i]) continue;
    const x = i % w, y = (i / w) | 0;
    let own = heads[0], far = Infinity;
    for (const p of heads) { const d = Math.hypot(x - p.x, (y - p.y) * 0.6) / p.size; if (d < far) { far = d; own = p; } }
    const s = own.size, share = s / most, down = (y - own.y) / s, out = Math.hypot(x - own.x, y - own.y) / s;
    if (kind[i] === HAIR) hair[i] = share * smooth(0.45, 1.55, out) * (down < 0 ? 0.65 : 1);
    if (kind[i] === CLOTHES) cloth[i] = share * (0.3 + 0.7 * smooth(1.8, 5.5, down)) * (1 - 0.55 * smooth(0.6, 1, inner[i]));
    rise[i] = share * (1 - smooth(1.7, 4.2, down)) * (0.5 + 0.5 * smooth(0.5, 1.5, down));
    push[i] = share * Math.max(-1, Math.min(1, (x - own.x) / (1.4 * s))) * Math.exp(-(((down - 2.3) / 1.1) ** 2));
  }
  // carry each on past the edge of what it belongs to, then let it fade
  const spread = (a, on) => {
    const sum = soften(a, w, h, r, 2), there = soften(on, w, h, r, 2);
    return sum.map((v, i) => (there[i] > 1e-3 ? (v / there[i]) * smooth(0.0, 0.45, there[i]) : 0));
  };
  const only = (k) => Float32Array.from(kind, (v) => (v === k ? 1 : 0)), held = soften(face, w, h, Math.max(1, r >> 1), 2);
  const [a, b, c, d] = [spread(hair, only(HAIR)), spread(cloth, only(CLOTHES)), spread(rise, body), spread(push, body)];
  const bytes = new Uint8Array(n * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, o = ((h - 1 - y) * w + x) * 4, free = 1 - smooth(0.1, 0.6, held[i]);
    bytes[o] = 255 * Math.min(1, a[i] * free); bytes[o + 1] = 255 * Math.min(1, b[i] * free);
    bytes[o + 2] = 255 * Math.min(1, c[i]); bytes[o + 3] = 128 + 127 * Math.max(-1, Math.min(1, d[i]));
  }
  return { texture: painter.fromBytes(w, h, bytes, { smooth: true }), head: most / h };
}

// Redraws a finished scene with its people moving. uHead is a head's height in pixels.
const PEOPLE = /* glsl */`
  ${OUTPUT} ${NOISE} ${WIND}
  uniform sampler2D tColor, tDirection, tBody, tMap, tRuns;
  uniform vec2 uRes, uMapAt, uMapSize, uWind;
  uniform float uT, uGust, uHead;
  void main() {
    vec2 uv = gl_FragCoord.xy / uRes, p = gl_FragCoord.xy / uHead, side = vec2(-uWind.y, uWind.x);
    vec4 body = texture(tBody, uMapAt + uv * uMapSize);
    // past a fresh breeze it grows slowly, or what is behind the hair would swirl
    float blow = min(uGust, 1.0 + 0.25 * max(uGust - 1.0, 0.0));
    // three breaths to a loop, in a little quicker than out
    float s = fract(3.0 * uT), breath = 0.5 - 0.5 * cos(TAU * (s + 0.07 * sin(TAU * s)));
    vec2 move = vec2((body.a * 255.0 - 128.0) / 127.0 * 0.068, body.b * 0.073) * breath;

    // hair streams downwind; a wave runs along it from the roots to the tips,
    // and each lock flutters in its own time
    vec2 air = wind(vec2(dot(p, uWind), dot(p, side)) * 0.25, uT);
    float lock = noise(p * 2.0), along = 4.5 * body.r;
    float wave = sin(TAU * (4.0 * uT + 0.8 * noise(p * 0.9)) - along), flutter = sin(TAU * (7.0 * uT + 1.1 * lock) - 1.6 * along);
    float sway = 0.75 * wave + 0.4 * flutter;
    move += body.r * blow * (uWind * (0.085 + 0.075 * air.x + 0.155 * air.y) + side * (0.108 * wave + 0.045 * flutter));

    // folds travel across loose clothes
    float fold = TAU * (1.5 * dot(p, uWind) + 0.35 * dot(p, side) + 1.1 * noise(p * 1.1) - 4.0 * uT);
    move += body.g * blow * (side * 0.068 * sin(fold) + uWind * 0.05 * (air.x + air.y));

    vec2 from = uv - move * uHead / uRes;
    from = 1.0 - abs(1.0 - abs(from));   // mirrored past the edges, like the photo
    vec3 light = texture(tColor, from).rgb;
    vec3 run = texture(tDirection, from).rgb;
    run.xy = run.xy * 2.0 - 1.0;
    int kind = int(texture(tMap, uMapAt + from * uMapSize).r * 255.0 + 0.5);
    if (kind == ${HAIR} || kind == ${CLOTHES}) {
      // strokes lie along the strands and folds, and turn as they move
      vec2 lie = texture(tRuns, from).rg * 2.0 - 1.0;
      float turn = 2.0 * blow * (kind == ${HAIR} ? 0.52 * body.r * sway : 0.38 * body.g * sin(fold));
      lie = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * lie;
      float clear = smoothstep(${'kind == ' + HAIR + ' ? 0.05 : 0.3'}, ${'kind == ' + HAIR + ' ? 0.3 : 0.7'}, length(lie));
      run = vec3(normalize(lie + 1e-5) * clear, clear);
      light *= 1.0 + blow * (kind == ${HAIR} ? 0.44 * body.r * sway : 0.58 * body.g * cos(fold));
    }
    outColor = vec4(light, 1.0);
    outDirection = vec4(run.xy * 0.5 + 0.5, run.z, 1.0);
  }`;
export const peopleProgram = (painter) => painter.program(PEOPLE);
