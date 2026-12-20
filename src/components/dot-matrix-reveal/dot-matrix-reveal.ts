import { gsap } from 'gsap';
import { onceInView } from '../../lib/in-view';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import './dot-matrix-reveal.css';

export interface DotMatrixRevealOptions {
  /** Size of one grid cell in CSS pixels. Smaller = more dots. */
  cell: number;
  shape: 'circle' | 'square';
  /** `image` takes each dot's colour from the picture; any CSS colour gives one-colour dots. */
  color: 'image' | string;
  /** Where the wave starts, from [0, 0] (top left) to [1, 1] (bottom right). */
  origin: [number, number];
  /** Share of the animation the wave takes to cross (0–0.8). */
  spread: number;
  /** Random variation in when each dot starts (0–0.2). */
  jitter: number;
  /** Seconds for the dots to grow in. */
  duration: number;
  /** Stay as dots instead of resolving into the image or text. */
  keepDots: boolean;
  /** Smallest dot, as a share of a full dot, so dark areas still show a faint grid (0–1). */
  minDot: number;
  /** Bigger dots for darker areas. Use on light backgrounds. */
  invert: boolean;
  trigger: 'view' | 'load' | 'manual';
}

export const defaults: DotMatrixRevealOptions = {
  cell: 10,
  shape: 'circle',
  color: 'image',
  origin: [0.5, 0.5],
  spread: 0.55,
  jitter: 0.1,
  duration: 1.8,
  keepDots: false,
  minDot: 0.12,
  invert: false,
  trigger: 'view',
};

export interface DotMatrixRevealInstance {
  play(): void;
  destroy(): void;
}

interface Grid {
  cols: number;
  rows: number;
  size: Float32Array; // 0–1 per cell
  delay: Float32Array;
  buckets: Map<string, number[]>; // fill colour → cell indices
  /** Start times of the dots that show, sorted, for the sound. */
  starts: Float32Array;
}

