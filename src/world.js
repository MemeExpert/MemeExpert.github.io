// A live, endless, scrolling top-down scene drawn by one shader: grass that
// sways in travelling gusts, a river that flows along its banks, sand, thickets
// and bare rock. It stands in for a game's own background. It writes colour and
// direction together, which is all the stroke layer needs.
import { OUTPUT, NOISE, WIND } from './glsl.js';

// The river's centre line. The same numbers are used in the shader below and
// by the sprite layer, so nothing is placed in the water.
export const riverY = (x) => 260 * Math.sin(x * 0.0021) + 110 * Math.sin(x * 0.0057 + 1.7);

const WORLD = /* glsl */`
  ${OUTPUT} ${NOISE} ${WIND}
  uniform vec2 uCam;
  uniform float uTime, uCalm;

  float layered(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; }
    return s / 0.9375;
  }
  float riverY(float x) { return 260.0 * sin(x * 0.0021) + 110.0 * sin(x * 0.0057 + 1.7); }
  float riverSlope(float x) { return 0.546 * cos(x * 0.0021) + 0.627 * cos(x * 0.0057 + 1.7); }

  void main() {
    vec2 p = floor(gl_FragCoord.xy) + uCam;   // world position in pixels, y up
    float t = uTime;
    float slope = riverSlope(p.x);
    float d = (p.y - riverY(p.x)) / sqrt(1.0 + slope * slope);
    float away = abs(d);
    float halfWidth = 58.0 + 26.0 * noise(vec2(p.x * 0.006, 3.0));

    vec3 col;
    float angle = 0.0, weight = 0.0;

    if (away < halfWidth) {
      // ---- water: flows along the river, ripples carried downstream
      angle = atan(slope) + 0.6 * (noise(vec2(p.x * 0.012 - t * 0.25, d * 0.05)) - 0.5);
      float depth = 1.0 - away / halfWidth;
      float ripple = noise(vec2(p.x * 0.045 - t * 1.1, d * 0.22 + 7.0));
      float glint = noise(vec2(p.x * 0.11 - t * 1.9, d * 0.5));
      col = mix(vec3(0.16, 0.48, 0.56), vec3(0.05, 0.20, 0.36), smoothstep(0.0, 0.8, depth));
      col *= 0.7 + 0.6 * ripple;
      col += vec3(0.5, 0.6, 0.6) * smoothstep(0.72, 0.95, glint) * 0.5;
      float foam = smoothstep(0.75, 1.0, 1.0 - depth) * smoothstep(0.4, 0.8, noise(vec2(p.x * 0.08 - t * 0.6, d * 0.3)));
      col = mix(col, vec3(0.85, 0.92, 0.90), foam * 0.7);
      weight = 1.0;
    } else if (away < halfWidth + 18.0 + 12.0 * noise(p / 40.0)) {
      // ---- sand bank: no direction, so it is drawn with dots
      col = vec3(0.62, 0.55, 0.41) * (0.8 + 0.35 * noise(p / 6.0));
    } else {
      // ---- grass
      vec2 downwind = vec2(0.90, 0.435);
      vec2 w = wind(vec2(dot(p, downwind), dot(p, vec2(-downwind.y, downwind.x))) / 460.0, t / 12.0) * uCalm;
      float fine = hash(floor(p / 2.0));
      angle = 1.55 + (layered(p / 190.0 + 5.0) - 0.5) * 1.6 + w.x * (0.8 + 0.5 * w.y) + (fine - 0.5) * 0.5;

      float dry = smoothstep(0.35, 0.7, layered(p / 700.0 + 90.0));
      vec3 green = mix(vec3(0.15, 0.36, 0.17), vec3(0.28, 0.46, 0.20), layered(p / 150.0 + 2.0));
      green = mix(green, vec3(0.46, 0.43, 0.24), dry * 0.6);
      col = green * (0.55 + 0.5 * noise(p / 9.0) + 0.25 * (fine - 0.5));
      col += vec3(0.24, 0.28, 0.15) * w.y * 0.45;                    // sheen where a gust flattens the grass
      col *= 0.85 + 0.3 * (0.5 + 0.5 * sin(2.0 * (angle - 2.2)));    // grass turned across the light is brighter
      float flower = hash(floor(p / 3.0) + vec2(17.0, 3.0));
      if (flower > 0.992) col = flower > 0.996 ? vec3(0.9, 0.5, 0.7) : vec3(0.95, 0.85, 0.3);
      weight = 1.0;

      // thickets: dark, and every pixel points its own way, so cells there
      // have no agreed direction
      float rock = smoothstep(0.66, 0.72, layered(p / 300.0 + 40.0));
      float thicket = smoothstep(0.60, 0.66, layered(p / 240.0 + 11.0)) * (1.0 - rock);
      col = mix(col, vec3(0.06, 0.17, 0.08) * (0.6 + 0.9 * noise(p / 5.0)), thicket);
      if (thicket > 0.5) angle = hash(floor(p / 2.0) + 9.0) * 3.14159265;
      // bare rock: no direction
      col = mix(col, vec3(0.50, 0.50, 0.52) * (0.45 + 0.8 * layered(p / 22.0)), rock);
      weight *= 1.0 - rock;
    }

    // slow cloud shade drifting over everything
    col *= mix(0.72, 1.12, smoothstep(0.3, 0.7, layered(p / 520.0 - vec2(t * 0.02, 0.0))));
    writeScene(pow(max(col, 0.0), vec3(2.2)), angle, weight);
  }`;

export const worldProgram = (painter) => painter.program(WORLD);
