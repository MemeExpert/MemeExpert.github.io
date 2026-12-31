// The walker: one character described as a list of flat shapes, so that every
// style draws exactly the same person in the same pose. Units: the walker is
// about 100 tall, x runs forward, y runs down, and the feet stand at 0, 0.
//
// Each shape has a path, a colour name, and the angle its strokes would follow.

const TAU = Math.PI * 2;

export const COLOURS = {   // name: [lit, shaded]
  hat: ['#5b4031', '#3d2a22'], skin: ['#e3aa7c', '#b87a55'], scarf: ['#d8402f', '#9c2729'],
  coat: ['#e39a34', '#b26a24'], sleeve: ['#efaa42', '#bd7428'], pack: ['#2f7d80', '#1f565c'], roll: ['#dfd0a8', '#aa9670'],
  legs: ['#3c4c6e', '#28324d'], boots: ['#37292a', '#231a1d'], strap: ['#6d4a2f', '#4b3221'],
  turf: ['#6f9a45', '#4a6d35'], rock: ['#7d7a78', '#55535a'], crack: ['#5f5c60', '#434149'],
};

// a rounded bar, optionally thicker at one end
function bar(x0, y0, r0, x1, y1, r1) {
  const a = Math.atan2(y1 - y0, x1 - x0), p = new Path2D();
  p.arc(x0, y0, r0, a + Math.PI / 2, a - Math.PI / 2);
  p.arc(x1, y1, r1, a - Math.PI / 2, a + Math.PI / 2);
  p.closePath();
  return p;
}
function smooth(points) {   // closed curve through the middles of the sides
  const p = new Path2D(), n = points.length, mid = (i) => [(points[i % n][0] + points[(i + 1) % n][0]) / 2, (points[i % n][1] + points[(i + 1) % n][1]) / 2];
  p.moveTo(...mid(n - 1));
  for (let i = 0; i < n; i++) p.quadraticCurveTo(...points[i], ...mid(i));
  p.closePath();
  return p;
}
const oval = (x, y, rx, ry, turn = 0) => { const p = new Path2D(); p.ellipse(x, y, rx, ry, turn, 0, TAU); return p; };

function leg(hip, knee) {   // angles from straight down, forward positive
  const x0 = 0, y0 = -40, kx = x0 + Math.sin(hip) * 19, ky = y0 + Math.cos(hip) * 19;
  const shin = hip - knee, ax = kx + Math.sin(shin) * 17, ay = ky + Math.cos(shin) * 17;
  return { x0, y0, kx, ky, ax, ay, shin };
}

