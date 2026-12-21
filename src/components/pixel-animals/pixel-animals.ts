import { onInView } from '../../lib/in-view';
import { onFrame } from '../../lib/loop';
import { usePointer } from '../../lib/pointer';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import { SPRITES, bakeFrames, spriteSize, type Species } from './sprites';
import './pixel-animals.css';

export type { Species } from './sprites';
export type SeaPalette = 'day' | 'night';

export interface SeaOptions {
  /** Sunlit water, or a dark sea where the jellyfish glow. */
  palette: SeaPalette;
  /** CSS pixels per art pixel, a whole number. Default: 4 on wide screens, 3 on narrow ones. */
  pixel: number | null;
  /** How many of each creature (before the cap on phones). */
  creatures: Partial<Record<Species, number>>;
  /** Strands of seaweed. */
  seaweed: number;
  /** Shafts of light from the surface (day only). */
  rays: boolean;
  /** A sandy bottom with rocks (the crabs need it). */
  sand: boolean;
  /** A rippling surface line along the top. */
  surface: boolean;
  /** Most creatures at once on a phone. */
  phoneCap: number;
  /** Seed for where everything starts. */
  seed: number;
}

export const defaults: SeaOptions = {
  palette: 'day',
  pixel: null,
  creatures: { darter: 12, stripe: 6, moon: 2, jelly: 1, crab: 1 },
  seaweed: 6,
  rays: true,
  sand: true,
  surface: false,
  phoneCap: 22,
  seed: 7,
};

export interface SeaInstance {
  /** Drop food at a point (art pixels; default: a random spot at the surface). */
  feed(x?: number, y?: number): void;
  destroy(): void;
}

