import { gsap } from 'gsap';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope, type SoundScope } from '../../lib/sound';
import { DROPS, STAMPS } from './art';
import { shake, stopShake, type ShakeDirection } from './shake';
import './impact-shake.css';

export type ImpactKind = 'stamp' | 'drop' | 'error' | 'hit';

export interface ImpactShakeOptions {
  kind: ImpactKind;
  /** How hard things land: 1 is a solid hit. Each demo scales it (a paperback lands softer than a pot). */
  intensity: number;
  /** Seconds the shake takes to die away. */
  decay: number;
  /** `vertical` (landed on), `horizontal` (the "no" shake) or `all` (a big hit, with a turn). */
  direction: ShakeDirection;
  /** error: the code that signs in. */
  code: string;
}

export const defaults: Record<ImpactKind, ImpactShakeOptions> = {
  stamp: { kind: 'stamp', intensity: 0.55, decay: 0.42, direction: 'vertical', code: '' },
  drop: { kind: 'drop', intensity: 0.9, decay: 0.7, direction: 'vertical', code: '' },
  error: { kind: 'error', intensity: 0.75, decay: 0.5, direction: 'horizontal', code: '482913' },
  hit: { kind: 'hit', intensity: 1, decay: 0.6, direction: 'all', code: '' },
};

export interface ImpactShakeInstance {
  readonly kind: ImpactKind;
  destroy(): void;
}

