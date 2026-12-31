// The scenes, listed in photos/scenes.json. Each has a photo (photos/<id>.jpg)
// and a material map (photos/<id>.map.png). Settings, all optional:
//   zoom        how far to zoom into the photo (1 = all of it)
//   focus       [across, down], which part to keep when it is cropped
//   exposure    brightness; below 1 keeps strokes visible in white water and sky
//   contrast, saturation   1 = as in the photo
//   first       true for the scene the page opens on
//   wind        where the wind blows to, in degrees (0 = right, 90 = up)
import { emptyMap, mapFromImage } from './map.js';
import { guessMap } from './guess.js';

export async function listScenes() {
  const r = await fetch('photos/scenes.json');
  if (!r.ok) throw new Error('Could not read photos/scenes.json.');
  return r.json();
}

export async function openImage(url, name) {
  const img = new Image();
  img.src = url;
  try { await img.decode(); } catch { throw new Error(`Could not open ${name}.`); }
  return img;
}

// Loads the photo and its map. A scene without a map gets a first guess.
export async function openScene(settings) {
  const img = await openImage(settings.url || `photos/${settings.file || settings.id + '.jpg'}`, settings.name);
  let map = null;
  if (!settings.url) {
    const r = await fetch(`photos/${settings.id}.map.png`);
    if (r.ok) {
      const url = URL.createObjectURL(await r.blob());
      map = mapFromImage(await openImage(url, `the map for ${settings.name}`));
      URL.revokeObjectURL(url);
    }
  }
  const guessed = !map;
  return { settings, img, map: map || guessMap(img) || emptyMap(img), guessed };
}
