/**
 * Shared GLSL for the shader backgrounds. Every fragment shader starts with `prelude`,
 * then adds the pieces it needs. All hashing is integer-based (PCG), so the same seed
 * gives the same picture on every GPU, and noise can repeat with a period for seamless tiles.
 */

export const prelude = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uResolution;
uniform float uDpr;
uniform float uTime;
uniform float uSeed;
uniform vec3 uPointer;
in vec2 vUv;
out vec4 outColor;

/** This pixel in CSS pixels, from the top left. */
vec2 fragPx() {
  return vec2(gl_FragCoord.x, uResolution.y * uDpr - gl_FragCoord.y) / uDpr;
}

uvec3 pcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
/** Three random numbers in 0–1 for an integer cell and a seed. */
vec3 hash3(ivec2 cell, int seed) {
  return vec3(pcg3d(uvec3(ivec3(cell, seed)))) * (1.0 / 4294967295.0);
}
float hash1(ivec2 cell, int seed) { return hash3(cell, seed).x; }
int seedInt() { return int(uSeed); }

/** Per-device-pixel grain, -0.5 to 0.5. */
float grain(int salt) {
  return hash1(ivec2(gl_FragCoord.xy), seedInt() * 7 + salt) - 0.5;
}

vec2 rotate2(vec2 p, float a) {
  float c = cos(a), s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`;

/**
 * Gradient noise, -1 to 1. With `period` above zero it repeats every `period` units,
 * so a texture made from it tiles without a seam. `fbm` adds octaves (and doubles the period).
 */
export const noise = /* glsl */ `
ivec2 wrapCell(ivec2 c, vec2 period) {
  if (period.x <= 0.0) return c;
  return ivec2(mod(vec2(c), period));
}
vec2 gradientAt(ivec2 c, int s) {
  float a = hash1(c, s) * 6.28318530718;
  return vec2(cos(a), sin(a));
}
float gnoise(vec2 p, vec2 period, int s) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  ivec2 c = ivec2(i);
  float a = dot(gradientAt(wrapCell(c, period), s), f);
  float b = dot(gradientAt(wrapCell(c + ivec2(1, 0), period), s), f - vec2(1.0, 0.0));
  float d = dot(gradientAt(wrapCell(c + ivec2(0, 1), period), s), f - vec2(0.0, 1.0));
  float e = dot(gradientAt(wrapCell(c + ivec2(1, 1), period), s), f - vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(d, e, u.x), u.y) * 1.4142;
}
float gnoise(vec2 p, int s) { return gnoise(p, vec2(0.0), s); }
float fbm(vec2 p, vec2 period, int octaves, int s) {
  float sum = 0.0, amp = 0.5, norm = 0.0;
  for (int o = 0; o < 8; o++) {
    if (o >= octaves) break;
    sum += amp * gnoise(p, period, s + o * 131);
    norm += amp;
    p *= 2.0;
    period *= 2.0;
    amp *= 0.5;
  }
  return sum / norm;
}
float fbm(vec2 p, int octaves, int s) { return fbm(p, vec2(0.0), octaves, s); }
`;

/** Map 0–1 through up to eight colour stops (`uStops`, `uStopAt`, `uStopCount`). */
export const gradientMap = /* glsl */ `
uniform vec3 uStops[8];
uniform float uStopAt[8];
uniform int uStopCount;
vec3 gradientMap(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c = uStops[0];
  for (int i = 1; i < 8; i++) {
    if (i >= uStopCount) break;
    float a = uStopAt[i - 1], b = uStopAt[i];
    c = mix(c, uStops[i], smoothstep(a, b, t) * step(a, t));
  }
  return c;
}
`;

/** Ordered dither thresholds, 0–1. */
export const bayer = /* glsl */ `
float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }
`;

/** A colour as three numbers 0–1 (sRGB, as CSS has it), for a vec3 uniform. */
export function rgb(hex: string): [number, number, number] {
  let h = hex.trim().replace('#', '');
  if (h.length === 3)
    h = h
      .split('')
      .map((c) => c + c)
      .join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return [0, 0, 0];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Uniforms for `gradientMap`: stops spread evenly unless positions are given. */
export function stops(colors: string[], at?: number[]) {
  const list = colors.slice(0, 8);
  const flat: number[] = [];
  const positions: number[] = [];
  list.forEach((c, i) => {
    flat.push(...rgb(c));
    positions.push(at?.[i] ?? (list.length === 1 ? 0 : i / (list.length - 1)));
  });
  while (positions.length < 8) {
    flat.push(0, 0, 0);
    positions.push(1);
  }
  return { uStops: flat, uStopAt: positions, uStopCount: list.length };
}
