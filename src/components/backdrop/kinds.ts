import { inkFor, mix, PAPER, INK } from './color';
import { blueprint, blurred, BLURRED, BLURRED_BASE, grainy, landscape, landscapeColors, squareDots } from './css-looks';
import type { Control, KindDef, Options } from './types';

/**
 * The 22 backgrounds: names, defaults and controls. Light enough for the server; the
 * drawing code for each kind lives in `kinds/<id>.ts` and loads only when it's used.
 */

/** Pictures the filters can start from (the lab's generated artwork). */
export const PICTURES = ['landscape', 'city', 'ocean', 'dunes', 'mesh'] as const;

/** Backgrounds that can be a filter's source. */
export const SOURCE_KINDS = [
  'grainy-gradient',
  'thermal-gradients',
  'cloud-sky',
  'contour-lines',
  'single-hue-landscape',
];

const choices = <T extends string>(...values: [T, string][]) => values;
const yesNo = (key: string, label: string): Control => ({ key, label, type: 'toggle' });
const range = (key: string, label: string, min: number, max: number, step: number): Control => ({
  key,
  label,
  type: 'range',
  min,
  max,
  step,
});
const color = (key: string, label: string): Control => ({ key, label, type: 'color' });
const source = (key = 'source'): Control => ({ key, label: 'Source', type: 'source' });

const PAPER_STOCK: Record<string, string> = {
  white: '#f5f2ea',
  cream: '#efe4cc',
  kraft: '#bf9a6a',
  newsprint: '#e3dfd3',
};

const SKY: Record<string, { top: string; low: string }> = {
  day: { top: '#3f86d4', low: '#a9d3f2' },
  golden: { top: '#5a7fc0', low: '#f6c58c' },
  dusk: { top: '#26285e', low: '#e48a8e' },
};

const THERMAL: Record<string, string[]> = {
  ironbow: ['#000014', '#1d0a5c', '#6b0f8a', '#bf1f73', '#ee5a24', '#f9a531', '#fde26a', '#fffbe6'],
  inferno: ['#000004', '#280b54', '#65156e', '#9f2a63', '#d44842', '#f57d15', '#fac127', '#fcffa4'],
  rainbow: ['#0b0f5e', '#1450d4', '#13b7c9', '#3fd16b', '#d6e23a', '#f5a524', '#e8402b', '#fff3ef'],
};

export const PALETTES = { THERMAL, SKY, PAPER_STOCK };

