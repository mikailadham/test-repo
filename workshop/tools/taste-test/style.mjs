/** Turns answers into a real style: hex colours that pass contrast, fonts, sizes and timings. */
import { contrast, FONTS } from '../../core/theme.mjs';
import { TOPICS } from './topics.mjs';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** OKLCH to hex. Colours the screen can't show lose colour, never lightness. */
export function oklch(l, c, h) {
  const at = (chroma) => {
    const a = chroma * Math.cos((h * Math.PI) / 180);
    const b = chroma * Math.sin((h * Math.PI) / 180);
    const [L, M, S] = [
      l + 0.3963377774 * a + 0.2158037573 * b,
      l - 0.1055613458 * a - 0.0638541728 * b,
      l - 0.0894841775 * a - 1.291485548 * b,
    ].map((v) => v ** 3);
    return [
      4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
      -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
      -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
    ];
  };
  let c2 = c;
  while (c2 > 0.001 && at(c2).some((v) => v < -0.0005 || v > 1.0005)) c2 *= 0.96;
  return `#${at(c2)
    .map((v) => {
      const x = clamp(v, 0, 1);
      return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055))
        .toString(16)
        .padStart(2, '0');
    })
    .join('')}`;
}

/** Moves the lightness away from the background until every `against` colour is far enough from it. */
function solve(l, c, h, against, want, up) {
  let hex;
  for (let v = l; v >= 0 && v <= 1; v += up ? 0.004 : -0.004) {
    hex = oklch(v, c, h);
    if (against.every((bg) => contrast(hex, bg) >= want)) return hex;
  }
  return up ? '#ffffff' : '#000000';
}

/** How light each one is on dark and light backgrounds, since on light the same hue has to be deeper. */
const ACCENTS = {
  orange: { hue: 36, c: 0.215, dark: 0.68, light: 0.56 },
  green: { hue: 152, c: 0.19, dark: 0.78, light: 0.5 },
  blue: { hue: 262, c: 0.21, dark: 0.68, light: 0.48 },
  pink: { hue: 356, c: 0.225, dark: 0.7, light: 0.54 },
};

/**
 * Five colours and an accent. Text is always at least 7:1, quiet text and the accent at least 4.5:1,
 * so a pair never comes down to which one is easier to read.
 */
export function palette({ mood, temp, contrast: strength, accent, surface }) {
  const dark = mood !== 'light';
  const tint = { warm: { h: 62, c: 0.72 }, cool: { h: 240, c: 0.78 } }[temp] ?? { h: 95, c: 0.25 };
  const k = { strong: 0, gentle: 1 }[strength] ?? 0.45;
  const mix = (a, b) => a + (b - a) * k;
  const tone = (l, c) => oklch(l, c * tint.c, tint.h);
  // Raised cards on a light page are nearly white. Flat blocks of colour need a bigger step.
  const lift = surface === 'lift' ? 0.045 : surface === 'flat' ? 0.05 : 0.035;
  const bg = dark ? tone(mix(0.155, 0.255), mix(0.022, 0.03)) : tone(mix(0.965, 0.915), mix(0.022, 0.03));
  const raised = dark
    ? tone(mix(0.155, 0.255) + lift, mix(0.026, 0.034))
    : surface === 'flat'
      ? tone(mix(0.965, 0.915) - 0.045, 0.036)
      : tone(Math.min(0.99, mix(0.965, 0.915) + 0.03), 0.012);
  const both = [bg, raised];
  const fg = dark
    ? solve(mix(0.975, 0.83), 0.014 * tint.c, tint.h, both, 7.6, true)
    : solve(mix(0.17, 0.33), 0.035 * tint.c, tint.h, both, 7.6, false);
  const muted = dark
    ? solve(mix(0.74, 0.68), 0.024 * tint.c, tint.h, both, 4.8, true)
    : solve(mix(0.47, 0.5), 0.034 * tint.c, tint.h, both, 4.8, false);
  const line = dark
    ? tone(mix(0.155, 0.255) + mix(0.17, 0.12), 0.024)
    : tone(mix(0.965, 0.915) - mix(0.15, 0.1), 0.028);
  const a = ACCENTS[accent];
  const main = a
    ? solve(dark ? a.dark : a.light, a.c, a.hue, both, 4.6, dark)
    : accent === 'none'
      ? fg
      : solve(dark ? 0.72 : 0.48, 0.05, tint.h, both, 4.6, dark); // Not decided yet: a quiet one.
  const onAccent = contrast('#0f0f0e', main) >= contrast('#ffffff', main) ? (dark ? bg : '#0f0f0e') : '#ffffff';
  return {
    scheme: dark ? 'dark' : 'light',
    bg,
    raised,
    fg,
    muted,
    line,
    accent: main,
    onAccent: contrast(onAccent, main) >= 4.5 ? onAccent : contrast('#0f0f0e', main) >= 4.5 ? '#0f0f0e' : '#ffffff',
  };
}

