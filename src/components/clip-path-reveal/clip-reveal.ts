import { gsap } from 'gsap';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { closedClip, OPEN, type RevealDirection } from './clip-shapes';
import { soundScope } from '../../lib/sound';
import './clip-path-reveal.css';

export interface ClipRevealOptions {
  /** Seconds for the wipe. */
  duration: number;
  /** Which side the preview wipes in from. */
  direction: RevealDirection;
  /** Keep the last project showing when the pointer leaves, instead of going back to the intro. */
  keepLast: boolean;
  /** Called with the project index, or -1 for the intro. */
  onChange?: (index: number) => void;
}

export const defaults: ClipRevealOptions = {
  duration: 0.8,
  direction: 'left',
  keepLast: false,
};

export interface ClipRevealInstance {
  /** Show project `index` (-1: the intro). */
  show(index: number): void;
  readonly index: number;
  destroy(): void;
}

/** Wait this long after the pointer leaves before going back to the intro, so passing gaps don't flicker. */
const LEAVE_DELAY = 0.35;

/**
 * Expects:
 *   <section class="cr">                                  ← el
 *     <div class="cr-bg"><img>…</div>                       one background per project
 *     <div class="cr-intro">…</div>
 *     <div class="cr-previews"><div class="cr-preview"><img></div>…</div>
 *     <div class="cr-titles"><p class="cr-title">…</p>…</div>
 *     <ul class="cr-list"><li><a class="cr-link">…</a></li>…</ul>
 */
