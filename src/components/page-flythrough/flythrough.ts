import { gsap } from 'gsap';
import { getLenis } from '../../lib/scroll';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import './page-flythrough.css';

export type FlyLayout = 'corridor' | 'spiral' | 'stack';
export type FlyMode = 'flat' | 'entering' | '3d' | 'leaving';

export interface FlythroughOptions {
  /** The parts of the page that become panels in 3D. */
  sections: string;
  layout: FlyLayout;
  /** Seconds for the page to fold into 3D, and back. */
  duration: number;
  /** Space between panels, in px of depth. */
  gap: number;
  /** CSS perspective, in px. */
  perspective: number;
  onMode?: (mode: FlyMode) => void;
  /** The panel in front, its count, and its name (its `data-pf-name` or first heading). */
  onFocus?: (index: number, total: number, name: string) => void;
}

export const defaults: FlythroughOptions = {
  sections: 'header, section, footer, [data-pf-section]',
  layout: 'corridor',
  duration: 1.3,
  gap: 1100,
  perspective: 1200,
};

export interface FlythroughInstance {
  enter(): void;
  exit(): void;
  toggle(): void;
  /** Fly to panel `index` (3D only). */
  go(index: number): void;
  next(): void;
  prev(): void;
  setLayout(layout: FlyLayout): void;
  readonly mode: FlyMode;
  destroy(): void;
}

interface Flat {
  /** Centre, relative to the viewport centre, when the page was folded up. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Top, relative to the document. */
  top: number;
}

interface Place {
  x: number;
  y: number;
  z: number;
  ry: number;
  rx: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (min: number, max: number, v: number) => Math.min(max, Math.max(min, v));

/**
 * Expects:
 *   <div class="pf">            ← el
 *     <div class="pf-stage">    becomes a fixed, full-screen 3D view
 *       …sections…
 */
export function mount(el: HTMLElement, options: Partial<FlythroughOptions> = {}): FlythroughInstance {
  const opts = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const stage = el.querySelector<HTMLElement>('.pf-stage') ?? el;
  const all = [...stage.querySelectorAll<HTMLElement>(opts.sections)];
  const sections = all.filter((s) => !all.some((o) => o !== s && o.contains(s)));
  const n = sections.length;
  const names = sections.map(
    (s, i) => s.dataset.pfName ?? s.querySelector('h1, h2, h3')?.textContent?.trim() ?? `Part ${i + 1}`,
  );

  let mode: FlyMode = 'flat';
  let layout = opts.layout;
  let flats: Flat[] = [];
  let places: Place[] = [];
  /** How far each panel's viewpoint stands back from it, so it fits the screen. */
  let standoff: number[] = [];
  let scrollAtEnter = 0;
  let startIndex = 0;
  const view = { t: 0, p: 0 };
  let target = 0;
  let focused = -1;
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  let foldTween: gsap.core.Tween | null = null;
  let snapCall: gsap.core.Tween | null = null;

  // Sound: the page folds up into panels with a papery flutter, air rushes past as you fly
  // between them, and each panel you pass goes by with a paper whoosh.
  const sound = soundScope();
  const air = sound.loop('components/air-loop', { gain: 0, filter: { type: 'lowpass', freq: 400, q: 0.5 } });
  let lastP = 0;
  let lastT = 0;
  let rush = 0;

  const setMode = (next: FlyMode) => {
    mode = next;
    el.dataset.mode = next;
    opts.onMode?.(next);
  };

  // ---- Where everything goes ---------------------------------------------------------
  function layoutPlaces(): Place[] {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    return sections.map((_, i) => {
      const z = -i * opts.gap;
      // Stack: a deck of panels, each a little higher than the one in front.
      if (layout === 'stack') return { x: 0, y: -i * vh * 0.14, z, ry: 0, rx: 0 };
      if (layout === 'spiral') {
        const a = i * 1.1 - Math.PI / 2;
        return {
          x: Math.cos(a) * vw * 0.22 * Math.min(i, 1),
          y: Math.sin(a) * vh * 0.16 * Math.min(i, 1),
          z,
          ry: -Math.cos(a) * 14 * Math.min(i, 1),
          rx: Math.sin(a) * 8 * Math.min(i, 1),
        };
      }
      // Corridor: panels alternate left and right, turned towards the middle.
      const side = i === 0 ? 0 : i % 2 ? 1 : -1;
      return { x: side * vw * 0.2, y: 0, z, ry: side * -22, rx: 0 };
    });
  }

  function measureStandoff() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const P = opts.perspective;
    standoff = flats.map((f) => {
      const scale = Math.min((vw * 0.78) / f.w, (vh * 0.74) / f.h, 1);
      return P / scale - P;
    });
  }