interface Ctx {
  el: HTMLElement;
  opts: ImpactShakeOptions;
  reduced: boolean;
  sound: SoundScope;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
let uid = 0;

/**
 * Expects (the React wrapper renders it): a `.is-target` that shakes, an `.is-fx` layer inside it
 * for effects, an `.is-status` live region, and the kind's controls (see ImpactShake.tsx).
 */
export function mount(el: HTMLElement, options: Partial<ImpactShakeOptions> = {}): ImpactShakeInstance {
  const kind: ImpactKind = options.kind && defaults[options.kind] ? options.kind : 'stamp';
  const opts: ImpactShakeOptions = { ...defaults[kind], ...strip(options), kind };
  const reduced = prefersReducedMotion();
  const sound = soundScope();
  el.dataset.tier = reduced ? 'static' : 'live';
  const run = { stamp, drop, error, hit }[kind];
  const cleanup = run({ el, opts, reduced, sound });
  el.dataset.mounted = '';
  return {
    kind,
    destroy() {
      cleanup();
      sound.dispose();
      el.querySelectorAll<HTMLElement>('[data-shaking]').forEach(stopShake);
      delete el.dataset.tier;
      delete el.dataset.mounted;
    },
  };
}

function strip<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

function announce(el: HTMLElement, text: string) {
  const status = el.querySelector<HTMLElement>('.is-status');
  if (!status) return;
  status.textContent = '';
  // A fresh text node each time, so the same words are read out again.
  requestAnimationFrame(() => (status.textContent = text));
}

/** A puff of dust from (x, y) inside `fx`, spreading along the surface. */
function dust(fx: HTMLElement, x: number, y: number, spread: number, amount: number, color: string) {
  const anims: Animation[] = [];
  const n = Math.round(8 + 14 * amount);
  for (let i = 0; i < n; i++) {
    const p = document.createElement('span');
    p.className = 'is-dust';
    const size = 6 + Math.random() * 14 * (0.5 + amount);
    p.style.width = p.style.height = `${size}px`;
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.style.background = color;
    fx.append(p);
    // Mostly sideways, a little up: dust squeezed out from under whatever landed.
    const side = Math.random() < 0.5 ? -1 : 1;
    const a = side > 0 ? -Math.random() * 0.9 : Math.PI + Math.random() * 0.9;
    const d = spread * (0.5 + Math.random() * 0.7) * (0.6 + amount);
    const anim = p.animate(
      [
        { transform: 'translate(-50%, -50%) scale(0.4)', opacity: 0.75 },
        {
          transform: `translate(calc(-50% + ${(Math.cos(a) * d).toFixed(1)}px), calc(-50% + ${(Math.sin(a) * d * 0.45).toFixed(1)}px)) scale(${(1.4 + Math.random()).toFixed(2)})`,
          opacity: 0,
        },
      ],
      { duration: 550 + Math.random() * 450, easing: 'cubic-bezier(0.1, 0.8, 0.3, 1)', fill: 'forwards' },
    );
    anim.onfinish = () => p.remove();
    anims.push(anim);
  }
  return anims;
}

// ---- Stamp ---------------------------------------------------------------------------------------

function stamp({ el, opts, reduced, sound }: Ctx): () => void {
  const target = el.querySelector<HTMLElement>('.is-target')!;
  const marks = el.querySelector<HTMLElement>('.is-marks')!;
  const fx = el.querySelector<HTMLElement>('.is-fx')!;
  const go = el.querySelector<HTMLButtonElement>('.is-go');
  const clear = el.querySelector<HTMLButtonElement>('.is-clear');
  let next = marks.children.length % STAMPS.length;
  const timelines = new Set<gsap.core.Timeline>();
  const anims = new Set<Animation>();
  const added = new Set<HTMLElement>(); // marks this instance put on the page
  const MAX = 7;

  function place(fx0: number, fy0: number) {
    const design = STAMPS[next];
    next = (next + 1) % STAMPS.length;
    const rect = target.getBoundingClientRect();
    const w = clamp(rect.width * 0.32, 120, 210);
    const h = w / design.aspect;
    // Keep it on the page.
    const x = clamp(fx0, w * 0.45, rect.width - w * 0.45);
    const y = clamp(fy0, h * 0.45, rect.height - h * 0.45);
    const rot = (Math.random() - 0.5) * 22;

    const mark = document.createElement('div');
    mark.className = 'is-mark';
    mark.style.left = `${((x / rect.width) * 100).toFixed(2)}%`;
    mark.style.top = `${((y / rect.height) * 100).toFixed(2)}%`;
    mark.style.width = `${w}px`;
    mark.style.color = design.ink;
    mark.style.setProperty('--r', `${rot.toFixed(1)}deg`);
    mark.innerHTML = design.svg(`is-ink-${++uid}`);
    const ink = mark.firstElementChild as SVGElement;
    const label = `Stamped: ${design.label}.`;

    while (marks.children.length >= MAX) marks.firstElementChild?.remove();

    const land = () => {
      marks.append(mark);
      added.add(mark);
      const intensity = opts.intensity;
      sound.play('teardown/buffer-thud', { gain: 0.32 + 0.3 * intensity, rate: 1.15, vary: 0.05 });
      sound.play('components/seal', { gain: 0.5, rate: 1.1, vary: 0.06, delay: 0.005 });
      announce(el, label);
      if (reduced) return; // it's simply there
      shake(target, { intensity, decay: opts.decay, direction: opts.direction });
      // Ink: it lands a touch small and soft, then spreads to its full size and sharpens.
      const a = ink.animate(
        [
          { transform: 'scale(0.95)', filter: 'blur(1.6px)', opacity: 0.2 },
          { transform: 'scale(1.005)', filter: 'blur(0.4px)', opacity: 1, offset: 0.35 },
          { transform: 'scale(1)', filter: 'blur(0px)', opacity: 0.92 },
        ],
        { duration: 520, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)', fill: 'forwards' },
      );
      anims.add(a);
      a.onfinish = () => anims.delete(a);
      dust(fx, x, y + h * 0.42, w * 0.55, intensity * 0.6, 'rgba(120, 108, 92, 0.32)').forEach((d) => anims.add(d));
    };

    if (reduced) {
      land();
      return;
    }

    // The rubber stamp: comes down fast, presses, lifts away.
    const tool = document.createElement('div');
    tool.className = 'is-tool';
    tool.style.width = `${w + 22}px`;
    tool.style.height = `${h + 22}px`;
    tool.style.setProperty('--ink', design.ink);
    tool.innerHTML =
      '<span class="is-tool-shadow"></span><span class="is-tool-body"><span class="is-tool-base"></span><span class="is-tool-knob"></span></span>';
    fx.append(tool);
    const shadow = tool.querySelector('.is-tool-shadow')!;
    const body = tool.querySelector('.is-tool-body')!;
    gsap.set(tool, { x, y, xPercent: -50, yPercent: -50, rotation: rot });
    sound.play(['components/swish-1', 'components/swish-2'], { gain: 0.1, rate: 0.8, vary: 0.05 });
    const tl = gsap.timeline({
      onComplete: () => {
        tool.remove();
        timelines.delete(tl);
      },
    });
    timelines.add(tl);
    tl.fromTo(body, { y: -150, scale: 1.3 }, { y: 0, scale: 1, duration: 0.24, ease: 'power3.in' })
      .fromTo(body, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.07, ease: 'none' }, '<')
      .fromTo(
        shadow,
        { scale: 1.5, opacity: 0, x: 26, y: 30 },
        { scale: 1, opacity: 0.5, x: 6, y: 8, duration: 0.24, ease: 'power3.in' },
        '<',
      )
      .add(land)
      .to(body, { scale: 0.97, duration: 0.05, yoyo: true, repeat: 1, ease: 'power1.inOut' })
      .to(body, { y: -120, scale: 1.18, duration: 0.42, ease: 'power2.out' }, '+=0.1')
      .to(shadow, { scale: 1.4, opacity: 0, x: 24, y: 28, duration: 0.42, ease: 'power2.out' }, '<')
      .to(body, { autoAlpha: 0, duration: 0.16, ease: 'power1.in' }, '>-0.16');
  }

