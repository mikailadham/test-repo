import { noise, prelude, rgb } from '../../../lib/gl/glsl';
import { PALETTES } from '../kinds';
import { shaderKind } from './shared';

/** 32. Paper texture: an uneven, lit surface with fibres and grain. One seamless tile. */
const fragment = /* glsl */ `${prelude}${noise}
uniform vec3 uColor;
uniform float uRough;
uniform float uFibres;
uniform float uTile;
uniform int uStock;

float heightAt(vec2 q) {
  float h = fbm(q * 4.0, vec2(4.0), 5, seedInt()) * 0.7;
  h += fbm(q * 64.0, vec2(64.0), 2, seedInt() + 5) * 0.12;
  return h * (0.15 + uRough);
}

// Thin strands: ridges of noise stretched along one axis, bent by a slow warp.
float strands(vec2 q, vec2 stretch, int s) {
  vec2 warp = vec2(fbm(q * 4.0, vec2(4.0), 2, s + 1), fbm(q * 4.0, vec2(4.0), 2, s + 2)) * 0.06;
  float n = gnoise((q + warp) * stretch, stretch, s);
  return pow(1.0 - abs(n), 28.0);
}

void main() {
  vec2 p = fragPx();
  vec2 q = p / uTile;
  float e = 1.0 / uTile;
  float h = heightAt(q);
  float hx = heightAt(q + vec2(e, 0.0));
  float hy = heightAt(q + vec2(0.0, e));
  vec3 n = normalize(vec3((h - hx) * 9.0, (h - hy) * 9.0, 1.0));
  vec3 light = normalize(vec3(-0.55, -0.7, 0.9));
  float shade = 1.0 + (dot(n, light) - light.z) * 0.45;
  vec3 col = uColor * shade;
  col *= 1.0 + fbm(q * 2.0, vec2(2.0), 3, seedInt() + 9) * 0.03;

  float f = strands(q, vec2(5.0, 40.0), seedInt() + 11) + 0.8 * strands(q.yx, vec2(4.0, 32.0), seedInt() + 23);
  f += 0.6 * strands(q + 0.5, vec2(7.0, 56.0), seedInt() + 31);
  vec3 fibre = uStock == 2 ? col * 1.14 : col * 0.9;
  col = mix(col, fibre, clamp(f * uFibres, 0.0, 1.0) * 0.6);

  // Kraft and newsprint have dark flecks.
  if (uStock >= 2) {
    float fleck = smoothstep(0.62, 0.72, gnoise(q * 90.0, vec2(90.0), seedInt() + 41));
    col *= 1.0 - fleck * (uStock == 2 ? 0.25 : 0.18);
  }
  col += grain(3) * 0.03;
  outColor = vec4(col, 1.0);
}`;

const STOCKS = ['white', 'cream', 'kraft', 'newsprint'];

export default shaderKind({
  fragment,
  uniforms: (o) => ({
    uColor: rgb(PALETTES.PAPER_STOCK[String(o.stock)] ?? PALETTES.PAPER_STOCK.white),
    uRough: Number(o.roughness),
    uFibres: Number(o.fibres),
    uTile: Number(o.tile),
    uStock: Math.max(0, STOCKS.indexOf(String(o.stock))),
  }),
});