  /** The camera for a position along the path (0 = first panel), with a little pointer parallax. */
  function camera(p: number) {
    const i = clamp(0, n - 1, Math.floor(p));
    const j = Math.min(i + 1, n - 1);
    const f = clamp(0, 1, p - i);
    const a = places[i];
    const b = places[j];
    return {
      x: lerp(a.x, b.x, f) + pointer.sx * 40,
      y: lerp(a.y, b.y, f) + pointer.sy * 30,
      z: lerp(a.z + standoff[i], b.z + standoff[j], f),
    };
  }

  function render() {
    const { t, p } = view;
    const cam = camera(p);
    const P = opts.perspective;
    el.style.setProperty('--pf-t', t.toFixed(3));
    sections.forEach((s, i) => {
      const f = flats[i];
      const pl = places[i];
      // Panels face you as you reach them, and turn away again as you pass.
      const turn = clamp(0, 1, Math.abs(i - p));
      // How far in front of the camera the panel is.
      const d = cam.z - pl.z;
      const near = clamp(0, 1, (d - standoff[i] * 0.15) / (standoff[i] * 0.45));
      const far = clamp(0, 1, 1 - (d - opts.gap * 3.2) / opts.gap);
      const o3 = d <= 0 ? 0 : near * far;
      const x = lerp(f.x, pl.x - cam.x, t);
      const y = lerp(f.y, pl.y - cam.y, t);
      const z = lerp(0, pl.z - cam.z, t);
      const ry = pl.ry * turn * t;
      const rx = pl.rx * turn * t;
      const o = lerp(1, o3, t);
      s.style.transform = `perspective(${P}px) translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z.toFixed(1)}px) rotateY(${ry.toFixed(2)}deg) rotateX(${rx.toFixed(2)}deg)`;
      s.style.opacity = o.toFixed(3);
      s.style.visibility = o < 0.01 ? 'hidden' : '';
    });
    const nowFocused = clamp(0, n - 1, Math.round(p));
    if (nowFocused !== focused) {
      if (focused >= 0 && mode === '3d') {
        if (reduced) sound.play('components/card-place-2', { gain: 0.14, vary: 0.05 });
        else
          sound.play(['components/card-slide-1', 'components/card-slide-2'], {
            gain: 0.1 + 0.25 * Math.min(1, rush),
            rate: 0.85 + 0.25 * Math.min(1, rush),
            vary: 0.06,
            throttle: 90,
          });
      }
      focused = nowFocused;
      sections.forEach((s, i) =>
        i === focused ? s.setAttribute('data-pf-focus', '') : s.removeAttribute('data-pf-focus'),
      );
      opts.onFocus?.(focused, n, names[focused]);
    }
  }

  // The camera glides after its target every frame while in 3D.
  const tick = (_time: number, deltaMs: number) => {
    if (mode === 'flat') {
      if (rush) {
        rush = 0;
        air.set({ gain: 0 });
      }
      return;
    }
    // Air: how fast the camera moves along the path, and the fold itself.
    const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
    const moved = (Math.abs(view.p - lastP) + Math.abs(view.t - lastT) * 2) / dt;
    lastP = view.p;
    lastT = view.t;
    rush += (Math.min(moved, 4) / 2.5 - rush) * (1 - Math.exp(-dt * 8));
    const level = reduced ? 0 : Math.min(1, rush);
    air.set({ gain: level < 0.03 ? 0 : level * 0.4, rate: 0.85 + level * 0.35, filter: { freq: 400 + level * 2200 } });
    const k = reduced ? 1 : 1 - Math.exp((-deltaMs / 1000) * 5.5);
    const kp = reduced ? 1 : 1 - Math.exp((-deltaMs / 1000) * 3);
    view.p += (target - view.p) * k;
    if (Math.abs(target - view.p) < 0.0005) view.p = target;
    pointer.sx += (pointer.x - pointer.sx) * kp;
    pointer.sy += (pointer.y - pointer.sy) * kp;
    render();
  };
  gsap.ticker.add(tick);

