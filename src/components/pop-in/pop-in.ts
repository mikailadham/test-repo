import { gsap } from 'gsap';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import { springEase } from '../overshoot/spring';
import './pop-in.css';

export type PopOrigin =
  | 'center'
  | 'top'
  | 'bottom'
  | 'left'
  | 'right'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'pointer';

export interface PopInOptions {
  /** Seconds between one item and the next. */
  stagger: number;
  /** Where each item grows from. `pointer`: out from the last click or tap (or the middle). */
  origin: PopOrigin;
  /** `dom`: in page order. `distance`: nearest the origin first, in a wave. `auto`: distance for `pointer`. */
  order: 'auto' | 'dom' | 'distance';
  /** Spring stiffness: higher pops faster. */
  stiffness: number;
  /** Spring damping: lower bounces more. */
  damping: number;
  /** Scale it starts from. */
  from: number;
  /** Degrees of tilt it starts with, for a little wobble. */
  rotate: number;
  /** `scroll`: each item pops as it scrolls into view. `manual`: when `play()` is called. */
  trigger: 'scroll' | 'manual';
  /** Share of an item that must be on screen before it pops (scroll trigger). */
  threshold: number;
  /** How much higher each pop sounds than the one before. */
  pitchStep: number;
  /** Click (or tap) the container to replay from there. */
  replayOnClick: boolean;
  /** Clicking an item pops it again (press feedback, like opening an app from a dock). */
  repopOnClick: boolean;
}

export const defaults: PopInOptions = {
  stagger: 0.06,
  origin: 'center',
  order: 'auto',
  stiffness: 420,
  damping: 22,
  from: 0,
  rotate: 0,
  trigger: 'scroll',
  threshold: 0.25,
  pitchStep: 0.04,
  replayOnClick: false,
  repopOnClick: false,
};

export interface PopInInstance {
  /** Pop in every item that is still hidden. */
  play(): void;
  /** Pop everything out, then in again (from a point in viewport pixels, for the `pointer` origin). */
  replay(point?: { x: number; y: number }): void;
  /** Pop one element in: an item already inside, or one just added (a new toast, a new message). */
  popIn(node: HTMLElement, delay?: number): void;
  /** Pop one element out. Resolves when it has gone. */
  popOut(node: HTMLElement): Promise<void>;
  /** Change options from now on. */
  set(options: Partial<PopInOptions>): void;
  destroy(): void;
}

type State = 'hidden' | 'popping' | 'shown';

const ORIGIN_XY: Record<Exclude<PopOrigin, 'pointer'>, [number, number]> = {
  center: [0.5, 0.5],
  top: [0.5, 0],
  bottom: [0.5, 1],
  left: [0, 0.5],
  right: [1, 0.5],
  'top-left': [0, 0],
  'top-right': [1, 0],
  'bottom-left': [0, 1],
  'bottom-right': [1, 1],
};

/** The item's box as laid out, ignoring any transform on it (a scaled-to-nothing item still has its box). */
function layoutRect(node: HTMLElement) {
  const parent = node.offsetParent as HTMLElement | null;
  const base = parent?.getBoundingClientRect() ?? { left: 0, top: 0 };
  const left = base.left + (parent?.clientLeft ?? 0) + node.offsetLeft - (parent?.scrollLeft ?? 0);
  const top = base.top + (parent?.clientTop ?? 0) + node.offsetTop - (parent?.scrollTop ?? 0);
  return { left, top, width: node.offsetWidth, height: node.offsetHeight };
}

/**
 * Pops every `[data-pop]` inside `el` in: each scales up from nothing with a little spring bounce,
 * one after another. An item's own `data-pop-origin` overrides the origin and `data-pop-delay`
 * (seconds) adds a pause before it. `el` should carry `data-motion-pending`, so nothing shows
 * before it's set up; without JS (or with reduced motion) everything simply shows.
 */
