// Materials: what a part of a picture is made of, and how that moves. A scene is
// a picture plus a map saying which material is where (see map.js), so a motion
// is written once here and works in every scene.
//
// To add a material, add an entry at the END (maps store its place in this list)
// with a `move` in GLSL. It is given:
//   uv, at     where we are, from 0 to 1 and in pixels
//   edge       0 at the material's border, 1 inside; scale movement by it
//   q, air     position with x running downwind, and wind() there: sideways lean
//              and gust, already scaled by the wind's strength
//   unit       a length that grows with the picture; about 1 pixel at 760 tall
// and sets:
//   light      the colour, usually photo(from(uv, shift)) for a shift in pixels
//   run        the way strokes point, as a doubled angle; its length is how clear
//   turn       extra turn for the strokes, in radians
// Movement must repeat when uT goes from 0 to 1.

export const MATERIALS = [
  { id: 'still', name: 'Still', tint: '#ff5a4a' },

  { id: 'stream', name: 'Flowing water', tint: '#2f9bff', move: /* glsl */`
    // carried along its own streaks; two copies, half a cycle apart, fade in and
    // out so neither is seen to reset. Water that runs steeply falls faster.
    vec2 d = along(uv, current(uv));
    float steep = smoothstep(0.75, 0.97, -d.y), reach = mix(46.0, 105.0, steep) * unit * edge;
    float cycle = 8.0 * uT + 0.6 * noise(uv * 7.0);
    float a = fract(cycle), b = fract(cycle + 0.5), blend = abs(a * 2.0 - 1.0);
    vec2 sa = d * (a - 0.5) * reach, sb = d * (b - 0.5) * reach;
    vec2 ta = from(uv, sa), tb = from(uv, sb);
    light = mix(photo(ta), photo(tb), blend);
    run = mix(mix(runs(ta), runs(tb), blend), vec2(d.x * d.x - d.y * d.y, 2.0 * d.x * d.y), 0.5);
    // Streaks of brighter and darker water travel with it, so that even a smooth
    // stretch is seen to move. Each cycle has its own, and they repeat with the loop.
    float foam = mix(streaks(at - sa, d, unit, mod(floor(cycle), 8.0)), streaks(at - sb, d, unit, 20.0 + mod(floor(cycle + 0.5), 8.0)), blend) * edge;
    turn = 0.12 * foam;
    light *= 1.0 + mix(0.22, 0.42, steep) * foam;` },

  { id: 'sea', name: 'Open water', tint: '#3b4fe0', move: /* glsl */`
    // pushed about by waves rolling towards the viewer, larger as they get near
    float near = clamp((uHorizon - uv.y) / max(uHorizon, 1e-3), 0.0, 1.0), depth = 0.25 + near;
    vec2 s = vec2((uv.x - 0.5) * uRes.x / uRes.y, -1.1) / depth;
    float h = swell(s), slope = (swell(s + vec2(0.02, 0.0)) - h) / 0.02, rough = 0.55 + 0.45 * uGust;
    // small enough that the photo is never folded over itself
    float size = 0.031 * uHorizon * uRes.y * depth * depth * edge * min(rough, 1.25);
    vec2 to = from(uv, vec2(cos(TAU * uT * 3.0 + s.x * 4.0) * 0.35, 1.0) * h * size);
    light = photo(to) * (1.0 + 0.28 * h * edge * rough);
    run = runs(to);
    turn = clamp(slope * 0.05 * rough, -0.7, 0.7) * edge;` },

  { id: 'grass', name: 'Tall grass', tint: '#8fe03a', move: /* glsl */`
    // patches lean and turn together as gusts cross; neighbouring blades differ
    vec2 d = along(uv, uWind), side = vec2(-uWind.y, uWind.x);
    float own = noise(vec2(dot(at, d) / 34.0, dot(at, vec2(-d.y, d.x)) / 4.0) / unit) - 0.5;
    float bend = air.x * (0.8 + 0.6 * air.y) + 0.35 * own * uGust * (1.0 + sin(TAU * (6.0 * uT + 2.0 * own + q.x)));
    vec2 to = from(uv, (side * bend + uWind * (0.5 * air.y - 0.2 * uGust)) * 15.0 * unit * edge);
    light = photo(to);
    run = runs(to);
    turn = 0.75 * bend * edge;
    float flash = max(0.0, cos(bend * 1.3 - 0.9));   // grass turned across the light flashes
    flash *= flash; flash *= flash * flash;
    light *= 1.0 + edge * (0.34 * flash - 0.16 + 0.32 * own);
    light += light * vec3(0.38, 0.30, 0.25) * air.y * edge;` },

  { id: 'leaves', name: 'Leaves', tint: '#12a066', move: /* glsl */`
    // small clumps that each rustle in their own time, more when a gust passes;
    // every clump points its own way, so a bush never looks as if it flows
    vec2 grid = at / (11.0 * unit) + 0.9 * vec2(noise(at / (23.0 * unit)), noise(at / (23.0 * unit) + 40.0));
    float mine = hash(floor(grid)), lively = (0.35 + 0.9 * air.y) * uGust;
    float rock = sin(TAU * ((3.0 + floor(mine * 5.0)) * uT + mine * 9.0)) * lively;
    float lean = hash(floor(grid) + 71.0) * 6.2832;
    vec2 to = from(uv, (vec2(cos(lean), sin(lean)) * rock * 3.2 + uWind * air.x * 4.0) * unit * edge);
    light = photo(to) * (1.0 + 0.30 * rock * edge);
    run = vec2(cos(lean), sin(lean)) * (mine < 0.45 ? 1.0 : 0.0);   // the rest are dots
    turn = 0.5 * rock * edge;` },

  { id: 'cloud', name: 'Sky', tint: '#e8eef8', move: /* glsl */`
    // a slow drift downwind, drawn in dots so the sky stays quiet
    float cycle = uT + 0.4 * noise(uv * 2.0), a = fract(cycle), b = fract(cycle + 0.5);
    vec2 drift = vec2(uWind.x < 0.0 ? -1.0 : 1.0, 0.0) * 90.0 * unit * edge * min(uGust, 1.5);
    light = mix(photo(from(uv, drift * (a - 0.5))), photo(from(uv, drift * (b - 0.5))), abs(a * 2.0 - 1.0));
    run = vec2(0.0);` },

  { id: 'blades', name: 'Blades of grass', tint: '#e3f04a', move: /* glsl */`
    // Every blade found in the photo (see blades.js) bends from its own root and
    // passes in front of or behind its neighbours. Which blade is here now? Ask
    // the ones that rest nearby whether they have moved over this spot, and keep
    // the one in front.
    const vec2 NEAR[5] = vec2[5](vec2(0), vec2(1, 0), vec2(-1, 0), vec2(0, 1), vec2(0, -1));
    float front = -1.0;
    vec2 to = uv;
    vec4 blade = vec4(0.0);
    vec3 moved = vec3(0.0);
    for (int i = 0; i < 5; i++) {
      vec4 b = texture(tBlades, uv + NEAR[i] * 10.0 * unit / uRes);
      vec3 m = push(b, air, edge);
      // the push depends on where along the blade we land, so settle it once more
      vec4 there = texture(tBlades, uv - m.xy / uRes);
      if (there.g != b.g) continue;
      m = push(there, air, edge);
      vec2 t = uv - m.xy / uRes;
      float depth = there.b > 0.0 ? 0.1 + there.g : 0.0;
      if (depth > front && texture(tBlades, t).g == b.g) { front = depth; to = t; blade = there; moved = m; }
    }
    light = photo(to);
    run = runs(to);
    if (front < 0.0) light *= 0.35;   // a blade moved away: the shade behind it
    else if (blade.b > 0.0) {
      float a = TAU * blade.a;
      vec2 tip = vec2(cos(a), sin(a)) + normalize(moved.xy + 1e-5) * abs(moved.z) * blade.r * 0.35;
      a = 2.0 * atan(tip.y, tip.x);
      run = vec2(cos(a), sin(a));
      light *= 1.0 + 0.16 * moved.z * blade.r;   // tips catch the light as they turn
    }` },

  // These two are found by refine.js, not painted, so the editor does not offer them, and drawn
  // apart from the rest (see motion.js).
  { id: 'veiled', name: 'Leaves by a waterfall', tint: '#3fb5a0', apart: true, move: /* glsl */`
    // they stir a little, and the nearer the water, the more it runs over them
    vec2 grid = at / (11.0 * unit) + 0.9 * vec2(noise(at / (23.0 * unit)), noise(at / (23.0 * unit) + 40.0));
    float mine = hash(floor(grid)), lean = hash(floor(grid) + 71.0) * 6.2832;
    float rock = sin(TAU * ((3.0 + floor(mine * 3.0)) * uT + mine * 9.0)) * (0.3 + 0.6 * air.y) * uGust;
    light = photo(from(uv, vec2(cos(lean), sin(lean)) * rock * 2.4 * unit * edge)) * (1.0 + 0.12 * rock);

    float veil = 0.0;
    for (int i = -3; i <= 3; i++) if (int(what(uv + vec2(float(i) * 0.007 / uMapSize.x, 0.0)).x * 255.0 + 0.5) == 1) veil += 0.3;
    veil = min(veil, 1.0);
    vec2 d = current(uv);
    float cycle = 8.0 * uT + 0.6 * noise(uv * 7.0), a = fract(cycle), b = fract(cycle + 0.5);
    float foam = mix(streaks(at - d * (a - 0.5) * 105.0 * unit, d, unit, mod(floor(cycle), 8.0)), streaks(at - d * (b - 0.5) * 105.0 * unit, d, unit, 20.0 + mod(floor(cycle + 0.5), 8.0)), abs(a * 2.0 - 1.0)) * veil;
    // seen through water and spray: duller, darker and a little blue
    float grey = dot(light, vec3(0.2126, 0.7152, 0.0722));
    light = mix(light, grey * vec3(0.62, 0.98, 1.25), 0.4 + 0.35 * veil) * (0.68 - 0.13 * veil) * (1.0 + 0.4 * foam);
    light += vec3(0.05, 0.10, 0.15) * max(foam, 0.0);
    run = mix(vec2(cos(lean), sin(lean)) * (mine < 0.45 ? 1.0 : 0.0), vec2(d.x * d.x - d.y * d.y, 2.0 * d.x * d.y), veil);
    turn = 0.35 * rock * (1.0 - veil) * edge;` },

  { id: 'covered', name: 'Leaves in a waterfall', tint: '#2f9bff', apart: true, move: /* glsl */`
    // the water to either side, falling as it does there, runs over them and
    // leaves only a hint of what is behind
    vec2 d = current(uv);
    float cycle = 8.0 * uT + 0.6 * noise(uv * 7.0), a = fract(cycle), b = fract(cycle + 0.5), blend = abs(a * 2.0 - 1.0), sum = 0.0;
    vec2 sa = d * (a - 0.5) * 105.0 * unit, sb = d * (b - 0.5) * 105.0 * unit;
    vec3 water = vec3(0.0);
    // steps are a share of the photo, so they reach as far however closely it is cropped
    for (int i = -6; i <= 6; i++) {
      vec2 u = uv + vec2(float(i) * 0.0075 / uMapSize.x, 0.0);
      if (int(what(u).x * 255.0 + 0.5) != 1) continue;
      float w = 1.0 / (1.0 + float(i * i));
      water += w * mix(photo(from(u, sa)), photo(from(u, sb)), blend);
      sum += w;
    }
    vec3 behind = photo(uv);
    float foam = mix(streaks(at - sa, d, unit, mod(floor(cycle), 8.0)), streaks(at - sb, d, unit, 20.0 + mod(floor(cycle + 0.5), 8.0)), blend);
    light = sum > 0.0 ? mix(behind, water / sum, 0.88) : dot(behind, vec3(0.2126, 0.7152, 0.0722)) * vec3(0.3, 0.45, 0.6);
    light *= 1.0 + 0.42 * foam;
    run = vec2(d.x * d.x - d.y * d.y, 2.0 * d.x * d.y);
    turn = 0.12 * foam;` },

  // People. These have no move of their own: people.js moves the finished scene.
  { id: 'hair', name: 'Hair', tint: '#c65cff' },
  { id: 'clothes', name: 'Clothes', tint: '#ff9f3a' },
  { id: 'skin', name: 'Skin', tint: '#ffd9a0', found: true },   // not offered in the editor
  { id: 'face', name: 'Face', tint: '#ff7fa8' },
];

export const STILL = 0;
export const material = (id) => MATERIALS.findIndex((m) => m.id === id);
