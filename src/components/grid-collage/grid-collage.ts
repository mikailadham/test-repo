import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Flip } from 'gsap/Flip';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { getLenis } from '../../lib/scroll';
import { soundScope } from '../../lib/sound';
import './grid-collage.css';

gsap.registerPlugin(ScrollTrigger, Flip);

export interface GridCollageOptions {
  /** `scroll`: the collage turns into a grid as you scroll past. `toggle`: call `toggle()` to switch. */
  mode: 'scroll' | 'toggle';
  /** Starting layout in toggle mode. */
  start: 'collage' | 'grid';
  /** How far the collage spreads, as a share of the grid's size (0–1). */
  spread: number;
  /** Largest tilt in the collage, in degrees. */
  rotation: number;
  /** Change it for a different collage arrangement. */
  seed: number;
  /** Click an image to open it full screen. */
  expandOnClick: boolean;
  /** Called with `true` when the grid is showing, `false` for the collage. */
  onChange?: (isGrid: boolean) => void;
}

export const defaults: GridCollageOptions = {
  mode: 'scroll',
  start: 'collage',
  spread: 0.55,
  rotation: 14,
  seed: 3,
  expandOnClick: true,
};

export interface GridCollageInstance {
  toggle(): void;
  destroy(): void;
}

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Expects:
 *   <div>                       ← el
 *     <ul class="gc-grid">
 *       <li class="gc-item"><button class="gc-open"><img data-full="…"></button></li>
 */
