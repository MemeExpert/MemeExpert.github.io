// Shader code shared by the scenes.
// What every scene must write: linear colour, and a direction. weight is how
// clearly the spot has one; 0 means it has none.
export const OUTPUT = /* glsl */`
  layout(location = 0) out vec4 outColor;
  layout(location = 1) out vec4 outDirection;
  void writeScene(vec3 light, float angle, float weight) {
    outColor = vec4(light, 1.0);
    outDirection = vec4(vec2(cos(2.0 * angle), sin(2.0 * angle)) * weight * 0.5 + 0.5, weight, 1.0);
  }`;

export const NOISE = /* glsl */`
  const float TAU = 6.28318530718;
  // hashing whole numbers stays sharp however far the world scrolls
  float hash(vec2 p) {
    ivec2 i = ivec2(floor(p));
    uint n = uint(i.x) * 2718281829u + uint(i.y) * 1414213563u;
    n = (n ^ (n >> 16)) * 3141592653u;
    n ^= n >> 14;
    return float(n & 0xffffffu) / 16777216.0;
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = p - i, u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }`;

// Wind over grass. q is a position with x running downwind, in units of about
// one screen height; t counts loops (it repeats exactly every whole number).
// Returns how far the grass leans to the side (about -1 to 1) and how hard a
// gust presses on it (0 to 1). Gust fronts are plain travelling waves whose
// shape is bent by noise that stays put, so there is little to compute and
// nothing to join up at the end of the loop.
export const WIND = /* glsl */`
  vec2 wind(vec2 q, float t) {
    float broad = noise(q * 1.7), small = noise(q * 4.1 + 20.0);
    float front = q.x + 0.55 * broad + 0.14 * small;
    float roll = sin(TAU * (1.1 * front - 2.0 * t));
    float chop = sin(TAU * (2.3 * front + 0.7 * q.y - 4.0 * t) + 3.0 * small);
    float slow = sin(TAU * (0.6 * q.y + broad - t));
    float gust = smoothstep(0.1, 1.0, 0.7 * roll + 0.35 * chop) * (0.45 + 0.8 * broad);
    return vec2(0.55 * roll + 0.28 * chop + 0.30 * slow, gust);
  }`;
