import { onFrame } from '../../lib/loop';

/**
 * A small damped-spring solver, shared by the overshoot, pop-in, count-up and burst components.
 *
 * The spring is solved exactly (the closed form of a damped harmonic oscillator), not stepped with
 * Euler, so it is stable at any frame rate and the same stiffness and damping always give the same
 * curve. Mass is 1 unless given.
 *
 *   const s = new Spring(0, { stiffness: 320, damping: 16 });
 *   s.target = 1;
 *   const run = drive((dt) => { const moving = s.step(dt); el.style.translate = `${s.value * 100}px`; return moving; });
 *   run.wake();   // runs on the shared frame loop until the spring settles, then stops by itself
 */

export interface SpringConfig {
  /** How hard it pulls toward the target. Higher: faster. */
  stiffness: number;
  /** How much the motion is slowed. Lower: more overshoot and bounce. */
  damping: number;
  mass?: number;
}

/** Damping ratio: below 1 it overshoots, 1 is the fastest with no overshoot, above 1 is sluggish. */
export function dampingRatio({ stiffness, damping, mass = 1 }: SpringConfig): number {
  return damping / (2 * Math.sqrt(stiffness * mass));
}

/** The damping that gives no overshoot (critical damping) for a stiffness. */
export function criticalDamping(stiffness: number, mass = 1): number {
  return 2 * Math.sqrt(stiffness * mass);
}

/** The same spring with critical damping: as fast as it can be without going past the target. */
export function critical(cfg: SpringConfig): SpringConfig {
  return { ...cfg, damping: criticalDamping(cfg.stiffness, cfg.mass) };
}

/**
 * Where a spring is after `t` seconds. `x0` is the starting offset from the target and `v0` the
 * starting velocity (units per second). Returns the offset from the target and the velocity.
 */
export function solve(cfg: SpringConfig, x0: number, v0: number, t: number): { x: number; v: number } {
  const m = cfg.mass ?? 1;
  const w0 = Math.sqrt(cfg.stiffness / m);
  const zeta = dampingRatio(cfg);
  if (zeta < 0.9999) {
    const a = zeta * w0;
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const B = (v0 + a * x0) / wd;
    const e = Math.exp(-a * t);
    const c = Math.cos(wd * t);
    const s = Math.sin(wd * t);
    return { x: e * (x0 * c + B * s), v: e * ((B * wd - a * x0) * c - (x0 * wd + a * B) * s) };
  }
  if (zeta <= 1.0001) {
    const B = v0 + w0 * x0;
    const e = Math.exp(-w0 * t);
    return { x: e * (x0 + B * t), v: e * (B - w0 * (x0 + B * t)) };
  }
  const root = Math.sqrt(zeta * zeta - 1);
  const r1 = -w0 * (zeta - root);
  const r2 = -w0 * (zeta + root);
  const c2 = (v0 - r1 * x0) / (r2 - r1);
  const c1 = x0 - c2;
  const e1 = Math.exp(r1 * t);
  const e2 = Math.exp(r2 * t);
  return { x: c1 * e1 + c2 * e2, v: r1 * c1 * e1 + r2 * c2 * e2 };
}

/**
 * Seconds until a spring going from 0 to 1 (from rest, or with `v0`) stays within `precision` of
 * the target for good.
 */
export function settleTime(cfg: SpringConfig, v0 = 0, precision = 0.002): number {
  const step = 1 / 240;
  let last = 0;
  for (let t = 0; t < 12; t += step) {
    const { x, v } = solve(cfg, -1, v0, t);
    if (Math.abs(x) > precision || Math.abs(v) > precision * 20) last = t + step;
    else if (t - last > 0.5) break; // calm for half a second: it has settled
  }
  return last;
}

/** How far past the target a spring from 0 to 1 goes at most (0 when it never overshoots). */
export function peakOvershoot(cfg: SpringConfig, v0 = 0): number {
  const end = settleTime(cfg, v0);
  let peak = 0;
  for (let t = 0; t <= end; t += 1 / 480) peak = Math.max(peak, solve(cfg, -1, v0, t).x);
  return peak;
}

/**
 * A GSAP ease that follows the spring, with the duration it needs. The ease returns values above 1
 * while the spring overshoots.
 *
 *   const { ease, duration } = springEase({ stiffness: 400, damping: 18 });
 *   gsap.to(el, { scale: 1, ease, duration });
 */
export function springEase(cfg: SpringConfig, v0 = 0): { ease: (p: number) => number; duration: number } {
  const duration = Math.max(0.05, settleTime(cfg, v0));
  return {
    duration,
    ease: (p: number) => (p >= 1 ? 1 : 1 + solve(cfg, -1, v0, p * duration).x),
  };
}

/** One value that springs toward its target, with its velocity kept when the target changes. */
export class Spring {
  value: number;
  velocity = 0;
  target: number;
  config: SpringConfig;
  /** Within this distance (and slow), it counts as settled and snaps to the target. */
  precision: number;

  constructor(value: number, config: SpringConfig, precision = 0.001) {
    this.value = value;
    this.target = value;
    this.config = config;
    this.precision = precision;
  }

  get settled(): boolean {
    return this.value === this.target && this.velocity === 0;
  }

  /** Move `dt` seconds on. Returns true while it is still moving. */
  step(dt: number): boolean {
    if (this.settled) return false;
    const { x, v } = solve(this.config, this.value - this.target, this.velocity, dt);
    this.value = this.target + x;
    this.velocity = v;
    if (Math.abs(x) < this.precision && Math.abs(v) < this.precision * 10) {
      this.value = this.target;
      this.velocity = 0;
      return false;
    }
    return true;
  }

  /** Jump straight to a value, at rest. */
  jump(value: number) {
    this.value = value;
    this.target = value;
    this.velocity = 0;
  }
}

/**
 * Run `tick(dt)` on the shared frame loop while it returns true, then stop. `wake()` starts it again
 * (it's safe to call any time), so nothing runs while everything is at rest.
 */
export function drive(tick: (dt: number) => boolean): { wake(): void; stop(): void; readonly running: boolean } {
  let stopFrame: (() => void) | null = null;
  const stop = () => {
    stopFrame?.();
    stopFrame = null;
  };
  return {
    wake() {
      if (stopFrame) return;
      stopFrame = onFrame((_t, deltaMs) => {
        if (!tick(Math.min(Math.max(deltaMs, 0), 64) / 1000)) stop();
      });
    },
    stop,
    get running() {
      return stopFrame !== null;
    },
  };
}
