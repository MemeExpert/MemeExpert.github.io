// The stroke layer: redraws a scene as a grid of small line marks.
//
// It works in two steps. The first runs once per cell and does all the
// thinking: average the cell's colour and direction, pick a mark, and settle
// the two colours the cell will use (ink for the mark, paper behind it). The
// second runs once per pixel and only looks up the answer, so it is cheap.
//
// A scene supplies its colour and a direction for every pixel (see OUTPUT in
// glsl.js). Angles are stored doubled, so that a line and the same line turned
// half way round count as one direction.

// The usual cell size, [width, height] in pixels, and the smallest and largest
// either can be. Small cells keep more of the scene; large ones make bolder
// strokes.
export const CELL = [6, 8];
export const LEAST = 3, MOST = 32;
// Reads "6x8"; anything else gives the usual size.
export function readCell(text) {
  const m = /^(\d+)x(\d+)$/.exec(text || ''), size = m && [Number(m[1]), Number(m[2])];
  return size && size.every((v) => v >= LEAST && v <= MOST) ? size : CELL;
}
// The cell after a key press: X widens it, C makes it taller, and with shift
// they go the other way. null if the key does something else or it is at a limit.
export function cellKey([w, h], e) {
  const k = e.key.toLowerCase(), by = e.shiftKey ? -1 : 1, fit = (v) => Math.min(MOST, Math.max(LEAST, v));
  const next = k === 'x' ? [fit(w + by), h] : k === 'c' ? [w, fit(h + by)] : null;
  return next && (next[0] !== w || next[1] !== h) ? next : null;
}

// how much of a cell each mark lights
const LINES = [0.115, 0.17, 0.285, 0.4];             // lines, thin to thick
const DOTS = [0, 0.028, 0.057, 0.115, 0.23, 0.4];    // where there is no direction, dark to bright

// Lights exactly `n` pixels: the ones with the lowest cost. The last column and
// bottom row stay empty, so neighbouring marks never run together.
function mark(w, h, n, cost) {
  const px = [];
  for (let y = 1; y < h; y++) for (let x = 0; x < w - 1; x++) px.push({ x, y, c: cost(x - (w - 2) / 2, y - h / 2) });
  return px.sort((a, b) => a.c - b.c).slice(0, n);
}

// The marks for one cell size: their picture, and how many pixels each lights.
function makeMarks(painter, w, h) {
  const area = w * h, angles = area > 60 ? 16 : 12;   // bigger cells can show finer turns
  const lines = LINES.map((f) => Math.max(2, Math.round(f * area)));
  const dots = DOTS.map((f, i) => Math.max(i ? 1 : 0, Math.round(f * area)));
  const marks = dots.map((n) => mark(w, h, n, (x, y) => Math.hypot(x + 0.1, y + 0.2)));
  for (const n of lines) for (let i = 0; i < angles; i++) {
    const a = (i / angles) * Math.PI, c = Math.cos(a), s = Math.sin(a);
    // near the line first, then near the middle; the tiny lean breaks ties the
    // same way each time so a thin line doesn't come out as a zigzag
    marks.push(mark(w, h, n, (x, y) => Math.abs(y * c - x * s + 0.12) + 0.13 * Math.abs(x * c + y * s)));
  }
  const wide = marks.length * w, data = new Uint8Array(wide * h);
  marks.forEach((m, i) => { for (const { x, y } of m) data[y * wide + i * w + x] = 255; });
  return { picture: painter.fromBytes(wide, h, data), lines, dots, angles };
}

// Lookups that together give the exact average along n pixels: each sits between
// two pixels and reads both at once, with a single one at the end if n is odd.
const taps = (n) => Array.from({ length: Math.ceil(n / 2) }, (_, i) => (i * 2 + 1 < n ? [i * 2 + 1, 2 / n] : [n - 0.5, 1 / n]));
const floats = (list) => `float[](${list.map((v) => v.toFixed(5)).join(', ')})`;