  const onClick = (e: MouseEvent) => {
    if ((e.target as Element).closest('a, button, input')) return;
    const r = target.getBoundingClientRect();
    place(e.clientX - r.left, e.clientY - r.top);
  };
  const onGo = () => {
    const r = target.getBoundingClientRect();
    place(r.width * (0.25 + Math.random() * 0.5), r.height * (0.3 + Math.random() * 0.45));
  };
  const onClear = () => {
    const all = [...marks.children] as HTMLElement[];
    if (!all.length) return;
    sound.play('backgrounds/paper-2', { gain: 0.35, vary: 0.05 });
    all.forEach((m, i) => {
      const a = m.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: reduced ? 1 : 250,
        delay: reduced ? 0 : i * 40,
        fill: 'forwards',
      });
      anims.add(a);
      a.onfinish = () => {
        m.remove();
        anims.delete(a);
      };
    });
    announce(el, 'The page is clear.');
  };
  target.addEventListener('click', onClick);
  go?.addEventListener('click', onGo);
  clear?.addEventListener('click', onClear);

  return () => {
    target.removeEventListener('click', onClick);
    go?.removeEventListener('click', onGo);
    clear?.removeEventListener('click', onClear);
    timelines.forEach((t) => t.kill());
    anims.forEach((a) => a.cancel());
    added.forEach((m) => m.remove());
    fx.replaceChildren();
    stopShake(target);
  };
}

// ---- Drop onto a shelf ---------------------------------------------------------------------------

