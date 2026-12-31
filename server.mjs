// Serves this folder to this computer only, so the pages can load their files,
// and saves material maps drawn on the photo page.
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const root = import.meta.dirname, port = Number(process.env.PORT) || 5188;
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.wasm': 'application/wasm', '.tflite': 'application/octet-stream',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
};

// { id, map, image?, name? }, pictures as data URLs. With an image it is a new scene.
async function saveScene(req) {
  // only our own page may write, not some other site open in the browser
  if (![`http://localhost:${port}`, `http://127.0.0.1:${port}`].includes(req.headers.origin)) throw new Error('Not allowed.');
  const parts = [];
  let size = 0;
  for await (const p of req) { size += p.length; if (size > 60e6) throw new Error('That photo is too large to save (over about 40 MB).'); parts.push(p); }
  const { id, map, image, name } = JSON.parse(Buffer.concat(parts));
  if (!/^[a-z0-9-]{1,40}$/.test(id)) throw new Error('Bad scene name.');
  const picture = (url, kinds) => {
    const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(url || '');
    if (!m || !kinds.includes(m[1])) throw new Error(`Only ${kinds.join(', ')} pictures can be saved.`);
    return [m[1] === 'jpeg' ? 'jpg' : m[1], Buffer.from(m[2], 'base64')];
  };
  const [, mapBytes] = picture(map, ['png']), list = resolve(root, 'photos/scenes.json'), scenes = JSON.parse(await readFile(list, 'utf8'));
  const known = scenes.some((s) => s.id === id);
  if (image) {
    if (known) throw new Error('There is already a scene with that name.');
    const [ext, bytes] = picture(image, ['jpeg', 'png', 'webp']);
    await writeFile(resolve(root, `photos/${id}.${ext}`), bytes);
    scenes.push({ id, name: String(name || id).slice(0, 60), ...(ext === 'jpg' ? {} : { file: `${id}.${ext}` }) });
  } else if (!known) throw new Error('There is no such scene.');
  await writeFile(resolve(root, `photos/${id}.map.png`), mapBytes);
  if (image) await writeFile(list, JSON.stringify(scenes, null, 2) + '\n');
}

createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/save-scene') {
    try { await saveScene(req); res.writeHead(200).end('Saved.'); } catch (e) { res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end(e.message); }
    return;
  }
  try {
    const asked = decodeURIComponent(req.url.split('?')[0]);
    const file = resolve(root, '.' + (asked === '/' ? '/index.html' : asked));
    // only this folder, and only the kinds of file a page needs
    if (!file.startsWith(root + sep) || !types[extname(file)]) throw new Error('not served');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)], 'cache-control': 'no-store' }).end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`Open http://localhost:${port}`));
