import { onFrame } from '../../lib/loop';
import type { SoundScope } from '../../lib/sound';

export type TrailMode = 'comet' | 'onion' | 'echo' | 'paint';
export type TrailBlend = 'normal' | 'add' | 'screen' | 'multiply' | 'difference';

export interface MotionTrailOptions {
  /** What moves and how its copies are drawn. */
  mode: TrailMode;
  /** How many copies the trail holds. With `spacing`, this sets how long the trail is. */
  copies: number;
  /** Milliseconds between two copies. Copies are spaced in time, so faster movement spreads them further apart. */
  spacing: number;
  /** How much the copies fade along the trail: 0 keeps them all as strong as the first, 1 fades the last to nothing. */
  fade: number;
  /** How copies mix with what's under them. `add` makes overlaps brighter, like light. */
  blend: TrailBlend;
  /** The trail's colour: any CSS colour, or `rainbow` to move through the hues along the trail. */
  color: string;
}

export interface ModeContext {
  el: HTMLElement;
  stage: HTMLElement;
  opts: MotionTrailOptions;
  reduced: boolean;
  sound: SoundScope;
}

export interface ModeInstance {
  destroy(): void;
}

export const CANVAS_BLEND: Record<TrailBlend, GlobalCompositeOperation> = {
  normal: 'source-over',
  add: 'lighter',
  screen: 'screen',
  multiply: 'multiply',
  difference: 'difference',
};

export const CSS_BLEND: Record<TrailBlend, string> = {
  normal: 'normal',
  add: 'plus-lighter',
  screen: 'screen',
  multiply: 'multiply',
  difference: 'difference',
};

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A CSS colour as [r, g, b] (0–255), read back through a canvas so any CSS syntax works. */
export function parseColor(
  css: string,
  fallback: [number, number, number] = [255, 209, 102],
): [number, number, number] {
  const c = document.createElement('canvas').getContext('2d');
  if (!c) return fallback;
  c.fillStyle = '#000';
  c.fillStyle = css;
  const s = String(c.fillStyle);
  const hex = /^#([0-9a-f]{6})$/i.exec(s);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgb = /rgba?\(([^)]+)\)/.exec(s);
  if (rgb) {
    const [r, g, b] = rgb[1].split(',').map((p) => parseFloat(p));
    return [r, g, b];
  }
  return fallback;
}

export function hsl(h: number, s = 90, l = 62): string {
  return `hsl(${((h % 360) + 360) % 360} ${s}% ${l}%)`;
}

/** The trail colour at a point along it (0 new … 1 old), for `rainbow` or a fixed colour. */
export function colorAt(opts: MotionTrailOptions, along: number, time: number): string {
  if (opts.color === 'rainbow') return hsl(time * 40 + along * 220);
  return opts.color;
}

/**
 * A 2D canvas filling `stage`, sized to it with the pixel density capped at 2.
 * Draw in CSS pixels: the transform is set for you.
 */
export function stageCanvas(stage: HTMLElement, onResize: () => void) {
  const canvas = document.createElement('canvas');
  canvas.className = 'mt-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  stage.prepend(canvas);
  const ctx = canvas.getContext('2d')!;
  const size = { w: 0, h: 0, dpr: 1 };
  function measure() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w === size.w && h === size.h && dpr === size.dpr) return false;
    size.w = w;
    size.h = h;
    size.dpr = dpr;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  }
  measure();
  const ro = new ResizeObserver(() => {
    if (measure()) onResize();
  });
  ro.observe(stage);
  return {
    canvas,
    ctx,
    size,
    clear() {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    },
    destroy() {
      ro.disconnect();
      canvas.remove();
    },
  };
}

/** A round soft glow on its own canvas, to stamp along a trail: white core, coloured halo. */
export function glowSprite(color: string, core = 0.18): HTMLCanvasElement {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const [r, gr, b] = parseColor(color);
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(core, `rgba(${r},${gr},${b},0.95)`);
  grad.addColorStop(0.45, `rgba(${r},${gr},${b},0.35)`);
  grad.addColorStop(1, `rgba(${r},${gr},${b},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  return c;
}

/** A soft round dab of colour with no hard core, for stamping a smooth trail. */
export function softSprite(color: string): HTMLCanvasElement {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const [r, gr, b] = parseColor(color);
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, `rgba(${Math.min(255, r + 70)},${Math.min(255, gr + 70)},${Math.min(255, b + 70)},0.9)`);
  grad.addColorStop(0.3, `rgba(${r},${gr},${b},0.55)`);
  grad.addColorStop(0.65, `rgba(${r},${gr},${b},0.16)`);
  grad.addColorStop(1, `rgba(${r},${gr},${b},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  return c;
}

/**
 * Runs `step` on the shared frame loop only while it has work: `step` returns false once
 * everything has settled, which stops the loop until `wake()` is called again. Off-screen
 * (`setVisible(false)`) it doesn't run at all.
 */
export function frameRunner(el: HTMLElement, step: (dt: number, now: number) => boolean) {
  let stop: (() => void) | null = null;
  let visible = false;
  let wanted = false;
  const sleep = () => {
    stop?.();
    stop = null;
    el.dataset.running = 'false';
  };
  const start = () => {
    if (stop || !visible) return;
    el.dataset.running = 'true';
    stop = onFrame((_t, deltaMs) => {
      const dt = clamp(deltaMs, 1, 50) / 1000;
      if (!step(dt, performance.now())) {
        wanted = false;
        sleep();
      }
    });
  };
  el.dataset.running = 'false';
  return {
    wake() {
      wanted = true;
      start();
    },
    setVisible(v: boolean) {
      visible = v;
      if (v && wanted) start();
      else if (!v) sleep();
    },
    get visible() {
      return visible;
    },
    get running() {
      return !!stop;
    },
    destroy() {
      sleep();
      delete el.dataset.running;
    },
  };
}

/** The pointer's position inside `stage`, in CSS pixels. */
export function local(stage: HTMLElement, e: { clientX: number; clientY: number }) {
  const r = stage.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}