/** How many of the sorted values are <= x. */
function countUpTo(sorted: Float32Array, x: number) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function easeOutBack(t: number) {
  const c1 = 1.4;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

/**
 * Expects one of:
 *   <div><img></div>                     image source
 *   <div><span class="dm-text">…</span></div>   text source
 */
export function mount(el: HTMLElement, options: Partial<DotMatrixRevealOptions> = {}): DotMatrixRevealInstance {
  const opts = { ...defaults, ...options };
  opts.spread = gsap.utils.clamp(0, 0.8, opts.spread);
  opts.jitter = gsap.utils.clamp(0, 0.2, opts.jitter);
  const reduced = prefersReducedMotion();
  const img = el.querySelector('img');
  const text = el.querySelector<HTMLElement>('.dm-text');
  const source = (img ?? text)!;

  const canvas = document.createElement('canvas');
  canvas.className = 'dm-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  el.append(canvas);
  const ctx = canvas.getContext('2d')!;

  let grid: Grid | null = null;
  let progress = 0;
  let tween: gsap.core.Tween | null = null;
  let destroyed = false;
  let width = 0;
  let height = 0;

  // Sound: a soft ticking that sweeps with the wave, denser where more dots pop up at once.
  const sound = soundScope();
  const TICKS = ['components/tick-1', 'components/tick-2'];
  let lastTick = 0;
  let heard = 0; // progress the ticks have covered
  function ticks(p: number) {
    if (!grid || !grid.starts.length) return;
    const now = performance.now();
    if (now - lastTick < 34) return;
    const born = countUpTo(grid.starts, p) - countUpTo(grid.starts, heard);
    heard = p;
    if (born <= 0) return;
    lastTick = now;
    const share = Math.min(1, born / (grid.starts.length * 0.035));
    sound.play(TICKS, { gain: 0.05 + 0.2 * share, rate: 1.1 + share * 0.5, vary: 0.2, varyGain: 0.3 });
  }

  /** Draw the source at grid resolution and read one brightness + colour per cell. */
  function sample(): Grid {
    const rect = el.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    const cols = Math.max(1, Math.ceil(width / opts.cell));
    const rows = Math.max(1, Math.ceil(height / opts.cell));

    // Draw at full CSS size first, then shrink: the browser averages each cell for us.
    const full = document.createElement('canvas');
    full.width = Math.max(1, Math.round(width));
    full.height = Math.max(1, Math.round(height));
    const fctx = full.getContext('2d')!;

    if (img) {
      // Match object-fit: cover.
      const ir = img.naturalWidth / img.naturalHeight;
      const br = width / height;
      let sw = img.naturalWidth;
      let sh = img.naturalHeight;
      if (ir > br) sw = sh * br;
      else sh = sw / br;
      fctx.drawImage(
        img,
        (img.naturalWidth - sw) / 2,
        (img.naturalHeight - sh) / 2,
        sw,
        sh,
        0,
        0,
        full.width,
        full.height,
      );
    } else if (text) {
      const cs = getComputedStyle(text);
      fctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      fctx.fillStyle = '#fff';
      fctx.textBaseline = 'middle';
      // Draw each word where the browser laid it out, so wrapping matches exactly.
      const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const value = node.textContent ?? '';
        const re = /\S+/g;
        for (let m = re.exec(value); m; m = re.exec(value)) {
          range.setStart(node, m.index);
          range.setEnd(node, m.index + m[0].length);
          const r = range.getBoundingClientRect();
          fctx.fillText(m[0], r.left - rect.left, r.top - rect.top + r.height / 2);
        }
      }
    }

    const small = document.createElement('canvas');
    small.width = cols;
    small.height = rows;
    const sctx = small.getContext('2d', { willReadFrequently: true })!;
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(full, 0, 0, cols, rows);
    const data = sctx.getImageData(0, 0, cols, rows).data;

    const n = cols * rows;
    const size = new Float32Array(n);
    const delay = new Float32Array(n);
    const buckets = new Map<string, number[]>();
    const fixed = opts.color === 'image' ? null : opts.color;
    const textColor = text ? getComputedStyle(text).color : '#fff';
    const [ox, oy] = opts.origin;
    const maxDist = Math.max(
      Math.hypot(ox, oy),
      Math.hypot(1 - ox, oy),
      Math.hypot(ox, 1 - oy),
      Math.hypot(1 - ox, 1 - oy),
    );

    for (let i = 0; i < n; i++) {
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      const a = data[i * 4 + 3] / 255;
      let value = text ? a : (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      if (opts.invert) value = 1 - value;
      if (text && value < 0.04) {
        size[i] = 0; // no dots where there is no text
      } else {
        size[i] = opts.minDot + (1 - opts.minDot) * value;
      }

      const x = (i % cols) / cols;
      const y = Math.floor(i / cols) / rows;
      delay[i] = (Math.hypot(x - ox, y - oy) / maxDist) * opts.spread + Math.random() * opts.jitter;

      // Group by colour (rounded to 16 levels a channel) so we fill once per colour, not once per dot.
      let fill: string;
      if (fixed) fill = fixed;
      else if (text) fill = textColor;
      else fill = `rgb(${r & 0xf0},${g & 0xf0},${b & 0xf0})`;
      let list = buckets.get(fill);
      if (!list) buckets.set(fill, (list = []));
      list.push(i);
    }
    const starts = Float32Array.from(delay.filter((_, i) => size[i] > 0)).sort();
    return { cols, rows, size, delay, buckets, starts };
  }

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function draw() {
    if (!grid) return;
    const { cols, size, delay, buckets } = grid;
    const window_ = 1 - opts.spread - opts.jitter; // how long one dot takes to grow
    const half = opts.cell / 2;
    ctx.clearRect(0, 0, width, height);
    for (const [fill, cells] of buckets) {
      ctx.beginPath();
      for (const i of cells) {
        const s = size[i];
        if (s <= 0) continue;
        const local = Math.min(1, Math.max(0, (progress - delay[i]) / window_));
        if (local <= 0) continue;
        const r = half * s * easeOutBack(local) * 0.92;
        if (r <= 0.15) continue;
        const cx = (i % cols) * opts.cell + half;
        const cy = Math.floor(i / cols) * opts.cell + half;
        if (opts.shape === 'square') {
          ctx.rect(cx - r, cy - r, r * 2, r * 2);
        } else {
          ctx.moveTo(cx + r, cy);
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
        }
      }
      ctx.fillStyle = fill;
      ctx.fill();
    }
  }

  function showSource(visible: boolean, animate: boolean) {
    const d = animate ? 0.8 : 0;
    gsap.to(source, { opacity: visible ? 1 : 0, duration: d, ease: 'power2.out', overwrite: true });
    gsap.to(canvas, { opacity: visible ? 0 : 1, duration: d, ease: 'power2.out', overwrite: true });
  }

  function play() {
    if (!grid || destroyed) return;
    tween?.kill();
    progress = 0;
    heard = 0;
    showSource(false, false);
    draw();
    const state = { p: 0 };
    tween = gsap.to(state, {
      p: 1,
      duration: opts.duration,
      ease: 'none',
      onUpdate: () => {
        progress = state.p;
        draw();
        ticks(progress);
      },
      onComplete: () => {
        tween = null;
        if (!opts.keepDots) showSource(true, true);
      },
    });
  }

  let stopView = () => {};
  let resizeTimer = 0;
  const ro = new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (!grid || destroyed) return;
      grid = sample();
      resizeCanvas();
      draw();
    }, 150);
  });

  async function start() {
    if (img && !img.complete) await img.decode().catch(() => {});
    if (text) await document.fonts.ready;
    if (destroyed) return;
    grid = sample();
    resizeCanvas();
    ro.observe(el);

    if (reduced) {
      progress = 1;
      draw();
      showSource(!opts.keepDots, false);
    } else if (opts.trigger === 'load') {
      play();
    } else {
      // Wait hidden until triggered.
      showSource(false, false);
      if (opts.trigger === 'view') stopView = onceInView(el, play, { threshold: 0.25 });
    }
    source.removeAttribute('data-motion-pending');
    el.dataset.mounted = '';
  }
  start().catch((err) => {
    // Never leave the image or text hidden because the effect failed.
    console.error(err);
    source.removeAttribute('data-motion-pending');
    gsap.set(source, { opacity: 1 });
    canvas.remove();
  });

  return {
    play,
    destroy() {
      destroyed = true;
      stopView();
      ro.disconnect();
      clearTimeout(resizeTimer);
      tween?.kill();
      gsap.killTweensOf([source, canvas]);
      gsap.set(source, { clearProps: 'opacity' });
      canvas.remove();
      sound.dispose();
      delete el.dataset.mounted;
    },
  };
}
