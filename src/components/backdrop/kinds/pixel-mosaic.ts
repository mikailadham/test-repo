import { prelude } from '../../../lib/gl/glsl';
import { shaderKind, SOURCE_GLSL, sourceUniforms } from './shared';

/**
 * 35. Pixel mosaics: square tiles, each one colour from the picture, posterized, with gaps
 * and a bevel. Near the pointer, tiles split into halves and quarters (decided per big
 * tile, so the small ones always line up).
 */
const fragment = /* glsl */ `${prelude}${SOURCE_GLSL}
uniform float uTile;
uniform float uGap;
uniform float uBevel;
uniform float uLevels;

void main() {
  vec2 p = fragPx();
  vec2 shift = hash3(ivec2(3, 5), seedInt()).xy * uTile;
  vec2 g = p + shift;
  vec2 coarse = (floor(g / uTile) + 0.5) * uTile - shift;
  float level = 0.0;
  if (uPointer.z > 0.01) {
    float reach = max(uResolution.x, uResolution.y) * 0.14 + uTile * 2.0;
    float d = length(coarse - uPointer.xy) / (reach * uPointer.z);
    level = d < 0.5 ? 2.0 : (d < 1.0 ? 1.0 : 0.0);
  }
  float size = uTile / exp2(level);
  vec2 id = floor(g / size);
  vec2 centre = (id + 0.5) * size - shift;
  vec3 c = 0.25 * (sourceAt(centre + vec2(-0.25, -0.25) * size) + sourceAt(centre + vec2(0.25, -0.25) * size)
    + sourceAt(centre + vec2(-0.25, 0.25) * size) + sourceAt(centre + vec2(0.25, 0.25) * size));
  c = floor(c * (uLevels - 1.0) + 0.5) / (uLevels - 1.0);

  vec2 local = g - id * size; // CSS px inside the tile
  float gap = uGap > 0.0 ? max(uGap / exp2(level * 0.5), 0.75) : 0.0;
  float edge = min(min(local.x, size - local.x), min(local.y, size - local.y));
  float inGap = 1.0 - smoothstep(gap * 0.5 - 0.5 / uDpr, gap * 0.5 + 0.5 / uDpr, edge);
  float bw = size * 0.2;
  float lit = 1.0 - smoothstep(0.0, bw, min(local.x, local.y) - gap * 0.5);
  float dark = 1.0 - smoothstep(0.0, bw, min(size - local.x, size - local.y) - gap * 0.5);
  c *= 1.0 + uBevel * 0.32 * (lit - dark);
  c = mix(c, c * 0.16, inGap);
  outColor = vec4(c, 1.0);
}`;

export default shaderKind({
  fragment,
  load: (o, env) => sourceUniforms(env, String(o.source)),
  reloadOn: ['source'],
  uniforms: (o) => ({
    uTile: Number(o.tile),
    uGap: Number(o.gap),
    uBevel: Number(o.bevel),
    uLevels: Number(o.colors),
  }),
  pointer: (o) => !!o.pointer,
});
