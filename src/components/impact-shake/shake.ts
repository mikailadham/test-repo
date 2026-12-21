import { onFrame } from '../../lib/loop';

export type ShakeDirection = 'all' | 'horizontal' | 'vertical';

export interface ShakeOptions {
  /** How hard: 1 is a solid hit (about 16 px at the first swing), 0.2 a tap. */
  intensity: number;
  /** Seconds until it has died away. */
  decay: number;
  /**
   * `vertical` bounces up and down (something landed on it), `horizontal` shakes side to side
   * (the "no" of a wrong code), `all` jolts in every direction with a little turn (a big hit).
   */
  direction: ShakeDirection;
  /** Which way the first jolt goes, in degrees (0 = right, 90 = down). Defaults to down / right. */
  angle?: number;
  /** Swings per second. */
  frequency?: number;
}

interface Running {
  amp: number;
  start: number;
  opts: ShakeOptions;
  seeds: number[];
  resolve: Array<() => void>;
}

const running = new Map<HTMLElement, Running>();
let stopLoop: (() => void) | null = null;

/** Smooth noise from a few sines: -1 … 1. */
function wobble(t: number, seed: number) {
  return (
    (Math.sin(t * 1.0 + seed) * 0.5 + Math.sin(t * 2.3 + seed * 1.7) * 0.3 + Math.sin(t * 4.1 + seed * 2.9) * 0.2) *
    1.15
  );
}

function tick() {
  const now = performance.now();
  for (const [el, s] of running) {
    const t = (now - s.start) / 1000;
    const { decay, direction } = s.opts;
    const life = Math.max(0.05, decay);
    if (t >= life) {
      el.style.removeProperty('transform');
      running.delete(el);
      delete el.dataset.shaking;
      s.resolve.forEach((r) => r());
      continue;
    }
    // Falls off fast at first and then lingers a little, like a real knock.
    const env = Math.exp((-t / life) * 4.6) * (1 - t / life);
    const f = s.opts.frequency ?? (direction === 'horizontal' ? 11 : direction === 'vertical' ? 13 : 9);
    const a = ((s.opts.angle ?? (direction === 'horizontal' ? 0 : 90)) * Math.PI) / 180;
    let x = 0;
    let y = 0;
    let r = 0;
    if (direction === 'all') {
      // The first jolt goes along the hit, then it rattles every way.
      const push = Math.sin(Math.min(1, t * f * 2) * Math.PI) * (t < 0.5 / f ? 1 : 0);
      const n = t * f * Math.PI * 2;
      x = (Math.cos(a) * push + wobble(n, s.seeds[0]) * 0.8) * s.amp * 16 * env;
      y = (Math.sin(a) * push + wobble(n, s.seeds[1]) * 0.8) * s.amp * 16 * env;
      r = wobble(n * 0.8, s.seeds[2]) * s.amp * 1.6 * env;
    } else {
      // A damped swing along one axis, starting in the direction of the blow.
      const swing = Math.sin(t * f * Math.PI * 2) * s.amp * 16 * env;
      if (direction === 'horizontal') {
        x = swing * Math.sign(Math.cos(a) || 1);
        r = swing * 0.04;
      } else {
        y = swing * Math.sign(Math.sin(a) || 1);
        x = wobble(t * f * 6, s.seeds[0]) * s.amp * 1.5 * env;
        r = wobble(t * f * 4, s.seeds[1]) * s.amp * 0.5 * env;
      }
    }
    el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) rotate(${r.toFixed(3)}deg)`;
  }
  if (!running.size) {
    stopLoop?.();
    stopLoop = null;
  }
}

/**
 * Shake `el` once, decaying quickly. A shake that lands while one is still going adds to it.
 * Resolves when it has settled (the transform is removed again). Uses the shared frame loop
 * only while something is shaking.
 */
export function shake(el: HTMLElement, opts: ShakeOptions): Promise<void> {
  return new Promise((resolve) => {
    const prev = running.get(el);
    const now = performance.now();
    if (prev) {
      // Keep what's left of the old one and add the new hit.
      const t = (now - prev.start) / 1000;
      const left = Math.max(0, 1 - t / Math.max(0.05, prev.opts.decay));
      prev.amp = Math.min(2.2, prev.amp * left + opts.intensity);
      prev.start = now;
      prev.opts = opts;
      prev.resolve.push(resolve);
    } else {
      running.set(el, {
        amp: opts.intensity,
        start: now,
        opts,
        seeds: [Math.random() * 100, Math.random() * 100, Math.random() * 100],
        resolve: [resolve],
      });
    }
    el.dataset.shaking = '';
    if (!stopLoop) stopLoop = onFrame(tick);
  });
}

/** Stop any shake on `el` at once and put it back. */
export function stopShake(el: HTMLElement) {
  const s = running.get(el);
  if (!s) return;
  running.delete(el);
  el.style.removeProperty('transform');
  delete el.dataset.shaking;
  s.resolve.forEach((r) => r());
}
