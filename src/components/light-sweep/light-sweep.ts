import { gsap } from 'gsap';
import { onInView } from '../../lib/in-view';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import './light-sweep.css';

/**
 * - `card`: a holographic ticket that tilts with the pointer; its sheen and foil follow the angle.
 * - `button`: a call to action that shines every few seconds and when you point at it or tab to it.
 * - `heading`: a highlight sweeps through the letters (background-clip: text).
 * - `skeleton`: a loading placeholder with a shimmer, then the real content.
 * - `plaque`: brushed metal whose streak of light follows the pointer.
 */
export type SweepKind = 'card' | 'button' | 'heading' | 'skeleton' | 'plaque';

export interface LightSweepOptions {
  kind: SweepKind;
  /** Seconds one sweep takes. */
  duration: number;
  /** Seconds between sweeps on their own while on screen (0: none). */
  interval: number;
  /** Sweep when pointed at, tapped or focused. */
  hover: boolean;
  /** Sweep once when it first comes into view. */
  onView: boolean;
  /** How bright the light is (0–1). */
  strength: number;
  /** `card` and `plaque`: how far it tilts towards the pointer, in degrees. */
  tilt: number;
  /** `skeleton`: seconds of "loading" before the content shows. */
  loadTime: number;
}

export const defaults: LightSweepOptions = {
  kind: 'button',
  duration: 1.1,
  interval: 0,
  hover: true,
  onView: true,
  strength: 0.6,
  tilt: 12,
  loadTime: 2.4,
};

export interface LightSweepInstance {
  /** Run one sweep now. */
  sweep(): void;
  destroy(): void;
}

