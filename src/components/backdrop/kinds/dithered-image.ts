import { parseHex } from '../color';
import type { KindImpl } from '../types';
import { makeCanvas, pixels, sourcePixels, toneRange } from './shared';

/**
 * 31. Dithered images: two colours only. Error diffusion (Atkinson, Floyd–Steinberg) runs on
 * the CPU, since each pixel depends on the ones before it; Bayer is an ordered threshold.
 * Works at `pixel` CSS pixels per dot, then scales up without smoothing so dots stay crisp.
 */
const BAYER8 = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54,
  22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29,
  53, 21,
];

const dither: KindImpl = {
  async still(o, env) {
    const P = Number(o.pixel);
    const gw = Math.max(1, Math.ceil(env.width / P));
    const gh = Math.max(1, Math.ceil(env.height / P));
    const { data } = await sourcePixels(env, String(o.source), gw, gh);
    const contrast = Number(o.contrast);
    const [lo, hi] = toneRange(data);
    const lum = new Float32Array(gw * gh);
    for (let i = 0; i < lum.length; i++) {
      const l = (0.2126 * data.data[i * 4] + 0.7152 * data.data[i * 4 + 1] + 0.0722 * data.data[i * 4 + 2]) / 255;
      lum[i] = ((l - lo) / (hi - lo) - 0.5) * contrast + 0.5;
    }
    const on = new Uint8Array(gw * gh); // 1 = paper (light)
    const method = String(o.method);
    if (method === 'bayer') {
      const ox = env.seed % 8;
      const oy = Math.floor(env.seed / 8) % 8;
      for (let y = 0; y < gh; y++)
        for (let x = 0; x < gw; x++) {
          const t = (BAYER8[((y + oy) % 8) * 8 + ((x + ox) % 8)] + 0.5) / 64;
          on[y * gw + x] = lum[y * gw + x] > t ? 1 : 0;
        }
    } else if (method === 'floyd-steinberg') {
      for (let y = 0; y < gh; y++) {
        const ltr = y % 2 === 0;
        for (let k = 0; k < gw; k++) {
          const x = ltr ? k : gw - 1 - k;
          const dir = ltr ? 1 : -1;
          const i = y * gw + x;
          const value = lum[i] > 0.5 ? 1 : 0;
          on[i] = value;
          const err = lum[i] - value;
          const spread = (dx: number, dy: number, w: number) => {
            const nx = x + dx * dir;
            const ny = y + dy;
            if (nx >= 0 && nx < gw && ny < gh) lum[ny * gw + nx] += err * w;
          };
          spread(1, 0, 7 / 16);
          spread(-1, 1, 3 / 16);
          spread(0, 1, 5 / 16);
          spread(1, 1, 1 / 16);
        }
      }
    } else {
      // Atkinson: passes on only 6/8 of the error, which keeps highlights and shadows clean.
      const offsets = [
        [1, 0],
        [2, 0],
        [-1, 1],
        [0, 1],
        [1, 1],
        [0, 2],
      ];
      for (let y = 0; y < gh; y++)
        for (let x = 0; x < gw; x++) {
          const i = y * gw + x;
          const value = lum[i] > 0.5 ? 1 : 0;
          on[i] = value;
          const err = (lum[i] - value) / 8;
          for (const [dx, dy] of offsets) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx >= 0 && nx < gw && ny < gh) lum[ny * gw + nx] += err;
          }
        }
    }

    const small = makeCanvas(gw, gh);
    const sctx = small.getContext('2d')!;
    const out = sctx.createImageData(gw, gh);
    const ink = parseHex(String(o.ink));
    const paper = parseHex(String(o.paper));
    for (let i = 0; i < on.length; i++) out.data.set([...(on[i] ? paper : ink), 255], i * 4);
    sctx.putImageData(out, 0, 0);

    const { width, height, scale } = pixels(env);
    const canvas = makeCanvas(width, height);
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, gw * P * scale, gh * P * scale);
    return canvas;
  },
};

export default dither;
