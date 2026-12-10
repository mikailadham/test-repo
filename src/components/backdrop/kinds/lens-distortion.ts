import { prelude } from '../../../lib/gl/glsl';
import { shaderKind, SOURCE_GLSL, sourceUniforms } from './shared';

/**
 * 36. Lens distortion: a round lens that bulges (or pinches) what's under it, with colour
 * fringes that grow toward its rim and a vignette over the frame. It follows the pointer.
 */
const fragment = /* glsl */ `${prelude}${SOURCE_GLSL}
uniform float uStrength;
uniform float uFringe;
uniform float uVignette;
uniform float uRadius;

void main() {
  vec2 p = fragPx();
  vec2 res = uResolution;
  vec2 c = mix(res * 0.5, uPointer.xy, uPointer.z);
  float R = uRadius * (res.x + res.y) * 0.5;
  vec2 d = p - c;
  float r = length(d) / R;
  float inside = 1.0 - smoothstep(0.94, 1.0, r);
  float r2 = min(r * r, 1.0);
  float scale = 1.0 - uStrength * 0.55 * (1.0 - r2) * inside;
  vec2 frame = (p - res * 0.5) / res;
  float fr = uFringe * (0.04 * r2 * inside + 0.012 * length(frame));
  vec3 col;
  col.r = sourceAt(c + d * scale * (1.0 + fr)).r;
  col.g = sourceAt(c + d * scale).g;
  col.b = sourceAt(c + d * scale * (1.0 - fr)).b;
  float rim = smoothstep(0.86, 0.98, r) * (1.0 - smoothstep(0.98, 1.03, r));
  col += rim * 0.1 * abs(uStrength);
  col *= 1.0 + inside * 0.05 * (1.0 - r2) * sign(uStrength);
  col *= 1.0 - uVignette * 0.85 * smoothstep(0.25, 0.8, length(frame * vec2(1.0, 0.85)));
  outColor = vec4(col, 1.0);
}`;

export default shaderKind({
  fragment,
  load: (o, env) => sourceUniforms(env, String(o.source)),
  reloadOn: ['source'],
  uniforms: (o) => ({
    uStrength: Number(o.strength),
    uFringe: Number(o.fringe),
    uVignette: Number(o.vignette),
    uRadius: Number(o.radius),
  }),
  pointer: (o) => !!o.follow,
});
