/** The rubber stamps and the things that get dropped, drawn as SVG. Everything here is made up. */

export interface StampDesign {
  /** What the stamp says, for screen readers. */
  label: string;
  ink: string;
  /** Width / height of the impression. */
  aspect: number;
  svg: (id: string) => string;
}

/** A roughened, slightly patchy ink look, like a real rubber stamp. */
function inkFilter(id: string, seed: number) {
  return (
    `<filter id="${id}" x="-6%" y="-6%" width="112%" height="112%">` +
    `<feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" seed="${seed}" result="warp"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="warp" scale="3" xChannelSelector="R" yChannelSelector="G" result="rough"/>` +
    `<feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="1" seed="${seed + 7}" result="grain"/>` +
    `<feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.4 1.85" result="mask"/>` +
    `<feComposite in="rough" in2="mask" operator="in"/>` +
    `</filter>`
  );
}

const MONO = `font-family="ui-monospace, 'SF Mono', Menlo, Consolas, monospace" font-weight="700"`;

export const STAMPS: StampDesign[] = [
  {
    label: 'Arrived, Port Alder, 14 March 2027',
    ink: '#b8322a',
    aspect: 200 / 124,
    svg: (id) =>
      `<svg viewBox="0 0 200 124" aria-hidden="true"><defs>${inkFilter(id, 3)}</defs><g filter="url(#${id})" fill="none" stroke="currentColor">` +
      `<rect x="5" y="5" width="190" height="114" rx="10" stroke-width="5"/><rect x="13" y="13" width="174" height="98" rx="5" stroke-width="2"/>` +
      `<text x="100" y="58" text-anchor="middle" font-size="30" letter-spacing="3" ${MONO} fill="currentColor" stroke="none">ARRIVED</text>` +
      `<line x1="26" y1="70" x2="174" y2="70" stroke-width="2"/>` +
      `<text x="100" y="90" text-anchor="middle" font-size="13" letter-spacing="2" ${MONO} fill="currentColor" stroke="none">PORT ALDER</text>` +
      `<text x="100" y="105" text-anchor="middle" font-size="11" letter-spacing="1.5" ${MONO} fill="currentColor" stroke="none">14 MAR 2027</text>` +
      `</g></svg>`,
  },
  {
    label: 'Approved, entry visa',
    ink: '#2f4c9c',
    aspect: 1,
    svg: (id) =>
      `<svg viewBox="0 0 160 160" aria-hidden="true"><defs>${inkFilter(id, 11)}` +
      `<path id="${id}-arc" d="M80 80m-56 0a56 56 0 1 1 112 0a56 56 0 1 1 -112 0"/></defs>` +
      `<g filter="url(#${id})" fill="none" stroke="currentColor">` +
      `<circle cx="80" cy="80" r="74" stroke-width="5"/><circle cx="80" cy="80" r="44" stroke-width="2.5"/>` +
      `<text font-size="13" letter-spacing="3.2" ${MONO} fill="currentColor" stroke="none"><textPath href="#${id}-arc" startOffset="2%">ENTRY VISA · ENTRY VISA · ENTRY VISA ·</textPath></text>` +
      `<text x="80" y="86" text-anchor="middle" font-size="17" letter-spacing="1" ${MONO} fill="currentColor" stroke="none">APPROVED</text>` +
      `<path d="M80 98l3.5 7 7.5 1-5.5 5 1.4 7.6L80 115l-6.9 3.6 1.4-7.6-5.5-5 7.5-1z" fill="currentColor" stroke="none"/>` +
      `<path d="M80 45l3 6 6.5.8-4.8 4.4 1.2 6.4L80 59.5l-5.9 3.1 1.2-6.4-4.8-4.4 6.5-.8z" fill="currentColor" stroke="none"/>` +
      `</g></svg>`,
  },
  {
    label: 'Departed, Kestrel Bay, 2 April 2027',
    ink: '#2c6e47',
    aspect: 200 / 110,
    svg: (id) =>
      `<svg viewBox="0 0 200 110" aria-hidden="true"><defs>${inkFilter(id, 19)}</defs><g filter="url(#${id})" fill="none" stroke="currentColor">` +
      `<path d="M30 6h140l24 49-24 49H30L6 55z" stroke-width="5" stroke-linejoin="round"/>` +
      `<text x="100" y="50" text-anchor="middle" font-size="24" letter-spacing="2" ${MONO} fill="currentColor" stroke="none">DEPARTED</text>` +
      `<text x="100" y="72" text-anchor="middle" font-size="12" letter-spacing="2" ${MONO} fill="currentColor" stroke="none">KESTREL BAY</text>` +
      `<text x="100" y="88" text-anchor="middle" font-size="11" letter-spacing="1.5" ${MONO} fill="currentColor" stroke="none">02 APR 2027</text>` +
      `</g></svg>`,
  },
  {
    label: 'Arrived, Saltmarsh Halt, 9 April 2027',
    ink: '#6a3a9a',
    aspect: 170 / 120,
    svg: (id) =>
      `<svg viewBox="0 0 170 120" aria-hidden="true"><defs>${inkFilter(id, 27)}</defs><g filter="url(#${id})" fill="none" stroke="currentColor">` +
      `<ellipse cx="85" cy="60" rx="80" ry="55" stroke-width="5"/><ellipse cx="85" cy="60" rx="70" ry="45" stroke-width="1.8" stroke-dasharray="4 4"/>` +
      `<text x="85" y="48" text-anchor="middle" font-size="12" letter-spacing="2" ${MONO} fill="currentColor" stroke="none">SALTMARSH HALT</text>` +
      `<text x="85" y="72" text-anchor="middle" font-size="22" letter-spacing="2" ${MONO} fill="currentColor" stroke="none">ARRIVED</text>` +
      `<text x="85" y="90" text-anchor="middle" font-size="11" letter-spacing="1.5" ${MONO} fill="currentColor" stroke="none">09 APR 2027</text>` +
      `</g></svg>`,
  },
];

