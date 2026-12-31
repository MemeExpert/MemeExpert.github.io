// Foreground styles. Each one draws the same shapes (see walker.js) its own way:
//   paint(g, shapes, u, face)
// g is a canvas context with its origin where 0, 0 of the shapes goes, u is
// screen pixels per unit, and face is 1 or -1 for the way the walker looks.
import { COLOURS } from './walker.js';

const INK = '#17131c';
const lit = (s) => COLOURS[s.colour][0], shaded = (s) => COLOURS[s.colour][1];

function canvas(w, h) {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.ceil(w)); cv.height = Math.max(1, Math.ceil(h));
  return [cv, cv.getContext('2d', { willReadFrequently: true })];
}

// flat colour with a hard-edged shaded side, light from the upper left
function twoTone(g, s, face, by) {
  g.save();
  g.clip(s.path);
  g.fillStyle = shaded(s); g.fill(s.path);
  g.translate(s.ground ? 0 : -by * face, s.ground ? by * 0.5 : -by * 0.55);
  g.fillStyle = lit(s); g.fill(s.path);
  g.restore();
}

function outlined(g, shapes, face, { outer, inner, shade }) {
  g.lineJoin = g.lineCap = 'round';
  g.strokeStyle = INK;
  g.lineWidth = outer * 2;
  for (const s of shapes) if (!s.small) g.stroke(s.path);
  for (const s of shapes) {
    if (!s.small) { g.lineWidth = inner * 2; g.stroke(s.path); }
    if (shade && !s.small) twoTone(g, s, face, shade); else { g.fillStyle = lit(s); g.fill(s.path); }
  }
}

function cartoon(g, shapes, u, face) {
  g.scale(u * face, u);
  outlined(g, shapes, face, { outer: 1.7, inner: 0.75, shade: 2.6 });
}

function paper(g, shapes, u, face) {
  // a cream border all round, as if cut out with scissors, lifted off the page
  g.lineJoin = 'round';
  g.save();
  g.shadowColor = 'rgba(10, 12, 24, 0.55)'; g.shadowBlur = 5 * u; g.shadowOffsetX = 2 * u; g.shadowOffsetY = 2.4 * u;
  const edge = new Path2D();
  const flip = new DOMMatrix([u * face, 0, 0, u, 0, 0]);
  for (const s of shapes) if (!s.small) edge.addPath(s.path, flip);
  g.lineWidth = 5.4 * u; g.strokeStyle = '#f4ecd8'; g.stroke(edge);
  g.restore();
  // each piece casts a small shadow on the one below
  for (const s of shapes) {
    const piece = new Path2D();
    piece.addPath(s.path, flip);
    g.save();
    if (!s.small) { g.shadowColor = 'rgba(20, 14, 20, 0.45)'; g.shadowBlur = 1.3 * u; g.shadowOffsetX = 0.6 * u; g.shadowOffsetY = 0.9 * u; }
    g.fillStyle = lit(s); g.fill(piece);
    g.restore();
  }
}

function shadowPlay(g, shapes, u, face, room) {
  // black against the bright scene, with a thin line of light and one colour
  const [cv, c] = canvas(room.w, room.h);
  const fill = (dx, dy, colour) => {
    c.setTransform(u * face, 0, 0, u, room.x + dx * u, room.y + dy * u);
    c.fillStyle = colour;
    for (const s of shapes) if (!s.small) c.fill(s.path);
  };
  fill(0, 0, '#ffe9bd');
  c.globalCompositeOperation = 'source-atop';
  fill(1.0, 0.9, '#0e1017');
  c.globalCompositeOperation = 'source-over';
  c.setTransform(u * face, 0, 0, u, room.x, room.y);
  for (const s of shapes) if (s.colour === 'scarf') { c.fillStyle = '#e8432f'; c.fill(s.path); }
  g.drawImage(cv, -room.x, -room.y);
}

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const PALETTE = Object.values(COLOURS).flat().map(rgb);
function pixel(g, shapes, u, face, room) {
  // drawn small, snapped to the palette with hard edges, rimmed, then blown up
  const P = Math.max(2, Math.round(u * 1.9));
  const w = Math.ceil(room.w / P) + 2, h = Math.ceil(room.h / P) + 2;
  const ox = Math.floor(room.x / P) + 1, oy = Math.floor(room.y / P) + 1;
  const [cv, c] = canvas(w, h), k = u / P;
  c.setTransform(k * face, 0, 0, k, ox, oy);
  for (const s of shapes) if (s.small) { c.fillStyle = s.ground ? lit(s) : shaded(s); c.fill(s.path); if (!s.ground) c.fillRect(6.2, -86 - 1, 1.9, 3.4); } else twoTone(c, s, face, 3);
  const img = c.getImageData(0, 0, w, h), a = img.data, solid = new Uint8Array(w * h);
  for (let i = 0; i < solid.length; i++) solid[i] = a[i * 4 + 3] > 127 ? 1 : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, o = i * 4;
    let best = null;
    if (solid[i]) {
      let least = Infinity;
      for (const p of PALETTE) {
        const d = (p[0] - a[o]) ** 2 + (p[1] - a[o + 1]) ** 2 + (p[2] - a[o + 2]) ** 2;
        if (d < least) { least = d; best = p; }
      }
    } else if ((x && solid[i - 1]) || (x < w - 1 && solid[i + 1]) || (y && solid[i - w]) || (y < h - 1 && solid[i + w])) best = [23, 19, 28];
    a[o + 3] = best ? 255 : 0;
    if (best) { a[o] = best[0]; a[o + 1] = best[1]; a[o + 2] = best[2]; }
  }
  c.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = false;
  g.drawImage(cv, -ox * P, -oy * P, w * P, h * P);
}

// Drawn into the scene itself, so the stroke layer turns it into strokes too.
// `angles` gets each shape's stroke direction, coded as a colour.
function woven(g, shapes, u, face, room, angles) {
  g.scale(u * face, u);
  outlined(g, shapes, face, { outer: 3.4, inner: 0, shade: 3 });
  angles.scale(u * face, u);
  for (const s of shapes) {
    const a = 2 * s.angle * face, c = Math.round(127.5 + 127.5 * Math.cos(a)), n = Math.round(127.5 - 127.5 * Math.sin(a));
    angles.fillStyle = `rgb(${c}, ${n}, 255)`;
    angles.fill(s.path);
  }
}

// fps: how often the pose changes; lower gives hand-made, stepped movement
export const STYLES = [
  { name: 'pixel art', paint: pixel, fps: 12 },
  { name: 'cartoon', paint: cartoon, fps: 60 },
  { name: 'paper cutout', paint: paper, fps: 10 },
  { name: 'shadow', paint: shadowPlay, fps: 60 },
  { name: 'woven in', paint: woven, fps: 60, inScene: true },
];
