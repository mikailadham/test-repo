/**
 * The layered scenes the parallax demos use, drawn in code as SVG. Each layer is its own
 * <svg>, so it can move on its own. Deterministic (seeded), so the server and the browser
 * draw the same picture.
 */

export interface SceneLayer {
  /** How far it moves: 0 stays put, 1 moves the full distance, more than 1 moves faster (foreground). */
  depth: number;
  /** Where the drawing's top edge sits, in % of the stage height (stacked scenes). */
  top?: number;
  /** The drawing's height in % of the stage height. Its `fill` colour continues below it. */
  height?: number;
  fill?: string;
  viewBox: string;
  /** SVG preserveAspectRatio. */
  align?: string;
  /** SVG markup inside the <svg>. */
  body: string;
  /** Extra sideways movement, as a share of the stage width over the whole scroll (clouds drifting, birds flying). */
  drift?: number;
  /** Strip: the distance between repeating things on this layer (poles), in viewBox units, to time a sound to. */
  beat?: number;
  /** Extra class, e.g. `px-birds`. */
  className?: string;
}

export interface Scene {
  name: SceneName;
  /** CSS background behind every layer. */
  sky: string;
  layers: SceneLayer[];
  /** The scene's text goes just in front of this layer index. */
  textAfter: number;
  /** Depth of the text layer. */
  textDepth: number;
}

export type SceneName = 'valley' | 'lake' | 'coast';

// ---- Drawing helpers ---------------------------------------------------------------------

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** A height function made of a few sine waves with random phases. */
function terrain(rand: () => number, base: number, amp: number, waves: number[]) {
  const parts = waves.map((len) => ({ len, phase: rand() * Math.PI * 2, w: 0.5 + rand() * 0.5 }));
  const total = parts.reduce((s, p) => s + p.w, 0);
  return (x: number) =>
    base - (amp * parts.reduce((s, p) => s + p.w * Math.sin((x / p.len) * Math.PI * 2 + p.phase), 0)) / total;
}

