// Rain and snow, laid over a scene before it is drawn in strokes: a raindrop
// turns the strokes it crosses its own way, and a snowflake becomes a dot.
export const WEATHER = ['clear', 'rain', 'snow'];

// uGrain is the width of a stroke's cell in pixels. Drops and flakes are sized
// by it, as anything much finer would be lost between the strokes. Everything
// falls a whole number of steps in a loop, so it repeats.
export const WEATHER_GLSL = /* glsl */`
  uniform int uWeather;
  uniform float uGrain;

  void rain(vec2 at, float unit, inout vec3 light, inout vec2 run, inout float turn) {
    float slant = 0.10 + 0.22 * uGust * uWind.x, wet = 0.0;
    for (int i = 0; i < 3; i++) {
      float far = float(i), wide = uGrain * (3.4 - 0.5 * far), tall = (150.0 - 32.0 * far) * unit, steps = 66.0 + 12.0 * far;
      float x = (at.x + at.y * slant) / wide + 31.7 * far, column = floor(x);
      float y = at.y / tall + steps * uT + 13.0 * hash(vec2(column, far));
      vec2 drop = vec2(column, mod(floor(y), steps) + 200.0 * far);
      float here = step(0.70, hash(drop)), side = abs(fract(x) - 0.5) * wide;
      float along = fract(y);   // 0 at the drop's leading end
      wet = max(wet, here * (1.0 - smoothstep(0.35, 0.62, side / uGrain)) * smoothstep(0.0, 0.05, along) * (1.0 - smoothstep(0.12, 0.42, along)) * (1.0 - 0.22 * far));
    }
    float grey = dot(light, vec3(0.2126, 0.7152, 0.0722));
    light = mix(light, vec3(grey), 0.28) * vec3(0.74, 0.79, 0.86);   // the dull light of a wet day
    light = mix(light, light + vec3(0.30, 0.36, 0.42), wet);
    if (wet > 0.25) {
      float a = 2.0 * atan(-1.0, slant);
      run = vec2(cos(a), sin(a)); turn = 0.0;
    }
  }

  void snow(vec2 at, float unit, inout vec3 light, inout vec2 run, inout float turn) {
    float white = 0.0;
    for (int i = 0; i < 4; i++) {
      float far = float(i), box = max(uGrain * 9.0, 104.0 * unit) * (1.0 - 0.17 * far), steps = 11.0 - 1.0 * far;
      vec2 p = vec2(at.x + at.y * 0.45 * uGust * uWind.x, at.y) / box + vec2(17.3, 5.1) * far;
      float column = floor(p.x);
      p.y += steps * uT + 7.0 * hash(vec2(column, 50.0 + far));
      vec2 flake = vec2(column, mod(floor(p.y), steps) + 100.0 * far);
      float h = hash(flake), k = hash(flake + 40.0);
      // each flake wanders from side to side as it falls
      vec2 middle = vec2(0.5 + 0.24 * sin(TAU * ((2.0 + floor(h * 3.0)) * uT + k)), 0.3 + 0.4 * k);
      // near flakes are large and bright, far ones small and faint
      float size = uGrain * (1.05 - 0.24 * far) * (0.65 + 0.5 * k);
      white = max(white, step(0.22, h) * (1.0 - smoothstep(0.55, 1.1, length((fract(p) - middle) * box) / size)) * (1.0 - 0.17 * far));
    }
    float grey = dot(light, vec3(0.2126, 0.7152, 0.0722));
    light = mix(light, vec3(grey), 0.35) * vec3(0.84, 0.88, 0.95);
    light = mix(light, vec3(0.92, 0.95, 1.0) / uExposure, white);
    if (white > 0.3) { run = vec2(0.0); turn = 0.0; }
  }`;
