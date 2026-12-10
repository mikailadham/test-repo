import { hsl, mix, random } from './color';
import type { CssLook, Options } from './types';

/**
 * The CSS and SVG backgrounds, as plain functions of their options. They run on the
 * server, so these backgrounds need no JavaScript in the browser at all.
 */

const svgUrl = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

/** Film grain as an SVG noise tile (no image file). Laid over a layer with `overlay` blending. */
export const GRAIN_URL = svgUrl(
  `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(#n)"/></svg>`,
);

// ---- 27. Blueprint grids ----------------------------------------------------------

export function blueprintMarks(o: Options, seed: number): string {
  const r = random(seed + 27);
  const line = String(o.line);
  const marks: string[] = [];
  // Crosshair circles on a few grid points.
  for (let i = 0; i < 3; i++) {
    const x = (10 + Math.floor(r() * 8) * 10).toFixed(0);
    const y = (12 + Math.floor(r() * 7) * 10).toFixed(0);
    const size = 14 + Math.round(r() * 16);
    marks.push(
      `<svg x="${x}%" y="${y}%" overflow="visible"><circle r="${size}" fill="none" stroke="${line}" stroke-opacity="0.7"/><path d="M${-size - 10} 0H${size + 10}M0 ${-size - 10}V${size + 10}" stroke="${line}" stroke-opacity="0.7"/></svg>`,
    );
  }
  // A dimension line with end ticks and a measurement.
  const dx = 8 + Math.floor(r() * 40);
  const dy = 60 + Math.floor(r() * 25);
  const value = (1200 + Math.floor(r() * 30) * 50).toLocaleString('en-GB');
  marks.push(
    `<svg x="${dx}%" y="${dy}%" overflow="visible"><path d="M0 -8V8M240 -8V8M0 0H240" stroke="${line}" stroke-opacity="0.75"/><path d="M0 0l9 -4v8zM240 0l-9 -4v8z" fill="${line}" fill-opacity="0.75"/><text x="120" y="-8" fill="${line}" fill-opacity="0.85" font-family="ui-monospace, monospace" font-size="11" text-anchor="middle">${value}</text></svg>`,
  );
  // A title block in the corner.
  marks.push(
    `<svg x="100%" y="100%" overflow="visible"><g transform="translate(-236 -96)" stroke="${line}" stroke-opacity="0.75" fill="none"><rect width="212" height="72"/><path d="M0 26H212M120 26V72"/></g><g transform="translate(-236 -96)" fill="${line}" fill-opacity="0.85" font-family="ui-monospace, monospace" font-size="10" letter-spacing="1"><text x="10" y="17">PROJECT SHEET ${String(1 + Math.floor(r() * 9)).padStart(2, '0')}</text><text x="10" y="44">SCALE 1:${[20, 50, 100][Math.floor(r() * 3)]}</text><text x="10" y="62">REV ${'ABC'[Math.floor(r() * 3)]}</text><text x="130" y="44">DRAWN</text><text x="130" y="62">CHECKED</text></g></svg>`,
  );
  return `<svg class="bd-svg" width="100%" height="100%" aria-hidden="true">${marks.join('')}</svg>`;
}

export function blueprint(o: Options, seed: number): CssLook {
  const cell = Number(o.cell);
  const major = cell * Number(o.major);
  const w = Number(o.weight);
  const minor = `color-mix(in srgb, ${o.line} 24%, transparent)`;
  const strong = `color-mix(in srgb, ${o.line} 55%, transparent)`;
  return {
    root: { backgroundColor: String(o.color) },
    layer: {
      backgroundImage: [
        `linear-gradient(${strong} ${w * 1.5}px, transparent ${w * 1.5}px)`,
        `linear-gradient(90deg, ${strong} ${w * 1.5}px, transparent ${w * 1.5}px)`,
        `linear-gradient(${minor} ${w}px, transparent ${w}px)`,
        `linear-gradient(90deg, ${minor} ${w}px, transparent ${w}px)`,
        `radial-gradient(ellipse at 50% 40%, transparent 40%, color-mix(in srgb, ${o.color} 70%, #000) 100%)`,
      ].join(', '),
      backgroundSize: `${major}px ${major}px, ${major}px ${major}px, ${cell}px ${cell}px, ${cell}px ${cell}px, 100% 100%`,
      backgroundPosition: '-1px -1px, -1px -1px, -1px -1px, -1px -1px, 0 0',
    },
    html: o.marks ? blueprintMarks(o, seed) : undefined,
  };
}

// ---- 29. Grainy gradients ---------------------------------------------------------

/** Where each colour blob sits, from the seed: [x%, y%, size%]. */
export function grainyBlobs(seed: number): [number, number, number][] {
  const r = random(seed + 29);
  return [0, 1, 2].map((i) => [
    Math.round(10 + r() * 80),
    Math.round((i === 0 ? 5 : i === 1 ? 45 : 80) + r() * 20 - 10),
    Math.round(55 + r() * 25),
  ]);
}

export function grainy(o: Options, seed: number): CssLook {
  const blobs = grainyBlobs(seed);
  const colors = [o.c1, o.c2, o.c3].map(String);
  return {
    root: { backgroundColor: String(o.c4) },
    layer: {
      backgroundImage: blobs
        .map(([x, y, s], i) => `radial-gradient(circle at ${x}% ${y}%, ${colors[i]} 0%, transparent ${s}%)`)
        .join(', '),
      '--bd-grain-opacity': String(o.grain),
    },
  };
}

// ---- 38. Square-dot grids ---------------------------------------------------------

