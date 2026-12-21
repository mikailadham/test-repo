/**
 * The shape of the liquid's front edge, shared by the WebGL and SVG renderers and the
 * clip-path on the real HTML, so all three line up exactly.
 *
 * Positions are measured in two axes: `along` is the distance from the edge the liquid comes
 * in from (0 at that edge, `length` at the far side), and `side` runs along that edge. The
 * front is a sum of four sine waves across `side` that drift with time, so it rolls and wobbles.
 */

/** The edge the liquid pours in from. */
export type Edge = 'top' | 'bottom' | 'left' | 'right';

export interface Box {
  width: number;
  height: number;
  edge: Edge;
}

/** Four sine terms: wavenumber (rad/px), speed (rad/s), weight (they sum to 1) and phase. */
export interface Wave {
  k: [number, number, number, number];
  w: [number, number, number, number];
  a: [number, number, number, number];
  p: [number, number, number, number];
}

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const sign = () => (Math.random() < 0.5 ? -1 : 1);

/** True when the front runs from top to bottom (the liquid moves sideways). */
export const horizontal = (edge: Edge) => edge === 'left' || edge === 'right';
/** Distance the front travels to cross the box. */
export const travel = (box: Box) => (horizontal(box.edge) ? box.width : box.height);
/** Length of the front. */
export const span = (box: Box) => (horizontal(box.edge) ? box.height : box.width);

/** A new random front for a box. `wobble` 0–2 scales how fast it rolls. */
export function makeWave(box: Box, wobble = 1): Wave {
  const s = Math.max(1, span(box));
  // Wavelengths across the front: a slow lean, two rolling waves and a fine ripple.
  const across = [rand(0.35, 0.6), rand(1.2, 1.8), rand(2.6, 3.6), rand(5.5, 7.5)];
  const weights = [0.42, 0.33, 0.17, 0.08];
  const speeds = [rand(0.5, 0.9), rand(1.5, 2.3), rand(2.8, 3.8), rand(5, 7)];
  return {
    k: across.map((n) => (n * Math.PI * 2) / s) as Wave['k'],
    w: speeds.map((v) => v * wobble * sign()) as Wave['w'],
    a: weights as Wave['a'],
    p: across.map(() => rand(0, Math.PI * 2)) as Wave['p'],
  };
}

/** The wave at `side`, about -1 to 1. */
export function waveAt(wave: Wave, side: number, t: number) {
  let v = 0;
  for (let i = 0; i < 4; i++) v += wave.a[i] * Math.sin(wave.k[i] * side + wave.w[i] * t + wave.p[i]);
  return v;
}

/** Slope of the wave along `side` (per px). */
export function waveSlope(wave: Wave, side: number, t: number) {
  let v = 0;
  for (let i = 0; i < 4; i++) v += wave.a[i] * wave.k[i] * Math.cos(wave.k[i] * side + wave.w[i] * t + wave.p[i]);
  return v;
}

/** Where the front is at one moment: `base` + `amp` × wave, in px from the edge. */
export interface FrontState {
  wave: Wave;
  t: number;
  base: number;
  amp: number;
}

export const frontAt = (f: FrontState, side: number) => f.base + f.amp * waveAt(f.wave, side, f.t);

/** Box coordinates (px from the top left) from along/side. */
export function toXY(box: Box, along: number, side: number): [number, number] {
  switch (box.edge) {
    case 'top':
      return [side, along];
    case 'bottom':
      return [side, box.height - along];
    case 'left':
      return [along, side];
    case 'right':
      return [box.width - along, side];
  }
}

/** Along/side from box coordinates. */
export function toAS(box: Box, x: number, y: number): [number, number] {
  switch (box.edge) {
    case 'top':
      return [y, x];
    case 'bottom':
      return [box.height - y, x];
    case 'left':
      return [x, y];
    case 'right':
      return [box.width - x, y];
  }
}

/** Signed distance (px) from a point to the front: negative on the wet side. */
export function frontDistance(box: Box, f: FrontState, x: number, y: number) {
  const [along, side] = toAS(box, x, y);
  const slope = f.amp * waveSlope(f.wave, side, f.t);
  return (along - frontAt(f, side)) / Math.sqrt(1 + slope * slope);
}

/** Points along the front, from one end of the edge to the other. `offset` moves it (+ = drier). */
export function frontPoints(box: Box, f: FrontState, steps: number, offset = 0): [number, number][] {
  const s = span(box);
  const len = travel(box);
  const points: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const side = -2 + ((s + 4) * i) / steps;
    const along = Math.min(Math.max(frontAt(f, side) + offset, -2), len + 2);
    points.push(toXY(box, along, side));
  }
  return points;
}

const px = (n: number) => `${Math.round(n * 10) / 10}px`;

/**
 * A clip-path polygon for the wet side (from the edge up to the front) or the dry side (from
 * the front to the far side). `inset` pulls the wet side in by a pixel or two, so the HTML
 * never peeks out past the drawn edge of the liquid.
 */
export function clipPolygon(box: Box, f: FrontState, side: 'wet' | 'dry', steps = 64, inset = 1.5) {
  const len = travel(box);
  const s = span(box);
  const points = frontPoints(box, f, steps, side === 'wet' ? -inset : inset);
  const back = side === 'wet' ? -4 : len + 4;
  const start = toXY(box, back, -2);
  const end = toXY(box, back, s + 2);
  const all = [start, ...points, end];
  return `polygon(${all.map(([x, y]) => `${px(x)} ${px(y)}`).join(', ')})`;
}
