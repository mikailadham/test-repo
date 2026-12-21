import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope, type SoundScope } from '../../lib/sound';
import { drive, solve, settleTime, type SpringConfig } from '../overshoot/spring';
import './burst.css';

export type Shape = 'spark' | 'dot' | 'confetti' | 'star' | 'heart' | 'paper' | 'triangle';

export interface BurstOptions {
  /** Particles per burst. */
  count: number;
  shapes: Shape[];
  colors: string[];
  /** How many of the colours one burst picks (0: all of them). Fireworks look best with one or two. */
  mix: number;
  /** Launch speed in px per second (each particle gets 45–100% of it). */
  speed: number;
  /** Degrees of the cone they fly out in: 360 is all round. */
  spread: number;
  /** Direction of the cone's middle, in degrees: -90 is straight up. */
  angle: number;
  /** px per second². */
  gravity: number;
  /** Air drag, per second: higher stops them sooner. Paper and confetti get extra. */
  drag: number;
  /** Seconds a particle lives. */
  life: number;
  /** Particle size in px. */
  size: number;
  /** A ring shockwave from the point. */
  ring: boolean;
  /** Ring radius in px. */
  ringSize: number;
  /** Draw inside the element, clipped to it, instead of over the whole page. */
  clip: boolean;
  /** Add light (for dark backgrounds): sparks glow and overlap brighter. */
  glow: boolean;
  /** `click`: a click or tap on the element bursts. `manual`: only when `burst()` is called. */
  trigger: 'click' | 'manual';
  /** Where a click bursts from: where you pressed, or the element's centre. Keyboard is always the centre. */
  origin: 'pointer' | 'center';
  /** Give the element a springy scale pulse when it bursts. */
  pulse: boolean;
  /** Which sound: a sparkly pop, a firework, paper, or none. */
  sound: 'sparkle' | 'firework' | 'paper' | 'none';
}

export const defaults: BurstOptions = {
  count: 28,
  shapes: ['spark', 'dot', 'confetti', 'star'],
  colors: ['#ff5c39', '#ffd166', '#06d6a0', '#4cc9f0', '#f72585'],
  mix: 0,
  speed: 520,
  spread: 360,
  angle: -90,
  gravity: 900,
  drag: 3.2,
  life: 1.1,
  size: 7,
  ring: true,
  ringSize: 64,
  clip: false,
  glow: false,
  trigger: 'click',
  origin: 'pointer',
  pulse: true,
  sound: 'sparkle',
};

export interface BurstInstance {
  /** Burst from a point in viewport pixels (default: the element's centre). */
  burst(x?: number, y?: number, overrides?: Partial<BurstOptions>): void;
  /** Burst from the centre of an element (a checkbox, an icon). */
  burstFrom(node: Element, overrides?: Partial<BurstOptions>): void;
  /** The scale pulse on its own (also what reduced motion gets instead of particles). */
  pulse(node?: Element): void;
  destroy(): void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  color: string;
  shape: Shape;
  rot: number;
  vr: number;
  phase: number;
  flutter: number;
  drag: number;
  gravity: number;
  glow: boolean;
}

interface Ring {
  x: number;
  y: number;
  age: number;
  life: number;
  r: number;
  color: string;
  glow: boolean;
}