const cellShader = (w, h, { lines, dots, angles }) => /* glsl */`
  layout(location = 0) out vec4 outInk;     // rgb, and which mark
  layout(location = 1) out vec4 outPaper;
  uniform sampler2D tColor, tDir;
  uniform vec2 uRes, uOffset;
  uniform float uSaturation, uContrast;
  const float LINES[${lines.length}] = ${floats(lines)};
  const float DOTS[${dots.length}] = ${floats(dots)};
  const float XS[${taps(w).length}] = ${floats(taps(w).map((t) => t[0]))}, XW[${taps(w).length}] = ${floats(taps(w).map((t) => t[1]))};
  const float YS[${taps(h).length}] = ${floats(taps(h).map((t) => t[0]))}, YW[${taps(h).length}] = ${floats(taps(h).map((t) => t[1]))};

  void main() {
    vec2 corner = floor(gl_FragCoord.xy) * vec2(${w}.0, ${h}.0) - uOffset;
    vec3 mean = vec3(0.0), peak = vec3(0.0), dir = vec3(0.0);
    for (int j = 0; j < ${taps(h).length}; j++) for (int i = 0; i < ${taps(w).length}; i++) {
      vec2 uv = (corner + vec2(XS[i], YS[j])) / uRes;
      float w = XW[i] * YW[j];
      vec3 c = textureLod(tColor, uv, 0.0).rgb;
      mean += c * w; peak = max(peak, c);
      dir += textureLod(tDir, uv, 0.0).rgb * w;
    }
    dir.xy = dir.xy * 2.0 - 1.0;
    // lean a little to the brightest spot so small glints survive the average
    vec3 c = pow(clamp(mean + 0.25 * (peak - mean), 0.0, 1.0), vec3(1.0 / 2.2));
    const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
    c = clamp(mix(vec3(dot(c, LUMA)), c, uSaturation), 0.0, 1.0);
    float l = dot(c, LUMA);

    // how well the pixels agree on a direction, and how many have one
    float agree = dir.z > 1e-4 ? length(dir.xy) / dir.z * smoothstep(0.15, 0.6, dir.z) : 0.0;
    float index, lit;
    if (agree > 0.3) {
      int k = l < 0.16 ? 0 : l < 0.34 ? 1 : l < 0.62 ? 2 : 3;
      float turn = fract(0.5 * atan(dir.y, dir.x) / 3.14159265 + 1.0);   // 0..1 over half a circle
      index = float(${dots.length} + k * ${angles}) + mod(floor(turn * ${angles}.0 + 0.5), ${angles}.0);
      lit = LINES[k];
    } else {
      int k = int(min(l * 1.15, 0.999) * ${dots.length}.0);
      index = float(k);
      lit = DOTS[k];
    }

    // Ink is the cell's colour made brighter, as far as it can go without
    // changing hue. Paper is the same colour made darker by just enough that
    // the cell still averages to the scene. In very bright cells ink has no
    // room left, so paper is held down anyway to keep the mark visible.
    float share = lit / ${(w * h).toFixed(1)};
    float ink = min(uContrast, 1.0 / max(max(c.r, max(c.g, c.b)), 1e-3));
    float paper = clamp((1.0 - share * ink) / (1.0 - share), 0.0, lit > 0.0 ? 0.8 : 1.0);
    outInk = vec4(c * ink, index / 255.0);
    outPaper = vec4(c * paper, 1.0);
  }`;

const drawShader = (w, h) => /* glsl */`
  layout(location = 0) out vec4 outColor;
  uniform sampler2D tInk, tPaper, tMarks;
  uniform vec2 uOffset;
  void main() {
    const ivec2 SIZE = ivec2(${w}, ${h});
    ivec2 p = ivec2(gl_FragCoord.xy + uOffset), cell = p / SIZE;
    vec4 ink = texelFetch(tInk, cell, 0);
    int index = int(ink.a * 255.0 + 0.5);
    float on = texelFetch(tMarks, ivec2(index * SIZE.x, 0) + p - cell * SIZE, 0).r;
    outColor = vec4(on > 0.5 ? ink.rgb : texelFetch(tPaper, cell, 0).rgb, 1.0);
  }`;

