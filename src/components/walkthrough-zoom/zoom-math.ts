/**
 * The geometry of the walkthrough zoom, shared by the server render (first frame)
 * and the script. Units: a scene is the stage itself, 1 × 1, centred on 0.
 *
 * Scene i + 1 sits in a window inside scene i: `size` times as large, centred at
 * `at[i]` (an offset from scene i's centre). At progress p = i scene i fills the
 * stage; between i and i + 1 the view zooms by 1 / size around the one point that
 * stays put, so the next scene grows until it fills the stage exactly.
 */

export type Point = [number, number];

/** Defaults for the options the server render needs too (kept here so it needn't load the script). */
export const zoomDefaults = {
  windowSize: 0.3,
  radius: 18,
  snap: true,
};

export interface ZoomFrame {
  /** Progress, 0 … scenes − 1. */
  p: number;
  /** The scene that covers the stage now (the one being zoomed through). */
  k: number;
  /** How far from scene k to k + 1, 0 … 1. */
  f: number;
  scale: number[];
  x: number[];
  y: number[];
}

export interface SceneLook {
  /** Behind the current scene or too small to see. */
  hidden: boolean;
  transform: string;
  opacity: number;
  /** Corner radius in the scene's own pixels (it's scaled with the scene). */
  radius: number;
  shadow: string;
  /** Opacity of the scene's text. */
  copy: number;
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Window size as a share of the stage, kept where it still looks like a window. */
export function windowScale(size: number): number {
  return clamp(size, 0.15, 0.6);
}

/**
 * Where the next scene's window sits, from `[x%, y%]` (its centre, measured from the
 * top left). Kept inside the scene with a small margin.
 */
export function windowOffset(at: Point | undefined, size: number): Point {
  const [x, y] = at ?? [50, 50];
  const limit = (1 - size) / 2 - 0.02;
  const off = (v: number) => clamp((Number.isFinite(v) ? v : 50) / 100 - 0.5, -limit, limit);
  return [off(x), off(y)];
}

export function zoomFrame(p: number, at: Point[], size: number): ZoomFrame {
  const n = at.length;
  p = clamp(p, 0, n - 1);
  const k = Math.max(0, Math.min(Math.floor(p), n - 2));
  const f = n > 1 ? p - k : 0;
  const scale = new Array<number>(n).fill(0);
  const x = new Array<number>(n).fill(0);
  const y = new Array<number>(n).fill(0);

  // Scene k zooms around the fixed point of the step from k to k + 1:
  // the point c with c = at + size · c, so c = at / (1 − size).
  const s = Math.pow(size, -f);
  const [ax, ay] = at[k];
  scale[k] = s;
  x[k] = (ax / (1 - size)) * (1 - s);
  y[k] = (ay / (1 - size)) * (1 - s);

  // A point q of scene j + 1 is at at[j] + size · q in scene j.
  for (let j = k + 1; j < n; j++) {
    scale[j] = scale[j - 1] * size;
    x[j] = x[j - 1] + scale[j - 1] * at[j - 1][0];
    y[j] = y[j - 1] + scale[j - 1] * at[j - 1][1];
  }
  for (let j = k - 1; j >= 0; j--) {
    scale[j] = scale[j + 1] / size;
    x[j] = x[j + 1] - scale[j] * at[j][0];
    y[j] = y[j + 1] - scale[j] * at[j][1];
  }
  return { p, k, f, scale, x, y };
}

/**
 * How scene j looks in a frame. `radius` is the corner radius (in screen pixels) of a
 * scene while it's a window; it goes to 0 as the scene grows to fill the stage.
 */
export function sceneLook(frame: ZoomFrame, j: number, size: number, radius: number): SceneLook {
  const s = frame.scale[j];
  // Scenes before k are under scene k, which always covers the stage.
  const hidden = j < frame.k || s < 0.012;
  // 1 while the scene is a window (or smaller), 0 once it fills the stage.
  const w = s < 1 ? clamp((1 - s) / (1 - size)) : 0;
  const shadow =
    w > 0.001
      ? `0 ${((22 * w) / s).toFixed(2)}px ${((60 * w) / s).toFixed(2)}px rgb(0 0 0 / ${(0.55 * w).toFixed(3)}), ` +
        `0 0 0 ${(1 / s).toFixed(3)}px rgb(255 255 255 / ${(0.22 * w).toFixed(3)})`
      : 'none';
  // The scene being zoomed through darkens as its window closes in.
  const opacity = j === frame.k ? 1 - 0.7 * smooth(0.45, 1, frame.f) : 1;
  // Text shows only around its own scene: it fades in on the way in and out quickly on the way past.
  const d = frame.p - j;
  const copy = d >= 0 ? 1 - smooth(0, 0.22, d) : 1 - smooth(0, 0.35, -d);
  return {
    hidden,
    transform: `translate(${(frame.x[j] * 100).toFixed(4)}%, ${(frame.y[j] * 100).toFixed(4)}%) scale(${s.toFixed(6)})`,
    opacity: hidden ? 0 : opacity,
    // Windows inside windows get smaller corners too, so they don't turn into pills.
    radius: (radius * w * Math.min(1, s / size)) / s,
    shadow,
    copy: hidden ? 0 : copy,
  };
}
