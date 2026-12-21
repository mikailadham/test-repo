/**
 * The creatures: friendly made-up characters drawn from a few parts, all in a 200 × 200 box.
 * The renderer (FollowEyes.tsx) draws them as SVG; the core only needs what's written on the
 * eyes and paws as data attributes.
 */

export type Body = 'blob' | 'bean' | 'ghost' | 'box' | 'pear' | 'drop';
export type Topping = 'none' | 'ears' | 'antennae' | 'horns' | 'sprout' | 'tuft';

export interface CreatureSpec {
  /** Used in the accessible description, e.g. "Pim". */
  name: string;
  body: Body;
  color: string;
  /** A lighter patch on the tummy. */
  belly?: string;
  eyes: 1 | 2 | 3;
  /** 1 = normal. */
  eyeSize?: number;
  top?: Topping;
  /** Colour of antenna tips, horns and sprouts. */
  accent?: string;
  mouth?: 'smile' | 'grin' | 'tooth';
  cheeks?: boolean;
  spots?: boolean;
  feet?: boolean;
  /** Two paws that can come up and cover the eyes. */
  paws?: boolean;
  /** A few words for the description: "a round lilac creature with two antennae". */
  describe?: string;
}

export interface EyeGeom {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  /** Pupil radius. */
  pr: number;
}

export interface CreatureGeom {
  body: string;
  top: number;
  bottom: number;
  eyes: EyeGeom[];
  mouthY: number;
}

const BOTTOM = 192;

function ghostPath() {
  // A dome on top, three soft waves along the bottom.
  let d = 'M35,105 A65,65 0 0 1 165,105 L165,178';
  const waves = 4;
  const w = 130 / waves;
  for (let i = 0; i < waves; i++) {
    const x0 = 165 - i * w;
    d += ` Q${x0 - w / 4},${BOTTOM + 4} ${x0 - w / 2},${BOTTOM - 8} Q${x0 - (w * 3) / 4},${BOTTOM - 20} ${x0 - w},${178}`;
  }
  return `${d} Z`;
}

const BODIES: Record<Body, { d: string; top: number }> = {
  blob: {
    d: 'M18,124 C18,74 54,46 100,46 C146,46 182,74 182,124 C182,168 150,192 100,192 C50,192 18,168 18,124 Z',
    top: 46,
  },
  bean: {
    d: 'M42,88 A58,58 0 0 1 158,88 L158,152 A40,40 0 0 1 118,192 L82,192 A40,40 0 0 1 42,152 Z',
    top: 30,
  },
  ghost: { d: ghostPath(), top: 40 },
  box: {
    d: 'M62,52 L138,52 Q168,52 168,82 L168,162 Q168,192 138,192 L62,192 Q32,192 32,162 L32,82 Q32,52 62,52 Z',
    top: 52,
  },
  pear: {
    d: 'M100,38 C132,38 142,68 146,94 C152,120 182,132 182,160 C182,184 150,192 100,192 C50,192 18,184 18,160 C18,132 48,120 54,94 C58,68 68,38 100,38 Z',
    top: 38,
  },
  drop: {
    d: 'M100,22 C122,58 176,92 176,138 C176,172 142,192 100,192 C58,192 24,172 24,138 C24,92 78,58 100,22 Z',
    top: 22,
  },
};

export function geometry(spec: CreatureSpec): CreatureGeom {
  const { d, top } = BODIES[spec.body];
  const size = spec.eyeSize ?? 1;
  const eyeY = top + (BOTTOM - top) * (spec.body === 'drop' ? 0.5 : 0.4);
  let eyes: EyeGeom[];
  if (spec.eyes === 1) {
    const r = 31 * size;
    eyes = [{ cx: 100, cy: eyeY, rx: r, ry: r * 1.05, pr: r * 0.46 }];
  } else if (spec.eyes === 2) {
    const rx = 21 * size;
    const ry = 23 * size;
    const gap = rx + 7;
    eyes = [-1, 1].map((s) => ({ cx: 100 + s * gap, cy: eyeY, rx, ry, pr: rx * 0.5 }));
  } else {
    const small = 14 * size;
    const big = 18 * size;
    eyes = [
      { cx: 100 - (small + big + 5), cy: eyeY + 5, rx: small, ry: small * 1.08, pr: small * 0.5 },
      { cx: 100, cy: eyeY - 6, rx: big, ry: big * 1.08, pr: big * 0.5 },
      { cx: 100 + (small + big + 5), cy: eyeY + 5, rx: small, ry: small * 1.08, pr: small * 0.5 },
    ];
  }
  const lowest = Math.max(...eyes.map((e) => e.cy + e.ry));
  return { body: d, top, bottom: BOTTOM, eyes, mouthY: Math.min(BOTTOM - 22, lowest + 20) };
}

/** Darken (amount > 0) or lighten (amount < 0) a hex colour. */
export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) =>
    Math.round(amount >= 0 ? c * (1 - amount) : c + (255 - c) * -amount),
  );
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

export function describe(spec: CreatureSpec): string {
  return spec.describe ? `${spec.name}, ${spec.describe}` : spec.name;
}
