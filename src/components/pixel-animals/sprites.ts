/**
 * The creatures, drawn as tiny pixel grids. Each letter is a colour from the species' palette,
 * '.' is clear. All of them face right; the sea flips them to swim left. Original designs.
 */

export type Species = 'darter' | 'stripe' | 'moon' | 'jelly' | 'turtle' | 'crab' | 'whale';

export interface SpriteDef {
  /** The frames of its swim (or walk, or pulse) cycle. */
  frames: string[][];
  /** Order to play the frames in. */
  cycle: number[];
  /** Seconds per frame at cruising speed. */
  frameTime: number;
  day: Record<string, string>;
  /** Night colours; letters missing here are darkened from the day ones. */
  night?: Record<string, string>;
}

const darterBody = (tail: 0 | 1 | 2) =>
  [
    ['....aaaa..', 'c..aaaaea.', 'ccaaaaaaaa', 'c..bbbbbb.', '....bbb...'],
    ['c...aaaa..', 'cc.aaaaea.', '.caaaaaaaa', '...bbbbbb.', '....bbb...'],
    ['....aaaa..', '...aaaaea.', '.caaaaaaaa', 'cc.bbbbbb.', 'c...bbb...'],
  ][tail];

const stripeBody = (tail: 0 | 1 | 2) =>
  [
    ['......dd....', '....aaaaaa..', 'c..aasaasaa.', 'ccaaasaasaea', 'c..aasaasaa.', '....bbbbbb..', '......dd....'],
    ['......dd....', 'c...aaaaaa..', 'cc.aasaasaa.', '.caaasaasaea', '...aasaasaa.', '....bbbbbb..', '......dd....'],
    ['......dd....', '....aaaaaa..', '...aasaasaa.', '.caaasaasaea', 'cc.aasaasaa.', 'c...bbbbbb..', '......dd....'],
  ][tail];

const moonBody = (tail: 0 | 1 | 2) => {
  const rows = [
    '..d......',
    '..dd.....',
    '...dd....',
    '...asaa..',
    'c.aasaaa.',
    'ccaasaaea',
    'c.absbbb.',
    '...sbbb..',
    '...dd....',
    '..dd.....',
    '..d......',
  ];
  if (tail === 1) {
    rows[3] = 'c..asaa..';
    rows[4] = 'ccaasaaa.';
    rows[5] = '.caasaaea';
    rows[6] = '..absbbb.';
  } else if (tail === 2) {
    rows[4] = '..aasaaa.';
    rows[5] = '.caasaaea';
    rows[6] = 'ccabsbbb.';
    rows[7] = 'c..sbbb..';
  }
  return rows;
};

const turtleBody = (stroke: 0 | 1 | 2) => {
  const top = ['......ssss......', '....sspspss.....', '...spsspspss.kk.', '..sspspsspssskke', '.ssssssssssssskk'];
  const strokes = [
    ['..llllllllll....', '.ff.....fff.....', 'ff.......fff....', '..........ff....'],
    ['..llllllllll....', '.ff....ffff.....', '..f...ffff......', '................'],
    ['.fllllllllllfff.', 'ff.........ff...', '................', '................'],
  ];
  return [...top, ...strokes[stroke]];
};

const whaleBody = (tail: 0 | 1 | 2) => {
  const body = [
    '...........aaaaaaa........',
    '........aaaaaaaaaaaaa.....',
    '......aaaaaaaaaaaaaaaaa...',
    '....aaaaaaaaaaaaaaaaaaaa..',
    '...aaaaaaaaaaaaaaaaaaeaaa.',
    '..aaaaaaaaaaaaaaaaaaaaaaaa',
    '...aaaaaaaaaaaaaaaaaammmm.',
    '....bbbbbbbbbbbbbbbbbbbb..',
    '.....bgbgbgbgbgbgbgbgbb...',
    '.......bbbbbffbbbbbbb.....',
    '...........ff.............',
  ];
  // The flukes on the left, up, level or down.
  const flukes = [
    { rows: [3, 4, 5, 6, 7], cols: ['t...', 'tt..', 'ttaa', 'tt..', 't...'] },
    { rows: [1, 2, 3, 4, 5], cols: ['tt..', '.t..', '.tt.', '..ta', '...a'] },
    { rows: [5, 6, 7, 8, 9], cols: ['..aa', '.tt.', '.t..', 'tt..', 't...'] },
  ][tail];
  return body.map((row, r) => {
    const k = flukes.rows.indexOf(r);
    if (k < 0) return row;
    const left = flukes.cols[k];
    // Overlay the tail where the body is clear.
    return [...row].map((ch, c) => (c < left.length && left[c] !== '.' && ch === '.' ? left[c] : ch)).join('');
  });
};

