import { blueNoiseCanvas } from '../../../lib/gl/blue-noise';
import { prelude, rgb } from '../../../lib/gl/glsl';
import { shaderKind } from './shared';

/**
 * 37. Stippled gradients: a gradient made only of dots. Dots sit on a jittered grid and a
 * dot is drawn where the blue-noise threshold is below the tone, so they spread evenly.
 */
const fragment = /* glsl */ `${prelude}
uniform vec3 uInk;
uniform vec3 uPaper;
uniform float uDot;
uniform float uAngle;
uniform int uRadial;
uniform float uContrast;
uniform sampler2D uBlue;

float toneAt(vec2 x) {
  vec2 res = uResolution;
  float t;
  if (uRadial == 1) {
    t = length((x - res * vec2(0.5, 0.45)) / (0.5 * length(res))) * 1.1;
  } else {
    vec2 dir = vec2(cos(uAngle), sin(uAngle));
    float half_ = 0.5 * (abs(dir.x) * res.x + abs(dir.y) * res.y);
    t = dot(x - res * 0.5, dir) / half_ * 0.5 + 0.5;
  }
  t = clamp((t - 0.5) * uContrast + 0.5, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t) * 0.97;
}

void main() {
  vec2 p = fragPx();
  float cell = uDot * 1.3;
  ivec2 c = ivec2(floor(p / cell));
  ivec2 off = ivec2(seedInt() * 17, seedInt() * 29);
  float cover = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      ivec2 cc = c + ivec2(i, j);
      vec3 h = hash3(cc, seedInt() + 37);
      vec2 centre = (vec2(cc) + 0.5 + (h.xy - 0.5) * 0.4) * cell;
      float t = toneAt(centre);
      float threshold = texelFetch(uBlue, (cc + off) & 63, 0).r;
      if (threshold >= t) continue;
      float r = uDot * (0.42 + 0.12 * h.z);
      float d = length(p - centre) - r;
      cover = max(cover, clamp(0.5 - d * uDpr, 0.0, 1.0));
    }
  }
  outColor = vec4(mix(uPaper, uInk, cover), 1.0);
}`;

export default shaderKind({
  fragment,
  load: async () => ({ uBlue: { image: blueNoiseCanvas(), filter: 'nearest', wrap: 'repeat' } }),
  uniforms: (o) => ({
    uInk: rgb(String(o.ink)),
    uPaper: rgb(String(o.paper)),
    uDot: Number(o.dot),
    uAngle: (Number(o.angle) * Math.PI) / 180,
    uRadial: o.shape === 'radial' ? 1 : 0,
    uContrast: Number(o.contrast),
  }),
});
