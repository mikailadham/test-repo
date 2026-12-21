import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import { comet } from './comet';
import { echo } from './echo';
import { onion } from './onion';
import { paint } from './paint';
import type { MotionTrailOptions, ModeInstance, TrailMode } from './shared';
import './motion-trail.css';

export type { MotionTrailOptions, TrailBlend, TrailMode } from './shared';

/** Good starting values for each mode. Anything you pass overrides them. */
export const defaults: Record<TrailMode, MotionTrailOptions> = {
  comet: { mode: 'comet', copies: 40, spacing: 16, fade: 1, blend: 'add', color: '#ffb347' },
  onion: { mode: 'onion', copies: 7, spacing: 55, fade: 0.85, blend: 'normal', color: '#ff5c39' },
  echo: { mode: 'echo', copies: 10, spacing: 40, fade: 1, blend: 'normal', color: '' },
  paint: { mode: 'paint', copies: 220, spacing: 16, fade: 1, blend: 'add', color: 'rainbow' },
};

export interface MotionTrailInstance {
  readonly mode: TrailMode;
  destroy(): void;
}

const MODES: Record<TrailMode, typeof comet> = { comet, onion, echo, paint };

/**
 * Expects:
 *   <div class="mt" data-mode="…">          ← el
 *     <div class="mt-stage">                  where the object moves (the canvas goes in here)
 *       comet / paint: <div class="mt-copy">…</div>, and a <button class="mt-play"> anywhere in el
 *       onion:         <button class="mt-ball"> (sits over the ball, for keyboard and dragging)
 *       echo:          <div class="mt-echoes"></div> <button class="mt-thing">your logo</button>
 */
export function mount(el: HTMLElement, options: Partial<MotionTrailOptions> = {}): MotionTrailInstance {
  const mode: TrailMode = options.mode && MODES[options.mode] ? options.mode : 'comet';
  const opts: MotionTrailOptions = { ...defaults[mode], ...stripUndefined(options), mode };
  opts.copies = Math.max(1, Math.round(opts.copies));
  opts.spacing = Math.max(4, opts.spacing);
  opts.fade = Math.min(1, Math.max(0, opts.fade));
  const stage = el.querySelector<HTMLElement>('.mt-stage') ?? el;
  const reduced = prefersReducedMotion();
  const sound = soundScope();
  el.dataset.mode = mode;
  el.dataset.tier = reduced ? 'static' : 'live';

  let instance: ModeInstance | null = null;
  try {
    instance = MODES[mode]({ el, stage, opts, reduced, sound });
  } catch (err) {
    sound.dispose();
    throw err;
  }
  el.dataset.mounted = '';

  return {
    mode,
    destroy() {
      instance?.destroy();
      instance = null;
      sound.dispose();
      delete el.dataset.tier;
      delete el.dataset.mounted;
    },
  };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