  // ---- In and out ----------------------------------------------------------------------
  function enter() {
    if (mode !== 'flat' || !n) return;
    const vh = window.innerHeight;
    scrollAtEnter = window.scrollY;
    const rects = sections.map((s) => s.getBoundingClientRect());
    // Start at the panel that's on screen.
    startIndex = Math.max(
      0,
      rects.findLastIndex((r) => r.top <= vh * 0.4),
    );

    // Hold the page's height, lock its scrolling, and lift the panels out into the stage.
    el.style.height = `${el.offsetHeight}px`;
    document.documentElement.classList.add('pf-locked');
    el.classList.add('pf--3d');
    // Measure the stage itself: hiding the scrollbar can change the width of the view.
    const box = stage.getBoundingClientRect();
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    flats = rects.map((r) => ({
      x: r.left + r.width / 2 - cx,
      y: r.top + r.height / 2 - cy,
      w: r.width,
      h: r.height,
      top: r.top + scrollAtEnter,
    }));
    places = layoutPlaces();
    measureStandoff();
    view.p = target = startIndex;
    focused = -1;
    lastP = view.p;
    lastT = 0;
    if (reduced) sound.play('components/card-place-1', { gain: 0.2, vary: 0.05 });
    else sound.play('components/card-fan', { gain: 0.38, rate: 0.92, vary: 0.04 });
    sections.forEach((s, i) => {
      const f = flats[i];
      Object.assign(s.style, {
        position: 'absolute',
        left: '50%',
        top: '50%',
        width: `${f.w}px`,
        margin: `${-f.h / 2}px 0 0 ${-f.w / 2}px`,
        zIndex: String(n - i),
      });
      s.classList.add('pf-panel');
    });
    setMode('entering');
    render();
    foldTween?.kill();
    foldTween = gsap.to(view, {
      t: 1,
      duration: reduced ? 0.01 : opts.duration,
      ease: 'power3.inOut',
      onComplete: () => setMode('3d'),
    });
  }

  function exit() {
    if (mode === 'flat' || mode === 'leaving') return;
    snapCall?.kill();
    target = Math.round(view.p);
    // Land on the panel you were looking at: the same scroll position if you didn't move.
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const y = target === startIndex ? scrollAtEnter : clamp(0, max, flats[target].top - 24);
    const dy = y - scrollAtEnter;
    flats = flats.map((f) => ({ ...f, y: f.y - dy }));
    window.scrollTo(0, y);
    getLenis()?.scrollTo(y, { immediate: true, force: true });
    setMode('leaving');
    if (reduced) sound.play('components/card-place-3', { gain: 0.18, vary: 0.05 });
    else sound.play('components/card-fan', { gain: 0.3, rate: 1.08, vary: 0.04 });
    foldTween?.kill();
    foldTween = gsap.to(view, {
      t: 0,
      duration: reduced ? 0.01 : opts.duration * 0.85,
      ease: 'power3.inOut',
      onComplete: flatten,
    });
  }

  /** Put every panel back in the page, exactly as it was. */
  function flatten() {
    sections.forEach((s) => {
      for (const prop of [
        'position',
        'left',
        'top',
        'width',
        'margin',
        'z-index',
        'transform',
        'opacity',
        'visibility',
      ])
        s.style.removeProperty(prop);
      if (!s.getAttribute('style')) s.removeAttribute('style');
      s.classList.remove('pf-panel');
      s.removeAttribute('data-pf-focus');
    });
    el.classList.remove('pf--3d');
    el.style.removeProperty('height');
    el.style.removeProperty('--pf-t');
    document.documentElement.classList.remove('pf-locked');
    setMode('flat');
  }

  const go = (index: number) => {
    if (mode === 'flat') return;
    target = clamp(0, n - 1, index);
  };