export const KINDS: KindDef[] = [
  {
    number: 21,
    id: 'felt-texture',
    name: 'Felt texture',
    summary: 'Soft woollen felt in one colour: thousands of short fibres over gentle mottling.',
    tier: 'once',
    tiled: true,
    defaults: { color: '#b4473b', fibres: 1, fuzz: 0.6, tile: 320 },
    controls: [color('color', 'Colour'), range('fibres', 'Fibres', 0.3, 2, 0.1), range('fuzz', 'Fuzz', 0, 1, 0.05)],
    base: (o) => String(o.color),
    ink: (o) => inkFor(String(o.color)),
    panel: () => true,
  },
  {
    number: 22,
    id: 'fluted-glass',
    name: 'Fluted glass',
    summary: 'A colour field or picture seen through ribbed glass, each rib bending its slice.',
    tier: 'live',
    sourceKey: 'source',
    defaults: {
      source: 'grainy-gradient',
      rib: 34,
      strength: 0.7,
      angle: 0,
      highlight: 0.5,
      frost: 0.4,
      pointer: true,
    },
    controls: [
      source(),
      range('rib', 'Rib width', 8, 120, 1),
      range('strength', 'Strength', 0, 1.5, 0.05),
      range('angle', 'Angle', -90, 90, 1),
      range('highlight', 'Highlight', 0, 1, 0.05),
      range('frost', 'Frost', 0, 1, 0.05),
      yesNo('pointer', 'Follow the pointer'),
    ],
    base: () => '#3b2a5e',
    ink: () => PAPER,
    panel: () => true,
    live: (o) => !!o.pointer,
  },
  {
    number: 23,
    id: 'thermal-gradients',
    name: 'Thermal gradients',
    summary: 'A heat-camera look: soft blobs through a heat palette, from deep indigo to white-hot.',
    tier: 'live',
    defaults: { palette: 'ironbow', blobs: 6, speed: 0.25, pointer: true, grain: 0.05 },
    controls: [
      {
        key: 'palette',
        label: 'Palette',
        type: 'select',
        choices: choices(['ironbow', 'Ironbow'], ['inferno', 'Inferno'], ['rainbow', 'Rainbow']),
      },
      range('blobs', 'Blobs', 2, 10, 1),
      range('speed', 'Speed', 0, 1, 0.05),
      range('grain', 'Grain', 0, 0.2, 0.01),
      yesNo('pointer', 'Pointer adds heat'),
    ],
    base: (o) => THERMAL[String(o.palette)]?.[2] ?? '#6b0f8a',
    ink: () => PAPER,
    panel: () => true,
    live: (o) => Number(o.speed) > 0 || !!o.pointer,
  },
  {
    number: 24,
    id: 'water-ripples',
    name: 'Water ripples',
    summary: 'Clear water with caustic light that ripples where you touch it, then settles.',
    tier: 'live',
    defaults: { color: '#1a8aa6', depth: 0.6, caustics: 0.7, ripple: 1, rain: false, drift: 0 },
    controls: [
      color('color', 'Water'),
      range('depth', 'Depth', 0, 1, 0.05),
      range('caustics', 'Caustics', 0, 1, 0.05),
      range('ripple', 'Ripple size', 0.3, 2, 0.1),
      range('drift', 'Drift', 0, 1, 0.05),
      yesNo('rain', 'Rain'),
    ],
    base: (o) => String(o.color),
    ink: () => PAPER,
    panel: () => true,
    live: () => true,
  },
  {
    number: 25,
    id: 'speckled-graphite',
    name: 'Speckled graphite',
    summary: 'Dark matte grey with fine grain and sparse light and dark specks, like graphite or stone.',
    tier: 'once',
    tiled: true,
    defaults: { color: '#2a2a2d', speck: '#d8d4cc', density: 0.35, size: 1.6, tile: 256 },
    controls: [
      color('color', 'Base'),
      color('speck', 'Specks'),
      range('density', 'Density', 0.05, 1, 0.05),
      range('size', 'Speck size', 0.6, 4, 0.1),
    ],
    base: (o) => String(o.color),
    ink: (o) => inkFor(String(o.color)),
  },
  {
    number: 26,
    id: 'single-hue-landscape',
    name: 'Single-hue landscapes',
    summary: 'Layers of hills in one hue, lighter with distance, with a sun and haze. Plain SVG.',
    tier: 'css',
    defaults: { hue: 262, layers: 5, roughness: 0.55, sun: true, haze: 0.5, parallax: false },
    controls: [
      range('hue', 'Hue', 0, 360, 1),
      range('layers', 'Layers', 2, 8, 1),
      range('roughness', 'Roughness', 0, 1, 0.05),
      range('haze', 'Haze', 0, 1, 0.05),
      yesNo('sun', 'Sun'),
      yesNo('parallax', 'Parallax on scroll'),
    ],
    base: (o) => landscapeColors(o).skyLow,
    ink: (o) => mix(landscapeColors(o).layer.at(-1)!, '#000', 0.35),
    textAt: 'top',
    css: landscape,
    script: (o) => !!o.parallax,
  },
  {
    number: 27,
    id: 'blueprint-grid',
    name: 'Blueprint grids',
    summary: 'Blueprint paper: a fine grid, a stronger one every few cells, and drafting marks. Plain CSS.',
    tier: 'css',
    defaults: { color: '#1c4f8c', line: '#d4e6ff', cell: 24, major: 5, weight: 1, marks: true },
    controls: [
      color('color', 'Paper'),
      color('line', 'Lines'),
      range('cell', 'Cell size', 8, 64, 1),
      range('major', 'Major every', 2, 10, 1),
      range('weight', 'Line weight', 0.5, 3, 0.25),
      yesNo('marks', 'Drafting marks'),
    ],
    base: (o) => String(o.color),
    ink: (o) => inkFor(String(o.color)),
    css: blueprint,
  },
  {
    number: 28,
    id: 'halftone',
    name: 'Halftone',
    summary: 'A picture made of dots whose size follows the tone: one ink, two, or CMYK.',
    tier: 'once',
    sourceKey: 'source',
    defaults: {
      source: 'picture:dunes',
      mode: 'mono',
      cell: 9,
      angle: 45,
      shape: 'circle',
      ink: '#1a1a1c',
      paper: '#efe8da',
      pointer: false,
    },
    controls: [
      source(),
      {
        key: 'mode',
        label: 'Inks',
        type: 'select',
        choices: choices(['mono', 'One ink'], ['duotone', 'Two inks'], ['cmyk', 'CMYK']),
      },
      {
        key: 'shape',
        label: 'Dot',
        type: 'select',
        choices: choices(['circle', 'Circle'], ['square', 'Square'], ['line', 'Line']),
      },
      range('cell', 'Cell size', 3, 32, 1),
      range('angle', 'Angle', 0, 90, 1),
      color('ink', 'Ink'),
      color('paper', 'Paper'),
      yesNo('pointer', 'Dots grow under the pointer'),
    ],
    base: (o) => mix(String(o.paper), String(o.ink), 0.45),
    ink: () => INK,
    panel: () => true,
    live: (o) => !!o.pointer,
  },
  {
    number: 29,
    id: 'grainy-gradient',
    name: 'Grainy gradients',
    summary: 'A soft multi-colour gradient with film grain over it. Plain CSS and an SVG noise tile.',
    tier: 'css',
    defaults: { c1: '#ff6a3d', c2: '#ffc46b', c3: '#7a5cff', c4: '#1d1a3a', grain: 0.4, drift: false },
    controls: [
      color('c1', 'Colour 1'),
      color('c2', 'Colour 2'),
      color('c3', 'Colour 3'),
      color('c4', 'Base'),
      range('grain', 'Grain', 0, 1, 0.05),
      yesNo('drift', 'Drift'),
    ],
    base: (o) => mix(String(o.c4), String(o.c3), 0.4),
    ink: () => PAPER,
    panel: () => true,
    css: grainy,
  },
  {
    number: 30,
    id: 'grass-texture',
    name: 'Grass texture',
    summary: 'A field of grass blades as a seamless tile, that can sway in the wind.',
    tier: 'once',
    tiled: true,
    defaults: { color: '#4d8a39', density: 1, length: 1, wind: false, tile: 360 },
    controls: [
      color('color', 'Grass'),
      range('density', 'Density', 0.4, 2, 0.1),
      range('length', 'Blade length', 0.5, 2, 0.1),
      yesNo('wind', 'Wind'),
    ],
    base: (o) => mix(String(o.color), '#000', 0.3),
    ink: () => PAPER,
    panel: () => true,
    live: (o) => !!o.wind,
  },
  {
    number: 31,
    id: 'dithered-image',
    name: 'Dithered images',
    summary: 'A picture in two colours made of dot patterns: ordered (Bayer) or diffused (Atkinson).',
    tier: 'once',
    sourceKey: 'source',
    defaults: {
      source: 'picture:ocean',
      method: 'atkinson',
      ink: '#1d1c1a',
      paper: '#e9e3d5',
      pixel: 2,
      contrast: 1.15,
    },
    controls: [
      source(),
      {
        key: 'method',
        label: 'Method',
        type: 'select',
        choices: choices(
          ['atkinson', 'Atkinson'],
          ['floyd-steinberg', 'Floyd–Steinberg'],
          ['bayer', 'Bayer (ordered)'],
        ),
      },
      range('pixel', 'Pixel size', 1, 8, 1),
      range('contrast', 'Contrast', 0.5, 2, 0.05),
      color('ink', 'Ink'),
      color('paper', 'Paper'),
    ],
    base: (o) => mix(String(o.paper), String(o.ink), 0.5),
    ink: () => INK,
    panel: () => true,
  },
  {
    number: 32,
    id: 'paper-texture',
    name: 'Paper texture',
    summary: 'Paper with faint fibres, fine grain and a slightly uneven, lit surface.',
    tier: 'once',
    tiled: true,
    defaults: { stock: 'white', roughness: 0.5, fibres: 0.5, tile: 384 },
    controls: [
      {
        key: 'stock',
        label: 'Paper',
        type: 'select',
        choices: choices(['white', 'White'], ['cream', 'Cream'], ['kraft', 'Kraft'], ['newsprint', 'Newsprint']),
      },
      range('roughness', 'Roughness', 0, 1, 0.05),
      range('fibres', 'Fibres', 0, 1, 0.05),
    ],
    base: (o) => PAPER_STOCK[String(o.stock)] ?? PAPER_STOCK.white,
    ink: () => INK,
  },
  {
    number: 33,
    id: 'contour-lines',
    name: 'Contour lines',
    summary: 'A topographic map: even lines that follow height, with every fifth one bolder.',
    tier: 'once',
    defaults: {
      color: '#f1ede4',
      line: '#3d3a34',
      spacing: 16,
      scale: 1,
      weight: 1,
      index: true,
      drift: 0,
      pointer: false,
    },
    controls: [
      color('color', 'Paper'),
      color('line', 'Lines'),
      range('spacing', 'Spacing', 6, 40, 1),
      range('scale', 'Terrain scale', 0.3, 3, 0.05),
      range('weight', 'Line weight', 0.5, 3, 0.25),
      range('drift', 'Drift', 0, 1, 0.05),
      yesNo('index', 'Bold every fifth'),
      yesNo('pointer', 'Pointer raises a hill'),
    ],
    base: (o) => String(o.color),
    ink: (o) => inkFor(String(o.color)),
    live: (o) => Number(o.drift) > 0 || !!o.pointer,
  },
  {
    number: 34,
    id: 'cloud-sky',
    name: 'Cloud sky',
    summary: 'A sky gradient with soft, lit clouds: day, golden hour or dusk.',
    tier: 'once',
    defaults: { time: 'day', cover: 0.5, softness: 0.5, drift: 0 },
    controls: [
      {
        key: 'time',
        label: 'Time of day',
        type: 'select',
        choices: choices(['day', 'Day'], ['golden', 'Golden hour'], ['dusk', 'Dusk']),
      },
      range('cover', 'Cloud cover', 0, 1, 0.05),
      range('softness', 'Softness', 0, 1, 0.05),
      range('drift', 'Drift', 0, 1, 0.05),
    ],
    base: (o) => mix(SKY[String(o.time)].top, SKY[String(o.time)].low, 0.5),
    ink: (o) => (String(o.time) === 'dusk' ? PAPER : INK),
    panel: (o) => String(o.time) !== 'dusk',
    live: (o) => Number(o.drift) > 0,
  },
  {
    number: 35,
    id: 'pixel-mosaic',
    name: 'Pixel mosaics',
    summary: 'A picture broken into square tiles with thin gaps, finer under the pointer.',
    tier: 'live',
    sourceKey: 'source',
    defaults: { source: 'picture:mesh', tile: 24, gap: 2, bevel: 0.4, colors: 6, pointer: true },
    controls: [
      source(),
      range('tile', 'Tile size', 6, 64, 1),
      range('gap', 'Gap', 0, 8, 0.5),
      range('bevel', 'Bevel', 0, 1, 0.05),
      range('colors', 'Colour levels', 2, 16, 1),
      yesNo('pointer', 'Finer under the pointer'),
    ],
    base: () => '#5a3f7d',
    ink: () => PAPER,
    panel: () => true,
    live: (o) => !!o.pointer,
  },
  {
    number: 36,
    id: 'lens-distortion',
    name: 'Lens distortion',
    summary: 'The background seen through a lens: bulging, with colour fringes and dark edges.',
    tier: 'live',
    sourceKey: 'source',
    defaults: { source: 'picture:city', strength: 0.5, fringe: 0.5, vignette: 0.5, follow: true, radius: 0.32 },
    controls: [
      source(),
      range('strength', 'Strength', -1, 1, 0.05),
      range('fringe', 'Colour fringes', 0, 1, 0.05),
      range('vignette', 'Vignette', 0, 1, 0.05),
      range('radius', 'Lens size', 0.1, 0.8, 0.01),
      yesNo('follow', 'Lens follows the pointer'),
    ],
    base: () => '#1d2747',
    ink: () => PAPER,
    panel: () => true,
    live: (o) => !!o.follow,
  },
  {
    number: 37,
    id: 'stippled-gradient',
    name: 'Stippled gradients',
    summary: 'A gradient drawn only with dots, denser where darker, spread evenly by blue noise.',
    tier: 'once',
    defaults: { ink: '#1e2a47', paper: '#f2ece1', dot: 3, angle: 90, shape: 'linear', contrast: 1 },
    controls: [
      color('ink', 'Ink'),
      color('paper', 'Paper'),
      { key: 'shape', label: 'Gradient', type: 'select', choices: choices(['linear', 'Linear'], ['radial', 'Radial']) },
      range('angle', 'Angle', 0, 360, 1),
      range('dot', 'Dot size', 1, 8, 0.5),
      range('contrast', 'Contrast', 0.5, 2, 0.05),
    ],
    base: (o) => mix(String(o.paper), String(o.ink), 0.4),
    ink: (o) => inkFor(String(o.paper)),
    panel: () => true,
  },
  {
    number: 38,
    id: 'square-dot-grid',
    name: 'Square-dot grids',
    summary: 'A regular grid of small squares that fades toward the edges, or grows under the pointer.',
    tier: 'css',
    defaults: { color: '#f3f0e8', dot: '#2b2a27', spacing: 18, size: 3, fade: 0.5, pointer: false },
    controls: [
      color('color', 'Background'),
      color('dot', 'Squares'),
      range('spacing', 'Spacing', 6, 48, 1),
      range('size', 'Square size', 1, 12, 0.5),
      range('fade', 'Fade', 0, 1, 0.05),
      yesNo('pointer', 'Squares grow under the pointer'),
    ],
    base: (o) => String(o.color),
    ink: (o) => inkFor(String(o.color)),
    css: squareDots,
    live: (o) => !!o.pointer,
    script: (o) => !!o.pointer,
  },
  {
    number: 39,
    id: 'blurred-photo',
    name: 'Blurred photos',
    summary: 'A picture blurred into a soft field of colour, with grain. Blurred at build time.',
    tier: 'css',
    defaults: { picture: 'landscape', saturation: 1.3, brightness: 0.9, grain: 0.3 },
    controls: [
      {
        key: 'picture',
        label: 'Picture',
        type: 'select',
        choices: BLURRED.map((p) => [p, p[0].toUpperCase() + p.slice(1)] as [string, string]),
      },
      range('saturation', 'Saturation', 0, 2, 0.05),
      range('brightness', 'Brightness', 0.5, 1.3, 0.05),
      range('grain', 'Grain', 0, 1, 0.05),
    ],
    base: (o) => BLURRED_BASE[String(o.picture)] ?? '#444',
    ink: (o) => (['dunes'].includes(String(o.picture)) ? INK : PAPER),
    panel: () => true,
    css: blurred,
  },
  {
    number: 40,
    id: 'iridescent-shapes',
    name: 'Iridescent shapes',
    summary: 'Glossy 3D shapes with a rainbow sheen that shifts with the angle, turning slowly.',
    tier: 'live',
    defaults: { background: '#0f0f14', shapes: 'mixed', count: 5, speed: 0.3, film: 0.8 },
    controls: [
      color('background', 'Background'),
      {
        key: 'shapes',
        label: 'Shapes',
        type: 'select',
        choices: choices(['mixed', 'Mixed'], ['blobs', 'Blobs'], ['rings', 'Rings']),
      },
      range('count', 'Count', 1, 9, 1),
      range('speed', 'Speed', 0, 1, 0.05),
      range('film', 'Sheen', 0, 1, 0.05),
    ],
    base: (o) => String(o.background),
    ink: (o) => inkFor(String(o.background)),
    panel: () => true,
    live: (o) => Number(o.speed) > 0,
  },
  {
    number: 41,
    id: 'impressionist-painting',
    name: 'Impressionist paintings',
    summary: 'A picture repainted in thousands of short brush strokes that follow its shapes.',
    tier: 'once',
    sourceKey: 'source',
    defaults: { source: 'picture:landscape', stroke: 1, layers: 3, length: 1, jitter: 0.5 },
    controls: [
      source(),
      range('stroke', 'Stroke size', 0.5, 2.5, 0.1),
      range('layers', 'Layers', 1, 4, 1),
      range('length', 'Stroke length', 0.4, 2, 0.1),
      range('jitter', 'Colour jitter', 0, 1, 0.05),
    ],
    base: () => '#6b5a86',
    ink: () => PAPER,
    panel: () => true,
  },
  {
    number: 42,
    id: 'ascii-art',
    name: 'ASCII and pixels',
    summary: 'A picture made of text characters: the brighter the spot, the denser the character. It shimmers.',
    tier: 'live',
    sourceKey: 'source',
    defaults: {
      source: 'picture:landscape',
      charset: 'classic',
      cell: 11,
      colorMode: 'mono',
      ink: '#a6f2b4',
      background: '#0a0e0b',
      shimmer: true,
      pointer: true,
    },
    controls: [
      source(),
      {
        key: 'charset',
        label: 'Characters',
        type: 'select',
        choices: choices(['classic', ' .:-=+*#%@'], ['blocks', 'Blocks ░▒▓█'], ['binary', 'Binary 01']),
      },
      {
        key: 'colorMode',
        label: 'Colour',
        type: 'select',
        choices: choices(['mono', 'One colour'], ['source', 'From the picture']),
      },
      range('cell', 'Cell size', 6, 24, 1),
      color('ink', 'Characters'),
      color('background', 'Background'),
      yesNo('shimmer', 'Shimmer'),
      yesNo('pointer', 'Picture shows under the pointer'),
    ],
    base: (o) => String(o.background),
    ink: () => PAPER,
    panel: () => true,
    live: (o) => !!o.shimmer || !!o.pointer,
  },
];