export function mount(el: HTMLElement, options: Partial<ClipRevealOptions> = {}): ClipRevealInstance {
  const opts = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const links = [...el.querySelectorAll<HTMLAnchorElement>('.cr-link')];
  const previews = [...el.querySelectorAll<HTMLElement>('.cr-preview')];
  const titles = [...el.querySelectorAll<HTMLElement>('.cr-title')];
  const backgrounds = [...el.querySelectorAll<HTMLElement>('.cr-bg > *')];
  const intro = el.querySelector<HTMLElement>('.cr-intro');
  const closed = closedClip(opts.direction);

  let current = -1;
  let z = 1;
  let leaveCall: gsap.core.Tween | null = null;
  let lastPointer = 'mouse';
  let downAt = -Infinity;

  // Sound: a swish as a preview wipes in, a lighter one as it wipes away.
  const sound = soundScope();
  const SWISHES = ['components/swish-1', 'components/swish-2', 'components/swish-3'];

  // The pictures are lazy in the markup, and a fully clipped image never counts as visible,
  // so it would only load (and decode) once its wipe had begun, and stay blank for most of it.
  // Load and decode them all now instead.
  el.querySelectorAll<HTMLImageElement>('.cr-preview img, .cr-bg img').forEach((img) => {
    img.loading = 'eager';
    img.decode().catch(() => {});
  });
  gsap.set(previews, { clipPath: closed });
  gsap.set([...titles, ...backgrounds], { autoAlpha: 0 });

  function show(index: number) {
    leaveCall?.kill();
    leaveCall = null;
    if (index === current) return;
    current = index;
    el.dataset.active = String(index);
    links.forEach((link, i) =>
      i === index ? link.setAttribute('aria-current', 'true') : link.removeAttribute('aria-current'),
    );
    opts.onChange?.(index);
    if (reduced) sound.play(SWISHES, { gain: 0.07, rate: 1.2, vary: 0.05, throttle: 90 });
    else if (index >= 0) sound.play(SWISHES, { gain: 0.26, vary: 0.08, varyGain: 0.2, throttle: 90 });
    else sound.play(SWISHES, { gain: 0.14, rate: 1.15, vary: 0.06, throttle: 90 });

    // The new preview wipes in on top of whatever is showing; once it's fully open, the rest close.
    if (index >= 0) {
      const preview = previews[index];
      const image = preview.firstElementChild;
      gsap.killTweensOf([preview, image]);
      preview.style.zIndex = String(++z);
      const settle = () => {
        if (current !== index) return;
        previews.forEach((p, i) => i !== index && gsap.set(p, { clipPath: closed }));
      };
      if (reduced) {
        gsap.fromTo(preview, { clipPath: OPEN, opacity: 0 }, { opacity: 1, duration: 0.25, onComplete: settle });
      } else {
        gsap.fromTo(
          preview,
          { clipPath: closed },
          { clipPath: OPEN, duration: opts.duration, ease: 'expo.out', onComplete: settle },
        );
        if (image) gsap.fromTo(image, { scale: 1.18 }, { scale: 1, duration: opts.duration * 1.4, ease: 'expo.out' });
      }
    } else {
      // Back to the intro: the open preview wipes away the same way it came in.
      previews.forEach((p) => {
        gsap.killTweensOf(p);
        if (reduced)
          gsap.to(p, { opacity: 0, duration: 0.2, onComplete: () => gsap.set(p, { clipPath: closed, opacity: 1 }) });
        else gsap.to(p, { clipPath: closed, duration: opts.duration * 0.6, ease: 'expo.inOut' });
      });
    }

    const fade = reduced ? { duration: 0.2 } : { duration: 0.5, ease: 'power2.out' };
    titles.forEach((title, i) => {
      const on = i === index;
      gsap.killTweensOf(title);
      gsap.to(title, {
        autoAlpha: on ? 1 : 0,
        y: reduced ? 0 : on ? 0 : -14,
        filter: reduced ? 'none' : on ? 'blur(0px)' : 'blur(8px)',
        ...fade,
        ...(on && !reduced ? { startAt: { y: 14, filter: 'blur(8px)' } } : {}),
      });
    });
    backgrounds.forEach((bg, i) => gsap.to(bg, { autoAlpha: i === index ? 1 : 0, duration: reduced ? 0.2 : 0.7 }));
    if (intro) gsap.to(intro, { autoAlpha: index < 0 ? 1 : 0, ...fade });
  }

  // ---- Input ------------------------------------------------------------------
  const onPointerDown = (e: PointerEvent) => {
    lastPointer = e.pointerType;
    downAt = performance.now();
  };
  const onEnter = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return; // touch selects on tap instead
    const i = links.indexOf(e.currentTarget as HTMLAnchorElement);
    if (i >= 0) show(i);
  };
  // Keyboard focus shows the project. Focus that comes from a press is left to the pointer
  // handlers: a tap focuses the link before its click, which would make the first tap open it.
  const onFocus = (e: FocusEvent) => {
    if (performance.now() - downAt < 800) return;
    show(links.indexOf(e.currentTarget as HTMLAnchorElement));
  };
  // Touch: the first tap shows the project, the second follows the link.
  const onClick = (e: MouseEvent) => {
    const i = links.indexOf(e.currentTarget as HTMLAnchorElement);
    if (lastPointer === 'touch' && i !== current) {
      e.preventDefault();
      show(i);
    }
  };
  const onLeave = (e: PointerEvent) => {
    if (opts.keepLast || e.pointerType === 'touch') return;
    leaveCall?.kill();
    leaveCall = gsap.delayedCall(LEAVE_DELAY, () => {
      if (!el.contains(document.activeElement)) show(-1);
    });
  };
  const onFocusOut = (e: FocusEvent) => {
    if (!opts.keepLast && !el.contains(e.relatedTarget as Node | null)) show(-1);
  };

  links.forEach((link) => {
    link.addEventListener('pointerenter', onEnter);
    link.addEventListener('focus', onFocus);
    link.addEventListener('click', onClick);
  });
  el.addEventListener('pointerdown', onPointerDown);
  el.addEventListener('pointerleave', onLeave);
  el.addEventListener('focusout', onFocusOut);
  el.classList.add('cr--ready');
  el.dataset.active = '-1';
  el.dataset.mounted = '';

  return {
    show,
    get index() {
      return current;
    },
    destroy() {
      leaveCall?.kill();
      gsap.killTweensOf([...previews, ...previews.map((p) => p.firstElementChild), ...titles, ...backgrounds]);
      if (intro) gsap.killTweensOf(intro);
      links.forEach((link) => {
        link.removeEventListener('pointerenter', onEnter);
        link.removeEventListener('focus', onFocus);
        link.removeEventListener('click', onClick);
        link.removeAttribute('aria-current');
      });
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('focusout', onFocusOut);
      gsap.set([...previews, ...titles, ...backgrounds, ...(intro ? [intro] : [])], { clearProps: 'all' });
      sound.dispose();
      el.classList.remove('cr--ready');
      delete el.dataset.active;
      delete el.dataset.mounted;
    },
  };
}
