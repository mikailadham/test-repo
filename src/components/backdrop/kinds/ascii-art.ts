import { prelude, rgb } from '../../../lib/gl/glsl';
import type { Env, Options } from '../types';
import { makeCanvas, shaderKind, SOURCE_GLSL, sourceUniforms } from './shared';

/**
 * 42. ASCII: the picture as characters, denser for brighter cells. Glyphs come from an atlas
 * drawn once at the cell's pixel size; a few cells flicker to a neighbouring glyph (shimmer),
 * and near the pointer the picture itself shows through.
 */
const CHARSETS: Record<string, string[]> = {
  classic: [...' .:-=+*#%@'],
  blocks: [' ', '░', '▒', '▓', '█'],
  binary: [' ', '0', '1'],
};

function atlas(o: Options, env: Env) {
  const chars = CHARSETS[String(o.charset)] ?? CHARSETS.classic;
  const dpr = Math.min(env.dpr, 2);
  const gh = Math.max(6, Math.round(Number(o.cell) * dpr));
  const gw = Math.max(4, Math.round(Number(o.cell) * 0.62 * dpr));
  const canvas = makeCanvas(gw * chars.length, gh);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#fff';
  if (o.charset === 'blocks') {
    // Shade blocks drawn as dot patterns: fonts differ too much at this size.
    chars.forEach((_, i) => {
      const level = i / (chars.length - 1);
      const step = Math.max(2, Math.round(dpr * 1.5));
      for (let y = 0; y < gh; y += step)
        for (let x = 0; x < gw; x += step) {
          const bayer = (((x / step) % 2) * 2 + ((y / step) % 2) * 3) % 4;
          if (level >= 1 || bayer / 4 < level) ctx.fillRect(i * gw + x, y, step, step);
        }
    });
  } else {
    ctx.font = `${Math.round(gh * 0.86)}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    chars.forEach((c, i) => ctx.fillText(c, i * gw + gw / 2, gh / 2 + gh * 0.04));
  }
  return { canvas, count: chars.length };
}

const fragment = /* glsl */ `${prelude}${SOURCE_GLSL}
uniform sampler2D uGlyphs;
uniform float uCount;
uniform float uCell;
uniform int uColorMode;
uniform int uBinary;
uniform vec3 uInk;
uniform vec3 uBg;
uniform int uShimmer;

void main() {
  vec2 p = fragPx();
  vec2 cs = vec2(uCell * 0.62, uCell);
  vec2 id = floor(p / cs);
  vec2 local = (p - id * cs) / cs;
  vec2 centre = (id + 0.5) * cs;
  vec3 src = sourceAt(centre);
  float l = pow(toneOf(src), 0.8);
  ivec2 cell = ivec2(id);
  float n = uCount;
  float idx;
  float strength = 1.0;
  int tick = uShimmer == 1 ? int(floor(uTime * 5.0 + hash1(cell, seedInt() + 3) * 5.0)) : 0;
  vec3 h = hash3(cell, seedInt() * 31 + tick);
  if (uBinary == 1) {
    idx = l < 0.16 ? 0.0 : (h.y > 0.5 ? 1.0 : 2.0);
    strength = 0.35 + 0.65 * l;
  } else {
    idx = floor(l * (n - 1.0) + 0.5);
    if (uShimmer == 1 && h.x > 0.94) idx = clamp(idx + (h.z > 0.5 ? 1.0 : -1.0), 0.0, n - 1.0);
  }
  float g = texture(uGlyphs, vec2((idx + clamp(local.x, 0.02, 0.98)) / n, 1.0 - local.y)).r;
  vec3 ink = uColorMode == 1 ? min(stretched(src) * 1.15 + 0.06, 1.0) : uInk;
  vec3 col = mix(uBg, ink, g * strength);
  vec2 d = (centre - uPointer.xy) / 150.0;
  col = mix(col, src, uPointer.z * 0.85 * exp(-dot(d, d)));
  outColor = vec4(col, 1.0);
}`;

export default shaderKind({
  fragment,
  load: async (o, env) => {
    const glyphs = atlas(o, env);
    return {
      ...(await sourceUniforms(env, String(o.source))),
      uGlyphs: { image: glyphs.canvas },
      uCount: glyphs.count,
    };
  },
  reloadOn: ['source', 'charset', 'cell'],
  uniforms: (o) => ({
    uCell: Number(o.cell),
    uColorMode: o.colorMode === 'source' ? 1 : 0,
    uBinary: o.charset === 'binary' ? 1 : 0,
    uInk: rgb(String(o.ink)),
    uBg: rgb(String(o.background)),
    uShimmer: o.shimmer ? 1 : 0,
  }),
  animating: (o) => !!o.shimmer,
  pointer: (o) => !!o.pointer,
  rate: () => 1,
});
