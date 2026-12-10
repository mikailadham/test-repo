import { prelude, rgb } from '../../../lib/gl/glsl';
import { shaderKind, SOURCE_GLSL, sourceUniforms } from './shared';

/**
 * 28. Halftone: dots on a rotated screen, sized by the tone under each one. Each pixel checks
 * the dots of its own cell and the eight around it, since dark dots spill over their cell.
 * One ink, two inks (dark plus a warm accent for the mid-tones), or four CMYK screens.
 */
const fragment = /* glsl */ `${prelude}${SOURCE_GLSL}
uniform int uMode;
uniform int uShape;
uniform float uCell;
uniform float uAngle;
uniform vec3 uInk;
uniform vec3 uPaper;
uniform vec3 uAccent;

float channel(vec3 c, int ch) {
  float l = toneOf(c);
  c = stretched(c);
  if (ch == 0) return 1.0 - l;
  if (ch == 4) return clamp((1.0 - l) * 1.5 - 0.6, 0.0, 1.0);
  if (ch == 5) return clamp((1.0 - l) * 1.1, 0.0, 1.0) * 0.8;
  // CMYK with the grey part taken by the black ink.
  float k = 1.0 - max(c.r, max(c.g, c.b));
  vec3 cmy = (1.0 - c - k) / max(1.0 - k, 1e-3);
  if (ch == 1) return cmy.r;
  if (ch == 2) return cmy.g;
  if (ch == 3) return cmy.b;
  return k;
}

float boost(vec2 at) {
  vec2 d = (at - uPointer.xy) / 170.0;
  return uPointer.z * 0.55 * exp(-dot(d, d));
}

float screen(vec2 p, float angle, int ch) {
  vec2 q = rotate2(p, -angle);
  vec2 id = floor(q / uCell);
  float cover = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 centreQ = (id + vec2(i, j) + 0.5) * uCell;
      vec2 centreP = rotate2(centreQ, angle);
      float dark = clamp(channel(sourceAt(centreP), ch) + boost(centreP), 0.0, 1.0);
      vec2 local = q - centreQ;
      float d;
      if (uShape == 0) d = length(local) - sqrt(dark) * uCell * 0.72;
      else if (uShape == 1) d = max(abs(local.x), abs(local.y)) - sqrt(dark) * uCell * 0.5;
      else d = abs(local.y) - dark * uCell * 0.5;
      cover = max(cover, clamp(0.5 - d * uDpr, 0.0, 1.0));
    }
  }
  return cover;
}

void main() {
  vec2 p = fragPx();
  vec3 col;
  if (uMode == 0) {
    col = mix(uPaper, uInk, screen(p, uAngle, 0));
  } else if (uMode == 1) {
    col = uPaper;
    col = mix(col, col * uAccent, screen(p, uAngle + 0.5236, 5));
    col = mix(col, uInk, screen(p, uAngle, 4));
  } else {
    float base = uAngle - 0.7854;
    col = uPaper;
    col = mix(col, col * vec3(1.0, 0.93, 0.1), screen(p, base, 3));
    col = mix(col, col * vec3(0.0, 0.66, 0.93), screen(p, base + 0.2618, 1));
    col = mix(col, col * vec3(0.93, 0.16, 0.55), screen(p, base + 1.309, 2));
    col = mix(col, uInk, screen(p, base + 0.7854, 6));
  }
  outColor = vec4(col, 1.0);
}`;

const MODES = ['mono', 'duotone', 'cmyk'];
const SHAPES = ['circle', 'square', 'line'];

export default shaderKind({
  fragment,
  load: (o, env) => sourceUniforms(env, String(o.source)),
  reloadOn: ['source'],
  uniforms: (o) => ({
    uMode: Math.max(0, MODES.indexOf(String(o.mode))),
    uShape: Math.max(0, SHAPES.indexOf(String(o.shape))),
    uCell: Number(o.cell),
    uAngle: (Number(o.angle) * Math.PI) / 180,
    uInk: rgb(String(o.ink)),
    uPaper: rgb(String(o.paper)),
    uAccent: rgb('#e4572e'),
  }),
  pointer: (o) => !!o.pointer,
});
