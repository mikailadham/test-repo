import { gsap } from 'gsap';
import { onFrame } from '../../lib/loop';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import './genie-scroll.css';

export interface GenieOptions {
  /** How far cards bend at full speed (0–1). */
  strength: number;
  /** Where the sides pinch toward. */
  pinch: 'center' | 'left' | 'right';
  /** Scroll speed (px per second) that gives the full bend. */
  maxSpeed: number;
  /** How quickly cards flatten again, in seconds (about). */
  recover: number;
}

export const defaults: GenieOptions = {
  strength: 0.7,
  pinch: 'center',
  maxSpeed: 2600,
  recover: 0.35,
};

export interface GenieInstance {
  readonly tier: 'canvas' | 'static';
  destroy(): void;
}

/** Room round each card for the bend to stretch into, as a share of its height. */
const MARGIN = 0.14;

interface Card {
  media: HTMLElement;
  img: HTMLImageElement;
  canvas: HTMLCanvasElement | null;
  ctx: CanvasRenderingContext2D | null;
  width: number;
  height: number;
  radius: number;
  visible: boolean;
  /** The speed it was last drawn at. */
  drawn: number;
}

/**
 * Expects:
 *   <ul class="gs">                                    ← el
 *     <li><a class="gs-card"><div class="gs-media"><img></div><div class="gs-caption">…</div></a></li>
 *
 * Each card's picture is redrawn into a 2D canvas inside the card, a strip at a time, each
 * strip narrowed and shifted by the scroll speed. Being inside the card, the canvas moves
 * with the page itself, so the bend can never trail behind a touch scroll.
 */
