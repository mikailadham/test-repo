import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { getLenis } from '../../lib/scroll';
import { onFrame } from '../../lib/loop';
import { soundScope } from '../../lib/sound';
import { sceneLook, windowOffset, windowScale, zoomDefaults, zoomFrame, type Point } from './zoom-math';
import './walkthrough-zoom.css';

gsap.registerPlugin(ScrollTrigger);

export interface WalkthroughZoomOptions {
  /** Size of the window to the next scene, as a share of the stage (0.15–0.6). */
  windowSize: number;
  /** Corner radius of a window, in pixels. It goes square as the scene fills the stage. */
  radius: number;
  /** After scrolling stops between two scenes, glide to one of them. */
  snap: boolean;
  onChange?: (index: number) => void;
}

export const defaults: WalkthroughZoomOptions = { ...zoomDefaults };

export interface WalkthroughZoomInstance {
  /** Scroll to scene `index`. */
  go(index: number): void;
  readonly index: number;
  destroy(): void;
}

/** Wait this long after the last scroll movement before snapping. */
const SNAP_DELAY = 160;
/** Share of a step you must move toward the next scene for the snap to carry on to it. */
const SNAP_COMMIT = 0.04;

/**
 * Expects:
 *   <section class="wz" style="--wz-count: N">     ← el
 *     <div class="wz-stage">
 *       <ol class="wz-scenes">
 *         <li class="wz-scene" data-zoom-at="64 38">   (where the next scene's window sits, in %)
 *           <img class="wz-image"> <div class="wz-copy">…</div>
 *       <div class="wz-hud"> .wz-count  .wz-fill  .wz-hint
 */