/** A canvas that draws particles while there are any, then stops (and, over the page, steps aside). */
class Layer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  particles: Particle[] = [];
  rings: Ring[] = [];
  /** Over the page: positions are in page pixels, so a burst stays put if the page scrolls. */
  page: boolean;
  host: HTMLElement;
  w = 0;
  h = 0;
  dpr = 1;
  run = drive((dt) => this.tick(dt));

  constructor(host: HTMLElement, page: boolean) {
    this.host = host;
    this.page = page;
    this.canvas = document.createElement('canvas');
    this.canvas.className = page ? 'bu-overlay' : 'bu-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.ctx = this.canvas.getContext('2d');
  }

  resize() {
    const r = this.page ? { width: window.innerWidth, height: window.innerHeight } : this.host.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = r.width;
    this.h = r.height;
    const cw = Math.max(1, Math.round(r.width * this.dpr));
    const ch = Math.max(1, Math.round(r.height * this.dpr));
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
  }

  start() {
    // Over the page, into whatever body is current (page navigation swaps it).
    if (!this.canvas.isConnected) (this.page ? document.body : this.host).append(this.canvas);
    this.resize();
    this.run.wake();
  }

  tick(dt: number): boolean {
    const ctx = this.ctx;
    if (!ctx) return false;
    const ox = this.page ? window.scrollX : 0;
    const oy = this.page ? window.scrollY : 0;
    if (this.page && (this.w !== window.innerWidth || this.h !== window.innerHeight)) this.resize();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);

    this.rings = this.rings.filter((r) => (r.age += dt) < r.life);
    for (const r of this.rings) {
      if (r.age < 0) continue; // a second ring, still waiting
      const t = r.age / r.life;
      const e = 1 - Math.pow(1 - t, 3);
      ctx.globalCompositeOperation = r.glow ? 'lighter' : 'source-over';
      ctx.globalAlpha = (1 - t) * (1 - t) * 0.9;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 0.6 + 3.4 * (1 - t);
      ctx.beginPath();
      ctx.arc(r.x - ox, r.y - oy, Math.max(0.1, r.r * e), 0, Math.PI * 2);
      ctx.stroke();
    }

    this.particles = this.particles.filter((p) => (p.age += dt) < p.life);
    for (const p of this.particles) {
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy = p.vy * k + p.gravity * dt;
      if (p.flutter) {
        // Paper and confetti: they flip over and sway as they fall.
        p.phase += p.flutter * dt;
        p.vx += Math.sin(p.phase * 0.5) * 140 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      const t = p.age / p.life;
      let alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      if (p.glow && p.shape === 'spark' && t > 0.55) alpha *= 0.55 + 0.45 * Math.sin(p.age * 38 + p.phase); // twinkle
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.globalCompositeOperation = p.glow ? 'lighter' : 'source-over';
      draw(ctx, p, p.x - ox, p.y - oy);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    if (this.particles.length || this.rings.length) return true;
    ctx.clearRect(0, 0, this.w, this.h);
    // Step aside when idle: no canvas left lying about (it's made again for the next burst).
    this.canvas.remove();
    return false;
  }

  clear() {
    this.run.stop();
    this.particles = [];
    this.rings = [];
    this.canvas.remove();
  }
}

function draw(ctx: CanvasRenderingContext2D, p: Particle, x: number, y: number) {
  const s = p.size;
  ctx.fillStyle = p.color;
  ctx.strokeStyle = p.color;
  if (p.shape === 'spark') {
    // A streak along its path: longer while it's fast.
    const len = Math.min(0.045, 18 / (Math.hypot(p.vx, p.vy) + 1));
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1, s * 0.32);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - p.vx * len, y - p.vy * len);
    ctx.stroke();
    return;
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(p.rot);
  if (p.flutter) ctx.scale(1, Math.cos(p.phase)); // flipping over
  ctx.beginPath();
  switch (p.shape) {
    case 'dot':
      ctx.arc(0, 0, s * 0.42, 0, Math.PI * 2);
      break;
    case 'confetti':
      ctx.rect(-s * 0.5, -s * 0.25, s, s * 0.5);
      break;
    case 'paper':
      ctx.rect(-s * 0.7, -s * 0.5, s * 1.4, s);
      ctx.fill();
      ctx.globalAlpha *= 0.35;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.rect(-s * 0.45, -s * 0.18, s * 0.9, s * 0.08);
      ctx.rect(-s * 0.45, s * 0.08, s * 0.6, s * 0.08);
      break;
    case 'triangle':
      ctx.moveTo(0, -s * 0.55);
      ctx.lineTo(s * 0.5, s * 0.4);
      ctx.lineTo(-s * 0.5, s * 0.4);
      ctx.closePath();
      break;
    case 'star':
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? s * 0.24 : s * 0.6;
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        if (i) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      break;
    case 'heart': {
      const h = s * 0.62;
      ctx.moveTo(0, h * 0.75);
      ctx.bezierCurveTo(-h * 1.3, -h * 0.1, -h * 0.55, -h * 1.05, 0, -h * 0.4);
      ctx.bezierCurveTo(h * 0.55, -h * 1.05, h * 1.3, -h * 0.1, 0, h * 0.75);
      break;
    }
  }
  ctx.fill();
  ctx.restore();
}

