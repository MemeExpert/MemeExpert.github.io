// Wraps H.264 frames, as the browser's encoder gives them, into an MP4 file.
const join = (parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const bytes = (size, set) => (...values) => { const b = new Uint8Array(values.length * size), v = new DataView(b.buffer); values.forEach((x, i) => v[set](i * size, x)); return b; };
const u8 = (...v) => Uint8Array.from(v), u16 = bytes(2, 'setUint16'), u32 = bytes(4, 'setUint32');
const text = (s) => new TextEncoder().encode(s), zero = (n) => new Uint8Array(n);
const box = (type, ...parts) => { const body = join(parts); return join([u32(body.length + 8), text(type), body]); };
const UPRIGHT = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
const COLOUR = { bt709: 1, bt470bg: 5, smpte170m: 6, 'iec61966-2-1': 13 };

// frames: [{ data, key }], in order. setup: the encoder's description of the
// stream. colour: how it stored colour. Returns a Blob.
export function mp4(frames, { width, height, fps, setup, colour = {} }) {
  const n = frames.length, clock = fps * 1000, length = n * 1000, keys = frames.flatMap((f, i) => (f.key ? [i + 1] : []));
  const head = box('ftyp', text('isom'), u32(512), text('isomiso2avc1mp41'));
  const tags = ['primaries', 'transfer', 'matrix'].map((k) => COLOUR[colour[k]] || 1);
  const picture = box('avc1', zero(6), u16(1), zero(16), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), zero(32), u16(24, 0xffff),
    box('avcC', setup), box('colr', text('nclx'), u16(...tags), u8(colour.fullRange ? 128 : 0)));
  const index = (start) => box('moov',
    box('mvhd', u32(0, 0, 0, clock, length, 0x10000), u16(0x100, 0), u32(0, 0), UPRIGHT, zero(24), u32(2)),
    box('trak',
      box('tkhd', u32(3, 0, 0, 1, 0, length, 0, 0), u16(0, 0, 0, 0), UPRIGHT, u32(width * 65536, height * 65536)),
      box('mdia',
        box('mdhd', u32(0, 0, 0, clock, length), u16(0x55c4, 0)),
        box('hdlr', u32(0, 0), text('vide'), u32(0, 0, 0), text('video\0')),
        box('minf',
          box('vmhd', u32(1), zero(8)),
          box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))),
          box('stbl',
            box('stsd', u32(0, 1), picture),
            box('stts', u32(0, 1, n, 1000)),
            box('stss', u32(0, keys.length, ...keys)),
            box('stsc', u32(0, 1, 1, n, 1)),
            box('stsz', u32(0, 0, n, ...frames.map((f) => f.data.length))),
            box('stco', u32(0, 1, start)))))));
  const size = frames.reduce((s, f) => s + f.data.length, 0);
  return new Blob([head, index(head.length + index(0).length + 8), u32(size + 8), text('mdat'), ...frames.map((f) => f.data)], { type: 'video/mp4' });
}
