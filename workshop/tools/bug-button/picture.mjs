/** Paints over private parts, draws the circles, and cuts out close-ups. */
import sharp from 'sharp';

const COVER = '#111111';
const RED = '#ff2d20';

const number = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null);
/** Boxes as parts of the picture, from 0 to 1. Anything odd is left out. */
export function cleanBoxes(list, most = 40) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, most).flatMap((b) => {
    const [x, y] = [number(b?.x), number(b?.y)];
    const [w, h] = [number(b?.w), number(b?.h)];
    if (x === null || y === null || !w || !h) return [];
    return [{ x, y, w: Math.min(w, 1 - x), h: Math.min(h, 1 - y) }];
  });
}

/** Whole pixels, rounded outwards so no edge of what is covered peeks out. */
function pixels(box, { width, height }) {
  const left = Math.max(0, Math.floor(box.x * width));
  const top = Math.max(0, Math.floor(box.y * height));
  return {
    left,
    top,
    width: Math.max(1, Math.min(width, Math.ceil((box.x + box.w) * width)) - left),
    height: Math.max(1, Math.min(height, Math.ceil((box.y + box.h) * height)) - top),
  };
}

const save = (image) => image.webp({ quality: 94, smartSubsample: true }).toBuffer();

/** Replaces the pixels under each block. What was there is gone from the picture that comes back. */
export async function paintOver(data, covers) {
  const image = sharp(data);
  const size = await image.metadata();
  const blocks = covers.map((c) => {
    const { left, top, width, height } = pixels(c, size);
    return { input: { create: { width, height, channels: 3, background: COVER } }, left, top };
  });
  return save(image.composite(blocks));
}

/** The picture with a red loop round each marked place. */
export async function drawCircles(data, marks) {
  const image = sharp(data);
  const { width, height } = await image.metadata();
  const pen = Math.max(3, Math.round(Math.max(width, height) / 300));
  const loops = marks.map((m) => {
    const p = pixels(m, { width, height });
    const at = `cx="${p.left + p.width / 2}" cy="${p.top + p.height / 2}" rx="${p.width / 2}" ry="${p.height / 2}"`;
    return `<ellipse ${at} stroke="#fff" stroke-width="${pen * 2}"/><ellipse ${at} stroke="${RED}" stroke-width="${pen}"/>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><g fill="none">${loops.join('')}</g></svg>`;
  return save(image.composite([{ input: Buffer.from(svg) }]));
}

/** One marked place with some of what is around it, so small text can be read. */
export async function closeUp(data, mark) {
  const image = sharp(data);
  const size = await image.metadata();
  const least = { w: Math.min(1, 700 / size.width), h: Math.min(1, 450 / size.height) };
  const w = Math.min(1, Math.max(least.w, mark.w * 1.6));
  const h = Math.min(1, Math.max(least.h, mark.h * 1.6));
  const x = Math.min(1 - w, Math.max(0, mark.x + mark.w / 2 - w / 2));
  const y = Math.min(1 - h, Math.max(0, mark.y + mark.h / 2 - h / 2));
  return save(image.extract(pixels({ x, y, w, h }, size)));
}
