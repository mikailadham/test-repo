import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { blindsClip, closedClip, OPEN, type RevealDirection } from './clip-shapes';
import { soundScope } from '../../lib/sound';

gsap.registerPlugin(ScrollTrigger);

export interface RevealOnScrollOptions {
  /** Which side each item wipes in from, or `blinds` (horizontal slats opening). */
  direction: RevealDirection | 'blinds';
  /** Seconds for one wipe. */
  duration: number;
  /** Seconds between items that enter together. */
  stagger: number;
  /** Number of slats for `blinds`. */
  bars: number;
}

export const defaults: RevealOnScrollOptions = {
  direction: 'up',
  duration: 1.1,
  stagger: 0.12,
  bars: 8,
};

export interface RevealOnScrollInstance {
  destroy(): void;
}

/**
 * Wipes each `[data-reveal]` inside `el` (or `el` itself if there are none) into view the
 * first time it scrolls in. A `data-reveal="right"` value on an item overrides the direction.
 * `el` should carry `data-motion-pending` so nothing shows before it's set up.
 */
export function mount(el: HTMLElement, options: Partial<RevealOnScrollOptions> = {}): RevealOnScrollInstance {
  const opts = { ...defaults, ...options };
  const found = [...el.querySelectorAll<HTMLElement>('[data-reveal]')];
  const items = found.length ? found : [el];
  const triggers: ScrollTrigger[] = [];

  if (prefersReducedMotion()) {
    el.removeAttribute('data-motion-pending');
    el.dataset.mounted = '';
    return {
      destroy() {
        delete el.dataset.mounted;
      },
    };
  }

  const directionOf = (item: HTMLElement) =>
    (item.dataset.reveal || opts.direction) as RevealOnScrollOptions['direction'];

  items.forEach((item) => {
    const direction = directionOf(item);
    if (direction === 'blinds') item.style.clipPath = blindsClip(opts.bars, 0);
    else item.style.clipPath = closedClip(direction);
  });
  el.removeAttribute('data-motion-pending');

  // Sound: a swish for each item as it wipes in; blinds get a quick run of slats instead.
  const sound = soundScope();
  const SWISHES = ['components/swish-1', 'components/swish-2', 'components/swish-3'];

  // Items that enter at the same moment are staggered; batch groups them.
  const batch = ScrollTrigger.batch(items, {
    start: 'top 88%',
    once: true,
    onEnter: (entering) => {
      (entering as HTMLElement[]).forEach((item, i) => {
        const direction = directionOf(item);
        const delay = i * opts.stagger;
        const image = item.querySelector('img');
        if (direction === 'blinds') {
          for (let k = 0; k < 4; k++)
            sound.play(['components/tick-1', 'components/tick-2'], {
              gain: 0.1,
              rate: 0.7 + k * 0.08,
              vary: 0.1,
              delay: delay + 0.12 + k * 0.07,
            });
        } else {
          sound.play(SWISHES, { gain: 0.2, rate: 0.85, vary: 0.08, varyGain: 0.2, delay });
        }
        if (direction === 'blinds') {
          const state = { open: 0 };
          gsap.to(state, {
            open: 1,
            duration: opts.duration,
            delay,
            ease: 'power3.inOut',
            onUpdate: () => (item.style.clipPath = blindsClip(opts.bars, state.open)),
            onComplete: () => (item.style.clipPath = ''),
          });
        } else {
          gsap.to(item, {
            clipPath: OPEN,
            duration: opts.duration,
            delay,
            ease: 'expo.out',
            onComplete: () => (item.style.clipPath = ''),
          });
        }
        if (image)
          gsap.fromTo(image, { scale: 1.2 }, { scale: 1, duration: opts.duration * 1.5, delay, ease: 'expo.out' });
      });
    },
  });
  triggers.push(...batch);
  el.dataset.mounted = '';

  return {
    destroy() {
      triggers.forEach((t) => t.kill());
      sound.dispose();
      items.forEach((item) => {
        gsap.killTweensOf(item);
        const image = item.querySelector('img');
        if (image) gsap.killTweensOf(image);
        item.style.clipPath = '';
        if (image) gsap.set(image, { clearProps: 'transform' });
      });
      delete el.dataset.mounted;
    },
  };
}
