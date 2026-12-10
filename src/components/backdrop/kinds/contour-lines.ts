import { noise, prelude, rgb } from '../../../lib/gl/glsl';
import { shaderKind } from './shared';

/**
 * 33. Contour lines: isolines of a noise terrain. Line width is kept even with `fwidth`,
 * so steep and gentle slopes get the same weight; every fifth line is an index line.
 */
const fragment = /* glsl */ `${prelude}${noise}
uniform vec3 uPaper;
uniform vec3 uLine;
uniform float uSpacing;
uniform float uScale;
uniform float uWeight;
uniform int uIndex;

float heightAt(vec2 p) {
  vec2 q = p / (380.0 * uScale) + vec2(uTime * 0.03, uTime * 0.017);
  float h = fbm(q, 5, seedInt());
  vec2 d = p - uPointer.xy;
  h += uPointer.z * 0.45 * exp(-dot(d, d) / (150.0 * 150.0));
  return h;
}

void main() {
  vec2 p = fragPx();
  float h = heightAt(p);
  float v = h * (260.0 / uSpacing);
  float fw = max(fwidth(v), 1e-4);
  float d = abs(fract(v + 0.5) - 0.5) / fw;
  bool index = uIndex == 1 && mod(floor(v + 0.5), 5.0) == 0.0;
  float w = uWeight * uDpr * (index ? 1.9 : 1.0) * 0.5;
  float line = 1.0 - smoothstep(w - 0.6, w + 0.6, d);
  vec3 col = uPaper * (1.0 + h * 0.05);
  col = mix(col, uLine, line * (index ? 0.95 : 0.62));
  outColor = vec4(col, 1.0);
}`;

export default shaderKind({
  fragment,
  uniforms: (o) => ({
    uPaper: rgb(String(o.color)),
    uLine: rgb(String(o.line)),
    uSpacing: Number(o.spacing),
    uScale: Number(o.scale),
    uWeight: Number(o.weight),
    uIndex: o.index ? 1 : 0,
  }),
  animating: (o) => Number(o.drift) > 0,
  pointer: (o) => !!o.pointer,
  rate: (o) => Number(o.drift) * 2,
});
