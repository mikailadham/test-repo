import {
  BufferGeometry,
  Color,
  IcosahedronGeometry,
  LinearSRGBColorSpace,
  Mesh,
  SphereGeometry,
  TorusGeometry,
  TorusKnotGeometry,
  Vector3,
} from 'three';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';

/** A colour for the particles: one CSS colour, a gradient from bottom to top, or (images) the picture's colours. */
export type ShapeColor = string | [string, string] | 'image';

export type ShapeSpec =
  | { type: 'text'; text: string; label?: string; font?: string; color?: ShapeColor }
  | { type: 'image'; src: string; label: string; color?: ShapeColor }
  | {
      type: 'model';
      model: 'torusKnot' | 'sphere' | 'torus' | 'icosahedron' | 'wave';
      label: string;
      color?: ShapeColor;
    };

export interface SampledShape {
  /** x, y, z for each particle, centred, fitted into about 3.4 × 2.2 units. */
  positions: Float32Array;
  /** r, g, b (0–1) for each particle. */
  colors: Float32Array;
}

export const BOX_W = 3.4;
export const BOX_H = 2.2;

export function shapeLabel(spec: ShapeSpec): string {
  return spec.type === 'text' ? (spec.label ?? spec.text) : spec.label;
}

/** Sample `count` points from a shape. Points come in random order, so any first part is an even sample. */
export async function sampleShape(spec: ShapeSpec, count: number): Promise<SampledShape> {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  let pixelColors: Float32Array | null = null;

  if (spec.type === 'text') await sampleText(spec.text, spec.font, count, positions);
  else if (spec.type === 'image') pixelColors = await sampleImage(spec.src, count, positions);
  else sampleModel(spec.model, count, positions);

  fit(positions);
  paint(spec.color ?? defaultColor(spec), positions, colors, pixelColors);
  return { positions, colors };
}

function defaultColor(spec: ShapeSpec): ShapeColor {
  if (spec.type === 'image') return 'image';
  return ['#ff5c39', '#ffd8a8'];
}

// ---- Text: the pixels of the words drawn on a canvas ------------------------

async function sampleText(text: string, font: string | undefined, count: number, out: Float32Array) {
  const family = font ?? `"Instrument Serif", Georgia, serif`;
  const size = 220;
  const fontString = `${size}px ${family}`;
  try {
    await document.fonts.load(fontString, text);
  } catch {
    // Use whatever font is available.
  }
  const lines = text.split('\n');
  const measure = document.createElement('canvas').getContext('2d')!;
  measure.font = fontString;
  const width = Math.ceil(Math.max(...lines.map((l) => measure.measureText(l).width))) + 40;
  const lineHeight = size * 1.05;
  const height = Math.ceil(lineHeight * lines.length) + 40;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.font = fontString;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => ctx.fillText(line, width / 2, 20 + lineHeight * (i + 0.5)));

  const { data } = ctx.getImageData(0, 0, width, height);
  const filled: number[] = [];
  for (let i = 0; i < width * height; i++) if (data[i * 4 + 3] > 128) filled.push(i);
  if (!filled.length) filled.push(Math.floor((width * height) / 2));

  for (let k = 0; k < count; k++) {
    const p = filled[Math.floor(Math.random() * filled.length)];
    out[k * 3] = (p % width) + Math.random();
    out[k * 3 + 1] = -(Math.floor(p / width) + Math.random());
    out[k * 3 + 2] = (Math.random() - 0.5) * 18; // a little depth, so it reads as 3D when it turns
  }
}

// ---- Image: more particles where the picture is brighter ------------------