export interface DropItem {
  name: string;
  /** 0–1: how heavy it is. Scales the shake and the sound. */
  weight: number;
  /** Size in px at a 1 rem root. */
  width: number;
  height: number;
  /** What it sounds like landing. */
  material: 'paper' | 'book' | 'metal';
  svg: string;
}

export const DROPS: Record<string, DropItem> = {
  paperback: {
    name: 'a paperback',
    weight: 0.22,
    width: 92,
    height: 16,
    material: 'paper',
    svg:
      `<svg viewBox="0 0 92 16" aria-hidden="true"><rect x="1" y="1" width="90" height="14" rx="2" fill="#e8c35a"/>` +
      `<rect x="1" y="1" width="9" height="14" rx="2" fill="#c99d33"/><rect x="12" y="4" width="70" height="2" fill="#f6e3a6"/>` +
      `<rect x="12" y="10" width="44" height="1.5" fill="#b78d2d"/></svg>`,
  },
  dictionary: {
    name: 'a big dictionary',
    weight: 0.6,
    width: 120,
    height: 40,
    material: 'book',
    svg:
      `<svg viewBox="0 0 120 40" aria-hidden="true"><rect x="2" y="2" width="116" height="36" rx="4" fill="#7a2f2a"/>` +
      `<rect x="8" y="6" width="104" height="28" rx="2" fill="#efe6d2"/>` +
      `<path d="M8 10h104M8 14h104M8 18h104M8 22h104M8 26h104M8 30h104" stroke="#d6c9ad" stroke-width="1"/>` +
      `<rect x="2" y="2" width="116" height="6" rx="3" fill="#8e3a33"/><rect x="2" y="32" width="116" height="6" rx="3" fill="#6a2722"/>` +
      `<rect x="48" y="3.5" width="24" height="3" rx="1" fill="#d9b35b"/></svg>`,
  },
  pot: {
    name: 'a cast-iron pot',
    weight: 1,
    width: 124,
    height: 74,
    material: 'metal',
    svg:
      `<svg viewBox="0 0 124 74" aria-hidden="true"><path d="M2 30h14M108 30h14" stroke="#2a2a2c" stroke-width="7" stroke-linecap="round"/>` +
      `<path d="M14 24h96v30a18 18 0 0 1-18 18H32a18 18 0 0 1-18-18z" fill="#2d2d30"/>` +
      `<path d="M20 30h84v22a14 14 0 0 1-14 14H34a14 14 0 0 1-14-14z" fill="#3a3a3e" opacity="0.6"/>` +
      `<path d="M10 18c0-6 10-8 52-8s52 2 52 8v6H10z" fill="#26262a"/><rect x="54" y="2" width="16" height="9" rx="4" fill="#1f1f22"/>` +
      `<path d="M22 36c10 2 20 2 30 0" stroke="#55555b" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`,
  },
};
