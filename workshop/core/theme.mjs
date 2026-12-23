/** Workshop's look. It starts like the lab, and the taste test can change it. */
export const FONTS = {
  inter: "'Inter Variable', system-ui, sans-serif",
  instrument: "'Instrument Serif', Georgia, serif",
  system: 'system-ui, sans-serif',
  bricolage: "'Bricolage Grotesque Variable', system-ui, sans-serif",
  space: "'Space Grotesk Variable', system-ui, sans-serif",
  fraunces: "'Fraunces Variable', Georgia, serif",
  jetbrains: "'JetBrains Mono Variable', ui-monospace, monospace",
  anton: "'Anton', Impact, sans-serif",
  mono: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
};

export const DEFAULT = {
  scheme: 'dark',
  bg: '#0f0f0e',
  raised: '#181816',
  fg: '#f1ede6',
  muted: '#9a958c',
  line: '#2a2926',
  accent: '#ff5c39',
  radius: 10,
  body: 'inter',
  display: 'instrument',
  /** How things move: 0 is still and calm, 1 is quick and springy. */
  bounce: 0.3,
  speed: 1,
};

const HEX = /^#[0-9a-f]{6}$/i;

function light(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Keeps what makes sense and falls back for the rest, so a bad theme can't make Workshop unreadable. */
export function cleanTheme(input = {}) {
  const t = { ...DEFAULT };
  if (['dark', 'light'].includes(input.scheme)) t.scheme = input.scheme;
  const colours = ['bg', 'raised', 'fg', 'muted', 'line', 'accent'];
  if (colours.every((k) => HEX.test(input[k] ?? ''))) {
    const readable =
      contrast(input.fg, input.bg) >= 7 &&
      contrast(input.fg, input.raised) >= 7 &&
      contrast(input.muted, input.raised) >= 4.5;
    if (readable && contrast(input.accent, input.bg) >= 3) for (const k of colours) t[k] = input[k].toLowerCase();
    else t.scheme = DEFAULT.scheme;
  } else t.scheme = DEFAULT.scheme;
  for (const k of ['body', 'display']) if (Object.hasOwn(FONTS, input[k] ?? '')) t[k] = input[k];
  const number = (v, min, max, or) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : or);
  t.radius = number(input.radius, 0, 28, t.radius);
  t.bounce = number(input.bounce, 0, 1, t.bounce);
  t.speed = number(input.speed, 0.5, 2, t.speed);
  return t;
}

/** What a page needs to show the theme: the values, plus the fonts and text colour they come to. */
export function pageTheme(t) {
  const onAccent = contrast('#0f0f0e', t.accent) >= contrast('#ffffff', t.accent) ? '#0f0f0e' : '#ffffff';
  return { ...t, bodyFont: FONTS[t.body], displayFont: FONTS[t.display], onAccent };
}
