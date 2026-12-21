/** The four seasons of the scene: colours and amounts, shared by the server render and the core. */

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

export const SEASON_NAMES: Record<Season, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

/** Colours are hex strings, everything else a number. Each becomes a CSS variable `--ss-<name>`. */
export type Palette = Record<string, string | number>;

const weights = (s: Season) => Object.fromEntries(SEASONS.map((k) => [`w-${k}`, k === s ? 1 : 0]));

// Spring morning, a summer evening at dusk, an autumn afternoon, a winter evening.
export const PALETTES: Record<Season, Palette> = {
  spring: {
    'sky-top': '#7fbde6',
    'sky-bottom': '#e6f3ee',
    sun: '#fff4c8',
    'sun-x': 610,
    'sun-y': 92,
    'sun-o': 1,
    'moon-o': 0,
    stars: 0,
    cloud: '#ffffff',
    'cloud-o': 0.9,
    'hill-far': '#a9cf9c',
    'hill-mid': '#8cc27a',
    ground: '#7db663',
    'leaf-a': '#9fd36f',
    'leaf-b': '#78bb55',
    'leaf-c': '#c4e48f',
    canopy: 1,
    'canopy-s': 0.94,
    blossom: 1,
    trunk: '#6b4a3a',
    wall: '#f2e6d0',
    'wall-shade': '#dccdb2',
    roof: '#c4584a',
    'roof-shade': '#a4473c',
    window: '#a9cadb',
    lit: 0,
    door: '#6f4a39',
    fence: '#efe6d6',
    path: '#d9c7a4',
    bush: '#6fae50',
    flowers: 1,
    leafpile: 0,
    smoke: 0,
    haze: 0,
    birds: 1,
    ...weights('spring'),
  },
  summer: {
    'sky-top': '#3a3778',
    'sky-bottom': '#f7a86b',
    sun: '#ffc46b',
    'sun-x': 700,
    'sun-y': 300,
    'sun-o': 1,
    'moon-o': 0,
    stars: 0.4,
    cloud: '#f3a184',
    'cloud-o': 0.55,
    'hill-far': '#6b5d86',
    'hill-mid': '#4b6a4c',
    ground: '#3f6233',
    'leaf-a': '#3f7b37',
    'leaf-b': '#2d6129',
    'leaf-c': '#5c9141',
    canopy: 1,
    'canopy-s': 1.04,
    blossom: 0,
    trunk: '#4a3328',
    wall: '#e3b98d',
    'wall-shade': '#c79c72',
    roof: '#8f3f39',
    'roof-shade': '#73312d',
    window: '#ffd37a',
    lit: 1,
    door: '#5a3a2c',
    fence: '#c9a27f',
    path: '#a98b64',
    bush: '#335f2c',
    flowers: 0.6,
    leafpile: 0,
    smoke: 0,
    haze: 1,
    birds: 0,
    ...weights('summer'),
  },
  autumn: {
    'sky-top': '#a9bccb',
    'sky-bottom': '#f3dcc0',
    sun: '#ffe2a6',
    'sun-x': 560,
    'sun-y': 140,
    'sun-o': 0.85,
    'moon-o': 0,
    stars: 0,
    cloud: '#ffffff',
    'cloud-o': 0.75,
    'hill-far': '#c7a36d',
    'hill-mid': '#b5843f',
    ground: '#9a7a3b',
    'leaf-a': '#e2792f',
    'leaf-b': '#c64a2a',
    'leaf-c': '#f2b53e',
    canopy: 0.95,
    'canopy-s': 0.9,
    blossom: 0,
    trunk: '#5c3f30',
    wall: '#efe1c9',
    'wall-shade': '#d8c6a8',
    roof: '#a54738',
    'roof-shade': '#883a2e',
    window: '#7f8f96',
    lit: 0,
    door: '#5f3d2e',
    fence: '#e6dccb',
    path: '#c9b08a',
    bush: '#b8642c',
    flowers: 0,
    leafpile: 1,
    smoke: 0.4,
    haze: 0,
    birds: 0,
    ...weights('autumn'),
  },
  winter: {
    'sky-top': '#26365a',
    'sky-bottom': '#a9b8cf',
    sun: '#f1f3f8',
    'sun-x': 610,
    'sun-y': 92,
    'sun-o': 0,
    'moon-o': 1,
    stars: 1,
    cloud: '#c9d2e0',
    'cloud-o': 0.35,
    'hill-far': '#cfd8e4',
    'hill-mid': '#bccadb',
    ground: '#b4bfc4',
    'leaf-a': '#9aa77f',
    'leaf-b': '#7f8a68',
    'leaf-c': '#b0b98f',
    canopy: 0,
    'canopy-s': 0.7,
    blossom: 0,
    trunk: '#4b3a35',
    wall: '#d9d2c8',
    'wall-shade': '#bdb6ae',
    roof: '#7f3f3c',
    'roof-shade': '#673331',
    window: '#ffcf73',
    lit: 1,
    door: '#4c3530',
    fence: '#d8d4cf',
    path: '#bfc5c9',
    bush: '#73806a',
    flowers: 0,
    leafpile: 0,
    smoke: 1,
    haze: 0,
    birds: 0,
    ...weights('winter'),
  },
};

export const DEFAULT_CAPTIONS: Record<Season, string> = {
  spring: 'Spring. The plum tree flowers first, and the petals end up everywhere.',
  summer: 'Summer. Long evenings, warm air, and fireflies over the meadow after dark.',
  autumn: 'Autumn. The tree lets go a few leaves at a time, then all at once.',
  winter: 'Winter. Snow settles on the roof, and the windows stay lit till late.',
};

/** The top of the near ground at x, in the scene's 800 × 500 units. Particles land on it. */
export function groundY(x: number) {
  return 400 + 12 * Math.sin((x + 80) / 140);
}

/** CSS that gives each season its colours without JavaScript (the radios switch it by :has). */
export function paletteCss(): string {
  return SEASONS.map((s) => {
    const vars = Object.entries(PALETTES[s])
      .map(([k, v]) => `--ss-${k}:${v};`)
      .join('');
    const snow = s === 'winter' ? '--ss-snow:1;' : '--ss-snow:0;';
    return `.ss[data-season="${s}"],.ss:has(.ss-tabs input[value="${s}"]:checked){${vars}${snow}}`;
  }).join('\n');
}