export function mount(el: HTMLElement, options: Partial<GridCollageOptions> = {}): GridCollageInstance {
  const opts = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const grid = el.querySelector<HTMLElement>('.gc-grid')!;
  const items = Array.from(el.querySelectorAll<HTMLElement>('.gc-item'));
  const n = items.length;

  let tl: gsap.core.Timeline | null = null;
  let trigger: ScrollTrigger | null = null;
  let cols = 0;
  // Reduced motion: scroll mode shows the plain grid; toggle mode still switches, but instantly.
  const isStatic = reduced && opts.mode === 'scroll';
  let isGrid = isStatic || (opts.mode === 'toggle' && opts.start === 'grid');

  // Sound: a soft card tap as each picture lands, in the grid or back on the pile.
  const sound = soundScope();
  const TAPS = ['components/card-place-1', 'components/card-place-2', 'components/card-place-3'];
  let quiet = false; // no taps while the timeline jumps (rebuilds, reduced motion)
  let lastTap = 0;
  function tap(gain: number) {
    const now = performance.now();
    if (quiet || now - lastTap < 32) return;
    lastTap = now;
    sound.play(TAPS, { gain, vary: 0.1, varyGain: 0.25, pan: (Math.random() - 0.5) * 0.5 });
  }

  /** Collage positions in % of an item's own size, so they survive any resize with the same column count. */
  function collageLayout() {
    const rand = rng(opts.seed);
    const rows = Math.ceil(n / cols);
    return items.map((_, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const tx = cols / 2 + (rand() - 0.5) * cols * opts.spread;
      const ty = rows / 2 + (rand() - 0.5) * rows * opts.spread;
      return {
        xPercent: (tx - (c + 0.5)) * 100,
        yPercent: (ty - (r + 0.5)) * 100,
        rotation: (rand() * 2 - 1) * opts.rotation,
        scale: 0.85 + rand() * 0.3,
        zIndex: 1 + Math.floor(rand() * n),
      };
    });
  }

  function build() {
    quiet = true;
    const progress = tl ? tl.progress() : isGrid ? 1 : 0;
    trigger?.kill();
    tl?.kill();
    cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const layout = collageLayout();
    items.forEach((item, i) => (item.style.zIndex = String(layout[i].zIndex)));

    tl = gsap.timeline({ paused: true });
    tl.fromTo(
      items,
      {
        xPercent: (i) => layout[i].xPercent,
        yPercent: (i) => layout[i].yPercent,
        rotation: (i) => layout[i].rotation,
        scale: (i) => layout[i].scale,
      },
      {
        xPercent: 0,
        yPercent: 0,
        rotation: 0,
        scale: 1,
        duration: 1,
        ease: 'power2.inOut',
        stagger: {
          each: 0.035,
          from: 'random',
          onComplete: () => tap(0.22),
          onReverseComplete: () => tap(0.16),
        },
      },
    );

    if (opts.mode === 'scroll') {
      tl.to({}, { duration: 0.3 }); // hold the finished grid for the last part of the scroll
      trigger = ScrollTrigger.create({
        trigger: el,
        start: 'top top',
        end: 'bottom bottom',
        scrub: 0.8,
        animation: tl,
        onUpdate: (self) => setGrid(self.progress > 0.75),
      });
    } else {
      tl.progress(progress);
    }
    quiet = false;
  }

  function setGrid(value: boolean) {
    if (value === isGrid) return;
    isGrid = value;
    el.dataset.state = value ? 'grid' : 'collage';
    opts.onChange?.(value);
  }

  function toggle() {
    if (opts.mode !== 'toggle' || !tl) return;
    setGrid(!isGrid);
    if (reduced) {
      // Instant switch: one soft tap instead of one per picture.
      quiet = true;
      tl.progress(isGrid ? 1 : 0);
      quiet = false;
      sound.play(TAPS, { gain: 0.25, vary: 0.05 });
    } else if (isGrid) tl.timeScale(1).play();
    else tl.timeScale(1.3).reverse();
  }

  // Rebuild only when the number of columns changes (e.g. crossing the mobile breakpoint).
  const ro = new ResizeObserver(() => {
    const now = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    if (now !== cols) build();
  });

  if (isStatic) {
    el.classList.add('gc--static');
  } else {
    build();
    ro.observe(grid);
  }
  el.dataset.state = isGrid ? 'grid' : 'collage';
  el.removeAttribute('data-motion-pending');

  // ---- Click to expand -------------------------------------------------
  let lightbox: { close: (instant?: boolean) => void } | null = null;
  let flipId = 0;

  function open(button: HTMLElement) {
    if (lightbox) return;
    const img = button.querySelector('img')!;
    const overlay = document.createElement('div');
    overlay.className = 'gc-lightbox';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', img.alt);
    overlay.innerHTML =
      '<div class="gc-lightbox-bg"></div><img class="gc-lightbox-img" alt=""><button type="button" class="gc-close btn">Close</button>';
    const bg = overlay.querySelector<HTMLElement>('.gc-lightbox-bg')!;
    const clone = overlay.querySelector<HTMLImageElement>('.gc-lightbox-img')!;
    const closeBtn = overlay.querySelector<HTMLButtonElement>('.gc-close')!;
    clone.src = img.currentSrc || img.src;
    clone.alt = img.alt;
    const id = `gc-${++flipId}`;
    img.dataset.flipId = id;
    clone.dataset.flipId = id;

    const state = Flip.getState(img);
    document.body.append(overlay);
    img.style.visibility = 'hidden';
    getLenis()?.stop();
    document.documentElement.classList.add('gc-locked');

    const duration = reduced ? 0 : 0.75;
    if (reduced) sound.play(TAPS, { gain: 0.2, vary: 0.05 });
    else sound.play(['components/card-slide-1', 'components/card-slide-2'], { gain: 0.32, rate: 0.9, vary: 0.05 });
    Flip.from(state, { targets: clone, duration, ease: 'power3.inOut', scale: true });
    gsap.fromTo(bg, { opacity: 0 }, { opacity: 1, duration: duration * 0.8 });
    gsap.fromTo(closeBtn, { opacity: 0 }, { opacity: 1, delay: duration * 0.6, duration: 0.3 });
    // Swap in the larger file once it has loaded.
    const full = img.dataset.full;
    if (full) {
      const hi = new Image();
      hi.onload = () => clone.isConnected && (clone.src = full);
      hi.src = full;
    }
    closeBtn.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('click', () => close());

    function close(instant = false) {
      if (!lightbox) return;
      lightbox = null;
      document.removeEventListener('keydown', onKey);
      const finish = () => {
        overlay.remove();
        img.style.visibility = '';
        getLenis()?.start();
        document.documentElement.classList.remove('gc-locked');
        if (!instant) button.focus({ preventScroll: true });
      };
      if (!instant) {
        if (reduced) sound.play(TAPS, { gain: 0.16, vary: 0.05 });
        else sound.play(['components/card-slide-1', 'components/card-slide-2'], { gain: 0.26, rate: 1.05, vary: 0.05 });
      }
      if (instant || reduced) return finish();
      gsap.to(bg, { opacity: 0, duration: 0.5 });
      gsap.to(closeBtn, { opacity: 0, duration: 0.2 });
      Flip.fit(clone, img, { duration: 0.6, ease: 'power3.inOut', scale: true, onComplete: finish });
    }

    lightbox = { close };
  }

  const onClick = (e: MouseEvent) => {
    const button = (e.target as HTMLElement).closest<HTMLElement>('.gc-open');
    if (button && el.contains(button)) open(button);
  };
  if (opts.expandOnClick) el.addEventListener('click', onClick);
  el.dataset.mounted = '';

  return {
    toggle,
    destroy() {
      lightbox?.close(true);
      el.removeEventListener('click', onClick);
      ro.disconnect();
      trigger?.kill();
      tl?.kill();
      gsap.set(items, { clearProps: 'transform,zIndex' });
      sound.dispose();
      delete el.dataset.mounted;
    },
  };
}
