// A scene (photo and material map) cropped to a size and ready to be drawn moving.
import { findDirection } from './direction.js';
import { findBlades } from './blades.js';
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
export function makeBackdrop(painter, { settings, img, map }, w, h) {
  // the largest piece of the photo with this shape
  const zoom = Math.min(img.width / w, img.height / h) / (settings.zoom ?? 1), [fx, fy] = settings.focus || [0.5, 0.5];
  const crop = { w: w * zoom, h: h * zoom };
  crop.x = (img.width - crop.w) * fx; crop.y = (img.height - crop.h) * fy;
  const picture = document.createElement('canvas');
  picture.width = w; picture.height = h;
  const g = picture.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.filter = `contrast(${settings.contrast ?? 1}) saturate(${settings.saturation ?? 1})`;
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
  const refreshMap = (now = map) => {
    if (!inputs.tPhoto || now.falls !== Boolean(falling)) setPhoto(now.falls);
    painter.free(inputs.tMap, inputs.tCurrent);
    Object.assign(inputs, mapTextures(painter, now));
    apartHere = MATERIALS.some((m) => m.apart && has(now, m.id));
    painter.free(body?.texture);
    body = hasPeople(now) ? bodyTexture(painter, now) : null;
    // Water that reaches the top of the photo is seen from above, with no far
    // and near to it, so set the horizon well out of sight.
    const horizon = horizonOf(now);
    inputs.uHorizon = horizon < 0.02 ? 1.7 : 1 - (horizon * img.height - crop.y) / crop.h;
    // blades take a moment to find, so only look when the map asks for them
    if (has(now, 'blades') && !blades) { painter.free(inputs.tBlades); blades = findBlades(painter, picture); inputs.tBlades = blades.texture; }
    inputs.tBlades ??= painter.fromBytes(1, 1, new Uint8Array(4));
  };
  refreshMap();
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
    free() { painter.free(scene, front, moved, peopleStep, body?.texture, program, apart, fallProgram, tFalling, inputs.tPhoto, inputs.tRuns, inputs.tBlades, inputs.tMap, inputs.tCurrent); },
  };
}