  // ---- Input in 3D -----------------------------------------------------------------------
  const snap = () => {
    snapCall?.kill();
    snapCall = gsap.delayedCall(0.18, () => (target = Math.round(target)));
  };
  const onWheel = (e: WheelEvent) => {
    if (mode === 'flat') return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
    target = clamp(0, n - 1, target + ((e.deltaY + e.deltaX) * unit) / 700);
    snap();
  };
  let drag: { y: number; from: number; id: number } | null = null;
  const onPointerDown = (e: PointerEvent) => {
    if (mode === 'flat' || e.pointerType === 'mouse') return;
    drag = { y: e.clientY, from: target, id: e.pointerId };
  };
  const onPointerMove = (e: PointerEvent) => {
    if (mode === 'flat') return;
    if (e.pointerType === 'mouse') {
      pointer.x = (e.clientX / window.innerWidth - 0.5) * (reduced ? 0 : 1);
      pointer.y = (e.clientY / window.innerHeight - 0.5) * (reduced ? 0 : 1);
    } else if (drag && e.pointerId === drag.id) {
      target = clamp(0, n - 1, drag.from + (drag.y - e.clientY) / 450);
    }
  };
  const onPointerUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const moved = Math.abs(target - drag.from) > 0.02;
    drag = null;
    if (moved) target = Math.round(target);
  };
  // A click on a panel that isn't in front brings it forward instead of following a link.
  const onClick = (e: MouseEvent) => {
    if (mode === 'flat') return;
    const i = sections.findIndex((s) => s.contains(e.target as Node));
    if (i >= 0 && i !== Math.round(target)) {
      e.preventDefault();
      e.stopPropagation();
      go(i);
    }
  };
  // Tabbing to something inside a panel brings that panel forward; leaving the component goes back to the page.
  const onFocusIn = (e: FocusEvent) => {
    if (mode === 'flat') return;
    const i = sections.findIndex((s) => s.contains(e.target as Node));
    if (i >= 0) go(i);
  };
  const onDocFocusIn = (e: FocusEvent) => {
    if (mode !== 'flat' && !el.contains(e.target as Node)) exit();
  };
  const onKey = (e: KeyboardEvent) => {
    if (mode === 'flat' || e.defaultPrevented) return;
    const typing = (e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable]');
    if (typing) return;
    const keys: Record<string, () => void> = {
      Escape: exit,
      ArrowDown: () => go(Math.round(target) + 1),
      ArrowRight: () => go(Math.round(target) + 1),
      PageDown: () => go(Math.round(target) + 1),
      ArrowUp: () => go(Math.round(target) - 1),
      ArrowLeft: () => go(Math.round(target) - 1),
      PageUp: () => go(Math.round(target) - 1),
      Home: () => go(0),
      End: () => go(n - 1),
    };
    const action =
      keys[e.key] ?? (e.key === ' ' && !(e.target as HTMLElement)?.closest?.('button, a') ? keys.PageDown : null);
    if (action) {
      e.preventDefault();
      action();
    }
  };
  const onResize = () => {
    if (mode === 'flat') return;
    places = layoutPlaces();
    measureStandoff();
  };

  stage.addEventListener('wheel', onWheel, { passive: false });
  stage.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  stage.addEventListener('click', onClick, true);
  stage.addEventListener('focusin', onFocusIn);
  document.addEventListener('focusin', onDocFocusIn);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  el.dataset.mode = 'flat';
  el.dataset.mounted = '';

  return {
    enter,
    exit,
    toggle: () => (mode === 'flat' ? enter() : exit()),
    go,
    next: () => go(Math.round(target) + 1),
    prev: () => go(Math.round(target) - 1),
    setLayout(next) {
      layout = next;
      if (mode !== 'flat') places = layoutPlaces();
    },
    get mode() {
      return mode;
    },
    destroy() {
      foldTween?.kill();
      snapCall?.kill();
      gsap.ticker.remove(tick);
      sound.dispose();
      if (mode !== 'flat') flatten();
      stage.removeEventListener('wheel', onWheel);
      stage.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      stage.removeEventListener('click', onClick, true);
      stage.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusin', onDocFocusIn);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      delete el.dataset.mode;
      delete el.dataset.mounted;
    },
  };
}
