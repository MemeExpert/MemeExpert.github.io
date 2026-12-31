// The scenes, listed in photos/scenes.json. Each has a photo (photos/<id>.jpg)
// and a material map (photos/<id>.map.png). Settings, all optional:
//   zoom        how far to zoom into the photo (1 = all of it)
//   focus       [across, down], which part to keep when it is cropped
//   exposure    brightness; below 1 keeps strokes visible in white water and sky
//   contrast, saturation   1 = as in the photo
//   short       a shorter name for its button
//   wind        where the wind blows to, in degrees (0 = right, 90 = up)
import { mapFromImage } from './map.js';
import { detectMap } from './recognise.js';
import { refine } from './refine.js';

export async function listScenes() {
  const r = await fetch('photos/scenes.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('Could not read photos/scenes.json.');
  return r.json();
}

export async function openImage(url, name) {
  const img = new Image();
  img.src = url;
  try { await img.decode(); } catch { throw new Error(`${name} could not be opened. Try a JPEG, PNG or WebP file.`); }
  return img;
}

// A brightness that leaves the strokes room to stand out from the brightest
// parts of a photo, and lifts dark photos a little.
export function bestExposure(img) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, 64, 64);
  const d = g.getImageData(0, 0, 64, 64).data, light = [];
  for (let i = 0; i < d.length; i += 4) light.push(((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255) ** 2.2);
  light.sort((a, b) => a - b);
  return Math.min(1.3, Math.max(0.55, 0.45 / Math.max(0.05, light[Math.floor(light.length * 0.92)])));
}

// Loads the photo and its map. A scene without a map has its materials recognised.
export async function openScene(settings) {
  const img = await openImage(settings.url || `photos/${settings.file || settings.id + '.jpg'}`, settings.name);
  let map = null;
  if (!settings.url) {
    const r = await fetch(`photos/${settings.id}.map.png`, { cache: 'no-cache' });
    if (r.ok) {
      const url = URL.createObjectURL(await r.blob());
      map = mapFromImage(await openImage(url, `the map for ${settings.name}`));
      URL.revokeObjectURL(url);
    }
  }
  if (map) return { settings, img, map: refine(map, img), by: 'hand' };
  return { settings, img, ...await detectMap(img) };
}
