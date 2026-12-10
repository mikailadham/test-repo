import { mix, random } from '../color';
import type { KindImpl } from '../types';
import { addGrain, makeCanvas, pixels, wrapOffsets } from './shared';

/**
 * 21. Felt: thousands of short curly fibres in shades of one colour over soft mottling.
 * Drawn on the CPU into one seamless tile (fibres near an edge are drawn again on the
 * other side), and batched by shade so it's a dozen strokes, not thousands.
 */
const felt: KindImpl = {
  async still(o, env) {
    const T = Number(o.tile);
    const { width: S, scale } = pixels(env, T, T);
    const canvas = makeCanvas(S, S);
    const ctx = canvas.getContext('2d')!;
    const base = String(o.color);
    const r = random(env.seed * 21 + 1);
    const fuzz = Number(o.fuzz);

    ctx.fillStyle = base;
    ctx.fillRect(0, 0, S, S);
    ctx.scale(scale, scale);

    // Mottling: large soft light and dark patches, wrapped.
    for (let i = 0; i < 14; i++) {
      const x = r() * T;
      const y = r() * T;
      const radius = T * (0.15 + r() * 0.3);
      const light = r() > 0.5;
      const alpha = 0.05 + r() * 0.07;
      for (const ox of [-T, 0, T])
        for (const oy of [-T, 0, T]) {
          const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, radius);
          g.addColorStop(0, light ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha * 1.3})`);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.fillRect(x + ox - radius, y + oy - radius, radius * 2, radius * 2);
        }
    }

    // Fibres, sorted into shades from dark to light.
    const shades = [-0.34, -0.22, -0.12, -0.04, 0.05, 0.13, 0.22].map((t) =>
      t < 0 ? mix(base, '#000000', -t) : mix(base, '#ffffff', t),
    );
    const paths = shades.map(() => new Path2D());
    const count = Math.round(((T * T) / 24) * Number(o.fibres));
    for (let i = 0; i < count; i++) {
      const x = r() * T;
      const y = r() * T;
      const angle = r() * Math.PI * 2;
      const len = (4 + r() * 11) * (0.85 + fuzz * 0.4);
      const bend = (r() - 0.5) * len * 1.1;
      const dx = (Math.cos(angle) * len) / 2;
      const dy = (Math.sin(angle) * len) / 2;
      const mx = -Math.sin(angle) * bend;
      const my = Math.cos(angle) * bend;
      const path = paths[Math.min(shades.length - 1, Math.floor(r() * shades.length))];
      for (const ox of wrapOffsets(x, len, T))
        for (const oy of wrapOffsets(y, len, T)) {
          path.moveTo(x + ox - dx, y + oy - dy);
          path.quadraticCurveTo(x + ox + mx, y + oy + my, x + ox + dx, y + oy + dy);
        }
    }
    ctx.lineCap = 'round';
    // Fuzz: a wide, faint pass under the crisp fibres.
    paths.forEach((path, i) => {
      ctx.strokeStyle = shades[i];
      ctx.globalAlpha = 0.07 + fuzz * 0.12;
      ctx.lineWidth = 1.4 + fuzz * 2.2;
      ctx.stroke(path);
    });
    paths.forEach((path, i) => {
      ctx.strokeStyle = shades[i];
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 0.6;
      ctx.stroke(path);
    });
    ctx.globalAlpha = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    addGrain(ctx, S, S, 0.25, env.seed);
    return canvas;
  },
};

export default felt;