/** `font` is the name in core/theme.mjs. `em` evens out how big each font looks at the same size. */
export const HEADINGS = {
  elegant: { font: 'instrument', name: 'Instrument Serif', weight: 400, track: '-0.02em', lead: 0.98, em: 1.12 },
  chunky: { font: 'fraunces', name: 'Fraunces', weight: 700, track: '-0.03em', lead: 1, em: 0.94 },
  clean: { font: 'bricolage', name: 'Bricolage Grotesque', weight: 600, track: '-0.035em', lead: 0.98, em: 1 },
  loud: { font: 'anton', name: 'Anton', weight: 400, track: '0', lead: 1.02, em: 1.02, caps: true },
  code: { font: 'jetbrains', name: 'JetBrains Mono', weight: 500, track: '-0.055em', lead: 1.08, em: 0.8 },
};
/** Until they pick, headings use the same font as the text. */
const PLAIN = { font: 'inter', name: 'Inter', weight: 600, track: '-0.03em', lead: 1.02, em: 0.94 };

const EASE = {
  springy: 'cubic-bezier(0.34, 1.7, 0.5, 1)',
  smooth: 'cubic-bezier(0.22, 1, 0.36, 1)',
};

/** Everything a scene needs to draw itself. `values` holds an option for each topic, or null. */
export function makeStyle(values) {
  const v = Object.fromEntries(TOPICS.map((t) => [t.id, values[t.id] ?? null]));
  const head = HEADINGS[v.heading] ?? PLAIN;
  return {
    colours: palette(v),
    heading: { ...head, family: FONTS[head.font] },
    body: FONTS.inter,
    /** How many times bigger than the text the main heading is. */
    size: { big: 5.4, modest: 2.3 }[v.size] ?? 3.6,
    space: { airy: 1.55, tight: 0.62 }[v.space] ?? 1,
    radius: { sharp: 0, soft: 8, round: 22 }[v.corners] ?? 5,
    surface: v.surface ?? 'plain',
    layout: v.layout ?? 'calm',
    ms: { quick: 260, slow: 1100 }[v.speed] ?? 560,
    ease: EASE[v.bounce] ?? 'cubic-bezier(0.25, 1.1, 0.4, 1)',
    bounce: v.bounce ?? 'mid',
    amount: v.amount ?? 'mid',
    pace: v.pace ?? 'mid',
    grade: v.grade ?? 'natural',
    captions: v.captions ?? 'none',
    music: v.music ?? null,
  };
}

/** The same style, in the shape Workshop's own look takes. */
export function workshopTheme(values) {
  const s = makeStyle(values);
  const { onAccent: _drop, ...colours } = s.colours;
  return {
    ...colours,
    radius: { sharp: 0, soft: 10, round: 22 }[values.corners] ?? 8,
    body: 'inter',
    display: s.heading.font,
    bounce: { springy: 1, smooth: 0 }[values.bounce] ?? 0.3,
    speed: { quick: 1.6, slow: 0.6 }[values.speed] ?? 1,
  };
}