async function sampleImage(src: string, count: number, out: Float32Array): Promise<Float32Array> {
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
  await img.decode();
  const scale = Math.min(1, 360 / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);

  const colors = new Float32Array(count * 3);
  let k = 0;
  let tries = 0;
  while (k < count && tries < count * 60) {
    tries++;
    const x = Math.random() * width;
    const y = Math.random() * height;
    const i = (Math.floor(y) * width + Math.floor(x)) * 4;
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;
    const a = data[i + 3] / 255;
    const light = (0.2126 * r + 0.7152 * g + 0.0722 * b) * a;
    // Keep a point with a chance that grows with brightness, so dark areas stay sparse.
    if (Math.random() > 0.06 + light * light * 0.94) continue;
    out[k * 3] = x;
    out[k * 3 + 1] = -y;
    out[k * 3 + 2] = light * 40; // brighter parts stand forward
    colors[k * 3] = r;
    colors[k * 3 + 1] = g;
    colors[k * 3 + 2] = b;
    k++;
  }
  // If the picture is very dark, fill the rest evenly.
  for (; k < count; k++) {
    out[k * 3] = Math.random() * width;
    out[k * 3 + 1] = -Math.random() * height;
    out[k * 3 + 2] = 0;
    colors.set([0.3, 0.3, 0.3], k * 3);
  }
  return colors;
}

// ---- 3D: points on the surface of a mesh -------------------------------

function sampleModel(model: string, count: number, out: Float32Array) {
  if (model === 'wave') {
    // A rippled sheet, seen from slightly above.
    for (let k = 0; k < count; k++) {
      const x = (Math.random() - 0.5) * 3.4;
      const z = (Math.random() - 0.5) * 3.4;
      const y = Math.sin(x * 2.2) * 0.25 + Math.cos(z * 2.6 + x) * 0.2;
      // Tilt toward the camera.
      out[k * 3] = x;
      out[k * 3 + 1] = y * 0.9 - z * 0.42;
      out[k * 3 + 2] = z * 0.9 + y * 0.42;
    }
    return;
  }
  let geometry: BufferGeometry;
  if (model === 'sphere') geometry = new SphereGeometry(1, 96, 48);
  else if (model === 'torus') geometry = new TorusGeometry(0.9, 0.38, 48, 160);
  else if (model === 'icosahedron') geometry = new IcosahedronGeometry(1.1, 0);
  else geometry = new TorusKnotGeometry(0.8, 0.26, 240, 32);
  const mesh = new Mesh(geometry);
  const sampler = new MeshSurfaceSampler(mesh).build();
  const p = new Vector3();
  for (let k = 0; k < count; k++) {
    sampler.sample(p);
    out[k * 3] = p.x;
    out[k * 3 + 1] = p.y;
    out[k * 3 + 2] = p.z;
  }
  geometry.dispose();
}

// ---- Shared ----------------------------------------------------------------

/** Centre the points and scale them to fit the shared box. */
function fit(points: Float32Array) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let sumZ = 0;
  const n = points.length / 3;
  for (let k = 0; k < n; k++) {
    const x = points[k * 3];
    const y = points[k * 3 + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    sumZ += points[k * 3 + 2];
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const cz = sumZ / n;
  const s = Math.min(BOX_W / Math.max(maxX - minX, 1e-6), BOX_H / Math.max(maxY - minY, 1e-6));
  for (let k = 0; k < n; k++) {
    points[k * 3] = (points[k * 3] - cx) * s;
    points[k * 3 + 1] = (points[k * 3 + 1] - cy) * s;
    points[k * 3 + 2] = (points[k * 3 + 2] - cz) * s;
  }
}

function paint(color: ShapeColor, positions: Float32Array, out: Float32Array, pixels: Float32Array | null) {
  if (color === 'image' && pixels) {
    out.set(pixels);
    return;
  }
  const [a, b] = Array.isArray(color) ? color : color === 'image' ? ['#f1ede6', '#f1ede6'] : [color, color];
  // Read the CSS colours as they are (no conversion to linear), because the shader
  // passes colours straight to the screen.
  const ca = new Color().setStyle(a, LinearSRGBColorSpace);
  const cb = new Color().setStyle(b, LinearSRGBColorSpace);
  const c = new Color();
  const n = positions.length / 3;
  for (let k = 0; k < n; k++) {
    // Bottom to top, with a little noise so the gradient doesn't band.
    const t = Math.min(1, Math.max(0, (positions[k * 3 + 1] + BOX_H / 2) / BOX_H + (Math.random() - 0.5) * 0.15));
    c.copy(ca).lerp(cb, t);
    out[k * 3] = c.r;
    out[k * 3 + 1] = c.g;
    out[k * 3 + 2] = c.b;
  }
}