// time in seconds; stride 0 (standing) to 1 (walking); phase of the step cycle
export function walker(time, stride, phase) {
  const swing = (p) => leg(0.04 + 0.50 * stride * Math.sin(p), 0.05 + 0.95 * stride * Math.max(0, Math.cos(p + 0.35)) ** 1.5);
  const near = swing(phase), far = swing(phase + Math.PI);
  // keep the lower foot on the ground; this gives the walk its rise and fall
  const drop = -4 - Math.max(near.ay, far.ay);
  const breath = Math.sin(time * 2.1) * 0.5 * (1 - stride);
  const lean = 1.5 * stride;
  const shapes = [], add = (colour, path, angle) => shapes.push({ colour, path, angle });
  const moved = (l) => ({ ...l, y0: l.y0 + drop, ky: l.ky + drop, ay: l.ay + drop });

  const drawLeg = (l, dx) => {
    const m = moved(l);
    add('legs', bar(m.x0 + dx, m.y0, 5.6, m.kx + dx, m.ky, 4.6), Math.atan2(m.ky - m.y0, m.kx - m.x0));
    add('legs', bar(m.kx + dx, m.ky, 4.6, m.ax + dx, m.ay - 2, 3.8), Math.atan2(m.ay - m.ky, m.ax - m.kx));
    const tip = -Math.min(0.5, Math.max(-0.7, l.shin * 0.8)), c = Math.cos(tip), s = Math.sin(tip);
    add('boots', bar(m.ax + dx - s * -5, m.ay - 5, 4.6, m.ax + dx, m.ay, 4), Math.PI / 2);
    add('boots', bar(m.ax + dx - 0.5, m.ay, 4, m.ax + dx + 7 * c, m.ay + 0.8 + 7 * s, 3.2), tip);
  };
  const top = drop - breath;   // everything above the hips
  const drawArm = (dx, p) => {
    const a = 0.12 + 0.45 * stride * Math.sin(p), b = a + 0.35 + 0.25 * stride;
    const ex = dx + lean + Math.sin(a) * 14, ey = -66 + top + Math.cos(a) * 14;
    const hx = ex + Math.sin(b) * 12, hy = ey + Math.cos(b) * 12;
    add('skin', oval(hx + Math.sin(b) * 2.5, hy + Math.cos(b) * 2.5, 3.1, 3.1), Math.PI / 2 - b);
    add('sleeve', bar(dx + lean, -66 + top, 4.6, ex, ey, 4.2), Math.PI / 2 - a);
    add('sleeve', bar(ex, ey, 4.2, hx, hy, 3.6), Math.PI / 2 - b);
  };

  // scarf tail, streaming back and rippling
  const tail = [], back = [];
  for (let i = 0; i <= 6; i++) {
    const f = i / 6, w = Math.sin(time * 6.5 - f * 5) * f * 5 + Math.sin(time * 3.7 - f * 3) * f * 3;
    const x = -5 - f * (25 + 7 * stride), y = -72 + top + f * (9 - 7 * stride) + w;
    tail.push([x, y - 2.4 - f * 1.6]); back.unshift([x, y + 2.4 + f * 1.6]);
  }
  drawArm(1, phase + 0.2);
  drawLeg(far, -1.5);
  // pack and bedroll
  add('roll', bar(-19 + lean, -76 + top, 4.8, -9 + lean, -77 + top, 4.8), 0);
  add('pack', smooth([[-22 + lean, -75 + top], [-7 + lean, -76 + top], [-5 + lean, -44 + top], [-19, -42 + top], [-25, -56 + top]]), Math.PI / 2);
  add('scarf', smooth([...tail, ...back]), 0.15);
  drawLeg(near, 1.5);
  // coat, flaring a little with the step
  const flare = 2.5 * stride * Math.sin(phase);
  add('coat', smooth([[-9 + lean, -76 + top], [8 + lean, -76 + top], [11 + lean, -58 + top], [13 + flare, -30 + drop], [2, -27 + drop], [-12 + flare, -29 + drop], [-11, -52 + top]]), Math.PI / 2);
  add('strap', bar(-3 + lean, -72 + top, 1.4, -6, -50 + top, 1.4), 1.7);
  drawArm(0, phase + Math.PI + 0.2);
  // head
  const hx = 2.5 + lean, hy = -84 + top;
  // head and nose are one outline
  add('skin', smooth([[hx - 9, hy - 8], [hx + 2, hy - 11], [hx + 9, hy - 6], [hx + 8.5, hy - 0.5], [hx + 12.5, hy + 2], [hx + 8, hy + 3.4], [hx + 7, hy + 10], [hx - 3, hy + 11], [hx - 10, hy + 4]]), Math.PI / 2);
  shapes.push({ colour: 'boots', path: oval(hx + 4.6, hy - 0.4, 1.15, 1.7), angle: Math.PI / 2, small: true });
  add('scarf', bar(hx - 7, -74.5 + top, 3.9, hx + 6, -74 + top, 3.9), 0.05);
  add('hat', smooth([[hx - 10, hy - 4], [hx - 8, hy - 17], [hx + 1, hy - 14], [hx + 9, hy - 17], [hx + 10, hy - 4]]), 0.1);
  add('hat', oval(hx + 0.5, hy - 4.6, 16, 3.1, 0.05), 0.05);
  return shapes;
}

const rise = (x) => 1.6 * Math.sin(x * 0.021) + 0.9 * Math.sin(x * 0.053 + 2);   // the ledge's gentle ups and downs
export const groundAt = (x) => rise(x);

// a mossy rock ledge from x0 to x1, going down to y = deep
export function ledge(x0, x1, deep) {
  const shapes = [], face = new Path2D(), turf = new Path2D();
  face.moveTo(x0, deep);
  for (let x = x0; x <= x1 + 4; x += 4) face.lineTo(x, rise(x));
  face.lineTo(x1 + 4, deep); face.closePath();
  shapes.push({ colour: 'rock', path: face, angle: 0.1, ground: true });
  for (let i = Math.floor(x0 / 34); i <= x1 / 34; i++) {   // seams between stones
    const x = i * 34 + 9 * Math.sin(i * 5.1), y = rise(x) + 7;
    shapes.push({ colour: 'crack', path: bar(x, y, 0.9, x + 5 * Math.sin(i * 2.3), y + 9 + 4 * Math.sin(i * 3.7), 0.4), angle: 1.4, ground: true, small: true });
  }
  turf.moveTo(x0, rise(x0) - 1);
  for (let x = x0; x <= x1 + 4; x += 2) {   // short tufts along the lip
    const tuft = Math.sin(x * 1.7) * Math.sin(x * 0.61 + 1);
    turf.lineTo(x, rise(x) - 0.8 - 2.2 * Math.max(0, tuft));
  }
  for (let x = x1 + 4; x >= x0; x -= 4) turf.lineTo(x, rise(x) + 3.4 + 1.8 * Math.sin(x * 0.37) * Math.sin(x * 0.13));
  turf.closePath();
  shapes.push({ colour: 'turf', path: turf, angle: 1.2, ground: true });
  return shapes;
}
