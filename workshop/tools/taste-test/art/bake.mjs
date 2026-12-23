/**
 * Turns what render.cpp drew into the pictures the taste test shows, in ../web/art.
 *
 *   node bake.mjs <folder of .pfm files>
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const from = process.argv[2];
const to = fileURLToPath(new URL('../web/art/', import.meta.url));
fs.mkdirSync(to, { recursive: true });

const STILLS = { ridge: 1, still: 1.35, stair: 1.12, lamp: 1.5, dune: 1.05, sea: 0.95 };
/** Frames, brightness, and where the wet floor starts. Sheets are four across. */
const SHOTS = {
  road: [16, 1.25],
  sweep: [10, 1.7, 0.785],
  rear: [8, 1.6],
  front: [8, 1.6],
  wheel: [8, 1.7, 0.9],
  roll: [12, 1.3],
};
const ACROSS = 4;

function readPfm(file) {
  const raw = fs.readFileSync(file);
  let at = 0;
  const line = () => {
    const end = raw.indexOf(10, at);
    const text = raw.toString('latin1', at, end);
    at = end + 1;
    return text;
  };
  line();
  const [w, h] = line().split(' ').map(Number);
  line();
  const data = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let i = 0; i < w * 3; i++) data[(h - 1 - y) * w * 3 + i] = raw.readFloatLE(at + (y * w * 3 + i) * 4);
  return { w, h, data };
}

/** Blurs an image in place. */
function smear(src, w, h, radius) {
  const blur = (step, count, stride) => {
    const line = new Float32Array(count);
    const k = Math.exp(-1 / radius);
    for (let n = 0; n < src.length / 3 / count; n++) {
      const start = stride(n);
      for (let c = 0; c < 3; c++) {
        let v = 0;
        for (let i = 0; i < count; i++) line[i] = v = v * k + src[(start + i * step) * 3 + c] * (1 - k);
        v = 0;
        for (let i = count - 1; i >= 0; i--) src[(start + i * step) * 3 + c] = v = v * k + line[i] * (1 - k);
      }
    }
  };
  for (let pass = 0; pass < 2; pass++) {
    blur(1, w, (n) => n * w);
    blur(w, h, (n) => n);
  }
}

/** A soft glow round the lights, like a real lens. */
function bloom({ w, h, data }, amount, radius) {
  const src = new Float32Array(data.length);
  for (let i = 0; i < data.length; i += 3) {
    const top = Math.max(data[i], data[i + 1], data[i + 2]);
    const keep = Math.max(0, Math.min(1, (top - 0.9) / 1.2));
    for (let c = 0; c < 3; c++) src[i + c] = Math.min(data[i + c], 3) * keep;
  }
  smear(src, w, h, radius);
  for (let i = 0; i < data.length; i++) data[i] += src[i] * amount;
}

/** A lamp mirrored in rough, wet ground comes out as a patch of specks. This turns it into a sheen. */
function calmGround({ w, h, data }, from) {
  const soft = data.map((v) => Math.min(v, 0.1));
  smear(soft, w, h, 7);
  for (let y = Math.floor(from * h); y < h; y++) {
    const k = Math.min(1, (y / h - from) / 0.03);
    for (let i = y * w * 3; i < (y + 1) * w * 3; i++) data[i] += (soft[i] - data[i]) * k;
  }
}

const tone = (v) => {
  const x = Math.max(0, v);
  return Math.min(1, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)) ** (1 / 2.2);
};

async function develop(file, exposure, glow, ground) {
  const image = readPfm(file);
  if (ground) calmGround(image, ground);
  // A tight glow and a wide, faint one, sized to the picture.
  if (glow) {
    bloom(image, 0.3, image.w / 144);
    bloom(image, 0.16, image.w / 22);
  }
  const { w, h, data } = image;
  const out = Buffer.alloc(w * h * 3);
  for (let i = 0; i < data.length; i++) out[i] = Math.round(tone(data[i] * exposure) * 255);
  const raw = { raw: { width: w, height: h, channels: 3 } };
  // Half of a small median takes the sparkle out of the noise and leaves the edges.
  const calm = await sharp(out, raw).median(3).raw().toBuffer();
  for (let i = 0; i < out.length; i++) out[i] = Math.abs(out[i] - calm[i]) > 26 ? calm[i] : (out[i] + calm[i]) >> 1;
  return { out, raw, w, h };
}

for (const [name, exposure] of Object.entries(STILLS)) {
  const file = path.join(from, `${name}.pfm`);
  if (!fs.existsSync(file)) continue;
  const { out, raw } = await develop(file, exposure, name === 'lamp');
  const info = await sharp(out, raw)
    .webp({ quality: 80, effort: 6 })
    .toFile(path.join(to, `${name}.webp`));
  console.log(name, info.size);
}
for (const [name, [frames, exposure, ground]] of Object.entries(SHOTS)) {
  const files = Array.from({ length: frames }, (_, i) => path.join(from, `${name}-${String(i).padStart(2, '0')}.pfm`));
  if (!files.every((f) => fs.existsSync(f))) continue;
  const parts = [];
  let size;
  for (const [i, file] of files.entries()) {
    const { out, raw, w, h } = await develop(file, exposure, true, ground);
    size = { w, h };
    parts.push({ input: out, ...raw, left: (i % ACROSS) * w, top: Math.floor(i / ACROSS) * h });
  }
  const info = await sharp({
    create: { width: size.w * ACROSS, height: size.h * Math.ceil(frames / ACROSS), channels: 3, background: '#000' },
  })
    .composite(parts)
    .webp({ quality: 72, effort: 6 })
    .toFile(path.join(to, `shot-${name}.webp`));
  console.log(name, frames, info.size);
}
