/** The pictures Claude gets: the first screens as they are, then every screen with number tags on it. */
import sharp from 'sharp';
import { shrink } from '../../core/images.mjs';

// Digits as lines on a 2 by 4 grid, so no font is needed and it looks the same on every PC.
const DIGITS = [
  'M0 0H2V4H0Z',
  'M.3 .8L1.2 0V4',
  'M0 0H2V2H0V4H2',
  'M0 0H2V4H0M.5 2H2',
  'M0 0V2H2M2 0V4',
  'M2 0H0V2H2V4H0',
  'M2 0H0V4H2V2H0',
  'M0 0H2L.8 4',
  'M0 0H2V4H0ZM0 2H2',
  'M2 2H0V0H2V4H0',
];
const TAG = { digit: 5, gap: 4, h: 18, pad: 5 };

function tag(n, x, y) {
  const digits = String(n)
    .split('')
    .map((d, i) => {
      const at = x + TAG.pad + i * (TAG.digit + TAG.gap);
      return `<path d="${DIGITS[d]}" transform="translate(${at} ${y + 4}) scale(2.5)"/>`;
    });
  const w = tagWidth(n);
  return `<rect x="${x}" y="${y}" width="${w}" height="${TAG.h}" fill="#ffe600" stroke="#000" stroke-width="1"/><g fill="none" stroke="#000" stroke-width=".8">${digits.join('')}</g>`;
}
const tagWidth = (n) => TAG.pad * 2 + String(n).length * (TAG.digit + TAG.gap) - TAG.gap;

/** Puts each number at the corner of its thing, moved along when two would sit on top of each other. */
export function tags(things, { width, height }) {
  const placed = [];
  const parts = things.map((t) => {
    const w = tagWidth(t.n);
    let x = Math.max(0, Math.min(width - w, t.box.x - (t.kind === 'section' ? 0 : 6)));
    const y = Math.max(0, Math.min(height - TAG.h, t.box.y - (t.kind === 'section' ? 0 : TAG.h - 2)));
    for (let tries = 0; tries < 12; tries++) {
      const clash = placed.find((p) => x < p.x + p.w + 1 && p.x < x + w + 1 && Math.abs(p.y - y) < TAG.h);
      if (!clash) break;
      x = Math.min(width - w, clash.x + clash.w + 2);
    }
    placed.push({ x, y, w });
    return tag(t.n, x, y);
  });
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${parts.join('')}</svg>`,
  );
}

const row = (images, width, height) =>
  sharp({ create: { width, height, channels: 3, background: '#777777' } })
    .composite(images.map(({ data, left }) => ({ input: data, left, top: 0 })))
    .png()
    .toBuffer();

/**
 * @param {Record<string, { width: number, height: number, screens: { picture: Buffer }[] }>} views
 * @param {object[]} things  only the ones Claude is told about
 * @returns {Promise<{ about: string, data: Buffer, type: string }[]>}
 */
export async function forClaude(views, things) {
  const { desktop, phone } = views;
  const out = [];
  const add = async (about, buffer) => {
    const small = await shrink(buffer);
    out.push({ about, data: small.data, type: small.type });
  };
  const marked = async (view, i) => {
    const { width, height } = view;
    const mine = things.filter((t) => t.view === view.name && t.screen === i);
    const base = await sharp(view.screens[i].picture).resize(width, height, { fit: 'fill' }).toBuffer();
    return sharp(base)
      .composite([{ input: tags(mine, view) }])
      .png()
      .toBuffer();
  };

  const tall = 700;
  const first = [];
  let left = 0;
  for (const view of [desktop, phone]) {
    const w = Math.round((view.width / view.height) * tall);
    first.push({ data: await sharp(view.screens[0].picture).resize(w, tall, { fit: 'fill' }).toBuffer(), left });
    left += w + 12;
  }
  await add(
    'the first screen on desktop and on a phone, side by side, exactly as a visitor sees it',
    await row(first, left - 12, tall),
  );

  for (let i = 0; i < desktop.screens.length; i++) await add(`desktop, screen ${i + 1}`, await marked(desktop, i));
  const w = 380;
  const h = Math.round((phone.height / phone.width) * w);
  for (let i = 0; i < phone.screens.length; i += 4) {
    const group = [];
    for (let j = i; j < Math.min(i + 4, phone.screens.length); j++)
      group.push({
        data: await sharp(await marked(phone, j))
          .resize(w, h, { fit: 'fill' })
          .toBuffer(),
        left: (j - i) * (w + 12),
      });
    const to = i + group.length;
    await add(
      `phone, ${group.length > 1 ? `screens ${i + 1} to ${to}, left to right` : `screen ${to}`}`,
      await row(group, group.length * (w + 12) - 12, h),
    );
  }
  return out;
}