export const SPRITES: Record<Species, SpriteDef> = {
  darter: {
    frames: [darterBody(0), darterBody(1), darterBody(2)],
    cycle: [0, 1, 0, 2],
    frameTime: 0.12,
    day: { a: '#f4a259', b: '#ffe3b0', c: '#d9773a', e: '#1d1a2a' },
    night: { a: '#b8754a', b: '#d9c19a', c: '#8f5232', e: '#090b16' },
  },
  stripe: {
    frames: [stripeBody(0), stripeBody(1), stripeBody(2)],
    cycle: [0, 1, 0, 2],
    frameTime: 0.16,
    day: { a: '#2bb3b1', s: '#ffd166', d: '#1d7f8c', b: '#c4f1e8', c: '#1d7f8c', e: '#10202a' },
    night: { a: '#1f7f8a', s: '#c9a957', d: '#15525e', b: '#7fb6b4', c: '#15525e', e: '#060b12' },
  },
  moon: {
    frames: [moonBody(0), moonBody(1), moonBody(2)],
    cycle: [0, 1, 0, 2],
    frameTime: 0.22,
    day: { a: '#c9b8f5', s: '#a68ee8', b: '#f3eeff', d: '#8a6fd6', c: '#8a6fd6', e: '#1d1a2a' },
    night: { a: '#6e63a8', s: '#5c4f96', b: '#9e97c8', d: '#4a3f86', c: '#4a3f86', e: '#080816' },
  },
  jelly: {
    frames: [
      [
        '..aaaaa..',
        '.aahaaaa.',
        'aahaaaaaa',
        'aaaaaaaaa',
        'rrrrrrrrr',
        '.t..t..t.',
        '.t..t..t.',
        't...t...t',
        't..t....t',
        '.t.t...t.',
        '.t..t..t.',
        '....t....',
        '.........',
      ],
      [
        '.........',
        '..aaaaa..',
        '.aahaaaa.',
        '.ahaaaaa.',
        '.aaaaaaa.',
        '.rrrrrrr.',
        '..t.t.t..',
        '..t.t.t..',
        '.t..t..t.',
        '.t...t.t.',
        '..t..t.t.',
        '..t.t..t.',
        '....t....',
      ],
      [
        '.........',
        '...aaa...',
        '..ahaaa..',
        '..haaaa..',
        '..aaaaa..',
        '..aaaaa..',
        '..rrrrr..',
        '..t.t.t..',
        '..t.t.t..',
        '..t.t.t..',
        '...tt.t..',
        '...t..t..',
        '...t.t...',
      ],
    ],
    cycle: [0, 1, 2, 1],
    frameTime: 0.32,
    day: { a: '#ff9ec7', h: '#ffe0ee', r: '#e46aa3', t: '#ffc2dc' },
    night: { a: '#7ff3ff', h: '#eaffff', r: '#2fd0ff', t: '#9af6ff' },
  },
  turtle: {
    frames: [turtleBody(0), turtleBody(1), turtleBody(2)],
    cycle: [0, 1, 2, 1],
    frameTime: 0.34,
    day: { s: '#3f7d4e', p: '#76b26e', k: '#a3c46f', l: '#ebdfa6', f: '#82a95e', e: '#1d1a2a' },
    night: { s: '#22473a', p: '#3f6a4e', k: '#5a7651', l: '#8d8a6c', f: '#4a6646', e: '#05080c' },
  },
  crab: {
    frames: [
      ['cc.......cc', 'c.c.e.e.c.c', '.c..k.k..c.', '..caaaaac..', '.aaaaaaaaa.', 'aaaaaaaaaaa', '.l.l...l.l.'],
      ['cc.......cc', 'c.c.e.e.c.c', '.c..k.k..c.', '..caaaaac..', '.aaaaaaaaa.', 'aaaaaaaaaaa', 'l.l.....l.l'],
      // Snap: claws shut.
      ['.c.......c.', 'cc..e.e..cc', '.c..k.k..c.', '..caaaaac..', '.aaaaaaaaa.', 'aaaaaaaaaaa', '.l.l...l.l.'],
    ],
    cycle: [0, 1],
    frameTime: 0.14,
    day: { a: '#e4572e', c: '#c4401f', k: '#e4572e', l: '#b3361a', e: '#1d1a2a' },
    night: { a: '#8f3a2a', c: '#76301f', k: '#8f3a2a', l: '#6a2a1a', e: '#05060c' },
  },
  whale: {
    frames: [whaleBody(0), whaleBody(1), whaleBody(2)],
    cycle: [0, 1, 0, 2],
    frameTime: 0.42,
    day: { a: '#4d6e9e', t: '#3d5a86', m: '#3a547c', b: '#dbe4f2', g: '#a2b4cf', f: '#3d5a86', e: '#0f1626' },
    night: { a: '#2a3e60', t: '#213350', m: '#1f2f4a', b: '#6f7e98', g: '#4f5f7a', f: '#213350', e: '#04070e' },
  },
};

/** Width and height of a species' frames, in art pixels. */
export function spriteSize(species: Species): { w: number; h: number } {
  const f = SPRITES[species].frames[0];
  return { w: f[0].length, h: f.length };
}

/** Draw every frame of a species once, at one pixel per art pixel. */
export function bakeFrames(species: Species, mode: 'day' | 'night'): HTMLCanvasElement[] {
  const def = SPRITES[species];
  const colours = mode === 'night' ? { ...def.day, ...def.night } : def.day;
  return def.frames.map((rows) => {
    const c = document.createElement('canvas');
    c.width = rows[0].length;
    c.height = rows.length;
    const ctx = c.getContext('2d')!;
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const colour = colours[row[x]];
        if (!colour) continue;
        ctx.fillStyle = colour;
        ctx.fillRect(x, y, 1, 1);
      }
    });
    return c;
  });
}
