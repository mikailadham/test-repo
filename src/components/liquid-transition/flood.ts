import { gsap } from 'gsap';
import { onFrame } from '../../lib/loop';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope, type SoundHandle } from '../../lib/sound';
import {
  clipPolygon,
  frontAt,
  horizontal,
  makeWave,
  span,
  toXY,
  travel,
  type Box,
  type Edge,
  type FrontState,
} from './liquid-front';
import { createGLRenderer, MAX_DROPS, type Drop, type LiquidRenderer } from './liquid-gl';
import { createSvgRenderer } from './liquid-svg';

export interface FloodOptions {
  /** Draw the edge with WebGL when it's available (otherwise SVG). */
  webgl: boolean;
  maxDpr: number;
  /** Seconds for the liquid to cross. */
  duration: number;
  /** How much the front rolls and wobbles, 0–2. */
  wobble: number;
  /** How many drips, 0–2 (0 = none). */
  drips: number;
  /** What it sounds like: a wave washing across, or a stream pouring down. */
  voice: 'wave' | 'pour';
}

export const floodDefaults: FloodOptions = {
  webgl: true,
  maxDpr: 2,
  duration: 1.3,
  wobble: 1,
  drips: 1,
  voice: 'wave',
};

export interface FloodRun {
  /** The element the front cuts. It must cover the stage. */
  layer: HTMLElement;
  /** Which side of the front the layer shows on: the liquid (wet) or what's left (dry). */
  side: 'wet' | 'dry';
  /** fill: the front comes in from `from` and crosses. drain: it goes back out to `from`. */
  mode: 'fill' | 'drain';
  from: Edge;
  /** What the liquid looks like: a CSS colour, and optionally the picture it's made of. */
  color: string;
  image?: HTMLImageElement | null;
  /** Matches a CSS scrim on the screen: darkening toward the bottom, 0–1. */
  scrim?: number;
  /** Elements that bob as the liquid settles (fill only). */
  settle?: Element[];
  duration?: number;
  onDone?: () => void;
}

export type FloodTier = 'webgl' | 'svg' | 'static';

export interface Flood {
  run(r: FloodRun): void;
  /** Jump to the end of the current run (its onDone still runs). */
  finish(): void;
  readonly busy: boolean;
  readonly tier: FloodTier;
  destroy(): void;
}

interface Sim {
  along: number;
  side: number;
  va: number;
  vs: number;
  r: number;
  r0: number;
  life: number;
  age: number;
}

const SETTLE = 1.1;
const rand = (min: number, max: number) => min + Math.random() * (max - min);
const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

let probe: CanvasRenderingContext2D | null = null;
function ctx2d() {
  if (!probe) {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    probe = c.getContext('2d', { willReadFrequently: true });
  }
  return probe;
}

/** A CSS colour as three numbers 0–1. */
export function parseColor(css: string): [number, number, number] {
  const c = ctx2d();
  if (!c) return [0.5, 0.5, 0.5];
  c.clearRect(0, 0, 1, 1);
  c.fillStyle = '#808080';
  c.fillStyle = css;
  c.fillRect(0, 0, 1, 1);
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}

/** The average colour of a loaded picture, as a CSS colour, or null. */
export function averageColor(img: HTMLImageElement | null | undefined): string | null {
  if (!img || !img.complete || !img.naturalWidth) return null;
  const c = ctx2d();
  if (!c) return null;
  try {
    c.clearRect(0, 0, 1, 1);
    c.drawImage(img, 0, 0, 1, 1);
    const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
    return `rgb(${r} ${g} ${b})`;
  } catch {
    return null;
  }
}

/**
 * The liquid itself. `stage` is the box the liquid crosses; `fx` (covering it, on top of the
 * screens) holds the canvas or SVG that draws the edge. Each run moves one front across the
 * stage: the layer it cuts is real HTML, clipped with `clip-path: polygon()` along the same
 * curve the overlay draws, so the new screen is live and readable the whole time.
 */
