import { blurredUrl, BLURRED_BASE } from '../css-looks';
import type { KindImpl } from '../types';
import { addGrain, drawCover, makeCanvas, pixels } from './shared';

/** 39. Blurred photos. Shown with plain CSS over a picture blurred at build time. */
const blurred: KindImpl = {
  async still(o, env) {
    const { width, height } = pixels(env);
    const canvas = makeCanvas(width, height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = BLURRED_BASE[String(o.picture)] ?? '#444';
    ctx.fillRect(0, 0, width, height);
    const img = new Image();
    img.src = blurredUrl(String(o.picture));
    await img.decode();
    ctx.filter = `saturate(${o.saturation}) brightness(${o.brightness})`;
    // The CSS layer is 8% larger than the box; match it.
    ctx.translate(-width * 0.04, -height * 0.04);
    drawCover(ctx, img, width * 1.08, height * 1.08);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.filter = 'none';
    addGrain(ctx, width, height, Number(o.grain), env.seed);
    return canvas;
  },
};

export default blurred;