export function mount(el: HTMLElement, options: Partial<GenieOptions> = {}): GenieInstance {
  const opts = { ...defaults, ...options };
  el.dataset.mounted = '';
  if (prefersReducedMotion()) {
    el.dataset.tier = 'static';
    return {
      tier: 'static',
      destroy() {
        delete el.dataset.tier;
        delete el.dataset.mounted;
      },
    };
  }
  el.dataset.tier = 'canvas';
  el.dataset.pinch = opts.pinch;

  const cards: Card[] = [...el.querySelectorAll<HTMLElement>('.gs-media')].flatMap((media) => {
    const img = media.querySelector('img');
    return img
      ? [{ media, img, canvas: null, ctx: null, width: 0, height: 0, radius: 0, visible: false, drawn: NaN }]
      : [];
  });

  let speed = 0; // smoothed, signed, -1 to 1 (positive: scrolling down the page)
  let lastY = window.scrollY;
  let destroyed = false;

  // Sound: a wobbly swoosh while the cards bend, louder and brighter the faster you scroll.
  // Only while some of the cards are on screen.
  const sound = soundScope();
  const swoosh = sound.loop('components/air-loop', { gain: 0, filter: { type: 'lowpass', freq: 400, q: 1.5 } });
  let wobble = 0;

  function measure(card: Card) {
    const rect = card.media.getBoundingClientRect();
    card.width = rect.width;
    card.height = rect.height;
    card.radius = parseFloat(getComputedStyle(card.media).borderTopLeftRadius) || 0;
    if (!card.canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    card.canvas.width = Math.round(card.width * dpr);
    card.canvas.height = Math.round(card.height * (1 + MARGIN * 2) * dpr);
    card.ctx?.setTransform(dpr, 0, 0, dpr, 0, card.height * MARGIN * dpr);
    card.drawn = NaN;
  }

  /** Make the card's canvas once its picture has loaded (until then the plain <img> shows). */
  async function prepare(card: Card) {
    try {
      await card.img.decode();
    } catch {
      return; // a broken image: leave the <img> as it is
    }
    if (destroyed || card.canvas) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'gs-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    card.canvas = canvas;
    card.ctx = canvas.getContext('2d');
    card.media.append(canvas);
    measure(card);
    draw(card, speed);
    card.media.dataset.gsReady = '';
  }

  /** Where row `b` (0 top … 1 bottom) goes, and how wide it is, at speed `v`. */
  function bend(b: number, v: number, w: number, h: number) {
    const s = Math.abs(v) * opts.strength;
    const lead = v > 0 ? 1 - b : b; // the edge moving ahead: the top when the page moves up
    const e = lead * lead * (3 - 2 * lead); // an S-curve, so the sides bow
    const width = w * (1 - 0.55 * s * e);
    const x = opts.pinch === 'left' ? 0 : opts.pinch === 'right' ? w - width : (w - width) / 2;
    const y = b * h - Math.sign(v) * s * 0.09 * h * e; // the leading edge stretches ahead
    return { x, y, width };
  }

  function draw(card: Card, v: number) {
    const { ctx, img, width: w, height: h } = card;
    if (!ctx || !w || !h) return;
    card.drawn = v;
    ctx.save();
    ctx.clearRect(0, -h * MARGIN, w, h * (1 + MARGIN * 2));

    // Crop like object-fit: cover.
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const scale = Math.max(w / iw, h / ih);
    const sw = w / scale;
    const sh = h / scale;
    const sx = (iw - sw) / 2;
    const sy = (ih - sh) / 2;

    const rows = Math.max(1, Math.min(140, Math.round(h / 4)));
    if (Math.abs(v) < 1e-3) {
      // Flat: one draw, with the same rounded corners as the card.
      ctx.beginPath();
      ctx.roundRect(0, 0, w, h, card.radius);
      ctx.clip();
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
      ctx.restore();
      return;
    }

    // The outline, with rounded corners, to clip the strips to.
    const left: { x: number; y: number }[] = [];
    const right: { x: number; y: number }[] = [];
    const steps = 24;
    for (let k = 0; k <= steps; k++) {
      const p = bend(k / steps, v, w, h);
      left.push({ x: p.x, y: p.y });
      right.push({ x: p.x + p.width, y: p.y });
    }
    const r = card.radius;
    ctx.beginPath();
    ctx.moveTo((left[0].x + right[0].x) / 2, left[0].y);
    ctx.arcTo(right[0].x, right[0].y, right[2].x, right[2].y, r);
    for (let k = 2; k < steps - 1; k++) ctx.lineTo(right[k].x, right[k].y);
    ctx.arcTo(right[steps].x, right[steps].y, left[steps].x, left[steps].y, r);
    ctx.arcTo(left[steps].x, left[steps].y, left[steps - 2].x, left[steps - 2].y, r);
    for (let k = steps - 2; k > 1; k--) ctx.lineTo(left[k].x, left[k].y);
    ctx.arcTo(left[0].x, left[0].y, right[0].x, right[0].y, r);
    ctx.closePath();
    ctx.clip();

    // The picture, a strip at a time.
    let top = bend(0, v, w, h);
    for (let i = 0; i < rows; i++) {
      const bottom = bend((i + 1) / rows, v, w, h);
      const mid = bend((i + 0.5) / rows, v, w, h);
      // Each strip overlaps the next by half a pixel, so no hairline gaps show.
      ctx.drawImage(img, sx, sy + (i / rows) * sh, sw, sh / rows, mid.x, top.y, mid.width, bottom.y - top.y + 0.5);
      top = bottom;
    }
    ctx.restore();
  }

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const card = cards.find((c) => c.media === entry.target);
        if (!card) continue;
        card.visible = entry.isIntersecting;
        if (card.visible && !card.canvas) prepare(card);
      }
    },
    { rootMargin: '50% 0px' },
  );
  cards.forEach((card) => io.observe(card.media));

  const ro = new ResizeObserver(() => {
    cards.forEach((card) => {
      measure(card);
      if (card.visible) draw(card, speed);
    });
  });
  ro.observe(el);

  const stop = onFrame((_t, deltaMs) => {
    const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
    const y = window.scrollY;
    const raw = gsap.utils.clamp(-1, 1, (y - lastY) / dt / opts.maxSpeed);
    lastY = y;
    // Bend in quickly, flatten out at the `recover` pace.
    const rate = Math.abs(raw) > Math.abs(speed) ? 14 : 3 / Math.max(0.05, opts.recover);
    speed += (raw - speed) * (1 - Math.exp(-dt * rate));
    if (Math.abs(speed) < 2e-3) speed = 0;
    el.style.setProperty('--gs-bend', (Math.abs(speed) * opts.strength).toFixed(3));
    el.dataset.bending = speed === 0 ? 'false' : 'true';
    const bend = cards.some((c) => c.visible && c.canvas) ? Math.abs(speed) : 0;
    wobble += dt * (5 + bend * 7);
    const w = 1 + 0.18 * Math.sin(wobble * Math.PI * 2) * bend;
    swoosh.set({
      gain: bend < 0.03 ? 0 : bend * 0.45 * w,
      rate: 0.8 + bend * 0.45,
      filter: { freq: (380 + bend * 2200) * w },
    });
    for (const card of cards) {
      if (card.visible && card.ctx && !(Math.abs(card.drawn - speed) <= 1e-3)) draw(card, speed); // NaN: never drawn
    }
  });

  return {
    tier: 'canvas',
    destroy() {
      destroyed = true;
      stop();
      sound.dispose();
      io.disconnect();
      ro.disconnect();
      for (const card of cards) {
        card.canvas?.remove();
        delete card.media.dataset.gsReady;
      }
      el.style.removeProperty('--gs-bend');
      delete el.dataset.bending;
      delete el.dataset.pinch;
      delete el.dataset.tier;
      delete el.dataset.mounted;
    },
  };
}
