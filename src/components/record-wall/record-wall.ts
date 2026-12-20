import { gsap } from 'gsap';
import { Draggable } from 'gsap/Draggable';
import { InertiaPlugin } from 'gsap/InertiaPlugin';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { onFrame } from '../../lib/loop';
import { soundScope } from '../../lib/sound';
import './record-wall.css';

gsap.registerPlugin(Draggable, InertiaPlugin);

export interface RecordWallOptions {
  /** How far the vinyl slides out of its sleeve, as a share of the sleeve's width. */
  pullOut: number;
  /** Seconds per full turn of the vinyl. */
  spinSpeed: number;
  /** Largest tilt of the sleeve toward the pointer, in degrees. */
  tilt: number;
  /** Make the wall draggable sideways (for a single row wider than the screen). */
  draggable: boolean;
}

export const defaults: RecordWallOptions = {
  pullOut: 0.5,
  spinSpeed: 1.8,
  tilt: 10,
  draggable: false,
};

export interface RecordWallInstance {
  destroy(): void;
}

interface RecordParts {
  item: HTMLElement;
  record: HTMLElement;
  slide: HTMLElement;
  disc: HTMLElement;
  spin: gsap.core.Tween;
  tiltX: gsap.QuickToFunc;
  tiltY: gsap.QuickToFunc;
  active: boolean;
}

/**
 * Expects:
 *   <div>                                  ← el
 *     <ul class="rw-grid">  (or rw-row)
 *       <li class="rw-item">
 *         <a class="rw-record">
 *           <span class="rw-slide"><span class="rw-disc">…</span></span>
 *           <span class="rw-sleeve"><img></span>
 */
