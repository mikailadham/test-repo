import type { TransitionBeforeSwapEvent } from 'astro:transitions/client';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { gapPolygon, lineExtent, makeRiftLine, type RiftLineOptions } from './rift-line';
import { soundScope } from '../../lib/sound';

export interface RiftPageOptions {
  /** Milliseconds for the tear. */
  duration: number;
  /** Shape of the tear. */
  line: Partial<RiftLineOptions>;
}

const defaults: RiftPageOptions = { duration: 950, line: {} };
const STYLE_ID = 'rift-page-style';
const STEPS = 10;
let installed = false;

/**
 * Tear page navigations open with `<ClientRouter />` (View Transitions).
 *
 * Opt in per link with `data-rift`. Browser back and forward between pages that contain
 * a `[data-rift-page]` element tear too; going back runs the tear in reverse, so the earlier
 * page seals shut over the current one. Every navigation gets a new line.
 *
 * Without View Transitions, or with reduced motion, Astro's normal fade runs instead.
 * Call once, from the base layout.
 */
export function enableRiftPageTransitions(options: Partial<RiftPageOptions> = {}) {
  if (installed) return;
  installed = true;
  const opts = { ...defaults, ...options, line: { ...defaults.line, ...options.line } };

  document.addEventListener('astro:before-swap', (event) => {
    const e = event as TransitionBeforeSwapEvent;
    // Astro's simulated fallback has no real view transition to style.
    if (!('startViewTransition' in document) || !e.viewTransition || prefersReducedMotion()) return;

    const fromLink = e.sourceElement instanceof Element && e.sourceElement.closest('[data-rift]');
    const pageOptIn = !!document.querySelector('[data-rift-page]') || !!e.newDocument.querySelector('[data-rift-page]');
    const traverse = e.navigationType === 'traverse';
    if (!fromLink && !(traverse && pageOptIn)) return;

    const direction = e.direction === 'back' ? 'back' : 'forward';
    // Changes to the incoming document are kept by the swap, so the new <html> and <head>
    // carry the attribute and the keyframes while the transition runs.
    const style = e.newDocument.createElement('style');
    style.id = STYLE_ID;
    style.textContent = riftCss(direction, opts);
    e.newDocument.head.append(style);
    e.newDocument.documentElement.setAttribute('data-rift', direction);

    // The whole page tearing open (or sealing shut on the way back). One-shots only, so the
    // scope can go at once: nothing here keeps the speaker button showing.
    const sound = soundScope();
    if (direction === 'forward') {
      sound.play(['components/tear-1', 'components/tear-2'], { gain: 0.45, vary: 0.06 });
      sound.play(['components/whoosh-1', 'components/whoosh-2'], {
        gain: 0.22,
        rate: 0.85,
        delay: opts.duration / 4000,
      });
    } else {
      sound.play(['components/whoosh-1', 'components/whoosh-2'], { gain: 0.2, rate: 0.95 });
      sound.play('components/seal', { gain: 0.42, delay: (opts.duration * 0.85) / 1000 });
    }
    sound.dispose();

    e.viewTransition.finished.finally(() => {
      document.documentElement.removeAttribute('data-rift');
      document.getElementById(STYLE_ID)?.remove();
    });
  });
}

/** Keyframes for one tear. The gap opens from one side across, like a rip running. */
function riftCss(direction: 'forward' | 'back', opts: RiftPageOptions) {
  const line = makeRiftLine(opts.line);
  const { min, max } = lineExtent(line);
  const full = Math.max(max, 100 - min) + 4; // gap at which both halves are gone
  const fromLeft = Math.random() < 0.5;
  const frames: string[] = [];
  for (let k = 0; k <= STEPS; k++) {
    const s = k / STEPS;
    const shape = gapPolygon(line, (x) => {
      const across = fromLeft ? x / 100 : 1 - x / 100;
      // Each point starts opening a little after the one before it, then speeds up.
      const t = Math.min(Math.max(s * 1.5 - across * 0.5, 0), 1);
      return full * t * t * t;
    });
    frames.push(`${(s * 100).toFixed(0)}% { clip-path: ${shape}; }`);
  }
  const tear = frames.join('\n');
  const seal = frames.map((f, k) => f.replace(/^\d+%/, `${100 - (k * 100) / STEPS}%`)).join('\n');
  const ms = `${opts.duration}ms`;

  return direction === 'forward'
    ? `@keyframes rift-tear { ${tear} }
@keyframes rift-rise { from { transform: scale(1.08); filter: brightness(0.45); } to { transform: none; filter: none; } }
html[data-rift='forward']::view-transition-old(root) {
  animation: rift-tear ${ms} linear both; z-index: 1; mix-blend-mode: normal;
}
html[data-rift='forward']::view-transition-new(root) {
  animation: rift-rise ${ms} cubic-bezier(0.2, 0.7, 0.2, 1) both; mix-blend-mode: normal;
}`
    : `@keyframes rift-seal { ${seal} }
@keyframes rift-sink { from { transform: none; filter: none; } to { transform: scale(1.08); filter: brightness(0.45); } }
html[data-rift='back']::view-transition-new(root) {
  animation: rift-seal ${ms} linear both; z-index: 1; mix-blend-mode: normal;
}
html[data-rift='back']::view-transition-old(root) {
  animation: rift-sink ${ms} cubic-bezier(0.6, 0, 0.8, 0.3) both; mix-blend-mode: normal;
}`;
}
