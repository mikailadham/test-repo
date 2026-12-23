/** Short car edits, cut together live. The shots are our own drawings (see ../art), so there is no
 *  real car, footage or music in them. Nothing ever plays in slow motion: only the cuts change. */
import { art } from './scenes.js';
import { level, LOOP } from './sound.js';

const W = 576;
const H = 324;
const ACROSS = 4;
/** `over` is how long a shot takes to play once. Ones that repeat give their frames a second. */
const SHOTS = {
  road: { frames: 16, rate: 44 },
  roll: { frames: 12, rate: 22 },
  wheel: { frames: 8, rate: 34 },
  sweep: { frames: 10, over: 1.9 },
  rear: { frames: 8, over: 1.7 },
  front: { frames: 8, over: 1.7 },
};

/** Each cut: shot, how far to zoom, where to look (0 to 1), and whether to mirror it. */
const EDITS = {
  studio: {
    cuts: [
      ['sweep', 1.02, 0.5, 0.5],
      ['wheel', 1.05, 0.45, 0.5],
      ['rear', 1.05, 0.5, 0.5],
      ['front', 1.05, 0.5, 0.5],
      ['rear', 1.9, 0.22, 0.42],
      ['wheel', 1.7, 0.38, 0.62],
      ['sweep', 1.8, 0.85, 0.5],
      ['front', 1.8, 0.75, 0.42],
      ['sweep', 1.02, 0.5, 0.5, true],
      ['rear', 1.3, 0.35, 0.45],
      ['wheel', 1.05, 0.45, 0.5, true],
      ['front', 1.05, 0.5, 0.5, true],
      ['sweep', 1.7, 0.2, 0.5],
      ['front', 2, 0.6, 0.5],
      ['wheel', 2, 0.42, 0.6],
      ['rear', 1.05, 0.5, 0.5, true],
    ],
    words: ['QUIET', 'IN', 'THE', 'GARAGE', 'LOUD', 'ON', 'THE', 'ROAD'],
    lines: ['Quiet in the garage.', 'Loud on the road.'],
  },
  road: {
    cuts: [
      ['road', 1.02, 0.5, 0.5],
      ['roll', 1.04, 0.5, 0.5],
      ['wheel', 1.05, 0.45, 0.5],
      ['rear', 1.05, 0.5, 0.5],
      ['roll', 1.8, 0.75, 0.62],
      ['road', 1.7, 0.52, 0.44],
      ['front', 1.8, 0.75, 0.42],
      ['roll', 1.04, 0.5, 0.5, true],
      ['road', 1.02, 0.5, 0.5, true],
      ['wheel', 1.7, 0.38, 0.62],
      ['roll', 1.7, 0.25, 0.62],
      ['rear', 1.9, 0.22, 0.42],
      ['road', 1.3, 0.5, 0.6],
      ['front', 1.05, 0.5, 0.5],
      ['roll', 1.3, 0.55, 0.6],
      ['road', 2, 0.52, 0.42],
    ],
    words: ['TAKE', 'THE', 'LONG', 'WAY', 'HOME', 'EVERY', 'SINGLE', 'TIME'],
    lines: ['Take the long way home.', 'Every single time.'],
  },
};
/** In an upright picture there's no room for a whole car, so look at the end with the lights. */
const UPRIGHT = { sweep: 0.8, roll: 0.76, rear: 0.36, front: 0.66 };
/** Beats each shot stays up. Sixteen beats make one loop. */
const HOLD = { fast: 1, mid: 2, held: 4 };

/** Shadows, middles and highlights are pulled towards these, by `mix`. */
const GRADES = {
  natural: { mix: 0, power: 1, low: [0, 0, 0], mid: [128, 128, 128], high: [255, 255, 255] },
  night: { mix: 0.62, power: 1.1, low: [2, 9, 20], mid: [52, 104, 142], high: [222, 242, 255] },
  golden: { mix: 0.5, power: 0.84, low: [14, 15, 26], mid: [202, 126, 58], high: [255, 230, 178] },
  silver: { mix: 0.96, power: 1.3, low: [5, 5, 6], mid: [126, 127, 128], high: [252, 252, 250] },
};

const graded = new Map();
/** One shot's frames with a colour grade on them. */
function shotSheet(name, grade) {
  const key = `${name}|${grade}`;
  if (!graded.has(key)) {
    const making = (async () => {
      const image = Object.assign(new Image(), { src: art(`shot-${name}`) });
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const g = GRADES[grade];
      const ctx = canvas.getContext('2d', { willReadFrequently: g.mix > 0 });
      ctx.drawImage(image, 0, 0);
      if (g.mix > 0) {
        const table = new Uint8Array(256 * 3);
        for (let i = 0; i < 256; i++) {
          const v = (i / 255) ** g.power;
          for (let c = 0; c < 3; c++)
            table[i * 3 + c] =
              v < 0.5 ? g.low[c] + (g.mid[c] - g.low[c]) * v * 2 : g.mid[c] + (g.high[c] - g.mid[c]) * (v - 0.5) * 2;
        }
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = pixels.data;
        for (let i = 0; i < d.length; i += 4) {
          const light = (d[i] * 54 + d[i + 1] * 183 + d[i + 2] * 19) >> 8;
          // Brake lights stay red, whatever the grade.
          const red = d[i] - Math.max(d[i + 1], d[i + 2]);
          const k = red > 50 && grade !== 'silver' ? g.mix * 0.25 : g.mix;
          for (let c = 0; c < 3; c++) d[i + c] += (table[light * 3 + c] - d[i + c]) * k;
        }
        ctx.putImageData(pixels, 0, 0);
      }
      return canvas;
    })();
    graded.set(key, making);
    making.catch(() => graded.delete(key));
    // Keep two looks' worth, so a phone doesn't run out of memory.
    while (graded.size > 14) graded.delete(graded.keys().next().value);
  }
  return graded.get(key);
}

