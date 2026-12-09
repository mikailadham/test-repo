import { BufferAttribute, BufferGeometry } from 'three';

/**
 * UV scale and offset that make a texture fill a box the way CSS `object-fit: cover`
 * does (centred). Use in a shader as `uv * cover.xy + cover.zw`.
 */
export function coverUv(boxWidth: number, boxHeight: number, imageWidth: number, imageHeight: number) {
  const box = boxWidth / boxHeight;
  const image = imageWidth / imageHeight;
  const sx = Math.min(1, box / image);
  const sy = Math.min(1, image / box);
  return [sx, sy, 0.5 - sx / 2, 0.5 - sy / 2] as const;
}

/**
 * One triangle that covers the whole screen, in clip space, with UVs from 0 to 1
 * across the visible part. Cheaper than a two-triangle quad and has no diagonal seam.
 */
export function fullScreenTriangle(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  return geometry;
}

/** Load and decode an image, ready to upload as a texture. */
export async function loadImage(src: string, crossOrigin?: string | null): Promise<HTMLImageElement> {
  const img = new Image();
  if (crossOrigin) img.crossOrigin = crossOrigin;
  img.decoding = 'async';
  img.src = src;
  await img.decode();
  return img;
}

/** 2D simplex noise for shaders (Ashima Arts / Stefan Gustavson, MIT). Returns about -1 to 1. */
export const simplexNoise2D = /* glsl */ `
vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}
`;
