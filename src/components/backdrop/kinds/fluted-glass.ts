import { prelude } from '../../../lib/gl/glsl';
import { shaderKind, SOURCE_GLSL, sourceUniforms } from './shared';

/**
 * 22. Fluted glass: the source seen through vertical ribs. Each rib is a small cylindrical
 * lens, so its slice of the picture is squeezed and (when strong) flipped; frost blurs
 * along the rib, and a highlight runs down each one, leaning toward the pointer.
 */
const fragment = /* glsl */ `${prelude}${SOURCE_GLSL}
uniform float uRib;
uniform float uStrength;
uniform float uAngle;
uniform float uHighlight;
uniform float uFrost;

void main() {
  vec2 p = fragPx();
  vec2 mid = uResolution * 0.5;
  vec2 q = rotate2(p - mid, -uAngle);
  float u = q.x / uRib;
  float f = fract(u);
  float ribCentre = (floor(u) + 0.5) * uRib;
  vec2 pointerQ = rotate2(uPointer.xy - mid, -uAngle);
  float near = uPointer.z * exp(-pow((pointerQ.x - q.x) / (uRib * 5.0), 2.0));
  float k = 1.0 - 2.0 * uStrength * (1.0 + 0.35 * near);
  vec2 sq = vec2(ribCentre + (f - 0.5) * uRib * k, q.y);

  // Frost: a small blur, mostly along the rib.
  vec3 col = vec3(0.0);
  float total = 0.0;
  for (int j = -2; j <= 2; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i) * 0.8, float(j) * 2.2) * uFrost * 2.5;
      float w = exp(-0.5 * (float(i * i) + float(j * j) * 0.5));
      col += sourceAt(rotate2(sq + o, uAngle) + mid) * w;
      total += w;
    }
  }
  col /= total;

  float x = f * 2.0 - 1.0;
  float lean = clamp((pointerQ.x - q.x) / (uRib * 8.0), -0.3, 0.3) * uPointer.z;
  float spec = exp(-pow((f - 0.68 - lean) * 7.0, 2.0));
  col *= 1.0 - smoothstep(0.82, 1.0, abs(x)) * 0.22;
  col += uHighlight * (0.16 + 0.22 * near) * spec;
  col += (0.5 - f) * 0.05;
  outColor = vec4(col, 1.0);
}`;

export default shaderKind({
  fragment,
  load: (o, env) => sourceUniforms(env, String(o.source)),
  reloadOn: ['source'],
  uniforms: (o) => ({
    uRib: Number(o.rib),
    uStrength: Number(o.strength),
    uAngle: (Number(o.angle) * Math.PI) / 180,
    uHighlight: Number(o.highlight),
    uFrost: Number(o.frost),
  }),
  pointer: (o) => !!o.pointer,
});