/** A smooth hill line from x0 to x1, filled down to `bottom`. */
function hills(y: (x: number) => number, x0: number, x1: number, bottom: number, step = 40): string {
  const pts: [number, number][] = [];
  for (let x = x0; x <= x1 + 0.1; x += step) pts.push([x, y(x)]);
  let d = `M${x0} ${bottom}L${pts[0][0]} ${r1(pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) {
    const [px, py] = pts[i - 1];
    const [cx, cy] = pts[i];
    d += `Q${px} ${r1(py)} ${r1((px + cx) / 2)} ${r1((py + cy) / 2)}`;
  }
  const last = pts[pts.length - 1];
  d += `L${last[0]} ${r1(last[1])}L${x1} ${bottom}Z`;
  return d;
}

/** A jagged mountain line, filled down to `bottom`. */
function peaks(rand: () => number, x0: number, x1: number, base: number, amp: number, bottom: number, n: number) {
  let d = `M${x0} ${bottom}`;
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    const up = i % 2 === 0;
    const y = up ? base - amp * (0.45 + rand() * 0.55) : base - amp * (0.05 + rand() * 0.3);
    d += `L${r1(x + (rand() - 0.5) * ((x1 - x0) / n) * 0.5)} ${r1(y)}`;
  }
  return d + `L${x1} ${bottom}Z`;
}

/** A stylised pine standing on (x, y): a narrow tiered triangle. */
function pine(x: number, y: number, h: number, w = h * 0.42): string {
  const p = (dx: number, dy: number) => `${r1(x + dx * w)} ${r1(y - dy * h)}`;
  return (
    `M${p(0, 1)}L${p(0.24, 0.66)}L${p(0.13, 0.66)}L${p(0.38, 0.34)}L${p(0.22, 0.34)}L${p(0.5, 0.04)}` +
    `L${p(0.06, 0.04)}L${p(0.06, -0.06)}L${p(-0.06, -0.06)}L${p(-0.06, 0.04)}` +
    `L${p(-0.5, 0.04)}L${p(-0.22, 0.34)}L${p(-0.38, 0.34)}L${p(-0.13, 0.66)}L${p(-0.24, 0.66)}Z`
  );
}

/** A round broadleaf tree: a trunk and three blobs. */
function roundTree(x: number, y: number, h: number): string {
  const r = h * 0.3;
  const c = (cx: number, cy: number, rr: number) =>
    `M${r1(cx - rr)} ${r1(cy)}a${r1(rr)} ${r1(rr)} 0 1 0 ${r1(rr * 2)} 0a${r1(rr)} ${r1(rr)} 0 1 0 ${r1(-rr * 2)} 0Z`;
  return (
    `M${r1(x - h * 0.04)} ${r1(y)}L${r1(x - h * 0.03)} ${r1(y - h * 0.55)}L${r1(x + h * 0.03)} ${r1(y - h * 0.55)}L${r1(x + h * 0.04)} ${r1(y)}Z` +
    c(x, y - h * 0.62, r) +
    c(x - r * 0.75, y - h * 0.48, r * 0.78) +
    c(x + r * 0.75, y - h * 0.5, r * 0.8)
  );
}

/** Grass tufts along a line. */
function tufts(rand: () => number, y: (x: number) => number, x0: number, x1: number, n: number, h: number) {
  let d = '';
  for (let i = 0; i < n; i++) {
    const x = x0 + rand() * (x1 - x0);
    const b = y(x) + 2;
    const hh = h * (0.5 + rand() * 0.8);
    d += `M${r1(x - 6)} ${r1(b)}Q${r1(x - 3)} ${r1(b - hh * 0.6)} ${r1(x - 8)} ${r1(b - hh)}Q${r1(x)} ${r1(b - hh * 0.5)} ${r1(x + 1)} ${r1(b)}Z`;
    d += `M${r1(x - 1)} ${r1(b)}Q${r1(x + 2)} ${r1(b - hh * 0.7)} ${r1(x + 7)} ${r1(b - hh * 1.1)}Q${r1(x + 5)} ${r1(b - hh * 0.5)} ${r1(x + 6)} ${r1(b)}Z`;
  }
  return d;
}

/** A soft cloud made of overlapping ellipses. */
function cloud(rand: () => number, x: number, y: number, w: number): string {
  let d = '';
  const n = 4 + Math.floor(rand() * 3);
  for (let i = 0; i < n; i++) {
    const cx = x + (i / (n - 1) - 0.5) * w * 0.8;
    const rx = w * (0.16 + rand() * 0.12);
    const ry = rx * (0.3 + rand() * 0.14);
    const cy = y - ry * 0.3 * Math.sin((i / (n - 1)) * Math.PI);
    d += `M${r1(cx - rx)} ${r1(cy)}a${r1(rx)} ${r1(ry)} 0 1 0 ${r1(rx * 2)} 0a${r1(rx)} ${r1(ry)} 0 1 0 ${r1(-rx * 2)} 0Z`;
  }
  return d;
}

/** A gull in flight, centred on 0 0: the wing path flaps by scaling it vertically. */
const WING = 'M-12 0Q-7 -7 -1 -1L0 1L1 -1Q7 -7 12 0Q6 -3 0 3Q-6 -3 -12 0Z';

function birds(rand: () => number, n: number, x0: number, x1: number, y0: number, y1: number, color: string) {
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = x0 + (x1 - x0) * (i / n + (rand() * 0.6) / n);
    const y = y0 + rand() * (y1 - y0);
    const sc = 1.3 + rand() * 0.9;
    s += `<g transform="translate(${r1(x)} ${r1(y)}) scale(${r1(sc)})"><path class="px-wing" data-flap="${r1(rand() * 6)}" d="${WING}" fill="${color}"/></g>`;
  }
  return s;
}

const path = (d: string, fill: string, extra = '') => `<path d="${d}" fill="${fill}"${extra}/>`;

// ---- Valley at dawn: the tall hero --------------------------------------------------------

function valley(): Scene {
  const rand = rng(7);
  const W = 1600;
  const layers: SceneLayer[] = [];

  // Sun with a soft glow.
  layers.push({
    depth: 0.14,
    top: 18,
    height: 44,
    viewBox: '0 0 1600 440',
    align: 'xMidYMid slice',
    body:
      `<defs><radialGradient id="px-valley-glow"><stop offset="0" stop-color="#fff3d1" stop-opacity="0.9"/>` +
      `<stop offset="0.35" stop-color="#ffd49a" stop-opacity="0.35"/><stop offset="1" stop-color="#ffb37a" stop-opacity="0"/></radialGradient></defs>` +
      `<circle cx="800" cy="270" r="230" fill="url(#px-valley-glow)"/><circle cx="800" cy="270" r="70" fill="#fff1cc"/>`,
  });

  // Clouds.
  let c = '';
  for (let i = 0; i < 6; i++) c += cloud(rand, 120 + i * 270 + rand() * 80, 60 + rand() * 120, 180 + rand() * 160);
  layers.push({
    depth: 0.24,
    top: 6,
    height: 28,
    viewBox: '0 0 1600 280',
    align: 'xMidYMid slice',
    body: path(c, '#ffd9c7', ' opacity="0.32"'),
    drift: 0.06,
    className: 'px-clouds',
  });

  // Far mountains.
  layers.push({
    depth: 0.32,
    top: 40,
    height: 22,
    fill: '#b65e79',
    viewBox: '0 0 1600 260',
    align: 'xMidYMin slice',
    body:
      path(peaks(rand, -20, W + 20, 170, 150, 260, 22), '#c7708a') +
      path(peaks(rand, -20, W + 20, 200, 90, 260, 30), '#b65e79'),
  });

  // Birds.
  layers.push({
    depth: 0.46,
    top: 20,
    height: 24,
    viewBox: '0 0 1600 240',
    align: 'xMidYMid slice',
    body: birds(rand, 7, 520, 1180, 40, 180, '#3a2140'),
    drift: -0.3,
    className: 'px-birds',
  });

  // Mid hills with small pines.
  const mid = terrain(rand, 90, 60, [900, 420, 260]);
  let midTrees = '';
  for (let x = 10; x < W; x += 14 + rand() * 30) {
    if (Math.sin(x / 210) < -0.2) continue; // leave clearings
    midTrees += pine(x, mid(x) + 6, 30 + rand() * 26);
  }
  layers.push({
    depth: 0.6,
    top: 52,
    height: 26,
    fill: '#7a3864',
    viewBox: '0 0 1600 260',
    align: 'xMidYMin slice',
    body: path(hills(mid, -20, W + 20, 260) + midTrees, '#7a3864'),
  });

  // Near hills, bigger pines.
  const near = terrain(rand, 110, 70, [1300, 600, 330]);
  let nearTrees = '';
  for (let x = 0; x < W; x += 30 + rand() * 60) {
    if (Math.cos(x / 260) > 0.55) continue;
    nearTrees += pine(x, near(x) + 8, 60 + rand() * 50);
  }
  layers.push({
    depth: 0.85,
    top: 64,
    height: 28,
    fill: '#4a1f4d',
    viewBox: '0 0 1600 280',
    align: 'xMidYMin slice',
    body: path(hills(near, -20, W + 20, 280) + nearTrees, '#4a1f4d'),
  });

  // Foreground: a dark bank of grass with big trees at both sides.
  const fg = terrain(rand, 130, 40, [1600, 700]);
  const fgBody =
    hills(fg, -20, W + 20, 420) +
    tufts(rand, fg, 0, W, 70, 34) +
    pine(70, fg(70) + 10, 330) +
    pine(190, fg(190) + 10, 230) +
    roundTree(1470, fg(1470) + 10, 320) +
    pine(1340, fg(1340) + 10, 170);
  layers.push({
    depth: 1.3,
    top: 74,
    height: 42,
    fill: '#1a0e1f',
    viewBox: '0 0 1600 420',
    align: 'xMidYMin slice',
    body: path(fgBody, '#1a0e1f'),
  });

  return {
    name: 'valley',
    sky: 'linear-gradient(180deg, #1c1736 0%, #46295b 24%, #9c4569 44%, #e37761 58%, #f6b274 70%, #fde2ae 80%, #fde2ae 100%)',
    layers,
    textAfter: 3,
    textDepth: 0.5,
  };
}

// ---- Lake at night: the tilt card (one shared 400 × 500 frame) ------------------------------

function lake(): Scene {
  const rand = rng(21);
  const box = '0 0 400 500';
  const cover = { viewBox: box, align: 'xMidYMid slice' };
  const layers: SceneLayer[] = [];

  let stars = '';
  for (let i = 0; i < 90; i++) {
    const x = rand() * 400;
    const y = rand() * 230;
    const r = 0.4 + rand() * rand() * 1.6;
    stars += `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" fill="#fff" opacity="${r1(0.35 + rand() * 0.6)}"/>`;
  }
  layers.push({ ...cover, depth: 0.08, body: stars });

  layers.push({
    ...cover,
    depth: 0.18,
    body:
      `<defs><radialGradient id="px-lake-moon"><stop offset="0" stop-color="#f6f0d8" stop-opacity="0.55"/>` +
      `<stop offset="1" stop-color="#f6f0d8" stop-opacity="0"/></radialGradient></defs>` +
      `<circle cx="290" cy="120" r="70" fill="url(#px-lake-moon)"/><circle cx="290" cy="120" r="24" fill="#f4efda"/>` +
      `<circle cx="282" cy="114" r="5" fill="#e2dcc2"/><circle cx="298" cy="128" r="3.5" fill="#e2dcc2"/>`,
  });

  layers.push({
    ...cover,
    depth: 0.32,
    body:
      path(peaks(rand, -40, 440, 255, 95, 500, 9), '#33407a') +
      path(peaks(rand, -40, 440, 275, 50, 500, 14), '#28336a'),
  });

  // The lake, with the moon's reflection as broken streaks.
  let streaks = '';
  for (let i = 0; i < 12; i++) {
    const y = 300 + i * 9 + rand() * 4;
    const w = (34 - i * 2) * (0.6 + rand() * 0.6);
    streaks += `<rect x="${r1(290 - w / 2 + (rand() - 0.5) * 10)}" y="${r1(y)}" width="${r1(w)}" height="2" rx="1" fill="#f4efda" opacity="${r1(0.55 - i * 0.035)}"/>`;
  }
  layers.push({
    ...cover,
    depth: 0.48,
    body: `<rect x="-40" y="290" width="480" height="260" fill="#1a2350"/>` + streaks,
  });

  // Far shore pines and a cabin with a lit window.
  const shore = terrain(rand, 300, 10, [300, 140]);
  let shorePines = '';
  for (let x = -30; x < 430; x += 9 + rand() * 12) shorePines += pine(x, shore(x) + 4, 22 + rand() * 22);
  const cabin =
    `<path d="M92 300L92 278L112 262L132 278L132 300Z" fill="#0d1330"/>` +
    `<rect x="104" y="282" width="9" height="8" fill="#ffcf6e"/><rect x="103" y="281" width="11" height="10" fill="#ffcf6e" opacity="0.25"/>` +
    `<rect x="118" y="262" width="5" height="11" fill="#0d1330"/>`;
  layers.push({
    ...cover,
    depth: 0.62,
    body: path(hills(shore, -40, 440, 312) + shorePines, '#121a3e') + cabin,
  });

  // Foreground: dark bank with tall pines at the sides.
  const fg = terrain(rand, 430, 18, [500, 210]);
  const fgBody =
    hills(fg, -40, 440, 560) +
    tufts(rand, fg, -20, 420, 30, 26) +
    pine(10, fg(10) + 8, 260) +
    pine(62, fg(62) + 8, 170) +
    pine(372, fg(372) + 8, 230);
  layers.push({ ...cover, depth: 1, body: path(fgBody, '#070b1f') });

  return {
    name: 'lake',
    sky: 'linear-gradient(180deg, #0a1030 0%, #18245a 45%, #34437f 62%, #1a2350 62.5%)',
    layers,
    textAfter: 5,
    textDepth: 1.35,
  };
}

