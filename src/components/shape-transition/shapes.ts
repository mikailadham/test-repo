/**
 * The shapes that grow out of a button, as SVG path data in pixels, for `clip-path: path()`.
 * Every shape is a list of segments around a unit outline, then scaled, turned and moved,
 * so the same code draws a thumbnail, each frame of a grow, and the keyframes of a page change.
 */

export type ShapeKind = 'circle' | 'rounded' | 'star' | 'blob';

export const SHAPES: ShapeKind[] = ['circle', 'rounded', 'star', 'blob'];

type Pt = [number, number];
/** A move to `start`, then cubic segments [c1, c2, end] (a line has its controls on the line). */
interface Outline {
  start: Pt;
  segs: [Pt, Pt, Pt][];
}

const K = 0.5523; // circle by four cubics

function line(a: Pt, b: Pt): [Pt, Pt, Pt] {
  return [
    [a[0] + (b[0] - a[0]) / 3, a[1] + (b[1] - a[1]) / 3],
    [a[0] + ((b[0] - a[0]) * 2) / 3, a[1] + ((b[1] - a[1]) * 2) / 3],
    b,
  ];
}

function circle(): Outline {
  return {
    start: [1, 0],
    segs: [
      [
        [1, K],
        [K, 1],
        [0, 1],
      ],
      [
        [-K, 1],
        [-1, K],
        [-1, 0],
      ],
      [
        [-1, -K],
        [-K, -1],
        [0, -1],
      ],
      [
        [K, -1],
        [1, -K],
        [1, 0],
      ],
    ],
  };
}

function rounded(): Outline {
  const c = 0.34; // corner radius, as a share of the half-size
  const e = 1 - c;
  const k = c * (1 - K);
  return {
    start: [-e, -1],
    segs: [
      line([-e, -1], [e, -1]),
      [
        [e + c - k, -1],
        [1, -1 + k],
        [1, -e],
      ],
      line([1, -e], [1, e]),
      [
        [1, e + c - k],
        [1 - k, 1],
        [e, 1],
      ],
      line([e, 1], [-e, 1]),
      [
        [-e - c + k, 1],
        [-1, 1 - k],
        [-1, e],
      ],
      line([-1, e], [-1, -e]),
      [
        [-1, -e - c + k],
        [-1 + k, -1],
        [-e, -1],
      ],
    ],
  };
}

function star(): Outline {
  const points: Pt[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 0.5 : 1;
    points.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return { start: points[0], segs: points.map((p, i) => line(p, points[(i + 1) % points.length])) };
}

/** A soft blob whose bumps drift with `t` (seconds), drawn through eight points. */
function blob(t: number): Outline {
  const n = 8;
  const pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = 1 + 0.12 * Math.sin(3 * a + 0.7 + t * 1.3) + 0.07 * Math.sin(2 * a + 2.1 - t * 1.7);
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  // Catmull-Rom through the points, as cubics.
  const segs = pts.map((p1, i): [Pt, Pt, Pt] => {
    const p0 = pts[(i - 1 + n) % n];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    return [
      [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6],
      [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6],
      p2,
    ];
  });
  return { start: pts[0], segs };
}

function outline(kind: ShapeKind, t: number): Outline {
  switch (kind) {
    case 'rounded':
      return rounded();
    case 'star':
      return star();
    case 'blob':
      return blob(t);
    default:
      return circle();
  }
}

/** How far in the outline comes at its nearest, so a grown shape is sure to cover a box. */
export const INNER: Record<ShapeKind, number> = { circle: 1, rounded: 1, star: 0.5, blob: 0.78 };

/** The radius at which each shape just fits in a box of half-size 1 (the blob bulges past 1). */
export const FIT: Record<ShapeKind, number> = { circle: 1, rounded: 1, star: 1, blob: 0.84 };

/** The shape that fits a w × h box, centred: what a thumbnail shows and where a grow starts. */
export function fitPlacement(kind: ShapeKind, w: number, h: number): Placement {
  return { cx: w / 2, cy: h / 2, r: (Math.min(w, h) / 2) * FIT[kind] };
}

const n = (v: number) => (Math.round(v * 10) / 10).toString();

export interface Placement {
  cx: number;
  cy: number;
  /** Radius in px (half the width for the rounded square). */
  r: number;
  /** Turn, in radians. */
  turn?: number;
  /** Time in seconds, for the blob's drift. */
  t?: number;
}

/** SVG path data for a shape placed in px. */
export function shapePath(kind: ShapeKind, { cx, cy, r, turn = 0, t = 0 }: Placement): string {
  const o = outline(kind, t);
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const at = ([x, y]: Pt) => `${n(cx + (x * cos - y * sin) * r)} ${n(cy + (x * sin + y * cos) * r)}`;
  let d = `M${at(o.start)}`;
  for (const [c1, c2, end] of o.segs) d += `C${at(c1)} ${at(c2)} ${at(end)}`;
  return `${d}Z`;
}

/** `clip-path` for the shape (or for everything but the shape, with `hole`) in a w × h box. */
export function shapeClip(kind: ShapeKind, place: Placement, box?: { width: number; height: number }) {
  const d = shapePath(kind, place);
  if (!box) return `path('${d}')`;
  // A rectangle round the box with the shape cut out of it.
  const { width: w, height: h } = box;
  return `path(evenodd, 'M-2 -2H${n(w + 2)}V${n(h + 2)}H-2Z${d}')`;
}

/** The radius at which the shape, centred on (cx, cy), covers the whole w × h box. */
export function coverRadius(kind: ShapeKind, cx: number, cy: number, w: number, h: number) {
  const far = Math.max(Math.hypot(cx, cy), Math.hypot(w - cx, cy), Math.hypot(cx, h - cy), Math.hypot(w - cx, h - cy));
  return (far + 4) / INNER[kind];
}
