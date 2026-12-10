import { gradientMap, noise, prelude, stops } from '../../../lib/gl/glsl';
import { PALETTES } from '../kinds';
import { shaderKind } from './shared';

/** 23. Thermal gradients: drifting heat blobs mapped through a heat-camera palette. */
const fragment = /* glsl */ `${prelude}${noise}${gradientMap}
uniform float uBlobs;
uniform float uGrain;

float heat(vec2 p) {
  vec2 res = uResolution;
  float s = min(res.x, res.y);
  float h = 0.0;
  for (int i = 0; i < 10; i++) {
    if (float(i) >= uBlobs) break;
    vec3 a = hash3(ivec2(i, 7), seedInt());
    vec3 b = hash3(ivec2(i, 11), seedInt());
    vec2 c = res * (0.12 + 0.76 * a.xy)
      + vec2(sin(uTime * (0.3 + b.x * 0.5) + b.y * 6.283), cos(uTime * (0.25 + b.z * 0.5) + a.z * 6.283)) * s * 0.18;
    float r = s * (0.2 + 0.24 * b.x);
    float d = length(p - c) / r;
    h += exp(-d * d * 1.5) * (0.5 + 0.5 * a.z);
  }
  h += fbm(p / s * 2.2 + uTime * 0.05, 3, seedInt() + 5) * 0.2;
  vec2 d = (p - uPointer.xy) / (s * 0.16);
  h += uPointer.z * 0.9 * exp(-dot(d, d));
  return h;
}

void main() {
  vec2 p = fragPx();
  float t = 1.0 - exp(-max(heat(p), 0.0) * 1.35);
  vec3 col = gradientMap(t);
  col += grain(4) * uGrain;
  outColor = vec4(col, 1.0);
}`;

export default shaderKind({
  fragment,
  uniforms: (o) => ({
    ...stops(PALETTES.THERMAL[String(o.palette)] ?? PALETTES.THERMAL.ironbow),
    uBlobs: Number(o.blobs),
    uGrain: Number(o.grain),
  }),
  animating: (o) => Number(o.speed) > 0,
  pointer: (o) => !!o.pointer,
  rate: (o) => Number(o.speed) * 2,
});