export function squareDots(o: Options): CssLook {
  const gap = Number(o.spacing);
  const size = Math.min(gap - 1, Number(o.size));
  const offset = (gap - size) / 2;
  const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="${gap}" height="${gap}"><rect x="${offset}" y="${offset}" width="${size}" height="${size}" fill="${o.dot}"/></svg>`;
  const fade = Number(o.fade);
  const mask =
    fade > 0
      ? `radial-gradient(ellipse at 50% 45%, #000 ${Math.round((1 - fade) * 55)}%, transparent ${Math.round(100 - fade * 15)}%)`
      : 'none';
  return {
    root: { backgroundColor: String(o.color) },
    layer: {
      backgroundImage: svgUrl(tile),
      backgroundSize: `${gap}px ${gap}px`,
      backgroundPosition: 'center',
      maskImage: mask,
      WebkitMaskImage: mask,
    },
  };
}

// ---- 39. Blurred photos -----------------------------------------------------------

/** Pre-blurred pictures, made at build time by `npm run bake` (scripts/bake-backgrounds.mjs). */
export const BLURRED = ['landscape', 'city', 'ocean', 'dunes', 'mesh'] as const;
export const blurredUrl = (name: string) => `/backgrounds/blur/${name}.webp`;
export const BLURRED_BASE: Record<string, string> = {
  landscape: '#5b4a7a',
  city: '#1c2a4a',
  ocean: '#2d6f86',
  dunes: '#c98b58',
  mesh: '#5a3f7d',
};

export function blurred(o: Options): CssLook {
  return {
    root: { backgroundColor: BLURRED_BASE[String(o.picture)] ?? '#444' },
    layer: {
      backgroundImage: `url("${blurredUrl(String(o.picture))}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      filter: `saturate(${o.saturation}) brightness(${o.brightness})`,
      '--bd-grain-opacity': String(o.grain),
    },
  };
}

// ---- 26. Single-hue landscapes ----------------------------------------------------

/** Colours for a hue: sky top and horizon, then each layer from far to near. */
export function landscapeColors(o: Options) {
  const h = Number(o.hue);
  const layers = Number(o.layers);
  return {
    skyTop: hsl(h, 38, 90),
    skyLow: hsl(h, 48, 80),
    sun: hsl(h, 70, 97),
    layer: Array.from({ length: layers }, (_, i) => {
      const t = layers === 1 ? 1 : i / (layers - 1);
      return hsl(h, 30 + t * 18, 72 - t * 52);
    }),
  };
}

/** The landscape as SVG: ridgelines from seeded noise, lighter (hazier) with distance. */
export function landscapeSvg(o: Options, seed: number): string {
  const r = random(seed + 26);
  const W = 1600;
  const H = 1000;
  const layers = Number(o.layers);
  const rough = Number(o.roughness);
  const haze = Number(o.haze);
  const colors = landscapeColors(o);
  // Ids are page-wide: two landscapes with different colours must not share them.
  const id = `ls${Number(o.hue)}-${layers}-${Math.round(haze * 100)}`;
  const parts: string[] = [];
  const defs: string[] = [
    `<linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${colors.skyTop}"/><stop offset="0.75" stop-color="${colors.skyLow}"/></linearGradient>`,
    `<radialGradient id="${id}g"><stop offset="0" stop-color="${colors.sun}" stop-opacity="0.9"/><stop offset="1" stop-color="${colors.sun}" stop-opacity="0"/></radialGradient>`,
  ];
  parts.push(`<rect width="${W}" height="${H}" fill="url(#${id}s)"/>`);
  if (o.sun) {
    const sx = Math.round(W * (0.28 + r() * 0.44));
    const sy = Math.round(H * (0.3 + r() * 0.12));
    parts.push(`<circle cx="${sx}" cy="${sy}" r="260" fill="url(#${id}g)"/>`);
    parts.push(`<circle cx="${sx}" cy="${sy}" r="78" fill="${colors.sun}"/>`);
  }
  for (let i = 0; i < layers; i++) {
    const t = layers === 1 ? 1 : i / (layers - 1);
    const baseY = H * (0.56 + t * 0.26);
    const amp = H * (0.07 + (1 - t) * 0.12) * (0.5 + rough);
    // Midpoint displacement: a natural ridgeline.
    const n = 129;
    const ys = new Array<number>(n).fill(0);
    ys[0] = r() * 2 - 1;
    ys[n - 1] = r() * 2 - 1;
    let step = n - 1;
    let scale = 1;
    while (step > 1) {
      const half = step / 2;
      for (let k = half; k < n; k += step) ys[k] = (ys[k - half] + ys[k + half]) / 2 + (r() * 2 - 1) * scale;
      step = half;
      scale *= 0.42 + rough * 0.2;
    }
    const pts = ys.map((y, k) => `${((k / (n - 1)) * W).toFixed(1)},${(baseY + y * amp).toFixed(1)}`);
    const color = colors.layer[i];
    const fog = mix(color, colors.skyLow, haze * (1 - t) * 0.6 + haze * 0.25);
    defs.push(
      `<linearGradient id="${id}l${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="${fog}"/></linearGradient>`,
    );
    parts.push(
      `<path data-depth="${(t * 0.9 + 0.1).toFixed(2)}" d="M0,${H} L${pts.join(' L')} L${W},${H} Z" fill="url(#${id}l${i})"/>`,
    );
  }
  return `<svg class="bd-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice" width="100%" height="100%" aria-hidden="true"><defs>${defs.join('')}</defs>${parts.join('')}</svg>`;
}

export function landscape(o: Options, seed: number): CssLook {
  return {
    root: { backgroundColor: landscapeColors(o).skyLow },
    html: landscapeSvg(o, seed),
  };
}
