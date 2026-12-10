import { noise, prelude, rgb } from '../../../lib/gl/glsl';
import { shaderKind } from './shared';

/** 25. Speckled graphite: matte grey, fine grain, sparse specks. One seamless tile. */
const fragment = /* glsl */ `${prelude}${noise}
uniform vec3 uBase;
uniform vec3 uSpeck;
uniform float uDensity;
uniform float uSize;
uniform float uTile;

// Round specks on a grid of cells that wraps at the tile's edge. Returns coverage; tone is 0–1.
float specks(vec2 p, float cellPx, float chance, float size, int salt, out float tone) {
  float n = max(1.0, floor(uTile / cellPx + 0.5));
  float cs = uTile / n;
  ivec2 c = ivec2(floor(p / cs));
  float cover = 0.0;
  tone = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      ivec2 cc = c + ivec2(i, j);
      ivec2 w = wrapCell(cc, vec2(n));
      vec3 h = hash3(w, seedInt() * 13 + salt);
      if (h.x > chance) continue;
      vec3 k = hash3(w, seedInt() * 13 + salt + 1);
      vec2 centre = (vec2(cc) + h.yz) * cs;
      float r = size * (0.3 + 0.9 * k.x * k.x);
      float d = length(p - centre) - r;
      float a = clamp(0.5 - d * uDpr, 0.0, 1.0);
      if (a > cover) { cover = a; tone = k.y; }
    }
  }
  return cover;
}

void main() {
  vec2 p = fragPx();
  vec2 q = p / uTile;
  float mottle = fbm(q * 3.0, vec2(3.0), 4, seedInt());
  float fine = fbm(q * 32.0, vec2(32.0), 2, seedInt() + 7);
  vec3 col = uBase * (1.0 + mottle * 0.1 + fine * 0.06);
  col += grain(1) * 0.05;
  float tone;
  float big = specks(p, 30.0 / sqrt(uDensity + 0.05), 0.4, uSize, 3, tone);
  col = mix(col, tone > 0.25 ? uSpeck * (0.7 + 0.3 * tone) : uBase * 0.3, big * (0.55 + 0.45 * tone));
  float mid = specks(p, 11.0 / sqrt(uDensity + 0.05), 0.35, uSize * 0.55, 9, tone);
  col = mix(col, tone > 0.4 ? uSpeck * (0.6 + 0.3 * tone) : uBase * 0.4, mid * (0.4 + 0.4 * tone));
  float dust = specks(p, 4.5 / sqrt(uDensity + 0.05), 0.4, uSize * 0.3, 17, tone);
  col = mix(col, tone > 0.5 ? uSpeck : uBase * 0.5, dust * 0.3);
  outColor = vec4(col, 1.0);
}`;

export default shaderKind({
  fragment,
  uniforms: (o) => ({
    uBase: rgb(String(o.color)),
    uSpeck: rgb(String(o.speck)),
    uDensity: Number(o.density),
    uSize: Number(o.size),
    uTile: Number(o.tile),
  }),
});