let grain = null;
function grainTile() {
  if (grain) return grain;
  grain = document.createElement('canvas');
  grain.width = grain.height = 256;
  const ctx = grain.getContext('2d');
  const px = ctx.createImageData(256, 256);
  for (let i = 0; i < px.data.length; i += 4) {
    const v = 110 + Math.random() * 145;
    px.data.set([v, v, v, 30], i);
  }
  ctx.putImageData(px, 0, 0);
  return grain;
}

/** Loads what an edit needs. The result draws itself at any moment: `clip.draw(ctx, seconds)`. */
export async function makeClip(scene, style) {
  const edit = EDITS[scene];
  const names = [...new Set(edit.cuts.map((c) => c[0]))];
  const sheets = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await shotSheet(n, style.grade)])));
  if (style.captions === 'punch') await document.fonts.load("80px 'Anton'");
  if (style.captions === 'line') await document.fonts.load("500 20px 'Inter Variable'");
  const beat = LOOP / 16;
  const hold = HOLD[style.pace];

  function draw(ctx, time) {
    const { width: w, height: h } = ctx.canvas;
    const t = time % LOOP;
    const cut = Math.floor(t / beat / hold);
    const at = t - cut * hold * beat;
    const [name, zoom, middle, y, flip] = edit.cuts[cut % edit.cuts.length];
    const x = w < h && zoom < 1.2 ? (UPRIGHT[name] ?? middle) : middle;
    const shot = SHOTS[name];
    const sheet = sheets[name];
    const frame = (i) => [(i % ACROSS) * W, Math.floor(i / ACROSS) * H];

    // A slow push and a little hand shake. The same in every version.
    const push = zoom * (1 + at * 0.022);
    const sway = (k) => Math.sin(time * 2.1 + k) * 0.6 + Math.sin(time * 5.3 + k * 2) * 0.4;
    // Fills the picture, whatever its shape.
    const sw = Math.min(W, (H * w) / h) / push;
    const sh = Math.min(H, (W * h) / w) / push;
    const sx = Math.min(W - sw, Math.max(0, x * W - sw / 2 + sway(cut) * 1.6 * zoom));
    const sy = Math.min(H - sh, Math.max(0, y * H - sh / 2 + sway(cut + 3) * 1.2 * zoom));

    ctx.save();
    if (flip) ctx.setTransform(-1, 0, 0, 1, w, 0);
    if (shot.rate) {
      const [fx, fy] = frame(Math.floor(at * shot.rate) % shot.frames);
      ctx.drawImage(sheet, fx + sx, fy + sy, sw, sh, 0, 0, w, h);
    } else {
      const f = Math.min(shot.frames - 1.001, 1 + (at / shot.over) * (shot.frames - 2));
      const [ax, ay] = frame(Math.floor(f));
      const [bx, by] = frame(Math.floor(f) + 1);
      ctx.drawImage(sheet, ax + sx, ay + sy, sw, sh, 0, 0, w, h);
      ctx.globalAlpha = f % 1;
      ctx.drawImage(sheet, bx + sx, by + sy, sw, sh, 0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    ctx.globalCompositeOperation = 'overlay';
    const off = Math.floor(time * 24);
    const tile = grainTile();
    for (let gx = -((off * 97) % 256); gx < w; gx += 256)
      for (let gy = -((off * 57) % 256); gy < h; gy += 256) ctx.drawImage(tile, gx, gy);
    ctx.globalCompositeOperation = 'source-over';

    if (style.captions === 'punch') {
      const i = Math.floor(t / beat / 2);
      const age = t - i * beat * 2;
      const pop = 1 + 0.16 * Math.exp(-age * 22);
      ctx.fillStyle = 'rgb(0 0 0 / 0.28)';
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w / 2, h * 0.52);
      ctx.scale(pop, pop);
      ctx.font = `${Math.round(Math.min(h * 0.4, w * 0.33))}px 'Anton', Impact, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgb(0 0 0 / 0.55)';
      ctx.shadowBlur = h * 0.05;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(edit.words[i % edit.words.length], 0, 0);
      ctx.restore();
    } else if (style.captions === 'line') {
      const i = Math.floor(t / beat / 8);
      const age = t - i * beat * 8;
      const shade = ctx.createLinearGradient(0, h * 0.68, 0, h);
      shade.addColorStop(0, 'rgb(0 0 0 / 0)');
      shade.addColorStop(1, 'rgb(0 0 0 / 0.62)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, h * 0.68, w, h * 0.32);
      ctx.globalAlpha = Math.min(1, age / 0.25);
      ctx.font = `500 ${Math.round(Math.min(h * 0.062, w * 0.06))}px 'Inter Variable', system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(edit.lines[i % edit.lines.length], w / 2, h * 0.91);
      ctx.globalAlpha = 1;
    }

    if (style.music) {
      // A little meter, so you can see the two don't sound the same before you tap.
      const n = 26;
      const bar = (w * 0.34) / n;
      ctx.fillStyle = 'rgb(255 255 255 / 0.92)';
      for (let i = 0; i < n; i++) {
        const v = level(style.music, (t + LOOP - (n - i) * 0.055) % LOOP);
        const tall = Math.max(2, v * h * 0.15);
        ctx.fillRect(w * 0.045 + i * bar, h * 0.93 - tall, bar * 0.55, tall);
      }
    }
  }
  return { draw };
}