export function createFlood(stage: HTMLElement, fx: HTMLElement, options: Partial<FloodOptions> = {}): Flood {
  const opts = { ...floodDefaults, ...options };
  const reduced = prefersReducedMotion();
  let renderer: LiquidRenderer | null = null;
  let tier: FloodTier = 'static';
  let current: { end(): void } | null = null;

  function useSvg() {
    renderer?.destroy();
    renderer = createSvgRenderer(fx);
    tier = 'svg';
  }
  if (!reduced) {
    renderer = opts.webgl ? createGLRenderer(fx, { maxDpr: opts.maxDpr, onFail: () => useSvg() }) : null;
    if (renderer) tier = 'webgl';
    else useSvg();
  }

  // Sound: a wash (or a pour) as it floods, water running while the front moves, a drop now and
  // then as drips fly off, a slosh as it settles, and a gurgle as it drains away.
  const sound = soundScope();
  const flow: SoundHandle | null = reduced
    ? null
    : sound.loop(opts.voice === 'pour' ? 'teardown/juice-pour' : 'components/water-loop', {
        gain: 0,
        filter: { type: 'lowpass', freq: 1200, q: 0.4 },
      });
  const DROPS = ['components/water-drop-1', 'components/water-drop-2', 'components/water-drop-3'];

  function crossfade(r: FloodRun) {
    // Reduced motion: no liquid, a short crossfade.
    sound.play('components/water-drop-2', { gain: 0.12, vary: 0.05 });
    const appear = (r.side === 'wet') === (r.mode === 'fill');
    const tween = gsap.fromTo(
      r.layer,
      { opacity: appear ? 0 : 1 },
      { opacity: appear ? 1 : 0, duration: 0.3, ease: 'none', onComplete: () => end() },
    );
    function end() {
      if (current !== run) return;
      current = null;
      tween.kill();
      gsap.set(r.layer, { clearProps: 'opacity' });
      r.onDone?.();
    }
    const run = { end };
    current = run;
  }

  function flood(r: FloodRun) {
    const box: Box = { width: Math.max(1, stage.clientWidth), height: Math.max(1, stage.clientHeight), edge: r.from };
    const len = travel(box);
    const sp = span(box);
    const fill = r.mode === 'fill';
    const D = r.duration ?? opts.duration;
    const scale = clamp(Math.min(box.width, box.height) / 700, 0.65, 1.5);
    const A = clamp(Math.min(len, sp) * 0.085, 14, 80) * (0.55 + 0.45 * clamp(opts.wobble, 0, 2));
    const wave = makeWave(box, clamp(opts.wobble, 0, 2));
    const ease = gsap.parseEase(fill ? 'power2.inOut' : 'power2.in');
    const color = parseColor(r.color);
    const image = r.image ?? null;
    const scrim = r.scrim ?? 0;
    const sims: Sim[] = [];
    const start = gsap.ticker.time;
    let phase: 'flow' | 'settle' = 'flow';
    let settleStart = 0;
    let lastSpawn = start;
    let prevBase = fill ? -A : len + A;
    const bob = fill ? (r.settle ?? []) : [];
    const axis = horizontal(r.from) ? 'x' : 'y';
    const push = r.from === 'left' || r.from === 'top' ? 1 : -1;
    const gravityOnAlong = r.from === 'top' ? 1 : r.from === 'bottom' ? -1 : 0;

    if (fill) sound.play('liquid-transition/pour', { gain: opts.voice === 'pour' ? 0.3 : 0.42, vary: 0.05 });
    else sound.play('liquid-transition/drain', { gain: 0.5, vary: 0.06 });

    const toDrops = (): Drop[] =>
      sims.map((s) => {
        const [x, y] = toXY(box, s.along, s.side);
        return { x, y, r: s.r };
      });

    function spawn(front: FrontState, frontSpeed: number) {
      const r0 = rand(3, 9) * scale;
      let side: number;
      let along: number;
      let va: number;
      let vs: number;
      let life: number;
      if (fill) {
        // Flicked off one of the leading tips of the wave.
        const tips: [number, number][] = [];
        for (let i = 0; i <= 20; i++) {
          const s = (sp * i) / 20;
          tips.push([s, frontAt(front, s)]);
        }
        tips.sort((a, b) => b[1] - a[1]);
        side = tips[Math.floor(Math.random() * 4)][0] + rand(-10, 10);
        along = frontAt(front, side) + r0 * 0.3;
        va = frontSpeed * rand(1.3, 2) + rand(40, 120) * scale;
        vs = rand(-40, 40) * scale;
        life = rand(0.7, 1.3);
      } else {
        // Left behind on the dry side as the liquid pulls back.
        side = rand(0, sp);
        along = frontAt(front, side) + r0 + rand(2, 10) * scale;
        va = rand(-8, 8);
        vs = rand(-6, 6);
        life = rand(0.45, 0.8);
      }
      sims.push({ along, side, va, vs, r: r0, r0, life, age: 0 });
      if (fill && Math.random() < 0.45) sound.play(DROPS, { gain: 0.1, vary: 0.15, varyGain: 0.3, throttle: 110 });
    }

    function simulate(dt: number, front: FrontState | null) {
      for (let i = sims.length - 1; i >= 0; i--) {
        const s = sims[i];
        s.age += dt;
        const g = (fill ? 900 : 70) * scale;
        if (gravityOnAlong) s.va += g * gravityOnAlong * dt;
        else {
          s.vs += g * dt;
          if (fill) s.va *= Math.exp(-1.5 * dt);
        }
        s.along += s.va * dt;
        s.side += s.vs * dt;
        s.r = fill ? s.r0 * Math.exp(-0.35 * s.age) : s.r0 * Math.max(0, 1 - s.age / s.life);
        const inside = front ? frontAt(front, s.side) - s.along > s.r * 0.6 : fill;
        const gone =
          s.r < 0.6 || s.along > len + 30 || s.along < -30 || s.side < -30 || s.side > sp + 30 || s.age > 2.5;
        if (gone || (fill && inside)) sims.splice(i, 1);
      }
    }

    const stop = onFrame((time, deltaMs) => {
      const dt = Math.min(deltaMs, 50) / 1000;
      const el = time - start;
      if (phase === 'flow') {
        const u = Math.min(el / D, 1);
        const e = ease(u);
        const base = fill ? -A + e * (len + 2 * A) : len + A - e * (len + 2 * A);
        const amp = A * (0.38 + 0.62 * Math.sin(Math.PI * u));
        const front: FrontState = { wave, t: el, base, amp };
        const frontSpeed = dt > 0 ? Math.abs(base - prevBase) / dt : 0;
        prevBase = base;
        if (
          opts.drips > 0 &&
          u > 0.06 &&
          u < (fill ? 0.8 : 0.9) &&
          sims.length < MAX_DROPS - 2 &&
          time - lastSpawn > rand(0.04, 0.08) / opts.drips
        ) {
          lastSpawn = time;
          spawn(front, frontSpeed);
        }
        simulate(dt, front);
        r.layer.style.clipPath = clipPolygon(box, front, r.side);
        renderer?.draw({ box, front, drops: toDrops(), color, image, scrim, settle: 0, ridge: 0, t: el });
        const level = clamp(frontSpeed / (len / D), 0, 1.6);
        flow?.set({
          gain: level * (fill ? 0.3 : 0.2),
          rate: (fill ? 0.92 : 0.75) + level * 0.18,
          filter: { freq: 700 + level * 1800 },
        });
        if (u >= 1) {
          if (r.side === 'wet' && fill) r.layer.style.clipPath = '';
          if (fill) {
            phase = 'settle';
            settleStart = time;
            sims.length = 0;
            flow?.set({ gain: 0 }, 0.25);
            sound.play('backgrounds/water-swish', { gain: 0.16, rate: 1.1, duration: 0.9, fadeOut: 0.5, vary: 0.05 });
            if (bob.length)
              gsap.fromTo(
                bob,
                { [axis]: push * 12 * scale },
                { [axis]: 0, duration: 1.1, ease: 'elastic.out(1, 0.4)', overwrite: true },
              );
          } else end();
        }
      } else {
        const s = Math.min((time - settleStart) / SETTLE, 1);
        const strength = Math.sin((Math.PI / 2) * Math.min(s * 4, 1)) * Math.pow(1 - s, 1.6);
        renderer?.draw({
          box,
          front: null,
          drops: [],
          color,
          image,
          scrim,
          settle: strength,
          ridge: len - s * len * 0.75,
          t: el,
        });
        if (s >= 1) end();
      }
    });

    function end() {
      if (current !== run) return;
      current = null;
      stop();
      sims.length = 0;
      renderer?.draw(null);
      flow?.set({ gain: 0 }, 0.2);
      if (bob.length) {
        gsap.killTweensOf(bob);
        gsap.set(bob, { clearProps: 'transform' });
      }
      r.layer.style.clipPath = '';
      r.onDone?.();
    }
    const run = { end };
    current = run;
  }

  return {
    run(r) {
      current?.end();
      if (reduced) crossfade(r);
      else flood(r);
    },
    finish() {
      current?.end();
    },
    get busy() {
      return !!current;
    },
    get tier() {
      return tier;
    },
    destroy() {
      current?.end();
      renderer?.destroy();
      renderer = null;
      sound.dispose();
    },
  };
}