export function mount(el: HTMLElement, options: Partial<PopInOptions> = {}): PopInInstance {
  const opts = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const states = new Map<HTMLElement, State>();
  const sound = soundScope();
  let spring = springEase({ stiffness: opts.stiffness, damping: opts.damping });
  let pointer: { x: number; y: number } | null = null;
  let io: IntersectionObserver | null = null;
  let destroyed = false;

  const items = () => [...el.querySelectorAll<HTMLElement>('[data-pop]')];

  function originOf(node: HTMLElement): PopOrigin {
    return (node.dataset.popOrigin as PopOrigin) || opts.origin;
  }

  /** The point items grow from, in viewport pixels, for distance ordering and the pointer origin. */
  function referencePoint(): { x: number; y: number } {
    const r = el.getBoundingClientRect();
    if (opts.origin === 'pointer') return pointer ?? { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    const [fx, fy] = ORIGIN_XY[opts.origin];
    return { x: r.left + r.width * fx, y: r.top + r.height * fy };
  }

  function transformOrigin(node: HTMLElement, point: { x: number; y: number }): string {
    const origin = originOf(node);
    if (origin !== 'pointer') {
      const [fx, fy] = ORIGIN_XY[origin];
      return `${fx * 100}% ${fy * 100}%`;
    }
    // Out from the pointer: the origin sits at the pointer, wherever that is relative to the item.
    const r = layoutRect(node);
    return `${(point.x - r.left).toFixed(1)}px ${(point.y - r.top).toFixed(1)}px`;
  }

  function hide(node: HTMLElement) {
    gsap.killTweensOf(node, 'scale,rotation,opacity');
    states.set(node, 'hidden');
    if (reduced) gsap.set(node, { opacity: 0 });
    else gsap.set(node, { scale: opts.from, rotation: opts.rotate, opacity: 0 });
  }

  function show(node: HTMLElement) {
    gsap.killTweensOf(node, 'scale,rotation,opacity');
    states.set(node, 'shown');
    gsap.set(node, { clearProps: 'transform,transformOrigin,opacity' });
  }

  function popSound(rank: number) {
    sound.play('ai-studio/pop', {
      gain: 0.32,
      rate: Math.min(1.9, 0.92 + rank * opts.pitchStep),
      vary: 0.03,
      varyGain: 0.15,
      throttle: 28,
    });
  }

  function pop(node: HTMLElement, delay: number, rank: number, point = referencePoint()) {
    states.set(node, 'popping');
    gsap.killTweensOf(node, 'scale,rotation,opacity');
    const done = () => {
      if (states.get(node) !== 'popping') return;
      states.set(node, 'shown');
      // Leave the item as it was, so its own hover transforms work again.
      if (!gsap.isTweening(node)) gsap.set(node, { clearProps: 'transform,transformOrigin,opacity' });
      else gsap.set(node, { clearProps: 'opacity' });
    };
    const extra = parseFloat(node.dataset.popDelay || '') || 0;
    if (reduced) {
      gsap.to(node, {
        opacity: 1,
        duration: 0.35,
        delay: delay * 0.5 + extra * 0.5,
        ease: 'power1.out',
        onStart: () => popSound(rank),
        onComplete: done,
      });
      return;
    }
    gsap.set(node, { transformOrigin: transformOrigin(node, point) });
    gsap.to(node, {
      opacity: 1,
      duration: 0.1,
      delay: delay + extra,
      ease: 'power1.out',
    });
    gsap.to(node, {
      scale: 1,
      rotation: 0,
      duration: spring.duration,
      ease: spring.ease,
      delay: delay + extra,
      onStart: () => popSound(rank),
      onComplete: done,
    });
  }

  /** Pop a batch, staggered in page order or by distance from the origin. */
  function popAll(nodes: HTMLElement[]) {
    if (!nodes.length) return;
    const point = referencePoint();
    const order = opts.order === 'auto' ? (opts.origin === 'pointer' ? 'distance' : 'dom') : opts.order;
    if (order === 'dom' || nodes.length < 2) {
      let wait = 0;
      nodes.forEach((node, i) => {
        pop(node, wait, i, point);
        wait += opts.stagger + (parseFloat(node.dataset.popDelay || '') || 0);
      });
      return;
    }
    // A wave: the delay grows with distance from the origin, over the same total time as page order.
    const dist = nodes.map((node) => {
      const r = layoutRect(node);
      return Math.hypot(r.left + r.width / 2 - point.x, r.top + r.height / 2 - point.y);
    });
    const min = Math.min(...dist);
    const span = Math.max(...dist) - min || 1;
    const total = opts.stagger * (nodes.length - 1);
    const ranked = nodes.map((node, i) => ({ node, d: dist[i] })).sort((a, b) => a.d - b.d);
    ranked.forEach(({ node, d }, rank) => pop(node, ((d - min) / span) * total, rank, point));
  }

  function play() {
    popAll(items().filter((n) => states.get(n) === 'hidden'));
  }

  function popOut(node: HTMLElement): Promise<void> {
    return new Promise((resolve) => {
      gsap.killTweensOf(node, 'scale,rotation,opacity');
      states.set(node, 'hidden');
      if (reduced) {
        gsap.to(node, { opacity: 0, duration: 0.2, ease: 'power1.in', onComplete: () => resolve() });
        return;
      }
      if (!node.style.transformOrigin) gsap.set(node, { transformOrigin: transformOrigin(node, referencePoint()) });
      // A quick pull outward, then gone: the reverse of the bounce.
      gsap.to(node, { scale: 0, rotation: opts.rotate, duration: 0.24, ease: 'back.in(2.2)' });
      gsap.to(node, { opacity: 0, duration: 0.1, delay: 0.16, ease: 'none', onComplete: () => resolve() });
    });
  }

  let replayCall: gsap.core.Tween | null = null;
  function replay(point?: { x: number; y: number }) {
    if (point) pointer = point;
    const all = items();
    replayCall?.kill();
    const visible = all.filter((n) => states.get(n) !== 'hidden');
    if (!visible.length) {
      all.forEach(hide);
      popAll(all);
      return;
    }
    // Out quickly (no bounce), then in again.
    visible.forEach((node, i) => {
      gsap.killTweensOf(node, 'scale,rotation,opacity');
      states.set(node, 'hidden');
      if (reduced) {
        gsap.to(node, { opacity: 0, duration: 0.15, ease: 'power1.in' });
      } else {
        gsap.set(node, { transformOrigin: transformOrigin(node, referencePoint()) });
        gsap.to(node, { scale: opts.from, opacity: 0, duration: 0.16, delay: i * 0.008, ease: 'power2.in' });
      }
    });
    replayCall = gsap.delayedCall(0.2 + visible.length * 0.008, () => {
      all.forEach(hide);
      popAll(all);
    });
  }

  function onClick(e: MouseEvent) {
    const target = e.target as Element;
    const item = target.closest<HTMLElement>('[data-pop]');
    if (opts.repopOnClick && item && el.contains(item) && states.get(item) !== 'hidden') {
      gsap.killTweensOf(item, 'scale,rotation,opacity');
      states.set(item, 'shown');
      if (reduced) return;
      gsap.set(item, { transformOrigin: transformOrigin(item, referencePoint()) });
      gsap.fromTo(
        item,
        { scale: 0.55 },
        {
          scale: 1,
          duration: spring.duration,
          ease: spring.ease,
          onStart: () => popSound(4),
          onComplete: () => {
            if (!gsap.isTweening(item)) gsap.set(item, { clearProps: 'transform,transformOrigin' });
          },
        },
      );
      return;
    }
    if (!opts.replayOnClick || target.closest('a, button, input, label, select, textarea')) return;
    replay({ x: e.clientX, y: e.clientY });
  }

  function onPointerDown(e: PointerEvent) {
    pointer = { x: e.clientX, y: e.clientY };
  }

  // ---- start ----
  items().forEach(hide);
  el.removeAttribute('data-motion-pending');

  if (opts.trigger === 'scroll') {
    io = new IntersectionObserver(
      (entries) => {
        const entering: HTMLElement[] = [];
        for (const entry of entries) {
          const node = entry.target as HTMLElement;
          if (states.get(node) !== 'hidden') continue;
          const rootTop = entry.rootBounds?.top ?? 0;
          if (entry.isIntersecting) entering.push(node);
          // Scrolled past before it could pop (a jump, or a fast flick): just show it.
          else if (entry.boundingClientRect.bottom < rootTop) show(node);
        }
        // In page order, so a batch reads top to bottom.
        entering.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
        popAll(entering);
      },
      { threshold: opts.threshold },
    );
    items().forEach((n) => io!.observe(n));
  }

  el.addEventListener('pointerdown', onPointerDown, { passive: true });
  el.addEventListener('click', onClick);
  el.dataset.mounted = '';
  if (reduced) el.dataset.reduced = '';

  return {
    play,
    replay,
    popIn(node, delay = 0) {
      if (destroyed) return;
      if (!node.hasAttribute('data-pop')) node.setAttribute('data-pop', '');
      hide(node);
      pop(node, delay, 0);
    },
    popOut,
    set(next) {
      Object.assign(opts, next);
      spring = springEase({ stiffness: opts.stiffness, damping: opts.damping });
    },
    destroy() {
      destroyed = true;
      io?.disconnect();
      replayCall?.kill();
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('click', onClick);
      sound.dispose();
      items().forEach((node) => {
        gsap.killTweensOf(node);
        gsap.set(node, { clearProps: 'transform,transformOrigin,opacity' });
      });
      delete el.dataset.reduced;
      delete el.dataset.mounted;
    },
  };
}