export const KIND_IDS = KINDS.map((k) => k.id);

export function getKind(id: string): KindDef {
  const kind = KINDS.find((k) => k.id === id);
  if (!kind) throw new Error(`Unknown background: ${id}`);
  return kind;
}

/** The kind's defaults with any given options on top. */
export function withDefaults(kind: KindDef, options: Options = {}): Options {
  return { ...kind.defaults, ...options };
}

/** True when these options need a live canvas. */
export const isLive = (kind: KindDef, o: Options) => !!kind.live?.(o);

/** True when the browser needs the backdrop script for these options. */
export function needsScript(kind: KindDef, o: Options) {
  if (kind.tier !== 'css') return true;
  return !!kind.script?.(o) || isLive(kind, o);
}

/**
 * Where the baked image for a kind's default look is served from. `small` is a 640 px copy
 * for preview cards; tiled kinds have none, since their one tile is already small.
 */
export const bakedUrl = (id: string, small = false) =>
  small && !getKind(id).tiled ? `/backgrounds/small/${id}.webp` : `/backgrounds/${id}.webp`;

/** Human label for a source option value. */
export function sourceLabel(value: string): string {
  if (value.startsWith('picture:')) {
    const name = value.slice(8);
    return `Picture: ${name[0].toUpperCase()}${name.slice(1)}`;
  }
  return `Background: ${getKind(value).name}`;
}

export const SOURCE_CHOICES = [...PICTURES.map((p) => `picture:${p}`), ...SOURCE_KINDS].map(
  (v) => [v, sourceLabel(v)] as [string, string],
);
