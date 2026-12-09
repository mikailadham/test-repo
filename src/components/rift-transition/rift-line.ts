/** A point on the tear, in percent of the box: x from 0 to 100, y from 0 to 100. */
export type RiftPoint = [number, number];

export interface RiftLineOptions {
  /** Number of corners along the tear. */
  points: number;
  /** Height difference between the left and right ends, in percent (random sign). */
  tilt: number;
  /** How jagged it is: largest step up or down, in percent. */
  jag: number;
  /** Middle height of the tear, in percent from the top. */
  middle: number;
}

const defaults: RiftLineOptions = { points: 16, tilt: 14, jag: 5, middle: 50 };

/** A new random jagged line across the box, from x = 0 to x = 100. Different every call. */
export function makeRiftLine(options: Partial<RiftLineOptions> = {}, random: () => number = Math.random): RiftPoint[] {
  const { points, tilt, jag, middle } = { ...defaults, ...options };
  const slope = (random() * 2 - 1) * tilt;
  const line: RiftPoint[] = [];
  let sign = random() < 0.5 ? -1 : 1;
  for (let k = 0; k < points; k++) {
    const t = k / (points - 1);
    // Uneven spacing, but the ends stay on the edges.
    const x = k === 0 || k === points - 1 ? t * 100 : (t + ((random() - 0.5) * 0.6) / (points - 1)) * 100;
    // Alternate up and down by a random amount, so it reads as torn, not wavy.
    sign = random() < 0.8 ? -sign : sign;
    const y = middle + slope * (t - 0.5) + sign * jag * (0.25 + random() * 0.75);
    line.push([round(x), round(y)]);
  }
  return line;
}

const round = (n: number) => Math.round(n * 100) / 100;
const pt = ([x, y]: RiftPoint) => `${round(x)}% ${round(y)}%`;

/** Polygon for the part of the box above the line, as a CSS `polygon()`. */
export function topPolygon(line: RiftPoint[]): string {
  return `polygon(0% 0%, 100% 0%, ${[...line].reverse().map(pt).join(', ')})`;
}

/** Polygon for the part of the box below the line. */
export function bottomPolygon(line: RiftPoint[]): string {
  return `polygon(${line.map(pt).join(', ')}, 100% 100%, 0% 100%)`;
}

/** The lowest and highest point of the line, in percent. */
export function lineExtent(line: RiftPoint[]) {
  const ys = line.map(([, y]) => y);
  return { min: Math.min(...ys), max: Math.max(...ys) };
}

/**
 * One polygon covering the whole box except a gap around the line. `gap(x)` gives
 * how far each side has pulled back at x (percent). With a gap of 0 everywhere it
 * covers the whole box. All shapes from one line have the same number of corners,
 * so CSS can animate between them.
 */
export function gapPolygon(line: RiftPoint[], gap: (x: number) => number): string {
  const up = [...line].reverse().map(([x, y]) => pt([x, y - gap(x)]));
  const down = line.map(([x, y]) => pt([x, y + gap(x)]));
  return `polygon(0% 0%, 100% 0%, ${up.join(', ')}, ${down.join(', ')}, 100% 100%, 0% 100%)`;
}
