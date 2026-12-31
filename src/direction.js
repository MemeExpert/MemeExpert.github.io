// Finds which way the texture in a still photo runs.
//
// At every point, brightness changes fastest straight across a blade or a
// ripple, so the texture runs at right angles to that. Single pixels are noisy;
// averaging over a small neighbourhood gives a steady answer. Angles are
// averaged doubled, so opposite ways along one line add up, not cancel.

const WIDTH = 600;   // the photo is studied at this width, so any size costs the same

// Running-sum box blur, `times` over: close to a smooth blur, and its cost does
// not depend on the radius.
export function soften(a, w, h, r, times) {
  let src = a, dst = new Float32Array(a.length);
  const line = (start, step, n) => {
    const at = (i) => src[start + Math.min(n - 1, Math.max(0, i)) * step];
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += at(i);
    for (let i = 0; i < n; i++) {
      // drop the vanishingly small: processors slow to a crawl on such numbers
      dst[start + i * step] = sum > 1e-20 || sum < -1e-20 ? sum / (2 * r + 1) : 0;
      sum += at(i + r + 1) - at(i - r);
    }
  };
  for (let t = 0; t < times; t++) {
    for (let y = 0; y < h; y++) line(y * w, 1, w);
    [src, dst] = [dst, src === a ? new Float32Array(a.length) : src];
    for (let x = 0; x < w; x++) line(x, w, h);
    [src, dst] = [dst, src];
  }
  return src;
}

// Returns a texture holding (cos 2a, sin 2a) * clarity in red and green, packed
// to 0..1, and the photo's overall direction in radians (pointing right).
export function findDirection(painter, image) {
  const w = WIDTH, h = Math.max(4, Math.round((WIDTH * image.height) / image.width)), n = w * h;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.translate(0, h); g.scale(1, -1);   // bottom row first, as textures are stored
  g.drawImage(image, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  let light = new Float32Array(n);
  for (let i = 0; i < n; i++) light[i] = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255;
  light = soften(light, w, h, 1, 1);

  let c2 = new Float32Array(n), s2 = new Float32Array(n), power = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const dx = light[i + 1] - light[i - 1], dy = light[i + w] - light[i - w];
    // the slope's doubled angle, turned a quarter circle (so negated)
    c2[i] = dy * dy - dx * dx; s2[i] = -2 * dx * dy; power[i] = dx * dx + dy * dy;
  }
  c2 = soften(c2, w, h, 4, 2); s2 = soften(s2, w, h, 4, 2); power = soften(power, w, h, 4, 2);

  const data = new Uint8Array(n * 4);
  let c = 0, s = 0;
  for (let i = 0; i < n; i++) {
    const p = power[i] + 1e-7;
    c += c2[i] / p; s += s2[i] / p;
    data[i * 4] = 127.5 + 127.5 * (c2[i] / p);
    data[i * 4 + 1] = 127.5 + 127.5 * (s2[i] / p);
    data[i * 4 + 3] = 255;
  }
  return { texture: painter.fromBytes(w, h, data, { smooth: true }), heading: Math.atan2(s, c) / 2 };
}
