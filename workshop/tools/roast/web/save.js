/** Makes one picture to keep or share: the verdict, the screens with their circles, and what each number means. */
import { markPlaces, PEN, ringBox, ringPath } from './ring.js';

const load = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('A picture couldn’t be opened. Try again.'));
    img.src = src;
  });

function wrap(c, text, width, most = 9) {
  const lines = [''];
  for (const word of text.split(' ')) {
    const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (c.measureText(next).width <= width) lines[lines.length - 1] = next;
    else lines.push(word);
  }
  return lines.length > most ? [...lines.slice(0, most - 1), `${lines[most - 1]}…`] : lines;
}

/**
 * @param {{ view: object, title: string, address: string, date: string, rings: { screen: number, box: object, mark: string, tone: string }[],
 *   notes: { mark: string, tone: string, title: string, text: string }[], file: (name: string) => string }} what
 */
export async function drawPicture({ view, title, address, date, rings, notes, file }) {
  const css = getComputedStyle(document.documentElement);
  const token = (name) => css.getPropertyValue(`--${name}`).trim();
  // Colours made by mixing others have to be worked out by the browser first.
  const probe = document.createElement('i');
  document.body.append(probe);
  const colour = (name) => ((probe.style.color = `var(--${name})`), getComputedStyle(probe).color);
  const C = Object.fromEntries(
    ['bg', 'raised', 'fg', 'muted', 'line', 'accent', 'on-accent', 'good'].map((n) => [n, colour(n)]),
  );
  probe.remove();
  const body = token('font-body');
  const display = token('font-display');
  await Promise.all([
    document.fonts.load(`32px ${body}`),
    document.fonts.load(`600 32px ${body}`),
    document.fonts.load(`72px ${display}`),
  ]);

  const used = [...new Set(rings.map((r) => r.screen))].sort((a, b) => a - b);
  const screens = await Promise.all(
    (used.length ? used : [0]).map(async (i) => ({ i, img: await load(file(view.screens[i].file)) })),
  );

  const pad = 80;
  const gap = 32;
  const columns = Math.min(screens.length, view.name === 'phone' ? 4 : 2);
  const sw = view.name === 'phone' ? 420 : columns > 1 ? 904 : 1200;
  // As wide as the screens need, with room for the words.
  const W = Math.max(1360, columns * (sw + gap) - gap + pad * 2);
  const inner = W - pad * 2;
  const k = sw / view.width;
  const sh = view.height * k;

  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d');
  c.font = `76px ${display}`;
  let heading = wrap(c, title, inner, 4);
  // Even lines read better than one long line and a leftover word.
  for (let w = inner; w > inner / 2; w -= 40) {
    const next = wrap(c, title, w, 4);
    if (next.length > heading.length) break;
    heading = next;
  }
  const noteWidth = (inner - gap * 2) / 2;
  const laid = notes.map((n) => {
    c.font = `600 28px ${body}`;
    const head = wrap(c, n.title, noteWidth - 70);
    c.font = `26px ${body}`;
    return { ...n, head, lines: wrap(c, n.text, noteWidth - 70), h: 0 };
  });
  for (const n of laid) n.h = n.head.length * 36 + n.lines.length * 36 + 40;
  const rows = [];
  for (let i = 0; i < laid.length; i += 2)
    rows.push({ pair: laid.slice(i, i + 2), h: Math.max(...laid.slice(i, i + 2).map((n) => n.h)) });

  const top = pad + heading.length * 82 + 70;
  const pictures = Math.ceil(screens.length / columns) * (sh + gap);
  canvas.width = W;
  canvas.height = Math.min(16_000, Math.round(top + pictures + 40 + rows.reduce((s, r) => s + r.h, 0) + pad));

  c.fillStyle = C.bg;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.textBaseline = 'top';
  c.fillStyle = C.fg;
  c.font = `76px ${display}`;
  heading.forEach((l, i) => c.fillText(l, pad, pad + i * 82));
  c.fillStyle = C.muted;
  c.font = `28px ${body}`;
  c.fillText(`${address}   ${date}`, pad, pad + heading.length * 82 + 14);

  const badge = (mark, tone, x, y, r) => {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = tone === 'fg' ? C.fg : C[tone];
    c.fill();
    c.fillStyle = tone === 'accent' ? C['on-accent'] : C.bg;
    c.font = `600 ${Math.round(r * 1.15)}px ${body}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(mark, x, y + r * 0.06);
    c.textAlign = 'left';
    c.textBaseline = 'top';
  };
  const placed = markPlaces(rings, view);
  screens.forEach(({ i, img }, at) => {
    const x = pad + (at % columns) * (sw + gap);
    const y = top + Math.floor(at / columns) * (sh + gap);
    c.save();
    c.beginPath();
    c.roundRect(x, y, sw, sh, 14);
    c.clip();
    c.drawImage(img, x, y, sw, sh);
    c.restore();
    c.strokeStyle = C.line;
    c.lineWidth = 2;
    c.stroke();
    for (const ring of placed.filter((r) => r.screen === i)) {
      const b = ringBox(ring.box, view);
      c.save();
      c.translate(x + b.x * k, y + b.y * k);
      c.scale(k, k);
      const path = new Path2D(ringPath(b.w, b.h, ring.seed));
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.strokeStyle = C.bg;
      c.lineWidth = PEN[view.name] * 1.9;
      c.stroke(path);
      c.strokeStyle = C[ring.tone];
      c.lineWidth = PEN[view.name];
      c.stroke(path);
      c.restore();
      badge(ring.mark, ring.tone, x + b.x * k + ring.along * 42, y + b.y * k, 19);
    }
  });

  let y = top + pictures + 20;
  for (const row of rows) {
    row.pair.forEach((n, i) => {
      const x = pad + i * (noteWidth + gap * 2);
      badge(n.mark, n.tone, x + 22, y + 18, 22);
      c.fillStyle = C.fg;
      c.font = `600 28px ${body}`;
      n.head.forEach((l, j) => c.fillText(l, x + 66, y + j * 36));
      c.fillStyle = C.muted;
      c.font = `26px ${body}`;
      n.lines.forEach((l, j) => c.fillText(l, x + 66, y + (n.head.length + j) * 36 + 4));
    });
    y += row.h;
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture couldn’t be made. Try again.'))), 'image/png'),
  );
}
