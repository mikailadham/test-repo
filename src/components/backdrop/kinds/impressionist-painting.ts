import { random } from '../color';
import type { KindImpl } from '../types';
import { addGrain, makeCanvas, pixels, sourcePixels } from './shared';

/**
 * 41. Impressionist painting: the source repainted in short brush strokes, coarse layers first.
 * Strokes run along edges (across the brightness gradient), so they follow the shapes, and
 * finer layers go mostly where there's detail. It's a lot of strokes, so it pauses every
 * few milliseconds to keep the page responsive.
 */
const painting: KindImpl = {
  async still(o, env) {
    // Read the source small: strokes only need its colours and directions.
    const fit = Math.min(1, 640 / Math.max(env.width, env.height));
    const aw = Math.max(8, Math.round(env.width * fit));
    const ah = Math.max(8, Math.round(env.height * fit));
    const { canvas: small, data } = await sourcePixels(env, String(o.source), aw, ah);
    const px = data.data;

    // Brightness, blurred, for stroke directions.
    let lum: Float32Array = new Float32Array(aw * ah);
    for (let i = 0; i < lum.length; i++) lum[i] = 0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2];
    for (let pass = 0; pass < 2; pass++) lum = boxBlur(lum, aw, ah, 3);
    const at = (x: number, y: number) => {
      const ix = Math.min(aw - 1, Math.max(0, Math.round(x * fit)));
      const iy = Math.min(ah - 1, Math.max(0, Math.round(y * fit)));
      return iy * aw + ix;
    };
    const gradient = (x: number, y: number): [number, number] => {
      const ix = Math.min(aw - 2, Math.max(1, Math.round(x * fit)));
      const iy = Math.min(ah - 2, Math.max(1, Math.round(y * fit)));
      const i = iy * aw + ix;
      return [(lum[i + 1] - lum[i - 1]) / 2, (lum[i + aw] - lum[i - aw]) / 2];
    };

    const { width, height, scale } = pixels(env);
    const canvas = makeCanvas(width, height);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);
    // Underpainting: the source, soft.
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, env.width, env.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const r = random(env.seed * 41 + 3);
    const stroke = Number(o.stroke);
    const lengthScale = Number(o.length);
    const jitter = Number(o.jitter);
    const layers = Math.round(Number(o.layers));
    const radii = [15, 8.5, 4.8, 2.8].slice(0, layers).map((v) => v * stroke);
    let lastYield = performance.now();

    for (let layer = 0; layer < radii.length; layer++) {
      const R = radii[layer];
      const spacing = R * 1.15;
      const points: [number, number][] = [];
      for (let y = 0; y < env.height + spacing; y += spacing)
        for (let x = 0; x < env.width + spacing; x += spacing)
          points.push([x + (r() - 0.5) * spacing, y + (r() - 0.5) * spacing]);
      // Shuffle, so strokes overlap in no particular order.
      for (let i = points.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [points[i], points[j]] = [points[j], points[i]];
      }
      for (const [x0, y0] of points) {
        if (layer > 0) {
          const [gx, gy] = gradient(x0, y0);
          const detail = Math.min(1, Math.hypot(gx, gy) / 14);
          if (r() > 0.2 + detail * 0.9 - layer * 0.08) continue;
        }
        const i = at(x0, y0) * 4;
        const shift = (r() - 0.5) * jitter * 46;
        const tint = (r() - 0.5) * jitter * 24;
        const red = px[i] + shift + tint;
        const green = px[i + 1] + shift;
        const blue = px[i + 2] + shift - tint;
        ctx.strokeStyle = `rgb(${red | 0},${green | 0},${blue | 0})`;
        ctx.lineWidth = R * (0.85 + r() * 0.35);
        ctx.globalAlpha = 0.82 + r() * 0.18;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        let x = x0;
        let y = y0;
        let dx = 0;
        let dy = 0;
        const steps = 3;
        const step = (R * 1.1 * lengthScale * (0.7 + r() * 0.6)) / 1;
        for (let s = 0; s < steps; s++) {
          const [gx, gy] = gradient(x, y);
          let nx = -gy;
          let ny = gx;
          const m = Math.hypot(nx, ny);
          if (m < 0.5) {
            if (s === 0) {
              const a = r() * Math.PI;
              nx = Math.cos(a);
              ny = Math.sin(a);
            } else {
              nx = dx;
              ny = dy;
            }
          } else {
            nx /= m;
            ny /= m;
          }
          if (s > 0 && nx * dx + ny * dy < 0) {
            nx = -nx;
            ny = -ny;
          }
          dx = nx;
          dy = ny;
          x += dx * step;
          y += dy * step;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
        if (performance.now() - lastYield > 12) {
          await env.yield();
          lastYield = performance.now();
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    addGrain(ctx, width, height, 0.18, env.seed);
    return canvas;
  },
};

/** Box blur, radius `r`, in both directions. */
function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let n = 0;
      for (let k = -r; k <= r; k++) {
        const xx = x + k;
        if (xx >= 0 && xx < w) {
          sum += src[y * w + xx];
          n++;
        }
      }
      tmp[y * w + x] = sum / n;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let n = 0;
      for (let k = -r; k <= r; k++) {
        const yy = y + k;
        if (yy >= 0 && yy < h) {
          sum += tmp[yy * w + x];
          n++;
        }
      }
      out[y * w + x] = sum / n;
    }
  return out;
}

export default painting;
