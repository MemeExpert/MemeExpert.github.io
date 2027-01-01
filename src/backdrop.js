// A scene (photo and material map) cropped to a size and ready to be drawn moving.
import { findDirection } from './direction.js';
import { findBlades, bladesIn } from './blades.js';
import { motionProgram } from './motion.js';
import { MATERIALS } from './materials.js';
import { liftFalling, fallingProgram, fallingInputs } from './falling.js';
import { hasPeople, bodyTexture, peopleProgram } from './people.js';
import { mapTextures, horizonOf, has } from './map.js';

// Returns { w, h, scene, crop, draw(t, air), refreshMap(), free() }. After draw,
// `scene` holds the photo as it looks at point t of its loop (0 to 1), for the
// stroke layer to read. In `air`: gust is the wind's strength (1 = a fresh breeze),
// exposure is brightness (below 1 keeps strokes visible in white water and sky),
// and grain is the width of a stroke's cell.
// What is worked out from the map alone is kept for the next time it is drawn,
// at another size or place. Only refreshMap() works it out again.
let kept = null;
function fromMap(painter, map, anew) {
  if (kept && (anew || kept.map !== map)) { painter.free(kept.textures.tMap, kept.textures.tCurrent, kept.body?.texture); kept = null; }
  return kept ??= {
    map, textures: mapTextures(painter, map), horizon: horizonOf(map), blades: has(map, 'blades'),
    apart: MATERIALS.some((m) => m.apart && has(map, m.id)), body: hasPeople(map) ? bodyTexture(painter, map) : null,
  };
}

// Blades of grass take over a second to find, so those found are used again for
// any part of where they were looked for. The first time it is only the piece
// shown; should that not do, the whole photo.
let looked = { img: null, places: [] };
function bladesFor({ img, settings }, picture, crop) {
  if (looked.img !== img) looked = { img, places: [] };
  const holds = (p) => crop.x >= p.x - 2 && crop.y >= p.y - 2 && crop.x + crop.w <= p.x + p.w + 2 && crop.y + crop.h <= p.y + p.h + 2;
  let place = looked.places.find(holds);
  if (!place) {
    place = { ...crop };
    if (looked.places.length) {
      place = { x: 0, y: 0, w: img.width, h: img.height };
      picture = document.createElement('canvas');
      picture.width = 1440; picture.height = Math.round((1440 * img.height) / img.width);
      const g = picture.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingQuality = 'high'; g.filter = filterOf(settings);
      g.drawImage(img, 0, 0, picture.width, picture.height);
    }
    place.found = findBlades(picture);
    looked.places.push(place);
  }
  if (Math.abs(place.w - crop.w) < 2 && Math.abs(place.h - crop.h) < 2) return place.found;
  return bladesIn(place.found, { x: (crop.x - place.x) / place.w, y: (crop.y - place.y) / place.h, w: crop.w / place.w, h: crop.h / place.h });
}
const filterOf = (settings) => `contrast(${settings.contrast ?? 1}) saturate(${settings.saturation ?? 1})`;

// `crop` is the piece of the photo to show, { x, y, w, h } in its own pixels.
export function makeBackdrop(painter, { settings, img, map }, w, h, crop) {
  const picture = document.createElement('canvas');
  picture.width = w; picture.height = h;
  const g = picture.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.filter = filterOf(settings);
  g.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, w, h);

  const scene = painter.sceneTarget(w, h), program = motionProgram(painter), wind = ((settings.wind ?? 20) * Math.PI) / 180;
  const inputs = {
    tPhoto: null, tRuns: null,
    tBlades: null, tMap: null, tCurrent: null,
    uRes: [w, h], uWind: [Math.cos(wind), Math.sin(wind)], 
    // where this crop lies in the whole photo, with y up
    uMapAt: [crop.x / img.width, 1 - (crop.y + crop.h) / img.height], uMapSize: [crop.w / img.width, crop.h / img.height],
  };
  let apart = null, blades = null, falling = null, tFalling = null, front = null, fallProgram = null, body = null, moved = null, peopleStep = null, shown = scene;   // front: the scene with rain or snow before it
  let apartHere = false;   // is there any material that is drawn apart?
  // the photo, without its rain or snow if that is to fall
  const setPhoto = (falls) => {
    painter.free(inputs.tPhoto, inputs.tRuns);
    falling = falls ? liftFalling(picture, (w * img.width) / (crop.w * map.w)) : null;
    painter.free(tFalling);
    tFalling = falling && painter.fromBytes(falling.w, falling.h, falling.specks, { smooth: true });
    const photo = falling ? falling.clean : picture;
    inputs.tPhoto = painter.fromImage(photo, { photo: true });
    inputs.tRuns = findDirection(painter, photo).texture;
  };
  const refreshMap = (anew = true) => {
    if (!inputs.tPhoto || map.falls !== Boolean(falling)) setPhoto(map.falls);
    const known = fromMap(painter, map, anew), { horizon } = known;
    Object.assign(inputs, known.textures);
    apartHere = known.apart; body = known.body;
    // Water that reaches the top of the photo is seen from above, with no far
    // and near to it, so set the horizon well out of sight.
    inputs.uHorizon = horizon < 0.02 ? 1.7 : 1 - (horizon * img.height - crop.y) / crop.h;
    // blades take a moment to find, so only look when the map asks for them
    if (known.blades && !blades) { painter.free(inputs.tBlades); blades = bladesFor({ img, settings }, picture, crop); inputs.tBlades = painter.fromBytes(blades.w, blades.h, blades.bytes); }
    inputs.tBlades ??= painter.fromBytes(1, 1, new Uint8Array(4));
  };
  refreshMap(false);
  return {
    w, h, crop, refreshMap,
    get scene() { return shown; },
    draw(t, { gust = 1, exposure = 1, grain = 6 } = {}) {
      const now = { ...inputs, uT: t, uGust: gust, uExposure: exposure };
      painter.draw(program, shown = scene, now);
      if (apartHere) painter.draw(apart ??= motionProgram(painter, true), scene, now);
      if (body) {
        moved ??= painter.sceneTarget(w, h);
        painter.draw(peopleStep ??= peopleProgram(painter), moved, { ...now, tBody: body.texture, uHead: (body.head * img.height * h) / crop.h, tColor: scene.textures[0], tDirection: scene.textures[1] });
        shown = moved;
      }
      if (!falling) return;
      front ??= painter.sceneTarget(w, h);
      fallProgram ??= fallingProgram(painter);
      painter.draw(fallProgram, front, { ...now, ...fallingInputs(falling), tFalling, uGrain: grain, tColor: shown.textures[0], tDirection: shown.textures[1] });
      shown = front;
    },
    free() { painter.free(scene, front, moved, peopleStep, program, apart, fallProgram, tFalling, inputs.tPhoto, inputs.tRuns, inputs.tBlades); },
  };
}