// For a picture seen enlarged: uFrom is where in it the canvas's lower left corner
// is, and uPer how many of its pixels there are to one of the canvas's. Its pixels
// stay square and sharp. Where the edge between two falls inside one of the
// canvas's, that one is a mix of both, or some pixels would come out larger than
// others. `pixel` is the code for the colour of pixel p.
const lensShader = (inputs, pixel) => /* glsl */`
  layout(location = 0) out vec4 outColor;
  uniform vec2 uRes, uFrom;
  uniform float uPer;
  ${inputs}
  vec3 pixel(ivec2 p) {
    if (p.x < 0 || p.y < 0 || p.x >= int(uRes.x) || p.y >= int(uRes.y)) return vec3(11.0, 13.0, 16.0) / 255.0;   // the page behind
    ${pixel}
  }
  void main() {
    vec2 p = uFrom + gl_FragCoord.xy * uPer, far = floor(p + 0.5 * uPer);
    ivec2 a = ivec2(floor(p - 0.5 * uPer)), b = ivec2(far);
    vec2 share = clamp((p + 0.5 * uPer - far) / uPer, 0.0, 1.0);
    vec3 c = pixel(b);
    if (a != b) c = mix(mix(pixel(a), pixel(ivec2(b.x, a.y)), share.x), mix(pixel(ivec2(a.x, b.y)), c, share.x), share.y);
    outColor = vec4(c, 1.0);
  }`;
const marksLens = (w, h) => lensShader('uniform sampler2D tInk, tPaper, tMarks;', `
    const ivec2 SIZE = ivec2(${w}, ${h});
    ivec2 cell = p / SIZE;
    vec4 ink = texelFetch(tInk, cell, 0);
    int index = int(ink.a * 255.0 + 0.5);
    float on = texelFetch(tMarks, ivec2(index * SIZE.x, 0) + p - cell * SIZE, 0).r;
    return on > 0.5 ? ink.rgb : texelFetch(tPaper, cell, 0).rgb;`);
// the same without strokes
const PLAIN = lensShader('uniform sampler2D tColor;', 'return pow(texelFetch(tColor, p, 0).rgb, vec3(1.0 / 2.2));');

export class StrokeLayer {
  // cell: the size of a cell in pixels, [width, height]
  // contrast: how much brighter than the scene a mark may be
  constructor(painter, width, height, { cell = CELL, saturation = 1.12, contrast = 2.3 } = {}) {
    const [w, h] = this.cell = cell;
    this.painter = painter;
    // grid shift in pixels, 0 up to one cell; lets the grid stay fixed to a
    // scrolling world. One spare row and column cover the shifted edge.
    this.offset = [0, 0];
    this.look = { uRes: [width, height], uSaturation: saturation, uContrast: contrast };
    this.cells = painter.target(Math.ceil(width / w) + 1, Math.ceil(height / h) + 1, ['plain', 'plain']);
    this.marks = makeMarks(painter, w, h);
    this.cellProgram = painter.program(cellShader(w, h, this.marks));
    this.drawProgram = painter.program(drawShader(w, h));
  }

  // scene: a target from painter.sceneTarget. lens: { from, per } to draw it enlarged
  // (see LENS), or null. plain: without strokes.
  render(scene, lens = null, plain = false) {
    const { painter } = this;
    if (plain && !lens) { painter.show(scene.textures[0]); return; }
    const [tColor, tDir] = scene.textures, [tInk, tPaper] = this.cells.textures, uOffset = this.offset;
    if (!plain) painter.draw(this.cellProgram, this.cells, { ...this.look, uOffset, tColor, tDir });
    if (lens) {
      const { part } = painter, [w, h] = this.cell;
      painter.part = null;   // that is about the picture, not the canvas
      painter.draw(painter.program(plain ? PLAIN : marksLens(w, h)), null, { ...this.look, uFrom: lens.from, uPer: lens.per, tColor, tInk, tPaper, tMarks: this.marks.picture });
      painter.part = part;
      return;
    }
    this.painter.draw(this.drawProgram, null, { uOffset, tInk, tPaper, tMarks: this.marks.picture });
  }

  free() { this.painter.free(this.cells, this.marks.picture, this.cellProgram, this.drawProgram); }
}
