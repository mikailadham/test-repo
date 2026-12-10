import { prelude, rgb } from '../../../lib/gl/glsl';
import { shaderKind } from './shared';

/**
 * 38. Square-dot grids. Shown with plain CSS; this shader draws the same grid (lined up with
 * the CSS one, and with the same fade) for stills, and live when squares grow under the pointer.
 */
const fragment = /* glsl */ `${prelude}
uniform vec3 uBg;
uniform vec3 uDot;
uniform float uSpacing;
uniform float uSize;
uniform float uFade;

// The CSS mask: radial-gradient(ellipse at 50% 45%, #000 a%, transparent b%), farthest corner.
float fade(vec2 p) {
  if (uFade <= 0.0) return 1.0;
  vec2 res = uResolution;
  vec2 c = res * vec2(0.5, 0.45);
  vec2 side = vec2(0.5, 0.45) * res;
  float k = length(vec2(0.5, 0.55) * res / side);
  float t = length((p - c) / (side * k));
  float a = floor((1.0 - uFade) * 55.0 + 0.5) / 100.0;
  float b = floor(100.0 - uFade * 15.0 + 0.5) / 100.0;
  return 1.0 - clamp((t - a) / max(b - a, 1e-3), 0.0, 1.0);
}

void main() {
  vec2 p = fragPx();
  vec2 id = floor((p - uResolution * 0.5) / uSpacing + 0.5);
  vec2 centre = uResolution * 0.5 + id * uSpacing;
  vec2 dp = (centre - uPointer.xy) / 130.0;
  float grow = uPointer.z * exp(-dot(dp, dp));
  float size = min(uSpacing - 1.0, uSize * (1.0 + grow * 1.8));
  vec2 d = abs(p - centre) - size * 0.5;
  float a = clamp(0.5 - max(d.x, d.y) * uDpr, 0.0, 1.0);
  float m = max(fade(p), grow);
  outColor = vec4(mix(uBg, uDot, a * m), 1.0);
}`;

export default shaderKind({
  fragment,
  uniforms: (o) => ({
    uBg: rgb(String(o.color)),
    uDot: rgb(String(o.dot)),
    uSpacing: Number(o.spacing),
    uSize: Number(o.size),
    uFade: Number(o.fade),
  }),
  pointer: (o) => !!o.pointer,
});
