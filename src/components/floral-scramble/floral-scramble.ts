import { gsap } from 'gsap';
import { SplitText } from 'gsap/SplitText';
import { onFrame } from '../../lib/loop';
import { onceInView } from '../../lib/in-view';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import './floral-scramble.css';

gsap.registerPlugin(SplitText);

export interface FloralScrambleOptions {
  /** When the first bloom plays. `manual` waits for `play()`. */
  trigger: 'load' | 'view' | 'manual';
  /** Bloom again when the pointer enters the text. */
  replayOnHover: boolean;
  /** Seconds from the first letter starting to the last letter starting. */
  duration: number;
  /** Seconds each letter spends as flowers before it settles. */
  scrambleTime: number;
  /** Seconds between flower swaps on one letter. */
  cycle: number;
  /** Order the letters bloom in. */
  order: 'left' | 'center' | 'random';
  /** Flower colours, picked at random. Defaults to the text colour. */
  colors: string[] | null;
}

export const defaults: FloralScrambleOptions = {
  trigger: 'view',
  replayOnHover: true,
  duration: 0.9,
  scrambleTime: 0.55,
  cycle: 0.09,
  order: 'left',
  colors: null,
};

export interface FloralScrambleInstance {
  play(): void;
  destroy(): void;
}

const SHAPE_COUNT = 5;

