// Prototype: a live scrolling scene drawn through the stroke layer as a game
// background, with pixel sprites in a different style on top. It exists to
// test three things: how the grid of strokes behaves when the camera
// scrolls, whole-number scaling, and whether the foreground reads against it.
//
// Keys:
//   WASD / arrows  walk (the walk is automatic until the first key press)
//   G              grid: fixed to world / fixed to screen / camera snapped to cells
//   B              background: strokes / the plain scene underneath
//   F              foreground sprites on / off
//   V              calm: full sway / half / still
//   X, shift+X     wider or narrower stroke cells (?cell=6x8 to start at a size)
//   C, shift+C     taller or shorter stroke cells
import { Painter } from './gl.js';
import { StrokeLayer, readCell, cellKey } from './strokes.js';
import { worldProgram, riverY } from './world.js';
import { makeSprites, drawSprite, hash } from './sprites.js';

const q = new URLSearchParams(location.search);
const bg = document.getElementById('bg'), fg = document.getElementById('fg'), info = document.getElementById('info');
let painter, world;
try { painter = new Painter(bg); world = worldProgram(painter); } catch (e) { info.textContent = e.message; throw e; }
const ctx = fg.getContext('2d');
const sprites = makeSprites();

const GRIDS = ['world', 'screen', 'snap'];
const GRID_TEXT = { world: 'fixed to the world', screen: 'fixed to the screen', snap: 'camera snapped to cells' };
const CALMS = [1, 0.5, 0];
const SPRITE_PX = 2;      // pixels per sprite pixel
const SPEED = 80;         // walking speed, pixels per second
const SPACING = 150;      // one tree, rock or crate at most per square this size

const state = {
  grid: GRIDS.includes(q.get('grid')) ? q.get('grid') : 'world',
  cell: readCell(q.get('cell')),
  strokes: q.get('bg') !== 'plain',
  sprites: q.get('fg') !== 'off',
  calm: 0,
  auto: true,
};

let W = 0, H = 0, scene = null, layer = null;
function build() {
  layer?.free(); painter.free(scene);
  W = Math.max(64, innerWidth);
  H = Math.max(64, innerHeight);
  painter.resize(W, H);
  fg.width = W; fg.height = H;
  scene = painter.sceneTarget(W, H);
  layer = new StrokeLayer(painter, W, H, { cell: state.cell });
}
build();
addEventListener('resize', build);

const player = { x: 0, y: riverY(0) + 170, face: 1, walk: 0, moving: false };
const cam = { x: player.x - W / 2, y: player.y - H / 2 };
const keys = new Set();
const MOVE = { ArrowLeft: [-1, 0], a: [-1, 0], ArrowRight: [1, 0], d: [1, 0], ArrowUp: [0, 1], w: [0, 1], ArrowDown: [0, -1], s: [0, -1] };

addEventListener('keydown', (e) => {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (MOVE[k]) { keys.add(k); state.auto = false; e.preventDefault(); return; }
  if (k === 'g') state.grid = GRIDS[(GRIDS.indexOf(state.grid) + 1) % GRIDS.length];
  if (k === 'b') state.strokes = !state.strokes;
  if (k === 'f') state.sprites = !state.sprites;
  const cell = cellKey(state.cell, e);
  if (cell) { state.cell = cell; layer.free(); layer = new StrokeLayer(painter, W, H, { cell: state.cell }); }
  if (k === 'v') state.calm = (state.calm + 1) % CALMS.length;
});
addEventListener('keyup', (e) => keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key));
addEventListener('blur', () => keys.clear());

function step(dt) {
  let dx = 0, dy = 0;
  if (state.auto) {
    // stroll downstream, keeping to the bank above the river
    dx = 1;
    dy = Math.max(-0.6, Math.min(0.6, (riverY(player.x) + 170 - player.y) * 0.03));
  } else {
    for (const k of keys) { dx += MOVE[k][0]; dy += MOVE[k][1]; }
  }
  const len = Math.hypot(dx, dy);
  player.moving = len > 0;
  if (player.moving) {
    player.x += (dx / len) * SPEED * dt;
    player.y += (dy / len) * SPEED * dt;
    if (dx) player.face = Math.sign(dx);
    player.walk += dt * 7;
  }
  const k = 1 - Math.exp(-dt * 6);
  cam.x += (player.x - W / 2 - cam.x) * k;
  cam.y += (player.y - H / 2 - cam.y) * k;
}