function drop({ el, opts, reduced, sound }: Ctx): () => void {
  const target = el.querySelector<HTMLElement>('.is-target')!;
  const slot = el.querySelector<HTMLElement>('.is-slot')!;
  const fx = el.querySelector<HTMLElement>('.is-fx')!;
  const neighbours = [...el.querySelectorAll<HTMLElement>('.is-item')];
  const buttons = [...el.querySelectorAll<HTMLButtonElement>('[data-drop]')];
  const tweens = new Set<gsap.core.Animation>();
  const anims = new Set<Animation>();
  let current: HTMLElement | null = null;

  function landSound(material: string, weight: number) {
    if (material === 'paper') {
      sound.play('components/book-close', { gain: 0.35, rate: 1.3, vary: 0.05 });
    } else if (material === 'book') {
      sound.play('components/book-close', { gain: 0.6, rate: 0.85, vary: 0.04 });
      sound.play('components/knock', { gain: 0.45, rate: 0.8, vary: 0.05 });
      sound.play('teardown/buffer-thud', { gain: 0.35, rate: 1.1 });
    } else {
      sound.play('teardown/brake-drop', { gain: 0.7, rate: 0.95, vary: 0.03 });
      sound.play('teardown/buffer-thud', { gain: 0.6, rate: 0.85 });
    }
    // The shelf creaks under anything heavy, and what's on it rattles.
    if (weight >= 0.5)
      sound.play('teardown/treadle-creak-1', { gain: 0.25 + 0.25 * weight, rate: 1.1 - 0.2 * weight, delay: 0.09 });
    sound.play(['components/impact-2', 'components/impact-3'], {
      gain: 0.1 + 0.2 * weight,
      rate: 1.3,
      vary: 0.1,
      delay: 0.05,
    });
  }

  function dropItem(key: string) {
    const item = DROPS[key];
    if (!item) return;
    // Whatever is in the slot is lifted off first.
    if (current) {
      const old = current;
      current = null;
      const t = gsap.to(old, {
        y: -40,
        autoAlpha: 0,
        duration: reduced ? 0.01 : 0.2,
        ease: 'power2.in',
        onComplete: () => old.remove(),
      });
      tweens.add(t);
    }
    const node = document.createElement('div');
    node.className = 'is-dropped';
    node.style.setProperty('--w', String(item.width));
    node.style.setProperty('--h', String(item.height));
    node.innerHTML = item.svg;
    slot.append(node);
    current = node;
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.drop === key)));
    const weight = item.weight;

    const land = () => {
      landSound(item.material, weight);
      el.querySelector<HTMLElement>('.is-status')!.dataset.weight = String(weight);
      announce(el, `You dropped ${item.name} on the shelf.`);
      if (reduced) return;
      shake(target, {
        intensity: opts.intensity * weight,
        decay: opts.decay * (0.5 + 0.7 * weight),
        direction: opts.direction,
      });
      // It squashes a little as it lands.
      tweens.add(
        gsap.fromTo(
          node,
          { scaleY: 1 - 0.14 * weight, scaleX: 1 + 0.06 * weight },
          {
            scaleY: 1,
            scaleX: 1,
            duration: 0.5,
            ease: 'elastic.out(1, 0.45)',
            transformOrigin: '50% 100%',
            onComplete: () => gsap.set(node, { clearProps: 'transform,transformOrigin' }),
          },
        ),
      );
      // Everything else on the shelf hops.
      neighbours.forEach((n, i) => {
        const hop = 2 + 9 * weight * (0.6 + Math.random() * 0.5);
        tweens.add(
          gsap.fromTo(
            n,
            { y: 0, rotation: 0 },
            {
              keyframes: [
                { y: -hop, rotation: (Math.random() - 0.5) * 6 * weight, duration: 0.11, ease: 'power2.out' },
                { y: 0, rotation: 0, duration: 0.16, ease: 'power2.in' },
                { y: -hop * 0.2, duration: 0.06, ease: 'power1.out' },
                { y: 0, duration: 0.07, ease: 'power1.in' },
              ],
              delay: 0.02 + i * 0.015,
              transformOrigin: '50% 100%',
              // Leave nothing behind once it has landed again.
              onComplete: () => gsap.set(n, { clearProps: 'transform,transformOrigin' }),
            },
          ),
        );
      });
      if (weight >= 0.5) {
        const r = slot.getBoundingClientRect();
        const t = target.getBoundingClientRect();
        dust(
          fx,
          r.left - t.left + r.width / 2,
          r.bottom - t.top,
          item.width,
          weight,
          'rgba(200, 186, 160, 0.35)',
        ).forEach((a) => anims.add(a));
      }
    };

    if (reduced) {
      land();
      return;
    }
    // Fall from above the top of the wall.
    const fall = slot.getBoundingClientRect().top - target.getBoundingClientRect().top + 140;
    sound.play(['components/swish-1', 'components/swish-3'], { gain: 0.06 + 0.1 * weight, rate: 0.75, vary: 0.05 });
    tweens.add(
      gsap.fromTo(
        node,
        { y: -fall, rotation: (Math.random() - 0.5) * 10 },
        { y: 0, rotation: 0, duration: 0.46, ease: 'power2.in', onComplete: land },
      ),
    );
  }

  const onClick = (e: MouseEvent) => dropItem((e.currentTarget as HTMLElement).dataset.drop ?? '');
  buttons.forEach((b) => b.addEventListener('click', onClick));

  return () => {
    buttons.forEach((b) => {
      b.removeEventListener('click', onClick);
      b.removeAttribute('aria-pressed');
    });
    tweens.forEach((t) => t.kill());
    anims.forEach((a) => a.cancel());
    neighbours.forEach((n) => gsap.set(n, { clearProps: 'transform,transformOrigin' }));
    slot.replaceChildren();
    fx.replaceChildren();
    stopShake(target);
  };
}