/** Build the flower outlines once and expose them as CSS variables on :root. */
function ensureShapes() {
  if (document.documentElement.style.getPropertyValue('--fs-shape-0')) return;
  const flower = (petals: number, rx: number, ry: number, dist: number, hole: number, dot: number) => {
    let shapes = '';
    for (let i = 0; i < petals; i++) {
      shapes += `<ellipse cx="50" cy="${50 - dist}" rx="${rx}" ry="${ry}" transform="rotate(${(360 / petals) * i} 50 50)"/>`;
    }
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
      `<mask id="m"><rect width="100" height="100" fill="#fff"/><circle cx="50" cy="50" r="${hole}"/></mask>` +
      `<g mask="url(#m)">${shapes}</g><circle cx="50" cy="50" r="${dot}"/></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  };
  const shapes = [
    flower(5, 17, 22, 24, 12, 7), // round five-petal
    flower(6, 11, 25, 25, 10, 6), // pointed six-petal
    flower(8, 7, 24, 26, 12, 9), // daisy
    flower(4, 19, 19, 22, 9, 6), // clover
    flower(12, 5, 20, 30, 16, 12), // aster
  ];
  shapes.forEach((s, i) => document.documentElement.style.setProperty(`--fs-shape-${i}`, s));
}

/** Small deterministic hash so a letter's flower sequence is random but stable within one bloom. */
function hash(a: number, b: number, c: number) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

type CharState = 'hidden' | 'flower' | 'text';

export function mount(el: HTMLElement, options: Partial<FloralScrambleOptions> = {}): FloralScrambleInstance {
  const opts = { ...defaults, ...options };
  const reduced = prefersReducedMotion();

  if (reduced) {
    el.removeAttribute('data-motion-pending');
    el.dataset.mounted = '';
    return { play() {}, destroy: () => void delete el.dataset.mounted };
  }

  ensureShapes();
  // Sound: a light petal rustle while letters swap flowers and settle. Silent until the visitor turns sound on.
  const sound = soundScope();
  const PETALS = ['components/petal-1', 'components/petal-2', 'components/petal-3'];
  let lastRustle = 0;
  const textColor = getComputedStyle(el).color;
  const colors = opts.colors?.length ? opts.colors : [textColor];

  const split = SplitText.create(el, {
    type: 'words,chars',
    wordsClass: 'fs-word',
    charsClass: 'fs-char',
    aria: 'auto',
  });
  const chars = split.chars as HTMLElement[];
  const flowers = chars.map((char) => {
    const flower = document.createElement('span');
    flower.className = 'fs-flower';
    flower.setAttribute('aria-hidden', 'true');
    char.append(flower);
    return flower;
  });

  const n = chars.length;
  const startAt = new Float32Array(n);
  const states: CharState[] = new Array(n).fill('text');
  const variants = new Int32Array(n).fill(-1);
  let runId = 0;
  let startTime = 0;
  let stopFrame: (() => void) | null = null;

  function computeOrder() {
    const step = n > 1 ? opts.duration / (n - 1) : 0;
    for (let i = 0; i < n; i++) {
      let rank = i;
      if (opts.order === 'center') rank = Math.abs(i - (n - 1) / 2) * 2;
      if (opts.order === 'random') rank = hash(i, runId, 7) * (n - 1);
      startAt[i] = rank * step + hash(i, runId, 3) * 0.08;
    }
  }

  let changes = 0; // letters that changed this frame, for the rustle
  let settled = 0;

  function setState(i: number, state: CharState, variant = -1) {
    const char = chars[i];
    const flower = flowers[i];
    if (states[i] === state && variants[i] === variant) return;
    if (state !== 'hidden') changes++;
    if (state === 'text' && states[i] === 'flower') settled++;
    states[i] = state;
    variants[i] = variant;
    char.dataset.fs = state;
    if (state === 'flower') {
      const r = hash(i, variant, runId);
      flower.dataset.shape = String(Math.floor(r * SHAPE_COUNT));
      flower.style.backgroundColor = colors[Math.floor(hash(i, variant, runId + 11) * colors.length)];
      flower.style.setProperty('--fs-rot', `${Math.round(r * 360)}deg`);
    }
  }

  function rustle() {
    const now = performance.now();
    if (!changes || now - lastRustle < 65) return;
    lastRustle = now;
    // Busier when many letters change at once, a little brighter as they settle into text.
    const busy = Math.min(1, changes / 6);
    sound.play(PETALS, {
      gain: 0.08 + 0.2 * busy + (settled ? 0.06 : 0),
      rate: settled ? 1.35 : 1.15,
      vary: 0.18,
      varyGain: 0.3,
      pan: (Math.random() - 0.5) * 0.4,
    });
  }

  function tick() {
    const t = (performance.now() - startTime) / 1000;
    let done = true;
    changes = settled = 0;
    for (let i = 0; i < n; i++) {
      const start = startAt[i];
      const end = start + opts.scrambleTime;
      if (t < start) {
        done = false;
      } else if (t < end) {
        done = false;
        setState(i, 'flower', Math.floor((t - start) / opts.cycle));
      } else {
        setState(i, 'text');
      }
    }
    rustle();
    if (done) {
      stopFrame?.();
      stopFrame = null;
    }
  }

  function play(fromEmpty = false) {
    if (stopFrame) return; // already blooming
    runId++;
    computeOrder();
    if (fromEmpty) chars.forEach((_, i) => setState(i, 'hidden'));
    startTime = performance.now();
    stopFrame = onFrame(tick);
  }

  // Start from empty: hide letters now, then show the element (it was hidden until JS ran).
  const startEmpty = opts.trigger !== 'manual';
  if (startEmpty) chars.forEach((_, i) => setState(i, 'hidden'));
  el.removeAttribute('data-motion-pending');

  let stopView = () => {};
  if (opts.trigger === 'load') play(true);
  if (opts.trigger === 'view') stopView = onceInView(el, () => play(true), { threshold: 0.3 });

  const onEnter = () => play(false);
  if (opts.replayOnHover) el.addEventListener('pointerenter', onEnter);
  el.dataset.mounted = '';

  return {
    play: () => play(false),
    destroy() {
      stopView();
      stopFrame?.();
      stopFrame = null;
      el.removeEventListener('pointerenter', onEnter);
      split.revert();
      sound.dispose();
      delete el.dataset.mounted;
    },
  };
}
