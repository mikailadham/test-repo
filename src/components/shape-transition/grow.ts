import { gsap } from 'gsap';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import { coverRadius, FIT, shapeClip, type ShapeKind } from './shapes';

export interface GrowOptions {
  /** Seconds to grow from the button to full size (shrinking takes 85% of it). */
  duration: number;
  /** How far the star and the rounded square turn as they grow, in degrees. */
  spin: number;
}

export const growDefaults: GrowOptions = { duration: 0.85, spin: 40 };

export interface GrowTarget {
  /** The element the shape grows out of (its centre and size, measured now). */
  from: Element;
  shape: ShapeKind;
  /** Clip to everything except the shape: for a copy of the old screen lying on top. */
  hole?: boolean;
  /** Runs when it gets there (not when it's turned round on the way). */
  onDone?: () => void;
}

export interface Grower {
  /** Grow to cover the layer (1) or shrink back into `from` (0), from wherever it is now. */
  to(target: 0 | 1, how: GrowTarget): void;
  /** Jump to a point without animating (e.g. 1 for a layer that starts out covering). */
  set(progress: number, how: GrowTarget): void;
  /** Jump to the end of the current move. */
  finish(): void;
  /** 0 shrunk into the button, 1 covering the layer. */
  readonly progress: number;
  readonly busy: boolean;
  destroy(): void;
}

/**
 * Animates `clip-path: path()` on `layer` so a shape grows from a button until it covers the
 * layer, or shrinks back into it. Turning round halfway is smooth: it starts from wherever it
 * is. With reduced motion it crossfades instead.
 */
export function createGrower(layer: HTMLElement, options: Partial<GrowOptions> = {}): Grower {
  const opts = { ...growDefaults, ...options };
  const reduced = prefersReducedMotion();
  const state = { p: 0 };
  let tween: gsap.core.Tween | null = null;
  let how: GrowTarget | null = null;
  let target: 0 | 1 = 0;
  let origin = { cx: 0, cy: 0, r0: 1 };

  // Sound: a soft pop as the shape leaves the button and a whoosh as it grows; shrinking, the
  // whoosh swells in reverse and a pop lands it back in the button.
  const sound = soundScope();
  function voice(to: 0 | 1, seconds: number) {
    if (reduced) {
      sound.play(['components/tick-1', 'components/tick-2'], { gain: 0.18, vary: 0.05 });
    } else if (to === 1) {
      sound.play('ai-studio/pop', { gain: 0.3, rate: 0.9, vary: 0.06 });
      sound.play('shape-transition/grow', { gain: 0.34, vary: 0.05, delay: 0.03 });
    } else {
      sound.play('shape-transition/shrink', {
        gain: 0.34,
        vary: 0.04,
        delay: Math.max(0, seconds - 0.62),
      });
      sound.play('ai-studio/pop', { gain: 0.26, rate: 1.12, vary: 0.06, delay: seconds * 0.96 });
    }
  }

  function measure(from: Element) {
    const box = layer.getBoundingClientRect();
    const r = from.getBoundingClientRect();
    origin = {
      cx: r.left + r.width / 2 - box.left,
      cy: r.top + r.height / 2 - box.top,
      r0: (Math.min(r.width, r.height) / 2) * FIT[how?.shape ?? 'circle'],
    };
  }

  function apply() {
    if (!how) return;
    const w = layer.clientWidth;
    const h = layer.clientHeight;
    const { cx, cy, r0 } = origin;
    const p = state.p;
    if (reduced) {
      layer.style.clipPath = '';
      layer.style.opacity = String(how.hole ? 1 - p : p);
      return;
    }
    if (p >= 1 && !how.hole) {
      layer.style.clipPath = '';
      return;
    }
    const r1 = coverRadius(how.shape, cx, cy, w, h);
    const r = r0 + (r1 - r0) * p;
    const spin = how.shape === 'star' || how.shape === 'rounded' ? (opts.spin * Math.PI) / 180 : 0;
    layer.style.clipPath = shapeClip(
      how.shape,
      // The blob's bumps drift as it grows, and are back where they started when it lands.
      { cx, cy, r: Math.max(0, r), turn: spin * p, t: p * 1.6 },
      how.hole ? { width: w, height: h } : undefined,
    );
  }

  function settle() {
    tween = null;
    if (reduced) layer.style.opacity = '';
    if (target === 1 && !how?.hole) layer.style.clipPath = '';
    const done = how?.onDone;
    done?.();
  }

  return {
    to(next, h) {
      how = h;
      target = next;
      measure(h.from);
      tween?.kill();
      const distance = Math.abs(next - state.p);
      const base = reduced ? 0.3 : next === 1 ? opts.duration : opts.duration * 0.85;
      const seconds = Math.max(reduced ? 0.15 : 0.3, base * distance);
      if (distance > 0.001) voice(next, seconds);
      apply();
      tween = gsap.to(state, {
        p: next,
        duration: seconds,
        // Starting from rest it eases in and out; turned round halfway it carries on smoothly.
        ease: reduced ? 'none' : distance > 0.98 ? 'power2.inOut' : 'power2.out',
        onUpdate: apply,
        onComplete: settle,
      });
    },
    set(progress, h) {
      tween?.kill();
      tween = null;
      how = h;
      measure(h.from);
      state.p = progress;
      apply();
    },
    finish() {
      if (!tween) return;
      tween.progress(1);
    },
    get progress() {
      return state.p;
    },
    get busy() {
      return !!tween;
    },
    destroy() {
      tween?.kill();
      tween = null;
      layer.style.clipPath = '';
      layer.style.opacity = '';
      sound.dispose();
    },
  };
}
