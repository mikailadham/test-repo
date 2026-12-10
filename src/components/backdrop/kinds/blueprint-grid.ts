import { blueprintMarks } from '../css-looks';
import type { KindImpl } from '../types';
import { makeCanvas, pixels, svgImage } from './shared';

/** 27. Blueprint grids. Shown with plain CSS; this draws the same look for stills and downloads. */
const blueprint: KindImpl = {
  async still(o, env) {
    const { width, height, scale } = pixels(env);
    const canvas = makeCanvas(width, height);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);
    const w = env.width;
    const h = env.height;
    const cell = Number(o.cell);
    const weight = Number(o.weight);
    ctx.fillStyle = String(o.color);
    ctx.fillRect(0, 0, w, h);
    const lines = (step: number, lineWidth: number, alpha: number) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = String(o.line);
      for (let x = -1; x < w; x += step) ctx.fillRect(x, 0, lineWidth, h);
      for (let y = -1; y < h; y += step) ctx.fillRect(0, y, w, lineWidth);
    };
    lines(cell, weight, 0.24);
    lines(cell * Number(o.major), weight * 1.5, 0.55);
    ctx.globalAlpha = 1;
    const vignette = ctx.createRadialGradient(w / 2, h * 0.4, 0, w / 2, h * 0.4, Math.hypot(w, h) * 0.6);
    vignette.addColorStop(0.4, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.3)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);
    if (o.marks) ctx.drawImage(await svgImage(blueprintMarks(o, env.seed), w, h), 0, 0, w, h);
    return canvas;
  },
};

export default blueprint;