interface Creature {
  species: Species;
  w: number;
  h: number;
  /** Centre, in art pixels. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** The way it faces (1 right, -1 left), and the drawn width, which follows it smoothly through a turn. */
  face: 1 | -1;
  turn: number;
  /** Animation clock. */
  t: number;
  wander: number;
  scared: number;
  /** Jelly: time to the next push. Crab: walking or resting, and for how long. Whale: time away. */
  timer: number;
  walking: boolean;
  snap: number;
  away: boolean;
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface Pellet {
  x: number;
  y: number;
  /** Seconds since it reached the bottom (-1: still sinking). */
  landed: number;
  wob: number;
}

interface Bubble {
  x: number;
  y: number;
  r: 0 | 1 | 2;
  vy: number;
  wob: number;
}

/** How each kind swims: cruising and top speed (art px/s), the depth band it keeps to, how far it notices food. */
const KIND: Record<Species, { cruise: number; max: number; band: [number, number]; sense: number; eats: boolean }> = {
  darter: { cruise: 15, max: 38, band: [0.15, 0.8], sense: 60, eats: true },
  stripe: { cruise: 11, max: 30, band: [0.12, 0.7], sense: 65, eats: true },
  moon: { cruise: 6, max: 20, band: [0.3, 0.85], sense: 50, eats: true },
  turtle: { cruise: 5, max: 12, band: [0.25, 0.7], sense: 70, eats: true },
  jelly: { cruise: 2, max: 10, band: [0.08, 0.7], sense: 0, eats: false },
  crab: { cruise: 7, max: 22, band: [1, 1], sense: 90, eats: true },
  whale: { cruise: 8, max: 8, band: [0.18, 0.4], sense: 0, eats: false },
};

/** Drawn back to front. */
const ORDER: Species[] = ['whale', 'jelly', 'turtle', 'moon', 'stripe', 'darter', 'crab'];

const WATER = {
  day: ['#6ccfe0', '#3aa6c8', '#2683b3', '#1b6497', '#164b7a', '#123b63'],
  night: ['#122a52', '#0e2246', '#0b1a39', '#08142e', '#060f24', '#050b1b'],
};
const SAND = { day: ['#e8cf96', '#d6b97c', '#c2a266', '#f3e2b4'], night: ['#3a3a4a', '#2f2f3f', '#262634', '#4a4a5c'] };
const ROCK = { day: ['#6f7f8c', '#55636f', '#8e9ea9'], night: ['#262c3a', '#1d2230', '#323a4c'] };
const WEED = { day: ['#3f9a5a', '#2c7444', '#5fbf6e'], night: ['#1d4a46', '#163a38', '#24605a'] };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Expects:
 *   <div class="ps">                       ← el
 *     <div class="ps-content">…</div>      optional, drawn over the sea
 *     <button class="ps-feed" hidden>      shown once running; drops food
 *     <p class="ps-status" aria-live>      optional, says when food drops
 *   </div>
 * The sea is a small canvas (one canvas pixel per art pixel) scaled up by a whole number with
 * `image-rendering: pixelated`, so every creature, bubble and light ray sits on the same crisp grid.
 */
export function mount(el: HTMLElement, options: Partial<SeaOptions> = {}): SeaInstance {
  const opts = { ...defaults, ...options, creatures: { ...(options.creatures ?? defaults.creatures) } };
  const reduced = prefersReducedMotion();
  const night = opts.palette === 'night';
  const feedButton = el.querySelector<HTMLButtonElement>('.ps-feed');
  const status = el.querySelector<HTMLElement>('.ps-status');
  el.dataset.mounted = '';

  const canvas = document.createElement('canvas');
  canvas.className = 'ps-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  el.prepend(canvas);
  const ctx = canvas.getContext('2d')!;
  const bg = document.createElement('canvas');
  const bgCtx = bg.getContext('2d')!;

  const sprites = Object.fromEntries(
    (Object.keys(SPRITES) as Species[]).map((s) => [s, bakeFrames(s, night ? 'night' : 'day')]),
  ) as Record<Species, HTMLCanvasElement[]>;
  const glow = night ? makeGlow('#3fd6ff', 13) : null;

  // ---- Size: whole device pixels per art pixel --------------------------------------------------------
  let W = 1; // art pixels
  let H = 1;
  let top = 0; // water from here…
  let floor = 1; // …to here (the sand starts below)
  let px = 4; // CSS px per art px, as laid out
  let phone = false;

  function measure() {
    const cssW = Math.max(1, el.clientWidth);
    const cssH = Math.max(1, el.clientHeight);
    // The real device pixel ratio (not capped): the canvas holds one pixel per art pixel, far fewer than
    // the screen's, and each art pixel must cover a whole number of the screen's pixels to stay sharp.
    const dpr = window.devicePixelRatio || 1;
    phone = cssW < 640 || window.matchMedia('(pointer: coarse)').matches;
    const want = opts.pixel ?? (cssW < 640 ? 3 : 4);
    const device = Math.max(1, Math.round(want * dpr));
    const oldW = W;
    const oldH = H;
    W = Math.ceil((cssW * dpr) / device);
    H = Math.ceil((cssH * dpr) / device);
    px = device / dpr;
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    canvas.style.width = `${W * px}px`;
    canvas.style.height = `${H * px}px`;
    ctx.imageSmoothingEnabled = false;
    top = opts.surface ? 3 : 0;
    floor = opts.sand ? H - Math.max(5, Math.round(H * 0.1)) : H;
    // Keep everything in proportion when the size changes.
    if (creatures.length && (oldW !== W || oldH !== H)) {
      for (const c of creatures) {
        c.x *= W / oldW;
        c.y = c.species === 'crab' ? floor - c.h / 2 + 1 : (c.y * H) / oldH;
      }
      for (const p of pellets) {
        p.x *= W / oldW;
        p.y = Math.min(p.y * (H / oldH), floor - 1);
      }
      bubbles.length = 0;
    }
    bakeBackground();
    placeWeed();
    measureWords();
  }

  // ---- Words over the sea: the fish keep clear of them ---------------------------------------------------
  /** The content's text, in art pixels: its lines, a little bigger, merged into blocks where they nearly touch. */
  let clear: Box[] = [];
  function measureWords() {
    clear = [];
    const content = el.querySelector<HTMLElement>('.ps-content');
    if (!content) return;
    const base = el.getBoundingClientRect();
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue;
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) {
        if (!r.width || !r.height) continue;
        clear.push({
          x0: (r.left - base.left) / px - 2,
          y0: (r.top - base.top) / px - 1,
          x1: (r.right - base.left) / px + 2,
          y1: (r.bottom - base.top) / px + 1,
        });
      }
    }
    // Lines of one block (and blocks closer than a small fish is tall) become one box, so a fish is sent
    // round the whole of it rather than into the gap between two lines.
    const gap = 8;
    for (let merged = true; merged;) {
      merged = false;
      for (let i = 0; i < clear.length && !merged; i++) {
        for (let j = i + 1; j < clear.length; j++) {
          const a = clear[i];
          const b = clear[j];
          if (a.x0 > b.x1 + gap || b.x0 > a.x1 + gap || a.y0 > b.y1 + gap || b.y0 > a.y1 + gap) continue;
          clear[i] = {
            x0: Math.min(a.x0, b.x0),
            y0: Math.min(a.y0, b.y0),
            x1: Math.max(a.x1, b.x1),
            y1: Math.max(a.y1, b.y1),
          };
          clear.splice(j, 1);
          merged = true;
          break;
        }
      }
    }
  }
  /** Whether a w × h box centred on x, y overlaps the words. */
  const inWords = (x: number, y: number, w: number, h: number) =>
    clear.some((b) => x + w / 2 > b.x0 && x - w / 2 < b.x1 && y + h / 2 > b.y0 && y - h / 2 < b.y1);

  // ---- Background: dithered water, sand and rocks, drawn once per size ------------------------------------
  function bakeBackground() {
    bg.width = W;
    bg.height = H;
    const img = bgCtx.createImageData(W, H);
    const water = (night ? WATER.night : WATER.day).map(hex);
    const sand = (night ? SAND.night : SAND.day).map(hex);
    const r = rng(opts.seed * 31 + 5);
    const bumps = Array.from({ length: 4 }, () => r() * 6);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const sandTop = floor + Math.round(Math.sin(x * 0.11 + bumps[0]) * 1.2 + Math.sin(x * 0.037 + bumps[1]) * 1.5);
        let c: number[];
        if (opts.sand && y >= sandTop) {
          // Sand: a base colour with speckles, lighter along the top edge.
          const n = hash(x, y, opts.seed);
          c = y === sandTop ? sand[3] : n < 0.12 ? sand[2] : n < 0.3 ? sand[1] : sand[0];
        } else {
          // Water: colour bands, ordered-dithered into each other.
          const t = (y / Math.max(1, floor)) * (water.length - 1);
          const band = Math.min(water.length - 2, Math.floor(t));
          const frac = t - band;
          c = frac * 16 > BAYER[(y % 4) * 4 + (x % 4)] ? water[band + 1] : water[band];
        }
        img.data[i] = c[0];
        img.data[i + 1] = c[1];
        img.data[i + 2] = c[2];
        img.data[i + 3] = 255;
      }
    }
    bgCtx.putImageData(img, 0, 0);
    if (opts.sand) {
      // A few rocks.
      const rocks = (night ? ROCK.night : ROCK.day).map((c) => c);
      const count = Math.max(1, Math.round(W / 90));
      for (let k = 0; k < count; k++) {
        const rx = Math.round(((k + 0.3 + r() * 0.5) / count) * W);
        const rw = 5 + Math.round(r() * 7);
        const rh = 3 + Math.round(r() * 3);
        const ry = floor + 1;
        for (let y = -rh; y <= 0; y++) {
          const half = Math.round(rw * Math.sqrt(1 - (y / (rh + 0.5)) ** 2));
          bgCtx.fillStyle = y === -rh ? rocks[2] : y > -2 ? rocks[1] : rocks[0];
          bgCtx.fillRect(rx - half, ry + y, half * 2, 1);
        }
        bgCtx.fillStyle = rocks[2];
        bgCtx.fillRect(rx - Math.round(rw * 0.4), ry - rh + 1, 2, 1);
      }
    }
  }

  // ---- Seaweed: strands that sway, drawn each frame ------------------------------------------------------
  let weed: { x: number; h: number; phase: number; shade: number }[] = [];
  function placeWeed() {
    const r = rng(opts.seed * 7 + 3);
    // Fewer strands on a narrow sea, so it doesn't turn into a hedge.
    const n = opts.seaweed ? Math.max(1, Math.round(opts.seaweed * Math.min(1, (W * px) / 900))) : 0;
    weed = Array.from({ length: n }, (_, k) => ({
      x: Math.round(((k + 0.15 + r() * 0.7) / Math.max(1, n)) * W),
      h: Math.round((floor - top) * (0.25 + r() * 0.35)),
      phase: r() * Math.PI * 2,
      shade: r() < 0.5 ? 0 : 1,
    }));
  }

  function drawWeed(time: number) {
    const colours = night ? WEED.night : WEED.day;
    for (const s of weed) {
      for (let j = 0; j < s.h; j++) {
        const sway = Math.round(Math.sin(j * 0.22 + time * 1.3 + s.phase) * (j / s.h) * 3);
        const x = s.x + sway;
        const y = floor + 1 - j;
        ctx.fillStyle = colours[s.shade];
        ctx.fillRect(x, y, 2, 1);
        if (j % 5 === 2 && j < s.h - 2) {
          ctx.fillStyle = colours[2];
          ctx.fillRect(j % 10 === 2 ? x - 2 : x + 2, y, 2, 1);
        }
      }
    }
  }

  // ---- The creatures -------------------------------------------------------------------------------------
  const creatures: Creature[] = [];
  const pellets: Pellet[] = [];
  const bubbles: Bubble[] = [];
  let eaten = 0;
  let scaredCount = 0;

  function counts(): [Species, number][] {
    const list = (Object.keys(opts.creatures) as Species[])
      .filter((s) => (opts.creatures[s] ?? 0) > 0)
      .map((s): [Species, number] => [s, opts.creatures[s]!]);
    if (!phone) return list;
    // Phones: fewer of the schooling fish, and a hard cap overall (taken off the biggest school first).
    const scaled = list.map(([s, n]): [Species, number] => [
      s,
      s === 'darter' || s === 'stripe' ? Math.max(1, Math.round(n * 0.6)) : n,
    ]);
    let total = scaled.reduce((a, [, n]) => a + n, 0);
    while (total > opts.phoneCap) {
      const biggest = scaled
        .filter(([s, n]) => (s === 'darter' || s === 'stripe') && n > 1)
        .sort((a, b) => b[1] - a[1])[0];
      if (!biggest) break;
      biggest[1]--;
      total--;
    }
    return scaled;
  }

  function populate() {
    const r = rng(opts.seed);
    const waterH = floor - top;
    for (const [species, n] of counts()) {
      const { w, h } = spriteSize(species);
      const kind = KIND[species];
      const depth = () => top + waterH * (kind.band[0] + (kind.band[1] - kind.band[0]) * r());
      const school = species === 'darter' || species === 'stripe';
      const spread = Math.min(70, W * 0.3);
      // Schools start together; the rest anywhere. Both clear of the words, where there's room.
      let cx = 0;
      let cy = 0;
      for (let tries = 0; tries < 12; tries++) {
        cx = W * (0.2 + r() * 0.6);
        cy = depth();
        if (!inWords(cx, cy, school ? spread + w : w, school ? 22 + h : h)) break;
      }
      const face: 1 | -1 = r() < 0.5 ? 1 : -1;
      for (let k = 0; k < n; k++) {
        let x = 0;
        let y = 0;
        for (let tries = 0; tries < 12; tries++) {
          x = school ? cx + (r() - 0.5) * spread : W * (0.1 + r() * 0.8);
          y = school ? cy + (r() - 0.5) * 22 : depth();
          if (species === 'crab' || species === 'whale' || !inWords(x, y, w, h)) break;
        }
        if (species === 'crab') y = floor - h / 2 + 1;
        if (species === 'whale') {
          x = W * 0.62;
          y = whaleLane(h, r);
        }
        const f: 1 | -1 = school ? face : r() < 0.5 ? 1 : -1;
        creatures.push({
          species,
          w,
          h,
          x: clamp(x, w, W - w),
          y: species === 'crab' ? y : clamp(y, top + h, floor - h),
          vx: f * kind.cruise * (0.7 + r() * 0.3),
          vy: 0,
          face: f,
          turn: f,
          t: r() * 3,
          wander: r() * Math.PI * 2,
          scared: 0,
          timer: r() * 2,
          walking: false,
          snap: 0,
          away: false,
        });
      }
    }
    creatures.sort((a, b) => ORDER.indexOf(a.species) - ORDER.indexOf(b.species));
  }

  // ---- Pointer: the fish keep clear of it ---------------------------------------------------------------
  const pointer = reduced ? null : usePointer();
  /** The pointer in art pixels, and how wide a berth the fish give it (0: none). */
  function threat(): { x: number; y: number; r: number } | null {
    const p = pointer?.state;
    if (!p?.active) return null;
    if (p.type !== 'mouse' && !p.pressed) return null;
    const rect = canvas.getBoundingClientRect();
    if (p.x < rect.left || p.x > rect.right || p.y < rect.top || p.y > rect.bottom) return null;
    const fast = Math.min(1, p.speed / 900);
    return {
      x: (p.x - rect.left) / px,
      y: (p.y - rect.top) / px,
      r: (p.type === 'mouse' ? 9 + 34 * fast : 34) * (4 / Math.max(2, px)) ** 0.5,
    };
  }

  // ---- Sound -------------------------------------------------------------------------------------------
  const sound = soundScope();
  const sea = sound.loop('components/water-loop', { gain: 0, filter: { type: 'lowpass', freq: 650, q: 0.4 } });
  const fizz = sound.loop('tools/bubbles', { gain: 0, filter: { type: 'lowpass', freq: 1400, q: 0.3 } });
  const pan = (x: number) => clamp((x / W) * 2 - 1, -1, 1) * 0.6;
  function ambience(on: boolean) {
    sea.set({ gain: on ? (night ? 0.16 : 0.2) : 0, rate: night ? 0.8 : 1 }, 0.6);
    fizz.set({ gain: on ? 0.05 : 0 }, 0.6);
  }

  // ---- Food ---------------------------------------------------------------------------------------------
  function feed(x?: number, y?: number) {
    const atSurface = x === undefined;
    const fx = x ?? W * (0.25 + Math.random() * 0.5);
    const fy = y ?? top + 2;
    const n = 3 + Math.floor(Math.random() * 3);
    for (let k = 0; k < n && pellets.length < 40; k++) {
      pellets.push({
        x: clamp(fx + (Math.random() - 0.5) * 8, 2, W - 2),
        y: clamp(fy + (Math.random() - 0.5) * (atSurface ? 2 : 6), top + 1, floor - 1),
        landed: -1,
        wob: Math.random() * 6,
      });
    }
    sound.play(['components/water-drop-1', 'components/water-drop-2'], { gain: 0.45, vary: 0.08, pan: pan(fx) });
    for (let k = 0; k < 3; k++) addBubble(fx + (Math.random() - 0.5) * 6, fy + 2, 0);
    if (status) status.textContent = 'Food dropped.';
    if (reduced) {
      // No animation: show where things end up.
      settle();
      draw();
    }
    show();
  }

  function addBubble(x: number, y: number, r: 0 | 1 | 2) {
    if (bubbles.length > 50) return;
    bubbles.push({ x, y, r, vy: 7 + r * 2 + Math.random() * 4, wob: Math.random() * 6 });
  }

  function eat(c: Creature, i: number) {
    const p = pellets[i];
    pellets.splice(i, 1);
    eaten++;
    if (c.species === 'crab') c.snap = 0.35;
    if (Math.random() < 0.5) addBubble(c.x + c.face * c.w * 0.4, c.y - 1, 0);
    if (c.species === 'crab') sound.play('components/tick-2', { gain: 0.22, rate: 0.85, vary: 0.05, pan: pan(p.x) });
    else sound.play('anima/bind', { gain: 0.12, rate: 1.7, vary: 0.12, throttle: 45, pan: pan(p.x) });
    if (status && !pellets.length) status.textContent = 'All the food is gone.';
  }

  // ---- One step of the simulation ------------------------------------------------------------------------
  let time = 0;
  function step(dt: number, quiet = false) {
    time += dt;
    const t = quiet ? null : threat();
    const waterH = floor - top;

    // Food sinks, wobbling; on the bottom it waits a while, then dissolves.
    for (let i = pellets.length - 1; i >= 0; i--) {
      const p = pellets[i];
      if (p.landed < 0) {
        p.wob += dt * 3;
        p.y += dt * 5.5;
        p.x += Math.sin(p.wob) * dt * 2;
        if (!opts.sand && p.y >= floor - 2) p.landed = 0;
        if (p.y >= floor) {
          p.y = floor;
          p.landed = 0;
        }
      } else if ((p.landed += dt) > 14) pellets.splice(i, 1);
    }

    for (const c of creatures) {
      const kind = KIND[c.species];
      c.t += dt;
      if (c.scared > 0) c.scared -= dt;

      if (c.species === 'whale') {
        whale(c, dt);
        continue;
      }
      if (c.species === 'crab') {
        crab(c, dt, t);
        continue;
      }

      let ax = 0;
      let ay = 0;
      // Wander.
      c.wander += (Math.random() - 0.5) * dt * 3;
      ax += Math.cos(c.wander) * kind.cruise * 0.6;
      ay += Math.sin(c.wander) * kind.cruise * 0.25;

      // Schools: stay close, line up, don't bump.
      if (c.species === 'darter' || c.species === 'stripe') {
        let n = 0;
        let mx = 0;
        let my = 0;
        let avx = 0;
        let avy = 0;
        let sx = 0;
        let sy = 0;
        const reach = c.species === 'darter' ? 22 : 26;
        for (const o of creatures) {
          if (o === c || o.species !== c.species) continue;
          const dx = o.x - c.x;
          const dy = o.y - c.y;
          const d2 = dx * dx + dy * dy;
          if (d2 > reach * reach) continue;
          n++;
          mx += o.x;
          my += o.y;
          avx += o.vx;
          avy += o.vy;
          const near = c.w * 1.35;
          if (d2 < near * near) {
            const d = Math.sqrt(d2) || 1;
            sx -= (dx / d) * (near - d);
            sy -= (dy / d) * (near - d) * 1.6;
          }
        }
        if (n) {
          ax += (mx / n - c.x) * 0.4 + (avx / n - c.vx) * 0.9 + sx * 4;
          ay += (my / n - c.y) * 0.4 + (avy / n - c.vy) * 0.9 + sy * 4;
        }
      }

      // Keep in the water and in its band of depth, turning well before the sides.
      // (Looking a little ahead, so a fish heading for the side turns before it gets there.)
      const margin = Math.max(16, c.w * 2);
      const ahead = c.x + c.vx * 0.8;
      if (ahead < margin) ax += (margin - ahead) * 4;
      if (ahead > W - margin) ax -= (ahead - (W - margin)) * 4;
      const lo = top + waterH * kind.band[0] + c.h / 2;
      const hi = Math.min(floor - c.h / 2 - 1, top + waterH * kind.band[1]);
      if (c.y < lo) ay += (lo - c.y) * 1.5;
      if (c.y > hi) ay -= (c.y - hi) * 1.5;

      // Jellies push themselves up in pulses and sink slowly in between.
      if (c.species === 'jelly') {
        c.timer -= dt;
        if (c.timer <= 0) {
          c.timer = 1.1 + Math.random() * 1.4;
          c.vy -= 9;
          c.t = 0; // the squeeze starts
        }
        ay += 3 - c.vy * 0.8;
        ax = Math.sin(time * 0.3 + c.wander) * 1.5 - c.vx * 0.5;
      }

      // Food: race to the nearest piece in reach.
      let hungry = false;
      if (kind.eats && c.scared <= 0 && pellets.length) {
        let best = -1;
        let bestD = kind.sense * kind.sense;
        for (let i = 0; i < pellets.length; i++) {
          const p = pellets[i];
          const dx = p.x - c.x;
          const dy = p.y - c.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD) [best, bestD] = [i, d2];
        }
        if (best >= 0) {
          hungry = true;
          const p = pellets[best];
          const d = Math.sqrt(bestD) || 1;
          const mouthX = c.x + c.face * c.w * 0.4;
          if (Math.hypot(p.x - mouthX, p.y - c.y) < 2.5 + c.h * 0.25) eat(c, best);
          else {
            ax += ((p.x - c.x) / d) * kind.max * 4 - c.vx * 1.5;
            ay += ((p.y - c.y) / d) * kind.max * 4 - c.vy * 1.5;
          }
        }
      }

      // Keep clear of the words: a fish about to swim into the text is steered over or under it (whichever
      // its depth band allows; the nearer if both), so the school doesn't settle on the headline. Food and
      // the pointer come first.
      if (!hungry && c.scared <= 0 && c.species !== 'jelly') {
        const aheadX = c.x + c.vx * 0.6;
        for (const b of clear) {
          const y0 = b.y0 - c.h / 2;
          const y1 = b.y1 + c.h / 2;
          if (aheadX < b.x0 - c.w / 2 || aheadX > b.x1 + c.w / 2 || c.y < y0 || c.y > y1) continue;
          const canUp = y0 >= lo;
          const canDown = y1 <= hi;
          if (!canUp && !canDown) continue;
          const up = canUp && (!canDown || c.y - y0 < y1 - c.y);
          ay += up ? -(12 + (c.y - y0) * 4) : 12 + (y1 - c.y) * 4;
        }
      }

      // The pointer: scatter.
      if (t) {
        const dx = c.x - t.x;
        const dy = c.y - t.y;
        const d = Math.hypot(dx, dy);
        const r = t.r + Math.max(c.w, c.h) * 0.5;
        if (d < r) {
          const push = ((r - d) / r) * (c.species === 'jelly' ? 30 : 420);
          ax += ((dx || Math.random() - 0.5) / (d || 1)) * push;
          ay += ((dy || Math.random() - 0.5) / (d || 1)) * push * 0.8;
          if (c.species !== 'jelly') {
            if (c.scared <= 0) {
              scaredCount++;
              if (!quiet)
                sound.play('anima/step', {
                  gain: 0.13,
                  rate: 1.15 + Math.random() * 0.6,
                  throttle: 55,
                  pan: pan(c.x),
                });
              if (Math.random() < 0.3) addBubble(c.x, c.y, 0);
            }
            c.scared = 0.7;
          }
        }
      }

      c.vx += ax * dt;
      c.vy += ay * dt;
      // Speed: back towards cruising, faster when fleeing or chasing food. Mostly level swimming.
      const speed = Math.hypot(c.vx, c.vy) || 1e-6;
      const target = c.scared > 0 ? kind.max * 1.25 : hungry ? kind.max : kind.cruise;
      const k = 1 - Math.exp(-dt * (c.scared > 0 ? 6 : 1.5));
      const next = speed + (target - speed) * k;
      const limit = c.species === 'jelly' ? kind.max : Math.max(next, kind.cruise * 0.35);
      c.vx = (c.vx / speed) * Math.min(limit, next);
      c.vy = (c.vy / speed) * Math.min(limit, next);
      if (c.species !== 'jelly') c.vy *= Math.exp(-dt * (hungry ? 0.5 : 1.6));
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.x = clamp(c.x, c.w / 2, W - c.w / 2);
      c.y = clamp(c.y, top + c.h / 2, floor - c.h / 2);
      if (c.species !== 'jelly' && Math.abs(c.vx) > 0.6) c.face = c.vx > 0 ? 1 : -1;
      c.turn += (c.face - c.turn) * (1 - Math.exp(-dt * 7));
    }

    // Bubbles rise, wobbling, from the seaweed now and then; they pop at the surface.
    if (!quiet && weed.length && Math.random() < dt * 0.7) {
      const s = weed[Math.floor(Math.random() * weed.length)];
      addBubble(s.x + 1, floor - 1, Math.random() < 0.3 ? 1 : 0);
    }
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      b.wob += dt * 4;
      b.y -= b.vy * dt;
      b.x += Math.sin(b.wob) * dt * 3;
      if (b.y < top + 1) {
        bubbles.splice(i, 1);
        if (!quiet && Math.random() < 0.45)
          sound.play(['backgrounds/drip-1', 'backgrounds/drip-2', 'backgrounds/drip-3'], {
            gain: 0.05 + b.r * 0.02,
            rate: 1.9 - b.r * 0.25,
            vary: 0.15,
            throttle: 300,
            pan: pan(b.x),
          });
      }
    }
  }

  function crab(c: Creature, dt: number, t: { x: number; y: number; r: number } | null) {
    c.snap = Math.max(0, c.snap - dt);
    c.timer -= dt;
    let target = 0;
    // Food on the bottom nearby: go and get it.
    let best = -1;
    let bestD = KIND.crab.sense;
    for (let i = 0; i < pellets.length; i++) {
      const p = pellets[i];
      if (p.landed < 0 && p.y < floor - 12) continue;
      const d = Math.abs(p.x - c.x);
      if (d < bestD) [best, bestD] = [i, d];
    }
    if (best >= 0) {
      const p = pellets[best];
      if (Math.abs(p.x - c.x) < 3 && p.y >= floor - 4) eat(c, best);
      else target = Math.sign(p.x - c.x) * KIND.crab.cruise * 1.6;
    } else {
      if (c.timer <= 0) {
        c.walking = !c.walking;
        c.timer = c.walking ? 1 + Math.random() * 2 : 1.5 + Math.random() * 3;
        c.face = Math.random() < 0.5 ? 1 : -1;
      }
      if (c.walking) target = c.face * KIND.crab.cruise;
    }
    if (t && Math.abs(c.x - t.x) < t.r + 10 && Math.abs(c.y - t.y) < t.r + 10) {
      if (c.scared <= 0) {
        scaredCount++;
        sound.play('anima/step', { gain: 0.12, rate: 0.9, throttle: 55, pan: pan(c.x) });
      }
      c.scared = 0.8;
      target = Math.sign(c.x - t.x || 1) * KIND.crab.max;
    }
    c.vx += (target - c.vx) * (1 - Math.exp(-dt * 8));
    c.x = clamp(c.x + c.vx * dt, c.w, W - c.w);
    c.y = floor - c.h / 2 + 1;
  }

  function whale(c: Creature, dt: number) {
    if (c.away) {
      c.timer -= dt;
      if (c.timer <= 0) {
        // Back in from one side.
        c.away = false;
        c.face = Math.random() < 0.5 ? 1 : -1;
        c.x = c.face > 0 ? -c.w : W + c.w;
        c.turn = c.face;
        c.y = whaleLane(c.h, Math.random);
      }
      return;
    }
    c.vx = c.face * KIND.whale.cruise;
    c.x += c.vx * dt;
    c.y += Math.sin(time * 0.4) * dt * 1.2;
    // Now and then a few bubbles from the blowhole.
    if (Math.random() < dt * 0.25)
      for (let k = 0; k < 4; k++) addBubble(c.x + c.face * c.w * 0.25, c.y - c.h / 2 - k * 3, 1);
    if (c.x < -c.w * 1.2 || c.x > W + c.w * 1.2) {
      c.away = true;
      c.timer = 8 + Math.random() * 10;
    }
  }

  /** A depth for the whale's pass that doesn't cross the words: high up if there's room, else a little deeper. */
  function whaleLane(h: number, rand: () => number) {
    let first = -1;
    for (let k = 0; k < 16; k++) {
      const y = top + (floor - top) * (k < 8 ? 0.18 + rand() * 0.2 : 0.38 + rand() * 0.25);
      if (first < 0) first = y;
      if (!inWords(W / 2, y, W, h + 2)) return y;
    }
    return first;
  }

  /** Reduced motion: work out where things end up after the food drops, and show that. */
  function settle() {
    for (let k = 0; k < 240; k++) step(1 / 60, true);
  }

  // ---- Drawing ------------------------------------------------------------------------------------------
  function draw() {
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(bg, 0, 0);
    const still = reduced;

    if (opts.rays && !night) {
      // Shafts of light from the surface, slanting and drifting.
      ctx.fillStyle = '#f2fdff';
      const n = Math.max(3, Math.round(W / 70));
      for (let i = 0; i < n; i++) {
        const x0 = ((i + 0.5) / n) * W + Math.sin(time * 0.12 + i * 1.7) * 8;
        const wTop = 5 + ((i * 7) % 6);
        const len = (floor - top) * 0.95;
        ctx.globalAlpha = 0.06 + 0.035 * Math.sin(time * 0.8 + i * 2.1);
        ctx.beginPath();
        ctx.moveTo(Math.round(x0), top);
        ctx.lineTo(Math.round(x0 + wTop), top);
        ctx.lineTo(Math.round(x0 + wTop * 2.2 + len * 0.32), top + len);
        ctx.lineTo(Math.round(x0 + len * 0.32), top + len);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    if (night) {
      // Plankton: specks that glow and fade.
      ctx.fillStyle = '#9af6ff';
      for (let i = 0; i < Math.round(W / 9); i++) {
        const x = (hash(i, 1, opts.seed) * W + time * (0.6 + hash(i, 2, 1) * 1.5)) % W;
        const y =
          top +
          ((((hash(i, 3, opts.seed) * (floor - top) - time * 0.8 * hash(i, 4, 2)) % (floor - top)) + (floor - top)) %
            (floor - top));
        ctx.globalAlpha = 0.15 + 0.35 * (0.5 + 0.5 * Math.sin(time * (1 + hash(i, 5, 3) * 2) + i));
        ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
      }
      ctx.globalAlpha = 1;
    }

    if (opts.surface) {
      // The surface: a bright line that ripples.
      ctx.fillStyle = night ? '#2b4f86' : '#b9f1f7';
      for (let x = 0; x < W; x++) {
        const y = Math.round(1 + Math.sin(x * 0.18 + time * 1.6) * 0.8 + Math.sin(x * 0.05 - time * 0.7) * 0.6);
        ctx.fillRect(x, 0, 1, y + 1);
      }
      ctx.fillStyle = night ? '#3c6aa8' : '#e8fdff';
      for (let x = 0; x < W; x += 1) {
        if (Math.sin(x * 0.31 + time * 2.4) > 0.75) ctx.fillRect(x, 2, 1, 1);
      }
    }

    drawWeed(time);

    for (const c of creatures) {
      if (c.away) continue;
      const def = SPRITES[c.species];
      const frames = sprites[c.species];
      let frame: number;
      if (c.species === 'crab')
        frame = c.snap > 0 ? 2 : c.walking || Math.abs(c.vx) > 1 ? def.cycle[Math.floor(c.t / def.frameTime) % 2] : 0;
      else if (c.species === 'jelly') {
        // Squeeze with each push, then open out again while it sinks.
        const p = c.t;
        frame = still ? 0 : p < 0.15 ? 1 : p < 0.55 ? 2 : p < 0.85 ? 1 : 0;
      } else {
        const speedUp = Math.min(3, Math.max(0.6, Math.hypot(c.vx, c.vy) / Math.max(1, KIND[c.species].cruise)));
        frame = still ? 0 : def.cycle[Math.floor((c.t * speedUp) / def.frameTime) % def.cycle.length];
      }
      if (still && c.species !== 'crab') frame = 0;
      const img = frames[frame];
      const x = Math.round(c.x - c.w / 2);
      const y = Math.round(c.y - c.h / 2);
      if (glow && c.species === 'jelly') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.55 + 0.25 * Math.sin(time * 2 + c.wander);
        ctx.drawImage(glow, Math.round(c.x - glow.width / 2), Math.round(c.y - 2 - glow.height / 2));
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      }
      if (c.species === 'jelly') ctx.globalAlpha = night ? 0.95 : 0.85;
      // Turning: the sprite narrows to a sliver and opens out facing the other way.
      const scale = c.species === 'crab' || c.species === 'jelly' ? 1 : c.turn;
      if (scale > 0.98) ctx.drawImage(img, x, y);
      else {
        const w = Math.max(1, Math.round(Math.abs(scale) * c.w));
        ctx.save();
        ctx.translate(Math.round(c.x), y);
        ctx.scale(scale < 0 ? -1 : 1, 1);
        ctx.drawImage(img, -Math.round(w / 2), 0, w, c.h);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }

    // Food.
    ctx.fillStyle = night ? '#d9b37a' : '#8a4b1f';
    for (const p of pellets) {
      ctx.globalAlpha = p.landed > 10 ? Math.max(0, (14 - p.landed) / 4) : 1;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    }
    ctx.globalAlpha = 1;

    // Bubbles: a dot, a little plus, or a ring.
    ctx.fillStyle = night ? '#8fd8ff' : '#e9fbff';
    for (const b of bubbles) {
      const x = Math.round(b.x);
      const y = Math.round(b.y);
      if (b.r === 0) ctx.fillRect(x, y, 1, 1);
      else if (b.r === 1) {
        ctx.globalAlpha = 0.85;
        ctx.fillRect(x - 1, y, 1, 1);
        ctx.fillRect(x + 1, y, 1, 1);
        ctx.fillRect(x, y - 1, 1, 1);
        ctx.fillRect(x, y + 1, 1, 1);
        ctx.globalAlpha = 1;
      } else {
        ctx.fillRect(x - 1, y - 2, 2, 1);
        ctx.fillRect(x - 1, y + 1, 2, 1);
        ctx.fillRect(x - 2, y - 1, 1, 2);
        ctx.fillRect(x + 1, y - 1, 1, 2);
      }
    }
  }

  // ---- Readout for tests and styling (only written when it changes) ---------------------------------------
  const shown: Record<string, string> = {};
  function show() {
    const values: Record<string, string> = {
      creatures: String(creatures.length),
      food: String(pellets.length),
      eaten: String(eaten),
      scared: String(scaredCount),
    };
    for (const [k, v] of Object.entries(values)) {
      if (shown[k] !== v) el.dataset[k] = shown[k] = v;
    }
  }

  // ---- Running: only while on screen (with reduced motion, nothing runs: it's a still picture) -------------
  let stopFrame: (() => void) | null = null;
  function start() {
    ambience(true);
    if (stopFrame || reduced) return;
    el.dataset.running = 'true';
    stopFrame = onFrame((_t, deltaMs) => {
      const dt = Math.min(Math.max(deltaMs, 1), 50) / 1000;
      step(dt);
      draw();
      show();
    });
  }
  function stop() {
    stopFrame?.();
    stopFrame = null;
    el.dataset.running = 'false';
    ambience(false);
  }

  const onFeedClick = () => feed();
  const onClick = (e: MouseEvent) => {
    const target = e.target as Element;
    if (target.closest('a, button, input, textarea, select, label, summary, [contenteditable]')) return;
    if (window.getSelection()?.toString()) return;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / px;
    const y = (e.clientY - rect.top) / px;
    if (x < 0 || y < 0 || x > W || y > floor) return;
    feed(x, Math.max(top + 1, y));
  };
  feedButton?.addEventListener('click', onFeedClick);
  el.addEventListener('click', onClick);
  if (feedButton) feedButton.hidden = false;

  measure();
  populate();
  draw();
  show();
  el.dataset.running = 'false';

  const ro = new ResizeObserver(() => {
    measure();
    draw();
  });
  ro.observe(el);
  // Web fonts change where the lines of text fall.
  let alive = true;
  document.fonts?.ready.then(() => alive && measureWords());
  const stopInView = onInView(el, (visible) => (visible ? start() : stop()));

  return {
    feed,
    destroy() {
      alive = false;
      stopInView();
      stop();
      ro.disconnect();
      pointer?.release();
      sound.dispose();
      feedButton?.removeEventListener('click', onFeedClick);
      el.removeEventListener('click', onClick);
      if (feedButton) feedButton.hidden = true;
      if (status) status.textContent = '';
      canvas.remove();
      for (const k of ['mounted', 'running', 'creatures', 'food', 'eaten', 'scared']) delete el.dataset[k];
    },
  };
}

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}

function hex(c: string): number[] {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** A repeatable 0–1 value for a grid position. */
function hash(x: number, y: number, seed: number) {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** A soft, stepped glow (rings of rising opacity), on the same pixel grid as everything else. */
function makeGlow(colour: string, radius: number): HTMLCanvasElement {
  const size = radius * 2 + 1;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const [r, g, b] = hex(colour);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - radius, y - radius) / radius;
      if (d > 1) continue;
      const a = Math.ceil((1 - d) * 4) / 4; // four steps
      const i = (y * size + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = Math.round(a * a * 90);
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
