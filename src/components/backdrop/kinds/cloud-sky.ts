import { noise, prelude, rgb } from '../../../lib/gl/glsl';
import { shaderKind } from './shared';

/** 34. Cloud sky: a sky gradient with warped-noise clouds, lit from the sun's side. */
const fragment = /* glsl */ `${prelude}${noise}
uniform vec3 uTop;
uniform vec3 uLow;
uniform vec3 uLit;
uniform vec3 uShade;
uniform float uCover;
uniform float uSoft;

float density(vec2 p) {
  float y = p.y / uResolution.y;
  vec2 q = p / vec2(430.0, 320.0) * (0.8 + y * 0.7);
  q.x += uTime * 0.02;
  vec2 w = vec2(fbm(q * 0.8, 3, seedInt() + 3), fbm(q * 0.8, 3, seedInt() + 4));
  // Billows: folded noise gives rounded, heaped edges.
  float billow = 0.0;
  float amp = 0.5;
  vec2 b = q * 1.6 + w;
  for (int i = 0; i < 4; i++) {
    billow += amp * (1.0 - abs(gnoise(b, seedInt() + 20 + i)));
    b *= 2.03;
    amp *= 0.5;
  }
  float n = fbm(q + w * 0.55, 5, seedInt()) + (billow - 0.6) * 0.35;
  float c = mix(0.32, -0.3, uCover);
  return smoothstep(c, c + 0.06 + uSoft * 0.4, n) * (1.0 - smoothstep(0.8, 1.05, y) * 0.5);
}

void main() {
  vec2 p = fragPx();
  float y = p.y / uResolution.y;
  vec3 sky = mix(uTop, uLow, smoothstep(0.0, 1.0, y));
  float d = density(p);
  float toward = density(p + vec2(-20.0, -28.0) * (1.0 + uSoft));
  float s = clamp(1.0 - toward * 0.8 + d * 0.2, 0.0, 1.0);
  vec3 cloud = mix(uShade, uLit, s);
  vec3 col = mix(sky, cloud, d * 0.94);
  col += grain(2) * 0.012;
  outColor = vec4(col, 1.0);
}`;

const LIGHT: Record<string, { top: string; low: string; lit: string; shade: string }> = {
  day: { top: '#3f86d4', low: '#a9d3f2', lit: '#ffffff', shade: '#b4c3d8' },
  golden: { top: '#5a7fc0', low: '#f6c58c', lit: '#fff1d8', shade: '#a68aa4' },
  dusk: { top: '#26285e', low: '#e48a8e', lit: '#f6b2a2', shade: '#4a3c6c' },
};

export default shaderKind({
  fragment,
  uniforms: (o) => {
    const l = LIGHT[String(o.time)] ?? LIGHT.day;
    return {
      uTop: rgb(l.top),
      uLow: rgb(l.low),
      uLit: rgb(l.lit),
      uShade: rgb(l.shade),
      uCover: Number(o.cover),
      uSoft: Number(o.softness),
    };
  },
  animating: (o) => Number(o.drift) > 0,
  rate: (o) => Number(o.drift) * 3,
});