export function mount(el: HTMLElement, options: Partial<WalkthroughZoomOptions> = {}): WalkthroughZoomInstance {
  const opts = { ...defaults, ...options };
  const scenes = Array.from(el.querySelectorAll<HTMLElement>('.wz-scene'));
  const n = scenes.length;

  // Reduced motion (or a single scene): the plain list of scenes, which the CSS shows.
  if (prefersReducedMotion() || n < 2) {
    el.dataset.static = '';
    el.dataset.mounted = '';
    return {
      go(index) {
        scenes[index]?.scrollIntoView({ block: 'start' });
      },
      get index() {
        return 0;
      },
      destroy() {
        delete el.dataset.static;
        delete el.dataset.mounted;
      },
    };
  }

  const size = windowScale(opts.windowSize);
  const at: Point[] = scenes.map((scene) => {
    const [x, y] = (scene.dataset.zoomAt ?? '').split(/[\s,]+/).map(Number);
    return windowOffset([x, y], size);
  });
  const copies = scenes.map((scene) => scene.querySelector<HTMLElement>('.wz-copy'));
  const count = el.querySelector<HTMLElement>('.wz-count');
  const fill = el.querySelector<HTMLElement>('.wz-fill');
  const hint = el.querySelector<HTMLElement>('.wz-hint');
  const pad = Math.max(2, String(n).length);
  const label = (i: number) => `${String(i + 1).padStart(pad, '0')} / ${String(n).padStart(pad, '0')}`;

  // Last values written, so a frame only touches what changed.
  const last = scenes.map(() => ({ transform: '', opacity: -1, radius: -1, shadow: '', copy: -1, hidden: false }));

  let progress = 0;
  let current = -1;
  let direction = 1;
  // Declared before the ScrollTrigger below: it calls onUpdate (and so scheduleSnap) as it's
  // created when the page is already scrolled into the walkthrough.
  let snapTimer = 0;
  let touching = false;

  // Sound: air rushing past while you zoom through, faster scroll, louder and brighter,
  // and a whoosh as you pass through a window into the next scene.
  const sound = soundScope();
  const air = sound.loop('components/air-loop', { gain: 0, filter: { type: 'lowpass', freq: 400, q: 0.5 } });
  let heardProgress = -1;
  let rush = 0; // scenes per second, smoothed
  const stopAir = onFrame((_time, deltaMs) => {
    const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
    const moved = heardProgress < 0 ? 0 : Math.abs(progress - heardProgress) / dt;
    heardProgress = progress;
    rush += (Math.min(moved, 3) - rush) * (1 - Math.exp(-dt * (moved > rush ? 10 : 4)));
    const level = Math.min(1, rush / 1.6);
    air.set({ gain: level < 0.02 ? 0 : level * 0.42, rate: 0.85 + level * 0.4, filter: { freq: 380 + level * 2400 } });
  });

  function render() {
    const frame = zoomFrame(progress, at, size);
    for (let j = 0; j < n; j++) {
      const look = sceneLook(frame, j, size, opts.radius);
      const style = scenes[j].style;
      const was = last[j];
      if (look.hidden) {
        // Leave the transform alone: scenes far behind would be scaled by hundreds.
        if (!was.hidden) {
          style.opacity = '0';
          style.pointerEvents = 'none';
          was.hidden = true;
          was.opacity = 0;
        }
        continue;
      }
      if (was.hidden) {
        style.pointerEvents = '';
        was.hidden = false;
      }
      if (look.transform !== was.transform) style.transform = was.transform = look.transform;
      if (Math.abs(look.opacity - was.opacity) > 0.002) style.opacity = String((was.opacity = look.opacity));
      if (Math.abs(look.radius - was.radius) > 0.25) style.borderRadius = `${(was.radius = look.radius).toFixed(2)}px`;
      if (look.shadow !== was.shadow) style.boxShadow = was.shadow = look.shadow;
      const copy = copies[j];
      // Opacity only: faded text stays readable by screen readers and its links stay in the Tab order.
      if (copy && Math.abs(look.copy - was.copy) > 0.002) copy.style.opacity = String((was.copy = look.copy));
    }

    if (fill) fill.style.transform = `scaleX(${(progress / (n - 1)).toFixed(4)})`;
    if (hint) hint.style.opacity = String(1 - Math.min(1, progress / 0.2));

    const nearest = Math.round(progress);
    if (nearest !== current) {
      if (current >= 0) {
        const level = Math.min(1, rush / 1.6);
        sound.play(['components/whoosh-1', 'components/whoosh-2'], {
          gain: 0.12 + 0.25 * level,
          rate: 0.9 + 0.2 * level,
          vary: 0.05,
          throttle: 120,
        });
      }
      scenes[current]?.removeAttribute('data-current');
      current = nearest;
      scenes[current].setAttribute('data-current', '');
      el.dataset.scene = String(current);
      if (count) count.textContent = label(current);
      opts.onChange?.(current);
    }
  }

  const trigger = ScrollTrigger.create({
    trigger: el,
    start: 'top top',
    end: 'bottom bottom',
    onUpdate(self) {
      progress = self.progress * (n - 1);
      if (self.direction) direction = self.direction;
      render();
      scheduleSnap();
    },
    onRefresh(self) {
      progress = self.progress * (n - 1);
      render();
    },
  });

  /** Scroll position where scene i fills the stage. */
  const sceneY = (i: number) => trigger.start + (i / (n - 1)) * (trigger.end - trigger.start);

  function scrollToScene(i: number, duration: number) {
    const y = sceneY(Math.max(0, Math.min(n - 1, i)));
    const lenis = getLenis();
    if (lenis) lenis.scrollTo(y, { duration, easing: (t) => 1 - Math.pow(1 - t, 3) });
    else window.scrollTo({ top: y, behavior: 'smooth' });
  }

  // ---- Snap: settle on a scene after scrolling stops ------------------------
  function scheduleSnap() {
    if (!opts.snap) return;
    window.clearTimeout(snapTimer);
    snapTimer = window.setTimeout(snap, SNAP_DELAY);
  }

  function snap() {
    if (touching || !trigger.isActive) return;
    const k = Math.floor(progress);
    const f = progress - k;
    if (f < 0.002 || f > 0.998) return;
    // Carry on the way you were going, unless you barely moved.
    const target = direction > 0 ? (f > SNAP_COMMIT ? k + 1 : k) : f < 1 - SNAP_COMMIT ? k : k + 1;
    scrollToScene(target, 0.55 + 0.35 * Math.abs(target - progress));
  }

  const onTouchStart = () => {
    touching = true;
    window.clearTimeout(snapTimer);
  };
  const onTouchEnd = () => {
    touching = false;
    scheduleSnap();
  };
  window.addEventListener('touchstart', onTouchStart, { passive: true });
  window.addEventListener('touchend', onTouchEnd, { passive: true });
  window.addEventListener('touchcancel', onTouchEnd, { passive: true });

  // ---- Focus and clicks ----------------------------------------------------
  const sceneOf = (node: EventTarget | null) =>
    node instanceof Node ? scenes.findIndex((scene) => scene.contains(node)) : -1;

  // Tabbing to a link in another scene walks to that scene.
  function onFocusIn(e: FocusEvent) {
    const j = sceneOf(e.target);
    if (j >= 0 && j !== current) scrollToScene(j, 0.6 + 0.2 * Math.abs(j - progress));
  }

  // Clicking a window walks into it (keyboard clicks, detail 0, keep their normal action).
  function onClick(e: MouseEvent) {
    const j = sceneOf(e.target);
    if (j < 0 || j === current || e.detail === 0) return;
    e.preventDefault();
    scrollToScene(j, 0.7 + 0.25 * Math.abs(j - progress));
  }

  el.addEventListener('focusin', onFocusIn);
  el.addEventListener('click', onClick);

  progress = trigger.progress * (n - 1);
  render();
  el.classList.add('wz--live');
  el.dataset.mounted = '';

  return {
    go(index: number) {
      scrollToScene(index, 0.7 + 0.3 * Math.abs(index - progress));
    },
    get index() {
      return current;
    },
    destroy() {
      trigger.kill();
      stopAir();
      sound.dispose();
      window.clearTimeout(snapTimer);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('focusin', onFocusIn);
      el.removeEventListener('click', onClick);
      el.classList.remove('wz--live');
      delete el.dataset.scene;
      delete el.dataset.mounted;
    },
  };
}
