import { noise, prelude } from '../../../lib/gl/glsl';
import { mix, random } from '../color';
import type { Env, KindImpl, Options } from '../types';
import { addGrain, liveShader, makeCanvas, pixels, sameOn, wrapOffsets } from './shared';

/**
 * 30. Grass: a field of tapered blades, seen from above, in one seamless tile drawn on the
 * CPU. Darker blades go down first, so the lighter tips sit on top. With wind, a shader
 * draws the tile across the box and sways it: brighter pixels (blade tips) move most.
 */
async function tile(o: Options, env: Env): Promise<HTMLCanvasElement> {
  const T = Number(o.tile);
  const { width: S, scale } = pixels(env, T, T);
  const canvas = makeCanvas(S, S);
  const ctx = canvas.getContext('2d')!;
  const color = String(o.color);
  const r = random(env.seed * 30 + 7);
  ctx.fillStyle = mix(color, '#0c0a06', 0.62);
  ctx.fillRect(0, 0, S, S);
  ctx.scale(scale, scale);

  const shades = Array.from({ length: 9 }, (_, i) => {
    const t = i / 8;
    const c = t < 0.5 ? mix(color, '#050603', (0.5 - t) * 1.1) : mix(color, '#f4f1c6', (t - 0.5) * 0.55);
    return c;
  });
  const paths = shades.map(() => new Path2D());
  const length = Number(o.length);
  const count = Math.round(((T * T) / 10) * Number(o.density));
  for (let i = 0; i < count; i++) {
    const x = r() * T;
    const y = r() * T;
    const lean = (r() - 0.5) * 1.3 + Math.sin(x * 0.02) * 0.2;
    const len = (9 + r() * 20) * length;
    const w = 1 + r() * 1.7;
    const ux = Math.sin(lean);
    const uy = -Math.cos(lean);
    const curl = (r() - 0.5) * len * 0.6;
    const tipX = x + ux * len - uy * curl * 0.4;
    const tipY = y + uy * len + ux * curl * 0.4;
    const cx = x + ux * len * 0.55 - uy * curl;
    const cy = y + uy * len * 0.55 + ux * curl;
    const nx = -uy * (w / 2);
    const ny = ux * (w / 2);
    const path = paths[Math.min(8, Math.floor(r() ** 0.8 * 9))];
    for (const ox of wrapOffsets(x, len + 4, T))
      for (const oy of wrapOffsets(y, len + 4, T)) {
        path.moveTo(x + ox - nx, y + oy - ny);
        path.quadraticCurveTo(cx + ox - nx * 0.6, cy + oy - ny * 0.6, tipX + ox, tipY + oy);
        path.quadraticCurveTo(cx + ox + nx * 0.6, cy + oy + ny * 0.6, x + ox + nx, y + oy + ny);
        path.closePath();
      }
  }
  paths.forEach((path, i) => {
    ctx.fillStyle = shades[i];
    ctx.fill(path);
  });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  addGrain(ctx, S, S, 0.2, env.seed);
  return canvas;
}

const wind = /* glsl */ `${prelude}${noise}
uniform sampler2D uTile;
uniform float uTileSize;

vec3 at(vec2 px) {
  vec2 uv = px / uTileSize;
  return texture(uTile, vec2(uv.x, 1.0 - uv.y)).rgb;
}

void main() {
  vec2 p = fragPx();
  float gust = gnoise(vec2(p.x / 420.0 - uTime * 0.35, p.y / 300.0 + uTime * 0.05), seedInt());
  float sway = sin(uTime * 1.7 + p.x * 0.011 + p.y * 0.017) * 0.45 + gust;
  vec2 push = vec2(sway * 3.2, sway * 0.8 - 0.4);
  float height = luma(at(p));
  vec3 col = at(p + push * (0.3 + height * 2.4));
  col *= 1.0 + gust * 0.07;
  outColor = vec4(col, 1.0);
}`;

const grass: KindImpl = {
  still: tile,
  live(o, ctx) {
    let image: HTMLCanvasElement | null = null;
    const making = tile(o, ctx.env);
    making.catch(() => {});
    let clock = 0;
    return liveShader(ctx, {
      fragment: wind,
      async setup() {
        image = await making;
      },
      uniforms(_time, delta) {
        clock += Math.min(delta, 100) / 1000;
        return { uTile: { image: image!, wrap: 'repeat' }, uTileSize: Number(o.tile), uTime: clock };
      },
      animating: () => true,
      onUpdate: (next) => sameOn(next, o, ['color', 'density', 'length', 'tile', 'wind']),
    });
  },
};

export default grass;