/** Scale keyframes that follow a spring, for the Web Animations API. */
function springFrames(from: number, cfg: SpringConfig): { frames: Keyframe[]; duration: number } {
  const duration = settleTime(cfg);
  const frames: Keyframe[] = [];
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * duration;
    frames.push({ transform: `scale(${(1 + solve(cfg, from - 1, 0, t).x).toFixed(4)})` });
  }
  return { frames, duration: duration * 1000 };
}

// One overlay canvas for every burst on the page, made when first needed.
let overlay: Layer | null = null;
let overlayUsers = 0;

function playSound(sound: SoundScope, kind: BurstOptions['sound'], size: number) {
  if (kind === 'sparkle') {
    sound.play('ai-studio/pop', { gain: 0.38, rate: 1.15, vary: 0.06, throttle: 40 });
    sound.play('components/shimmer', { gain: 0.16 * size, rate: 1.2, vary: 0.08, throttle: 60 });
  } else if (kind === 'firework') {
    sound.play(['burst/firework-1', 'burst/firework-2', 'burst/firework-3'], {
      gain: 0.42,
      vary: 0.07,
      varyGain: 0.2,
    });
    // The stars crackle as they burn out.
    for (let i = 0; i < 5; i++)
      sound.play(['ai-studio/crack-a', 'ai-studio/crack-b', 'ai-studio/crack-c'], {
        gain: 0.18,
        rate: 1.3 + Math.random() * 0.5,
        delay: 0.55 + Math.random() * 0.9,
      });
  } else if (kind === 'paper') {
    sound.play('tinycharts/papers', { gain: 0.35, rate: 1.15, vary: 0.05, duration: 0.9, fadeOut: 0.3 });
    sound.play('ai-studio/pop', { gain: 0.25, rate: 0.9, vary: 0.05 });
  }
}

/**
 * Bursts of sparks, confetti and little shapes out from a point, drawn on a canvas with gravity
 * and drag, plus a ring shockwave. With `trigger: 'click'`, a click or tap on `el` bursts from where
 * you pressed and a keyboard press from its centre. A child with `data-burst-random` bursts from a
 * random spot in `el` instead (a "Launch" button for the fireworks panel).
 */