export function mount(el: HTMLElement, options: Partial<RecordWallOptions> = {}): RecordWallInstance {
  const opts = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const cleanups: Array<() => void> = [];
  const on = <K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    fn: (e: HTMLElementEventMap[K]) => void,
    opt?: AddEventListenerOptions,
  ) => {
    target.addEventListener(type, fn, opt);
    cleanups.push(() => target.removeEventListener(type, fn, opt));
  };

  let lastPointerType = 'mouse';
  let activeAtPress = false;
  let dragged = false;

  // Sound: the vinyl slides out of its sleeve, the needle drops as it comes up to speed and the
  // surface crackle follows the spin; it slides back in when you move on. Reduced motion: no spin,
  // so only a soft tap of the sleeve.
  const sound = soundScope();
  const crackle = reduced ? null : sound.loop('components/vinyl-crackle', { gain: 0 });
  const needles = new Map<HTMLElement, gsap.core.Tween>();
  const stopCrackle = crackle
    ? onFrame(() => {
        let spin = 0;
        for (const p of parts) if (p.spin.isActive()) spin = Math.max(spin, p.spin.timeScale());
        crackle.set({ gain: spin * 0.22, rate: 0.85 + spin * 0.15 });
      })
    : () => {};

  const parts: RecordParts[] = Array.from(el.querySelectorAll<HTMLElement>('.rw-item')).map((item) => {
    const record = item.querySelector<HTMLElement>('.rw-record')!;
    const slide = item.querySelector<HTMLElement>('.rw-slide')!;
    const disc = item.querySelector<HTMLElement>('.rw-disc')!;
    const spin = gsap.to(disc, { rotation: '+=360', duration: opts.spinSpeed, ease: 'none', repeat: -1, paused: true });
    spin.timeScale(0);
    const tiltX = gsap.quickTo(record, 'rotationX', { duration: 0.5, ease: 'power3.out' });
    const tiltY = gsap.quickTo(record, 'rotationY', { duration: 0.5, ease: 'power3.out' });
    return { item, record, slide, disc, spin, tiltX, tiltY, active: false };
  });

  function activate(p: RecordParts) {
    if (p.active) return;
    parts.forEach((other) => other !== p && deactivate(other));
    p.active = true;
    p.item.classList.add('is-active');
    // Pull out to the right, unless that would go past the wall's edge or the screen's.
    const rect = p.record.getBoundingClientRect();
    const limit = Math.min(el.getBoundingClientRect().right, document.documentElement.clientWidth);
    const dir = rect.right + rect.width * opts.pullOut > limit ? -1 : 1;
    gsap.to(p.slide, {
      xPercent: dir * opts.pullOut * 100,
      duration: reduced ? 0 : 0.7,
      ease: 'power3.out',
      overwrite: true,
    });
    if (reduced) sound.play('components/card-place-2', { gain: 0.14, vary: 0.05, throttle: 60 });
    else {
      sound.play(['components/card-slide-1', 'components/card-slide-2'], {
        gain: 0.22,
        rate: 0.8,
        vary: 0.06,
        throttle: 60,
      });
      needles.get(p.item)?.kill();
      needles.set(
        p.item,
        gsap.delayedCall(0.75, () => p.active && sound.play('components/needle-drop', { gain: 0.3, vary: 0.05 })),
      );
    }
    if (!reduced) {
      p.spin.play();
      gsap.to(p.spin, { timeScale: 1, duration: 0.9, ease: 'power2.in', overwrite: true });
    }
  }

  function deactivate(p: RecordParts) {
    if (!p.active) return;
    p.active = false;
    p.item.classList.remove('is-active');
    needles.get(p.item)?.kill();
    needles.delete(p.item);
    if (reduced) sound.play('components/card-place-1', { gain: 0.1, vary: 0.05, throttle: 60 });
    else sound.play('components/card-shove', { gain: 0.16, rate: 0.9, vary: 0.06, throttle: 60 });
    gsap.to(p.slide, { xPercent: 0, duration: reduced ? 0 : 0.6, ease: 'power3.inOut', overwrite: true });
    gsap.to(p.spin, {
      timeScale: 0,
      duration: 0.6,
      ease: 'power2.out',
      overwrite: true,
      onComplete: () => {
        if (!p.active) p.spin.pause();
      },
    });
    p.tiltX(0);
    p.tiltY(0);
  }

  for (const p of parts) {
    on(p.record, 'pointerdown', (e) => {
      lastPointerType = e.pointerType;
      activeAtPress = p.active; // read before focus activates it
    });
    on(p.record, 'pointerenter', (e) => e.pointerType === 'mouse' && activate(p));
    on(p.record, 'pointerleave', (e) => e.pointerType === 'mouse' && deactivate(p));
    on(p.record, 'focus', () => activate(p));
    on(p.record, 'blur', () => deactivate(p));

    if (!reduced && opts.tilt > 0) {
      on(p.record, 'pointermove', (e) => {
        if (e.pointerType !== 'mouse') return;
        const rect = p.record.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / rect.width - 0.5;
        const ny = (e.clientY - rect.top) / rect.height - 0.5;
        p.tiltY(nx * opts.tilt * 2);
        p.tiltX(-ny * opts.tilt * 2);
      });
    }

    // Touch: the first tap pulls the record out, the second follows the link.
    on(p.record, 'click', (e) => {
      if (dragged) {
        e.preventDefault();
        return;
      }
      if (lastPointerType !== 'mouse' && !activeAtPress) {
        e.preventDefault();
        activate(p);
      }
    });
  }

  // Tapping outside a record puts it back.
  const onDocDown = (e: PointerEvent) => {
    if (!(e.target as HTMLElement).closest('.rw-record')) parts.forEach(deactivate);
  };
  document.addEventListener('pointerdown', onDocDown);
  cleanups.push(() => document.removeEventListener('pointerdown', onDocDown));

  let drag: Draggable | null = null;
  const row = el.querySelector<HTMLElement>('.rw-row');
  if (opts.draggable && row) {
    [drag] = Draggable.create(row, {
      type: 'x',
      bounds: el,
      inertia: !reduced,
      edgeResistance: 0.85,
      dragClickables: true,
      minimumMovement: 6,
      onDragStart: () => {
        dragged = true;
        parts.forEach(deactivate);
      },
      onRelease: () => {
        // Let the click that follows a drag be cancelled, then allow clicks again.
        setTimeout(() => (dragged = false), 0);
      },
    });
    el.classList.add('is-draggable');
    el.scrollLeft = 0;

    // Keyboard: bring a focused record into view by moving the shelf.
    on(row, 'focusin', (e) => {
      const item = (e.target as HTMLElement).closest<HTMLElement>('.rw-item');
      if (!item || !drag) return;
      el.scrollLeft = 0; // focus can scroll the hidden overflow; undo it
      const box = el.getBoundingClientRect();
      const r = item.getBoundingClientRect();
      const pad = 24;
      let x = gsap.getProperty(row, 'x') as number;
      if (r.left < box.left + pad) x += box.left + pad - r.left;
      else if (r.right > box.right - pad) x -= r.right - (box.right - pad);
      x = gsap.utils.clamp(drag.minX, drag.maxX, x);
      gsap.to(row, { x, duration: reduced ? 0 : 0.5, ease: 'power3.out', onUpdate: () => drag?.update() });
    });
  }

  el.dataset.mounted = '';

  return {
    destroy() {
      cleanups.forEach((fn) => fn());
      stopCrackle();
      needles.forEach((t) => t.kill());
      sound.dispose();
      drag?.kill();
      for (const p of parts) {
        p.spin.kill();
        gsap.killTweensOf([p.slide, p.record, p.spin]);
        gsap.set([p.slide, p.record, p.disc], { clearProps: 'transform' });
        p.item.classList.remove('is-active');
      }
      el.classList.remove('is-draggable');
      delete el.dataset.mounted;
    },
  };
}