// ---- The wrong-code shake --------------------------------------------------------------------------

function error({ el, opts, reduced, sound }: Ctx): () => void {
  const form = el.querySelector<HTMLFormElement>('form')!;
  const input = form.querySelector<HTMLInputElement>('input')!;
  const target = el.querySelector<HTMLElement>('.is-target')!;
  const msg = el.querySelector<HTMLElement>('.is-msg')!;
  let misses = 0;

  function setState(state: 'idle' | 'wrong' | 'right', text = '') {
    el.dataset.state = state;
    input.setAttribute('aria-invalid', String(state === 'wrong'));
    msg.textContent = '';
    if (text) requestAnimationFrame(() => (msg.textContent = text));
  }

  const onSubmit = (e: SubmitEvent) => {
    e.preventDefault();
    const value = input.value.replace(/\s+/g, '');
    if (value === opts.code) {
      misses = 0;
      setState('right', 'Signed in. Welcome back.');
      sound.play('seecode/confirm', { gain: 0.45 });
      return;
    }
    misses++;
    setState(
      'wrong',
      value.length !== opts.code.length
        ? `The code has ${opts.code.length} digits. Check the message and try again.`
        : "That code doesn't match. Check the message and try again.",
    );
    // A short buzz, a little stronger each time you miss.
    const strength = Math.min(1.4, opts.intensity * (0.85 + 0.15 * misses));
    sound.play('factory/zap', { gain: 0.22 + 0.1 * Math.min(misses, 3), rate: 1.25, duration: 0.22, fadeOut: 0.05 });
    sound.play('seecode/timeout', { gain: 0.5, rate: 0.9 });
    if (!reduced) shake(target, { intensity: strength, decay: opts.decay, direction: opts.direction });
    input.select();
  };
  const onInput = () => {
    if (el.dataset.state !== 'idle') setState('idle');
    sound.play(['components/key-1', 'components/key-2', 'components/key-3'], { gain: 0.12, vary: 0.08, throttle: 30 });
  };
  form.addEventListener('submit', onSubmit);
  input.addEventListener('input', onInput);
  setState('idle');

  return () => {
    form.removeEventListener('submit', onSubmit);
    input.removeEventListener('input', onInput);
    input.removeAttribute('aria-invalid');
    delete el.dataset.state;
    stopShake(target);
  };
}

// ---- A strong hit that shakes the whole panel --------------------------------------------------------