// ---- Coast from a train window: the horizontal strip ----------------------------------------

function coast(): Scene {
  const rand = rng(5);
  const W = 3200;
  const layers: SceneLayer[] = [];

  let c = '';
  for (let i = 0; i < 9; i++) c += cloud(rand, 150 + i * 360 + rand() * 120, 50 + rand() * 70, 160 + rand() * 140);
  layers.push({
    depth: 0.12,
    top: 4,
    height: 30,
    viewBox: `0 0 ${W} 200`,
    align: 'xMinYMid slice',
    body: path(c, '#ffffff', ' opacity="0.7"'),
  });

  // Far islands on the horizon.
  let isl = '';
  for (let x = 80; x < W; x += 500 + rand() * 500) {
    const w = 160 + rand() * 260;
    const h = 30 + rand() * 50;
    isl += `M${r1(x)} 200Q${r1(x + w * 0.3)} ${r1(200 - h)} ${r1(x + w * 0.55)} ${r1(200 - h * 0.85)}Q${r1(x + w * 0.8)} ${r1(200 - h * 0.6)} ${r1(x + w)} 200Z`;
  }
  layers.push({
    depth: 0.22,
    top: 30,
    height: 22,
    fill: '#7fb0ba',
    viewBox: `0 0 ${W} 200`,
    align: 'xMinYMax slice',
    body: path(isl, '#a6c4c6') + `<rect x="0" y="198" width="${W}" height="2" fill="#7fb0ba"/>`,
  });

  // Sea glints.
  let glints = '';
  for (let i = 0; i < 120; i++) {
    const x = rand() * W;
    const y = 10 + rand() * 170;
    glints += `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(10 + rand() * 30)}" height="2" rx="1" fill="#e9f4f2" opacity="${r1(0.25 + rand() * 0.45)}"/>`;
  }
  layers.push({ depth: 0.4, top: 52, height: 20, viewBox: `0 0 ${W} 200`, align: 'xMinYMin slice', body: glints });

  // A headland with a lighthouse and houses.
  const head = terrain(rand, 120, 70, [1400, 520, 260]);
  let houses = '';
  for (let x = 300; x < W; x += 700 + rand() * 600) {
    const b = head(x) + 6;
    houses += `M${r1(x)} ${r1(b)}L${r1(x)} ${r1(b - 22)}L${r1(x + 14)} ${r1(b - 34)}L${r1(x + 28)} ${r1(b - 22)}L${r1(x + 28)} ${r1(b)}Z`;
  }
  const lx = 1900;
  const lb = head(lx) + 4;
  const lighthouse =
    `<path d="M${lx - 12} ${r1(lb)}L${lx - 8} ${r1(lb - 90)}L${lx + 8} ${r1(lb - 90)}L${lx + 12} ${r1(lb)}Z" fill="#f4efe6"/>` +
    `<path d="M${lx - 10.4} ${r1(lb - 40)}L${lx - 9.6} ${r1(lb - 56)}L${lx + 9.6} ${r1(lb - 56)}L${lx + 10.4} ${r1(lb - 40)}Z" fill="#c9553f"/>` +
    `<rect x="${lx - 10}" y="${r1(lb - 104)}" width="20" height="14" fill="#2c3d38"/><rect x="${lx - 6}" y="${r1(lb - 101)}" width="12" height="8" fill="#ffe7a8"/>`;
  layers.push({
    depth: 0.62,
    top: 40,
    height: 34,
    fill: '#557a6b',
    viewBox: `0 0 ${W} 260`,
    align: 'xMinYMin slice',
    body: path(hills(head, 0, W, 260, 50), '#557a6b') + path(houses, '#e8e0d2') + lighthouse,
  });

  // Near: bushes and trees along the line.
  const near = terrain(rand, 110, 30, [700, 240]);
  let shrubs = '';
  for (let x = 0; x < W; x += 60 + rand() * 120) shrubs += roundTree(x, near(x) + 10, 70 + rand() * 80);
  layers.push({
    depth: 1.1,
    top: 62,
    height: 40,
    fill: '#2b4537',
    viewBox: `0 0 ${W} 200`,
    align: 'xMinYMin slice',
    body: path(hills(near, 0, W, 200) + shrubs, '#2b4537'),
  });

  // Telegraph poles and their wires, closest of all.
  let poles = '';
  let wires = '';
  for (let x = 120; x < W; x += 420) {
    poles += `M${x - 5} 300L${x - 3} 20L${x + 3} 20L${x + 5} 300Z M${x - 26} 34L${x + 26} 34L${x + 26} 40L${x - 26} 40Z`;
    const nx = x + 420;
    if (nx < W) {
      wires += `M${x - 22} 36Q${x + 210} 80 ${nx - 22} 36M${x + 22} 36Q${x + 210} 84 ${nx + 22} 36`;
    }
  }
  layers.push({
    depth: 2.4,
    top: 0,
    height: 100,
    viewBox: `0 0 ${W} 300`,
    align: 'xMinYMin slice',
    body: path(poles, '#1d2622') + `<path d="${wires}" fill="none" stroke="#1d2622" stroke-width="2"/>`,
    beat: 420,
    className: 'px-poles',
  });

  return {
    name: 'coast',
    sky: 'linear-gradient(180deg, #bcd9e0 0%, #e6eee6 46%, #f3ead8 52%, #7fb0ba 52.2%)',
    layers,
    textAfter: 5,
    textDepth: 0,
  };
}

export function getScene(name: SceneName): Scene {
  return name === 'lake' ? lake() : name === 'coast' ? coast() : valley();
}