export function mount(el: HTMLElement, options: Partial<BurstOptions> = {}): BurstInstance {
  const opts = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const sound = soundScope();
  let layer: Layer | null = null;
  let positioned = false;

  if (opts.clip) {
    if (getComputedStyle(el).position === 'static') {
      el.style.position = 'relative';
      positioned = true;
    }
    layer = new Layer(el, false);
  } else {
    overlayUsers++;
  }

  function getLayer(): Layer {
    if (layer) return layer;
    if (!overlay) overlay = new Layer(document.body, true);
    return overlay;
  }

  function pulse(node: Element = el) {
    const n = node as HTMLElement;
    if (!opts.pulse || !n.animate) return;
    if (reduced) {
      n.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }], {
        duration: 260,
        easing: 'ease-out',
      });
      return;
    }
    const { frames, duration } = springFrames(0.82, { stiffness: 520, damping: 16 });
    n.animate(frames, { duration, easing: 'linear' });
  }

  function burst(x?: number, y?: number, overrides: Partial<BurstOptions> = {}) {
    const o = { ...opts, ...overrides };
    if (x == null || y == null) {
      const r = el.getBoundingClientRect();
      x = r.left + r.width / 2;
      y = r.top + r.height / 2;
    }
    playSound(sound, o.sound, Math.min(1.5, o.count / 28));
    if (reduced) {
      // A pulse only, no particles. A panel with no pulse gets a soft glow that fades, without moving.
      if (o.clip && !o.pulse) glowSpot(x, y, o.colors[Math.floor(Math.random() * o.colors.length)]);
      return;
    }
    const l = getLayer();
    l.start();
    // Into the layer's own coordinates.
    let px = x;
    let py = y;
    if (l.page) {
      px += window.scrollX;
      py += window.scrollY;
    } else {
      const r = el.getBoundingClientRect();
      px -= r.left;
      py -= r.top;
    }
    let colors = o.colors;
    if (o.mix > 0 && o.mix < colors.length) {
      const pool = [...colors];
      colors = Array.from({ length: o.mix }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    }
    const base = (o.angle * Math.PI) / 180;
    const spread = (o.spread * Math.PI) / 180;
    for (let i = 0; i < o.count; i++) {
      const shape = o.shapes[Math.floor(Math.random() * o.shapes.length)];
      // Evenly round the cone with a little jitter, so a burst never clumps on one side.
      const a = base + (o.spread >= 360 ? (i / o.count) * spread : (i / Math.max(1, o.count - 1) - 0.5) * spread);
      const angle = a + (Math.random() - 0.5) * (spread / o.count) * 1.6;
      const v = o.speed * (0.45 + Math.random() * 0.55);
      const light = shape === 'paper' || shape === 'confetti';
      l.particles.push({
        x: px,
        y: py,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v,
        age: 0,
        life: o.life * (0.65 + Math.random() * 0.5) * (light ? 1.35 : 1),
        size: o.size * (0.7 + Math.random() * 0.6) * (shape === 'spark' ? 1.4 : 1),
        color: colors[Math.floor(Math.random() * colors.length)],
        shape,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 14,
        phase: Math.random() * Math.PI * 2,
        flutter: light ? 6 + Math.random() * 8 : 0,
        drag: o.drag * (light ? 1.6 : 1),
        gravity: o.gravity * (light ? 0.45 : 1),
        glow: o.glow,
      });
    }
    if (o.ring) {
      const color = colors[0];
      l.rings.push({ x: px, y: py, age: 0, life: 0.5, r: o.ringSize, color, glow: o.glow });
      if (o.glow)
        l.rings.push({
          x: px,
          y: py,
          age: -0.08,
          life: 0.6,
          r: o.ringSize * 1.5,
          color: colors[1] ?? color,
          glow: true,
        });
    }
  }

  const spots = new Set<HTMLElement>();
  function glowSpot(x: number, y: number, color: string) {
    const r = el.getBoundingClientRect();
    const spot = document.createElement('span');
    spot.className = 'bu-spot';
    spot.setAttribute('aria-hidden', 'true');
    spot.style.left = `${x - r.left}px`;
    spot.style.top = `${y - r.top}px`;
    spot.style.setProperty('--bu-spot', color);
    el.appendChild(spot);
    spots.add(spot);
    const fade = spot.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }], {
      duration: 1100,
      easing: 'ease-out',
    });
    fade.onfinish = () => {
      spot.remove();
      spots.delete(spot);
    };
  }

  function burstFrom(node: Element, overrides?: Partial<BurstOptions>) {
    const r = node.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2, overrides);
  }

  function onClick(e: MouseEvent) {
    const r = el.getBoundingClientRect();
    const random = (e.target as Element).closest('[data-burst-random]');
    let x = r.left + r.width / 2;
    let y = r.top + r.height / 2;
    if (random) {
      x = r.left + r.width * (0.15 + Math.random() * 0.7);
      y = r.top + r.height * (0.15 + Math.random() * 0.4);
    } else if (e.detail > 0 && opts.origin === 'pointer') {
      // A real click or tap; keyboard "clicks" have detail 0 and burst from the centre.
      x = e.clientX;
      y = e.clientY;
    } else if ((e.target as Element).closest('button') && el.contains((e.target as Element).closest('button'))) {
      const b = (e.target as Element).closest('button')!.getBoundingClientRect();
      x = b.left + b.width / 2;
      y = b.top + b.height / 2;
    }
    burst(x, y);
    pulse(random ? (e.target as Element).closest('[data-burst-random]')! : el);
  }

  if (opts.trigger === 'click') el.addEventListener('click', onClick);
  el.dataset.mounted = '';
  if (reduced) el.dataset.reduced = '';

  return {
    burst,
    burstFrom,
    pulse,
    destroy() {
      el.removeEventListener('click', onClick);
      sound.dispose();
      spots.forEach((spot) => spot.remove());
      spots.clear();
      if (layer) layer.clear();
      if (positioned) el.style.removeProperty('position');
      else if (--overlayUsers === 0 && overlay) {
        overlay.clear();
        overlay = null;
      }
      delete el.dataset.reduced;
      delete el.dataset.mounted;
    },
  };
}