// Trees, rocks and crates are placed by a hash of their square, so the same
// things stand in the same places however the camera gets there.
function scenery(camX, camY) {
  const out = [];
  const x0 = Math.floor((camX - 80) / SPACING), x1 = Math.floor((camX + W + 80) / SPACING);
  const y0 = Math.floor((camY - 120) / SPACING), y1 = Math.floor((camY + H + 40) / SPACING);
  for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) {
    const h = hash(ix, iy);
    if (h > 0.5) continue;
    const x = (ix + 0.15 + 0.7 * hash(ix + 91, iy)) * SPACING, y = (iy + 0.15 + 0.7 * hash(ix, iy + 57)) * SPACING;
    if (Math.abs(y - riverY(x)) < 125) continue;
    out.push({ x, y, kind: h < 0.3 ? 'tree' : h < 0.42 ? 'rock' : 'crate' });
  }
  return out;
}

function drawForeground(camX, camY) {
  ctx.clearRect(0, 0, W, H);
  if (!state.sprites) return;
  ctx.imageSmoothingEnabled = false;
  const frame = player.moving ? Math.floor(player.walk) % 4 : 0;
  const things = scenery(camX, camY);
  things.push({ x: player.x, y: player.y, kind: 'person' });
  things.sort((a, b) => b.y - a.y);   // further up the screen is drawn first
  for (const t of things) {
    const sx = Math.round(t.x - camX), sy = H - Math.round(t.y - camY);
    const sh = sprites.shadows[t.kind];
    ctx.drawImage(sh, Math.round(sx - (sh.width * SPRITE_PX) / 2), sy - Math.round((sh.height * SPRITE_PX) / 2), sh.width * SPRITE_PX, sh.height * SPRITE_PX);
    const cv = t.kind === 'person' ? sprites.person[frame] : sprites[t.kind];
    const bob = t.kind === 'person' && frame % 2 ? SPRITE_PX : 0;
    drawSprite(ctx, cv, sx, sy - bob, SPRITE_PX, t.kind === 'person' && player.face < 0);
  }
}

let last = performance.now(), fps = 60;
const posMod = (v, m) => ((v % m) + m) % m;
function tick(now) {
  // the first frame's timestamp can be earlier than `last`, so never go below 0
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
  step(dt);

  // the camera always sits on a whole pixel; 'snap' also holds it
  // to a whole cell, so the scene only ever moves by one stroke at a time
  let camX = Math.floor(cam.x), camY = Math.floor(cam.y);
  const [cw, ch] = state.cell;
  if (state.grid === 'snap') { camX = Math.round(cam.x / cw) * cw; camY = Math.round(cam.y / ch) * ch; }

  painter.draw(world, scene, { uCam: [camX, camY], uTime: now / 1000, uCalm: CALMS[state.calm] });
  if (state.strokes) {
    layer.offset = state.grid === 'world' ? [posMod(camX, cw), posMod(camY, ch)] : [0, 0];
    layer.render(scene);
  } else {
    painter.show(scene.textures[0]);
  }
  drawForeground(camX, camY);

  info.textContent =
    `${W}x${H}, ${Math.round(fps)} fps\n` +
    `[G] grid ${GRID_TEXT[state.grid]}   [B] background ${state.strokes ? 'strokes' : 'plain scene'}\n` +
    `[F] sprites ${state.sprites ? 'on' : 'off'}   [V] sway ${['full', 'half', 'still'][state.calm]}   [X] [C] cell ${state.cell.join('x')} (shift: smaller)\n` +
    (state.auto ? 'walking by itself: press WASD or arrows to take over' : 'WASD or arrows to walk');
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

window.proto = { state, player, cam, painter, world, get scene() { return scene; }, get layer() { return layer; } };   // handle for the console