function hit({ el, opts, reduced, sound }: Ctx): () => void {
  const target = el.querySelector<HTMLElement>('.is-target')!;
  const fx = el.querySelector<HTMLElement>('.is-fx')!;
  const parts = [...el.querySelectorAll<HTMLElement>('[data-jolt]')];
  const buttons = [...el.querySelectorAll<HTMLButtonElement>('[data-hit]')];
  const radios = [...el.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
  const anims = new Set<Animation>();
  const timers = new Set<number>();
  let decay = opts.decay;
  let direction = opts.direction;

  function readControls() {
    for (const r of radios) {
      if (!r.checked) continue;
      if (r.name.endsWith('decay')) decay = parseFloat(r.value) || opts.decay;
      if (r.name.endsWith('direction')) direction = r.value as ShakeDirection;
    }
  }
  readControls();

  function strike(x: number, y: number, power: number) {
    const rect = target.getBoundingClientRect();
    // It's pushed away from where it was hit.
    const angle = (Math.atan2(rect.height / 2 - y, rect.width / 2 - x) * 180) / Math.PI;
    const intensity = opts.intensity * power;
    sound.play('components/impact-1', { gain: 0.25 + 0.25 * Math.min(1, power), rate: 0.9, vary: 0.05 });
    sound.play('teardown/buffer-thud', {
      gain: 0.3 + 0.45 * Math.min(1.2, power),
      rate: 1.1 - 0.2 * Math.min(1, power),
      vary: 0.04,
    });
    if (power > 1) sound.play('factory/press', { gain: 0.4, rate: 1.2, duration: 0.5, fadeOut: 0.2 });
    sound.play(['components/impact-2', 'components/impact-3'], {
      gain: 0.08 + 0.12 * power,
      rate: 1.4,
      vary: 0.1,
      delay: 0.07,
    });
    el.dataset.hits = String((parseInt(el.dataset.hits ?? '0') || 0) + 1);
    announce(el, power > 1 ? 'A huge hit.' : power > 0.5 ? 'A hard hit.' : 'A light hit.');
    // A flash on the panel (no movement, so reduced motion gets it too).
    const flash = target.querySelector<HTMLElement>('.is-flash');
    if (flash) {
      const f = flash.animate([{ opacity: Math.min(0.35, 0.12 + 0.15 * power) }, { opacity: 0 }], {
        duration: 260,
        easing: 'ease-out',
      });
      anims.add(f);
      f.onfinish = () => anims.delete(f);
    }
    if (reduced) return;
    shake(target, { intensity, decay, direction, angle });
    // Loose parts rattle a moment later.
    parts.forEach((p, i) => {
      const id = window.setTimeout(
        () => {
          timers.delete(id);
          shake(p, {
            intensity: intensity * 0.35,
            decay: decay * 0.6,
            direction: direction === 'horizontal' ? 'horizontal' : 'vertical',
          });
        },
        40 + i * 25,
      );
      timers.add(id);
    });
    // A ring where it was hit, and a flash.
    const ring = document.createElement('span');
    ring.className = 'is-ring';
    ring.style.left = `${x}px`;
    ring.style.top = `${y}px`;
    fx.append(ring);
    const size = 120 + 260 * Math.min(1.4, power);
    const a = ring.animate(
      [
        { width: '0px', height: '0px', opacity: 0.85, borderWidth: '10px' },
        { width: `${size}px`, height: `${size}px`, opacity: 0, borderWidth: '1px' },
      ],
      { duration: 420 + 200 * power, easing: 'cubic-bezier(0.1, 0.7, 0.3, 1)', fill: 'forwards' },
    );
    anims.add(a);
    a.onfinish = () => {
      ring.remove();
      anims.delete(a);
    };
    if (power > 0.9)
      dust(fx, x, y, 160, Math.min(1, power - 0.4), 'rgba(255, 220, 190, 0.28)').forEach((d) => anims.add(d));
  }

  const onPanel = (e: MouseEvent) => {
    const r = target.getBoundingClientRect();
    strike(e.clientX - r.left, e.clientY - r.top, 0.8);
  };
  const onButton = (e: MouseEvent) => {
    const r = target.getBoundingClientRect();
    const power = parseFloat((e.currentTarget as HTMLElement).dataset.hit ?? '0.8');
    // From a random side, near the middle.
    strike(r.width * (0.3 + Math.random() * 0.4), r.height * (0.3 + Math.random() * 0.4), power);
  };
  target.addEventListener('click', onPanel);
  buttons.forEach((b) => b.addEventListener('click', onButton));
  radios.forEach((r) => r.addEventListener('change', readControls));

  return () => {
    target.removeEventListener('click', onPanel);
    buttons.forEach((b) => b.removeEventListener('click', onButton));
    radios.forEach((r) => r.removeEventListener('change', readControls));
    timers.forEach((t) => clearTimeout(t));
    anims.forEach((a) => a.cancel());
    fx.replaceChildren();
    parts.forEach(stopShake);
    stopShake(target);
    delete el.dataset.hits;
  };
}
