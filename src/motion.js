// The shader that sets a still photo moving, built from the materials' own code.
import { OUTPUT, NOISE, WIND } from './glsl.js';
import { MATERIALS } from './materials.js';

// apart: only the materials marked so, drawn over the rest. They are few and
// seldom there, and one shader with everything in it runs much slower.
const motion = (apart) => /* glsl */`
  ${OUTPUT} ${NOISE} ${WIND}
  uniform sampler2D tPhoto, tRuns, tMap, tCurrent, tBlades;
  uniform vec2 uRes, uMapAt, uMapSize, uWind;
  uniform float uT, uHorizon, uExposure, uGust;

  vec3 photo(vec2 uv) { return texture(tPhoto, uv).rgb; }
  // the map here: x is the material, y how far inside its border
  vec2 what(vec2 uv) { return texture(tMap, uMapAt + uv * uMapSize).rg; }
  // which way the photo's texture runs: doubled angle, length = how clearly
  vec2 runs(vec2 uv) { return texture(tRuns, uv).rg * 2.0 - 1.0; }
  // the same as a plain direction, on the side of head; where the photo has no
  // clear direction, head itself
  vec2 along(vec2 uv, vec2 head) {
    vec2 v = runs(uv);
    float a = 0.5 * atan(v.y, v.x + 1e-6);
    vec2 d = vec2(cos(a), sin(a));
    if (dot(d, head) < 0.0) d = -d;
    // streaks at right angles to the head say nothing about up or down stream
    return normalize(mix(head, d, 0.75 * smoothstep(0.05, 0.35, length(v)) * smoothstep(0.0, 0.35, dot(d, head))));
  }
  // the painted flow direction
  vec2 current(vec2 uv) { return normalize(texture(tCurrent, uMapAt + uv * uMapSize).rg * 2.0 - 1.0 + 1e-4); }
  // take the photo from shift pixels away, but never from another material
  vec2 from(vec2 uv, vec2 shift) {
    vec2 to = uv - shift / uRes, w = what(to);
    return w.x == what(uv).x ? mix(uv, to, w.y) : uv;
  }

  // streaks drawn out along d, about -1 to 1: noise smeared a little way each side
  float streaks(vec2 p, vec2 d, float unit, float which) {
    float s = 0.0;
    for (int i = -2; i <= 2; i++) s += noise((p + d * float(i) * 8.0 * unit) / (6.5 * unit) + which * 37.0);
    return clamp((s / 5.0 - 0.5) * 4.0, -1.0, 1.0);
  }

  // height of the sea's travelling waves
  float swell(vec2 q) {
    const vec2 roll = vec2(0.21, 0.98);
    return 0.62 * sin(TAU * (dot(q, roll) * 2.0 - 3.0 * uT) + 2.5 * noise(q * 1.5))
         + 0.27 * sin(TAU * (dot(q, vec2(roll.x + 0.5, roll.y)) * 4.0 - 5.0 * uT) + 2.0 * noise(q * 2.5 + 9.0))
         + 0.11 * sin(TAU * (dot(q, vec2(roll.x - 0.7, roll.y)) * 7.0 - 7.0 * uT));
  }
  // how far blade b (a texel of tBlades) is pushed, in pixels, and its bend in z
  vec3 push(vec4 b, vec2 air, float edge) {
    float a = TAU * b.a, id = b.g;
    vec2 side = vec2(-sin(a), cos(a));
    if (dot(side, uWind) < 0.0) side = -side;   // the wind pushes every blade downwind
    float beat = 2.0 + floor(fract(id * 7.3) * 3.0);
    float bend = 0.55 * air.x + 0.45 * air.y + 0.50 * uGust * sin(TAU * (beat * uT + id * 5.0));
    return vec3(side * bend * pow(b.r, 1.6) * b.b * 0.5 * uRes.y * 0.17 * edge, bend);
  }

  void main() {
    vec2 uv = gl_FragCoord.xy / uRes, at = gl_FragCoord.xy, here = what(uv);
    int kind = int(here.x * 255.0 + 0.5);
    ${apart ? `if (!(${MATERIALS.map((m, i) => (m.apart ? `kind == ${i}` : '')).filter(Boolean).join(' || ')})) discard;` : ''}
    float edge = here.y, unit = uRes.y / 760.0, turn = 0.0;
    vec3 light = photo(uv);
    vec2 run = vec2(0.0);   // still parts are dots: strokes that curve together look like flowing
    if (kind > 0) {
      vec2 p = uv * vec2(uRes.x / uRes.y, 1.0), q = vec2(dot(p, uWind), dot(p, vec2(-uWind.y, uWind.x)));
      vec2 air = wind(q, uT) * uGust;
      ${MATERIALS.map((m, i) => (m.move && Boolean(m.apart) === apart ? `if (kind == ${i}) {${m.move}\n      }` : '')).filter(Boolean).join(' else ')}
    }
    writeScene(light * uExposure, 0.5 * atan(run.y, run.x + 1e-6) + turn, smoothstep(0.03, 0.25, length(run)));
  }`;

export const motionProgram = (painter, apart = false) => painter.program(motion(apart));
