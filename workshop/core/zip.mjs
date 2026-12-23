/** Makes a zip file: `makeZip([{ name: 'my-style/SKILL.md', data: Buffer }])`. */
import zlib from 'node:zlib';

export function makeZip(entries, when = new Date()) {
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const day = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const parts = [];
  const index = [];
  let at = 0;
  for (const { name, data } of entries) {
    if (/^\/|\\|(^|\/)\.\.(\/|$)|^[A-Za-z]:/.test(name)) throw new Error(`Bad name in zip: ${name}`);
    const file = Buffer.from(name, 'utf8');
    const raw = Buffer.from(data);
    const small = zlib.deflateRawSync(raw, { level: 9 });
    const packed = small.length < raw.length;
    const body = packed ? small : raw;
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0);
    head.writeUInt16LE(0x0800, 2); // Names are UTF-8.
    head.writeUInt16LE(packed ? 8 : 0, 4);
    head.writeUInt16LE(time, 6);
    head.writeUInt16LE(day, 8);
    head.writeUInt32LE(zlib.crc32(raw), 10);
    head.writeUInt32LE(body.length, 14);
    head.writeUInt32LE(raw.length, 18);
    head.writeUInt16LE(file.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), head, file, body]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    index.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), head, tail, file]));
    parts.push(local);
    at += local.length;
  }
  const list = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}