/** A brushed-metal texture: fine horizontal streaks, drawn once. */
function brushedTexture(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 2600; i++) {
    const y = Math.random() * 256;
    const x = Math.random() * 512 - 100;
    const len = 60 + Math.random() * 360;
    const v = Math.random() < 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${(0.02 + Math.random() * 0.07).toFixed(3)})`;
    ctx.fillRect(x, y, len, Math.random() < 0.8 ? 1 : 2);
    // Wrap round, so the texture tiles.
    if (x + len > 512) ctx.fillRect(x - 512, y, len, 1);
  }
  return canvas.toDataURL('image/png');
}

export function mount(el: HTMLElement, options: Partial<LightSweepOptions> = {}): LightSweepInstance {
  const opts = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const cleanups: (() => void)[] = [];
  el.dataset.mounted = '';
  el.style.setProperty('--ls-strength', String(Math.min(1, Math.max(0, opts.strength))));
  el.style.setProperty('--ls-duration', `${opts.duration}s`);
  cleanups.push(() => {
    el.style.removeProperty('--ls-strength');
    el.style.removeProperty('--ls-duration');
  });

  if (reduced) el.dataset.still = '';
  else el.dataset.live = '';

  const sound = soundScope();
  cleanups.push(() => sound.dispose());

  let visible = false;
  let sweeping: Animation | gsap.core.Tween | null = null;
  let sweep = () => {};

  // ---- One sweep, per kind ----------------------------------------------------------------------

  const done = () => {
    sweeping = null;
    delete el.dataset.sweeping;
  };

  if (opts.kind === 'button') {
    const band = document.createElement('span');
    band.className = 'ls-band';
    band.setAttribute('aria-hidden', 'true');
    el.append(band);
    cleanups.push(() => band.remove());
    sweep = () => {
      if (reduced || sweeping) return;
      el.dataset.sweeping = '';
      const a = band.animate(
        [{ transform: 'translateX(-130%) skewX(-20deg)' }, { transform: 'translateX(380%) skewX(-20deg)' }],
        { duration: opts.duration * 1000, easing: 'cubic-bezier(0.4, 0.05, 0.25, 1)' },
      );
      a.onfinish = done;
      sweeping = a;
      sound.play('components/shimmer', { gain: 0.22, rate: 1.1, vary: 0.06, throttle: 300 });
    };
  }

  if (opts.kind === 'heading') {
    sweep = () => {
      if (reduced || sweeping) return;
      el.dataset.sweeping = '';
      const a = el.animate([{ backgroundPosition: '100% 0' }, { backgroundPosition: '0% 0' }], {
        duration: opts.duration * 1000,
        easing: 'cubic-bezier(0.45, 0.05, 0.3, 1)',
      });
      a.onfinish = done;
      sweeping = a;
      sound.play('tools/swell', { gain: 0.3, rate: 1.15, vary: 0.05, throttle: 400 });
    };
  }

  // ---- Card and plaque: the light follows the pointer -------------------------------------------

  if (opts.kind === 'card' || opts.kind === 'plaque') {
    const isCard = opts.kind === 'card';
    // The light follows the pointer over the ticket or plate itself, not the space around it.
    const surface = el.querySelector<HTMLElement>(isCard ? '.ls-tilt' : '.ls-plate') ?? el;
    if (opts.kind === 'plaque') {
      const texture = brushedTexture();
      if (texture) el.style.setProperty('--ls-brush', `url(${texture})`);
      cleanups.push(() => el.style.removeProperty('--ls-brush'));
    }
    // x, y: where the light is (0–1 across the face); lit: how strongly the foil shows.
    // Reduced motion: a still highlight, set once.
    const state = reduced ? { x: 0.3, y: 0.35, lit: 0.6 } : { x: isCard ? 0.5 : -0.3, y: 0.5, lit: 0 };
    let last = { x: state.x, y: state.y, t: performance.now() };
    // Rubbing glass: a soft ring that follows how fast the light moves.
    const ring = sound.loop('backgrounds/glass-ring', { gain: 0, filter: { type: 'bandpass', freq: 1800, q: 0.8 } });

    const apply = () => {
      const tx = reduced ? 0 : (state.x - 0.5) * 2 * opts.tilt;
      const ty = reduced ? 0 : (state.y - 0.5) * 2 * opts.tilt;
      el.style.setProperty('--ls-x', state.x.toFixed(4));
      el.style.setProperty('--ls-y', state.y.toFixed(4));
      el.style.setProperty('--ls-lit', state.lit.toFixed(3));
      el.style.setProperty('--ls-ry', `${tx.toFixed(2)}deg`);
      el.style.setProperty('--ls-rx', `${(-ty * 0.8).toFixed(2)}deg`);
      const now = performance.now();
      const dt = Math.max(8, now - last.t) / 1000;
      const speed = Math.hypot(state.x - last.x, state.y - last.y) / dt;
      last = { x: state.x, y: state.y, t: now };
      ring.set({ gain: Math.min(0.32, speed * 0.25), rate: 0.9 + Math.min(0.3, speed * 0.1) }, 0.08);
    };
    apply();
    const rest = { x: isCard ? 0.5 : -0.3, y: 0.5 };

    let pointerDown = false;
    const follow = (e: PointerEvent) => {
      if (e.pointerType === 'touch' && !pointerDown) return;
      if (sweeping) {
        (sweeping as gsap.core.Tween).kill();
        done();
      }
      const r = surface.getBoundingClientRect();
      gsap.to(state, {
        x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
        y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
        lit: 1,
        duration: 0.35,
        ease: 'power3.out',
        onUpdate: apply,
        overwrite: 'auto',
      });
      el.dataset.active = '';
    };
    const settle = () => {
      pointerDown = false;
      delete el.dataset.active;
      gsap.to(state, {
        x: rest.x,
        y: rest.y,
        lit: 0,
        duration: 0.8,
        ease: 'power3.out',
        onUpdate: apply,
        overwrite: 'auto',
      });
      ring.set({ gain: 0 }, 0.3);
    };
    const onDown = (e: PointerEvent) => {
      pointerDown = true;
      if (e.pointerType === 'touch') follow(e);
      if (!isCard) sound.play('components/can-tap', { gain: 0.35, vary: 0.08, throttle: 120 });
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') settle();
      pointerDown = false;
    };
    if (opts.hover && !reduced) {
      surface.addEventListener('pointermove', follow);
      surface.addEventListener('pointerdown', onDown);
      surface.addEventListener('pointerup', onUp);
      surface.addEventListener('pointercancel', settle);
      surface.addEventListener('pointerleave', settle);
      cleanups.push(() => {
        surface.removeEventListener('pointermove', follow);
        surface.removeEventListener('pointerdown', onDown);
        surface.removeEventListener('pointerup', onUp);
        surface.removeEventListener('pointercancel', settle);
        surface.removeEventListener('pointerleave', settle);
      });
    }

    // The automatic sweep: no pointer needed (it's what touch screens get when you aren't touching).
    sweep = () => {
      if (reduced || sweeping || el.dataset.active !== undefined) return;
      gsap.killTweensOf(state);
      el.dataset.sweeping = '';
      const tl = gsap.timeline({ onComplete: done, onUpdate: apply });
      if (isCard) {
        tl.set(state, { x: 0.08, y: 0.3 });
        tl.to(state, { lit: 1, duration: 0.25, ease: 'power1.out' }, 0);
        tl.to(state, { x: 0.92, y: 0.7, duration: opts.duration, ease: 'sine.inOut' }, 0);
        tl.to(state, { x: 0.5, y: 0.5, lit: 0, duration: 0.7, ease: 'power2.inOut' });
      } else {
        tl.fromTo(state, { x: -0.3, lit: 1 }, { x: 1.3, duration: opts.duration * 1.3, ease: 'sine.inOut' });
        tl.set(state, { lit: 0, x: rest.x });
      }
      sweeping = tl as unknown as gsap.core.Tween;
      sound.play('components/shimmer', {
        gain: isCard ? 0.25 : 0.2,
        rate: isCard ? 1 : 0.72,
        vary: 0.05,
        throttle: 400,
      });
    };

    cleanups.push(() => {
      gsap.killTweensOf(state);
      (sweeping as gsap.core.Tween | null)?.kill?.();
      for (const v of ['--ls-x', '--ls-y', '--ls-lit', '--ls-rx', '--ls-ry']) el.style.removeProperty(v);
      delete el.dataset.active;
    });
  }

  // ---- Skeleton: loading, then the content -----------------------------------------------------

  if (opts.kind === 'skeleton') {
    const feed = el.querySelector<HTMLElement>('.ls-feed');
    const status = el.querySelector<HTMLElement>('.ls-status');
    const reload = el.querySelector<HTMLButtonElement>('.ls-reload');
    const shimmer = sound.loop('backgrounds/shimmer', { gain: 0 });
    let timer = 0;
    let started = false;

    const finish = () => {
      delete el.dataset.loading;
      feed?.removeAttribute('aria-busy');
      if (status) status.textContent = 'Stories loaded.';
      shimmer.set({ gain: 0 }, 0.2);
      sound.play('components/tick-2', { gain: 0.4 });
      if (reload) reload.disabled = false;
    };
    const load = () => {
      clearTimeout(timer);
      el.dataset.loading = '';
      feed?.setAttribute('aria-busy', 'true');
      if (status) status.textContent = 'Loading stories…';
      if (reload) reload.disabled = true;
      shimmer.set({ gain: reduced ? 0 : 0.12 }, 0.2);
      timer = window.setTimeout(finish, opts.loadTime * 1000);
    };
    sweep = load;
    const stopView = onInView(el, (v) => {
      if (v && !started) {
        started = true;
        load();
      }
      if (!v) shimmer.set({ gain: 0 }, 0.2);
      else if (el.dataset.loading !== undefined) shimmer.set({ gain: reduced ? 0 : 0.12 }, 0.2);
    });
    // Until it comes into view it sits in its loading state, still.
    if (reload) {
      reload.hidden = false;
      reload.addEventListener('click', load);
    }
    cleanups.push(() => {
      stopView();
      clearTimeout(timer);
      if (reload) {
        reload.removeEventListener('click', load);
        reload.hidden = true;
        reload.disabled = false;
      }
      feed?.removeAttribute('aria-busy');
      if (status) status.textContent = '';
      // Leave the content showing.
      delete el.dataset.loading;
    });
  }

  // ---- Triggers --------------------------------------------------------------------------------

  let timer = 0;
  const schedule = () => {
    clearTimeout(timer);
    if (!opts.interval || !visible || reduced) return;
    timer = window.setTimeout(
      () => {
        if (!document.hidden) sweep();
        schedule();
      },
      opts.interval * 1000 * (0.85 + Math.random() * 0.3),
    );
  };
  cleanups.push(() => clearTimeout(timer));

  if (opts.kind !== 'skeleton') {
    let seen = false;
    const stopView = onInView(
      el,
      (v) => {
        visible = v;
        if (v && !seen && opts.onView) {
          seen = true;
          window.setTimeout(() => visible && sweep(), 250);
        }
        if (v) schedule();
        else clearTimeout(timer);
      },
      { threshold: 0.4 },
    );
    cleanups.push(stopView);
  }

  if (opts.hover && (opts.kind === 'button' || opts.kind === 'heading')) {
    const onEnter = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') sweep();
    };
    const onFocus = () => {
      if (el.matches(':focus-visible')) sweep();
    };
    const onTap = (e: PointerEvent) => {
      if (e.pointerType === 'touch') sweep();
    };
    el.addEventListener('pointerenter', onEnter);
    el.addEventListener('pointerdown', onTap);
    el.addEventListener('focus', onFocus);
    cleanups.push(() => {
      el.removeEventListener('pointerenter', onEnter);
      el.removeEventListener('pointerdown', onTap);
      el.removeEventListener('focus', onFocus);
    });
  }

  // Touch screens: a tap on the card or plaque sweeps it when the finger didn't move it.
  if (opts.kind === 'card' || opts.kind === 'plaque') {
    let downAt: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') downAt = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 8) {
        delete el.dataset.active;
        sweep();
      }
      downAt = null;
    };
    const target = el.querySelector<HTMLElement>('.ls-tilt, .ls-plate') ?? el;
    target.addEventListener('pointerdown', onDown);
    target.addEventListener('pointerup', onUp);
    cleanups.push(() => {
      target.removeEventListener('pointerdown', onDown);
      target.removeEventListener('pointerup', onUp);
    });
  }

  cleanups.push(() => {
    if (sweeping && 'cancel' in sweeping) (sweeping as Animation).cancel();
    sweeping = null;
    delete el.dataset.sweeping;
  });

  return {
    sweep: () => sweep(),
    destroy() {
      cleanups
        .splice(0)
        .reverse()
        .forEach((fn) => fn());
      delete el.dataset.live;
      delete el.dataset.still;
      delete el.dataset.mounted;
    },
  };
}
