"use strict";

// A TrueType font of the tests' own, as no font file is in the repository: one
// glyph, a solid block, for each character given, and none for any other, so a
// picture shows at once what was drawn with it. pad: bytes put behind it in a
// table of its own, for one of a size.

const u16 = (...list) => {
  const out = Buffer.alloc(list.length * 2);
  list.forEach((value, k) => out.writeUInt16BE(value & 0xffff, k * 2));
  return out;
};
const u32 = (...list) => {
  const out = Buffer.alloc(list.length * 4);
  list.forEach((value, k) => out.writeUInt32BE(value >>> 0, k * 4));
  return out;
};
const sumOf = (buf) => {
  let sum = 0;
  for (let at = 0; at < buf.length; at += 4) sum = (sum + ((buf[at] << 24) | ((buf[at + 1] || 0) << 16) | ((buf[at + 2] || 0) << 8) | (buf[at + 3] || 0))) >>> 0;
  return sum;
};

function blockFont(characters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz ", { pad = 0 } = {}) {
  const codes = [...new Set([...characters].map((c) => c.codePointAt(0)))].sort((a, b) => a - b);
  const count = codes.length + 1;
  // A block from 50 to 550 across and 0 to 700 up, 1000 to the em.
  const block = Buffer.concat([u16(1, 50, 0, 550, 700, 3, 0), Buffer.from([1, 1, 1, 1]), u16(50, 0, 500, 0, 0, 700, 0, -700)]);
  const glyph = Buffer.concat([block, Buffer.alloc((4 - (block.length % 4)) % 4)]);
  const glyf = Buffer.concat(Array(count).fill(glyph));
  const loca = u32(...Array.from({ length: count + 1 }, (_, k) => k * glyph.length));
  // One segment for each character, and the last one the format asks for.
  const segments = codes.length + 1;
  const steps = Math.floor(Math.log2(segments));
  const table = Buffer.concat([u16(4, 16 + 8 * segments, 0, 2 * segments, 2 ** (steps + 1), steps, 2 * segments - 2 ** (steps + 1)), u16(...codes, 0xffff), u16(0), u16(...codes, 0xffff), u16(...codes.map((code, k) => k + 1 - code), 1), u16(...Array(segments).fill(0))]);
  const words = Buffer.from("Block", "latin1");
  const tables = {
    "OS/2": Buffer.concat([u16(3, 600, 400, 5, 0, 650, 700, 0, 140, 650, 700, 0, 480, 50, 260, 0), Buffer.alloc(10), u32(1, 0, 0, 0), Buffer.from("TEST"), u16(0x40, codes[0], codes[codes.length - 1], 800, -200, 0, 800, 200), u32(1, 0), u16(500, 700, 0, 32, 1)]),
    cmap: Buffer.concat([u16(0, 1, 3, 1), u32(12), table]),
    glyf,
    head: Buffer.concat([u32(0x10000, 0x10000, 0, 0x5f0f3cf5), u16(3, 1000), Buffer.alloc(16), u16(50, 0, 550, 700, 0, 8, 2, 1, 0)]),
    hhea: Buffer.concat([u32(0x10000), u16(800, -200, 0, 600, 50, 50, 550, 1, 0, 0, 0, 0, 0, 0, 0, count)]),
    hmtx: u16(...Array.from({ length: count }, () => [600, 50]).flat()),
    loca,
    maxp: Buffer.concat([u32(0x10000), u16(count, 4, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0)]),
    name: Buffer.concat([u16(0, 2, 30, 1, 0, 0, 1, words.length, 0, 1, 0, 0, 4, words.length, 0), words]),
    ...(pad ? { padd: Buffer.alloc(pad, 1) } : {}),
    post: Buffer.concat([u32(0x30000, 0), u16(0, 0), u32(0, 0, 0, 0, 0)]),
  };
  const names = Object.keys(tables);
  const power = 2 ** Math.floor(Math.log2(names.length));
  const head = Buffer.concat([u32(0x10000), u16(names.length, power * 16, Math.log2(power), names.length * 16 - power * 16)]);
  let at = head.length + names.length * 16;
  const [list, bodies] = [[], []];
  for (const name of names) {
    const body = tables[name];
    list.push(Buffer.from(name.padEnd(4), "latin1"), u32(sumOf(body), at, body.length));
    const whole = Buffer.concat([body, Buffer.alloc((4 - (body.length % 4)) % 4)]);
    bodies.push(whole);
    at += whole.length;
  }
  return Buffer.concat([head, ...list, ...bodies]);
}

module.exports = { blockFont };
