import { parseHex } from '../color';
import { grainyBlobs } from '../css-looks';
import type { KindImpl } from '../types';
import { addGrain, makeCanvas, pixels } from './shared';

/** 29. Grainy gradients. Shown with plain CSS; this draws the same look for stills and sources. */
const grainy: KindImpl = {
  async still(o, env) {
    const { width, height, scale } = pixels(env);
    const canvas = makeCanvas(width, height);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);
    const w = env.width;
    const h = env.height;
    ctx.fillStyle = String(o.c4);
    ctx.fillRect(0, 0, w, h);
    const colors = [o.c1, o.c2, o.c3].map(String);
    grainyBlobs(env.seed).forEach(([x, y, size], i) => {
      const cx = (x / 100) * w;
      const cy = (y / 100) * h;
      // Like CSS: the gradient's length runs to the farthest corner.
      const far = Math.max(
        Math.hypot(cx, cy),
        Math.hypot(w - cx, cy),
        Math.hypot(cx, h - cy),
        Math.hypot(w - cx, h - cy),
      );
      const [r, g, b] = parseHex(colors[i]);
      const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, (far * size) / 100);
      gradient.addColorStop(0, `rgba(${r},${g},${b},1)`);
      gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
    });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    addGrain(ctx, width, height, Number(o.grain), env.seed);
    return canvas;
  },
};

export default grainy;
