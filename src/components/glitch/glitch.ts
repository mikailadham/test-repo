import { onFrame } from '../../lib/loop';
import { onInView } from '../../lib/in-view';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import { createShaderView, webgl2Supported, type ShaderView } from '../../lib/gl/shader';
import { coverUv } from '../../lib/gl/utils';
import './glitch.css';

/**
 * - `text`: a headline. The element itself holds the text.
 * - `button`: a button or link whose label (`.gl-text`) glitches, and its box with it.
 * - `picture`: an `<img>` drawn through a WebGL shader (or a 2D canvas without WebGL).
 * - `panel`: a "signal lost" screen with live static behind it; its heading (`.gl-text`) glitches.
 */
export type GlitchKind = 'text' | 'button' | 'picture' | 'panel';

export interface GlitchOptions {
  kind: GlitchKind;
  /** How hard it breaks (0–1): how far slices shift, how wide the colours split, how long a burst lasts. */
  intensity: number;
  /** Glitch when pointed at, focused by keyboard or tapped (and every second or so while the pointer stays). */
  hover: boolean;
  /** Seconds between glitches on their own (0: never). Each wait varies by ±40%. */
  interval: number;
  /** Glitch with the scroll speed: the faster the page scrolls, the harder it breaks. */
  scroll: boolean;
  /** Scroll speed, in pixels per second, that gives the full glitch. */
  maxSpeed: number;
  /** Swap a few characters for wrong ones during a burst (text). */
  scramble: boolean;
  /** `picture`: use WebGL. If false, or without WebGL, a 2D canvas draws it instead. */
  webgl: boolean;
}

export const defaults: GlitchOptions = {
  kind: 'text',
  intensity: 0.6,
  hover: true,
  interval: 0,
  scroll: false,
  maxSpeed: 4000,
  scramble: true,
  webgl: true,
};

export type GlitchTier = 'css' | 'webgl' | 'canvas' | 'still';

export interface GlitchInstance {
  readonly tier: GlitchTier;
  /** Glitch once now (still subject to the three-a-second limit). */
  glitch(): boolean;
  destroy(): void;
}

// ---- Photosensitivity -------------------------------------------------------------------------
//
// A burst breaks the picture once, decays and snaps back: one flash. Bursts last at most 0.3 s and the
// whole page never starts more than three in any second (WCAG 2.3.1), however many glitches it has.
// Nothing brightens: slices move the same pixels, scanlines only darken, and it all stays in its box.

const MAX_BURST_MS = 300;
const MAX_PER_SECOND = 3;
const recent: number[] = [];

function allowFlash(now: number) {
  while (recent.length && now - recent[0] >= 1000) recent.shift();
  if (recent.length >= MAX_PER_SECOND) return false;
  recent.push(now);
  return true;
}

/** Small seeded random numbers, so one burst's slices stay put while it decays. */
function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GLYPHS = '#%&*+/<>=?@[]{}|\\^~01ΞЖ§¤';

/** What draws a glitch: the text layers, the shader, the canvas. */
interface Renderer {
  /** A new broken state, from a seed. */
  begin(seed: number): void;
  /** How broken, 0–1. 0 means exactly the original. */
  update(amount: number, time: number): void;
  end(): void;
  destroy(): void;
}

// ---- Text: layered copies in slices -------------------------------------------------------------

const SLICES = 7;

function parseColor(value: string): [number, number, number] {
  const m = value.match(/[\d.]+/g);
  return m && m.length >= 3 ? [Number(m[0]), Number(m[1]), Number(m[2])] : [255, 255, 255];
}

/**
 * Copies of the text, one per slice and colour channel, stacked over the real text (which goes
 * transparent during a burst). Light text is split into pure red, green and blue copies blended with
 * `screen`, dark text into cyan, magenta and yellow blended with `multiply`: either way, lined up they
 * add back to exactly the original colour, and pulled apart they fringe like a broken signal.
 */
function textRenderer(target: HTMLElement, opts: GlitchOptions): Renderer {
  const text = target.textContent ?? '';
  const [r, g, b] = parseColor(getComputedStyle(target).color);
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b > 110;
  const channels = light
    ? [`rgb(${r},0,0)`, `rgb(0,${g},0)`, `rgb(0,0,${b})`]
    : [`rgb(${r},255,255)`, `rgb(255,${g},255)`, `rgb(255,255,${b})`];

  const layers = document.createElement('span');
  layers.className = 'gl-layers';
  layers.setAttribute('aria-hidden', 'true');
  layers.dataset.blend = light ? 'screen' : 'multiply';
  const slices = Array.from({ length: SLICES }, () => {
    const el = document.createElement('span');
    el.className = 'gl-slice';
    const chans = channels.map((color) => {
      const ch = document.createElement('span');
      ch.className = 'gl-ch';
      ch.style.color = color;
      ch.textContent = text;
      el.append(ch);
      return ch;
    });
    layers.append(el);
    return { el, chans, dx: 0 };
  });
  const scan = document.createElement('span');
  scan.className = 'gl-scan';
  layers.append(scan);
  target.append(layers);

  let split = 0; // px, the colour offset at full amount
  let fontSize = 16;

  return {
    begin(seed) {
      const rand = rng(seed);
      fontSize = parseFloat(getComputedStyle(target).fontSize) || 16;
      const k = opts.intensity;
      // Cut the height into slices of random thickness.
      const cuts = Array.from({ length: SLICES - 1 }, () => rand() * 100).sort((a, b) => a - b);
      const edges = [0, ...cuts, 100];
      split = (0.02 + 0.05 * k) * fontSize;
      slices.forEach((s, i) => {
        const top = edges[i];
        const bottom = 100 - edges[i + 1];
        s.el.style.clipPath = `inset(${top.toFixed(1)}% -40% ${bottom.toFixed(1)}% -40%)`;
        // About half the slices jump, the rest barely move.
        const jump = rand() < 0.5 ? 1 : 0.12;
        s.dx = (rand() * 2 - 1) * jump * (0.06 + 0.3 * k) * fontSize;
        s.chans.forEach((ch) => (ch.textContent = text));
      });
      if (opts.scramble && text.trim()) {
        // A few wrong characters, the same in each channel of one or two slices.
        const count = 1 + Math.round(rand() * (1 + 2 * k));
        const picks = [Math.floor(rand() * SLICES), Math.floor(rand() * SLICES)];
        for (const p of picks.slice(0, rand() < 0.5 ? 1 : 2)) {
          const chars = [...text];
          for (let n = 0; n < count; n++) {
            const at = Math.floor(rand() * chars.length);
            if (chars[at].trim()) chars[at] = GLYPHS[Math.floor(rand() * GLYPHS.length)];
          }
          const wrong = chars.join('');
          slices[p].chans.forEach((ch) => (ch.textContent = wrong));
        }
      }
      target.dataset.glitching = '';
    },
    update(amount) {
      slices.forEach((s) => {
        s.el.style.transform = `translate3d(${(s.dx * amount).toFixed(2)}px,0,0)`;
        const c = split * Math.max(amount, 0.35);
        s.chans[0].style.transform = `translate3d(${c.toFixed(2)}px,0,0)`;
        s.chans[2].style.transform = `translate3d(${(-c).toFixed(2)}px,${(c * 0.25).toFixed(2)}px,0)`;
      });
      scan.style.opacity = (0.35 + 0.65 * amount).toFixed(2);
    },
    end() {
      delete target.dataset.glitching;
      slices.forEach((s) => {
        s.el.style.transform = '';
        s.chans.forEach((ch) => {
          ch.style.transform = '';
          ch.textContent = text;
        });
      });
    },
    destroy() {
      delete target.dataset.glitching;
      layers.remove();
    },
  };
}

// ---- Picture: a shader -------------------------------------------------------------------------

const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform vec4 uCover;
uniform vec2 uResolution;
uniform float uDpr;
uniform float uAmount;
uniform float uSeed;
uniform float uTime;
in vec2 vUv;
out vec4 outColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec3 sampleImage(vec2 uv, float split) {
  vec2 base = uv * uCover.xy + uCover.zw;
  vec2 dx = vec2(split * uCover.x, 0.0);
  float r = texture(uImage, base + dx).r;
  float g = texture(uImage, base).g;
  float b = texture(uImage, base - dx + vec2(0.0, split * 0.3 * uCover.y)).b;
  return vec3(r, g, b);
}

void main() {
  vec2 uv = vUv;
  float a = uAmount;
  if (a <= 0.0) {
    outColor = vec4(texture(uImage, uv * uCover.xy + uCover.zw).rgb, 1.0);
    return;
  }
  // Two sizes of horizontal slices; a share of them jumps sideways.
  float bands = mix(7.0, 22.0, hash(vec2(uSeed, 1.7)));
  float row = floor((1.0 - uv.y) * bands);
  float r = hash(vec2(row, uSeed));
  float moving = step(1.0 - (0.25 + 0.35 * a), r);
  float shift = (hash(vec2(row + 3.1, uSeed)) - 0.5) * 2.0 * 0.11 * a * moving;
  float fineRow = floor((1.0 - uv.y) * bands * 5.0);
  float f = hash(vec2(fineRow, uSeed + 9.0));
  shift += (f - 0.5) * 0.02 * a * step(0.75, f);
  // A little life while the burst decays, without new jumps.
  shift *= 0.85 + 0.15 * sin(uTime * 24.0 + row * 1.7);
  vec2 suv = uv + vec2(shift, 0.0);

  // A few blocks show a piece of the picture from somewhere else, like broken video.
  vec2 cell = floor(uv * vec2(14.0, 9.0));
  float blk = hash(cell + uSeed * 0.37);
  if (blk > 1.0 - 0.05 * a) {
    suv += (vec2(hash(cell + 2.3), hash(cell + 5.9)) - 0.5) * 0.25;
  }

  float split = (0.003 + 0.016 * moving + 0.004 * step(0.75, f)) * a;
  vec3 col = sampleImage(clamp(suv, 0.0, 1.0), split);

  // Scanlines: thin dark lines every 3 CSS pixels. They only darken, never brighten.
  float y = (1.0 - uv.y) * uResolution.y;
  float line = step(2.0, mod(y, 3.0));
  col *= 1.0 - 0.14 * a * line;
  outColor = vec4(col, 1.0);
}`;

interface PictureState {
  amount: number;
  seed: number;
  time: number;
}

function webglRenderer(host: HTMLElement, img: HTMLImageElement, onFail: () => void): Renderer & { view: ShaderView } {
  const state: PictureState = { amount: 0, seed: 1, time: 0 };
  let cleanDraws = 0;
  const view = createShaderView(
    host,
    {
      async setup() {
        await img.decode();
      },
      draw(runner, time, _dt, size) {
        if (cleanDraws > 0) cleanDraws--;
        runner.draw(
          FRAGMENT,
          {
            uImage: { image: img, wrap: 'clamp' },
            uCover: coverUv(size.width, size.height, img.naturalWidth || 1, img.naturalHeight || 1),
            uAmount: state.amount,
            uSeed: state.seed,
            uTime: time,
          },
          size,
        );
      },
      animating: () => state.amount > 0 || cleanDraws > 0,
    },
    {
      maxDpr: 2,
      onState(s) {
        host.classList.toggle('gl--gl', s === 'ready');
        if (s === 'failed') onFail();
      },
    },
  );
  return {
    view,
    begin(seed) {
      state.seed = (seed % 1000) / 10;
    },
    update(amount, time) {
      state.amount = amount;
      state.time = time;
    },
    end() {
      state.amount = 0;
      cleanDraws = 1; // one last draw of the untouched picture
      view.requestDraw();
    },
    destroy() {
      view.destroy();
      host.classList.remove('gl--gl');
    },
  };
}

/**
 * Without WebGL: a 2D canvas over the picture, shown only during a burst. The picture is split once
 * into three single-channel copies; a burst draws each slice of each channel with its own offset,
 * added together (`lighter`), which gives back the original where they line up.
 */
function canvasRenderer(host: HTMLElement, img: HTMLImageElement): Renderer {
  const canvas = document.createElement('canvas');
  canvas.className = 'gl-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  host.append(canvas);
  const ctx = canvas.getContext('2d')!;
  let channels: HTMLCanvasElement[] | null = null;
  let base: HTMLCanvasElement | null = null;
  let width = 0;
  let height = 0;
  let bands: { y: number; h: number; dx: number; split: number }[] = [];
  let blocks: { sx: number; sy: number; x: number; y: number; w: number; h: number }[] = [];

  function prepare() {
    const rect = host.getBoundingClientRect();
    // One pixel per CSS pixel is plenty for a glitch, and keeps the three copies small.
    const scale = Math.min(1, 1600 / Math.max(1, rect.width));
    const w = Math.max(1, Math.round(rect.width * scale));
    const h = Math.max(1, Math.round(rect.height * scale));
    if (channels && w === width && h === height) return true;
    if (!img.complete || !img.naturalWidth) return false;
    width = w;
    height = h;
    canvas.width = w;
    canvas.height = h;
    // Crop like object-fit: cover.
    const s = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const sw = w / s;
    const sh = h / s;
    base = document.createElement('canvas');
    base.width = w;
    base.height = h;
    base
      .getContext('2d')!
      .drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, 0, 0, w, h);
    channels = ['#f00', '#0f0', '#00f'].map((color) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const cx = c.getContext('2d')!;
      cx.fillStyle = color;
      cx.fillRect(0, 0, w, h);
      cx.globalCompositeOperation = 'multiply';
      cx.drawImage(base!, 0, 0);
      return c;
    });
    return true;
  }

  return {
    begin(seed) {
      if (!prepare()) return;
      const rand = rng(seed);
      bands = [];
      let y = 0;
      while (y < height) {
        const h = Math.max(2, Math.round((0.02 + rand() * 0.12) * height));
        const moves = rand() < 0.45;
        bands.push({
          y,
          h,
          dx: moves ? (rand() * 2 - 1) * 0.11 * width : (rand() - 0.5) * 0.01 * width,
          split: (moves ? 0.016 : 0.004) * width,
        });
        y += h;
      }
      blocks = Array.from({ length: 2 + Math.floor(rand() * 3) }, () => ({
        sx: rand() * width * 0.9,
        sy: rand() * height * 0.9,
        x: rand() * width * 0.9,
        y: rand() * height * 0.9,
        w: (0.05 + rand() * 0.1) * width,
        h: (0.03 + rand() * 0.06) * height,
      }));
      // Shown by mount() once the first broken frame is drawn, not before.
    },
    update(amount) {
      if (!channels || !base) return;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';
      for (const band of bands) {
        const dx = band.dx * amount;
        const split = band.split * amount;
        channels.forEach((c, i) => {
          const off = dx + (i === 0 ? split : i === 2 ? -split : 0);
          ctx.drawImage(c, 0, band.y, width, band.h, off, band.y, width, band.h);
        });
      }
      ctx.globalCompositeOperation = 'source-over';
      if (amount > 0.3) {
        for (const k of blocks) ctx.drawImage(base, k.sx, k.sy, k.w, k.h, k.x, k.y, k.w, k.h);
      }
      // Scanlines: darken only.
      ctx.fillStyle = `rgba(0,0,0,${(0.14 * amount).toFixed(3)})`;
      for (let y = 2; y < height; y += 3) ctx.fillRect(0, y, width, 1);
    },
    end() {
      delete host.dataset.glitching;
    },
    destroy() {
      delete host.dataset.glitching;
      canvas.remove();
      channels = null;
      base = null;
    },
  };
}

// ---- Panel: static ----------------------------------------------------------------------------

/** Low-contrast static on a canvas behind the panel, about 15 frames a second while on screen. */
function staticNoise(screen: HTMLElement, still: boolean) {
  const canvas = document.createElement('canvas');
  canvas.className = 'gl-noise';
  canvas.setAttribute('aria-hidden', 'true');
  screen.prepend(canvas);
  const ctx = canvas.getContext('2d')!;
  const small = document.createElement('canvas');
  const sctx = small.getContext('2d')!;
  let image: ImageData | null = null;
  let tear = 0;

  function size() {
    const rect = screen.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    // Chunky grain: one noise pixel per 3 CSS pixels.
    small.width = Math.max(1, Math.round(rect.width / 3));
    small.height = Math.max(1, Math.round(rect.height / 3));
    image = sctx.createImageData(small.width, small.height);
  }

  function draw(time: number) {
    if (!image) size();
    const data = image!.data;
    for (let i = 0; i < data.length; i += 4) {
      const v = (Math.random() * 255) | 0;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
    sctx.putImageData(image!, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 0.11 + 0.05 * tear;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(small, 0, 0, canvas.width, canvas.height);
    // A soft band rolling slowly down the screen, like an old set out of sync.
    const h = canvas.height;
    const y = ((time / 7) % 1) * (h * 1.4) - h * 0.2;
    const grad = ctx.createLinearGradient(0, y - h * 0.12, 0, y + h * 0.12);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.05)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = grad;
    ctx.fillRect(0, y - h * 0.12, canvas.width, h * 0.24);
    if (tear > 0) {
      // During a glitch, a few strips of the static slide sideways.
      for (let k = 0; k < 4; k++) {
        const sy = Math.random() * h;
        const sh = (0.01 + Math.random() * 0.04) * h;
        ctx.drawImage(
          canvas,
          0,
          sy,
          canvas.width,
          sh,
          (Math.random() - 0.5) * 0.2 * canvas.width * tear,
          sy,
          canvas.width,
          sh,
        );
      }
    }
  }

  const ro = new ResizeObserver(() => {
    size();
    draw(0);
  });
  ro.observe(screen);
  if (still) draw(0);

  let last = -1;
  return {
    frame(time: number) {
      if (time - last < 1 / 15) return;
      last = time;
      draw(time);
    },
    setTear(v: number) {
      tear = v;
    },
    destroy() {
      ro.disconnect();
      canvas.remove();
    },
  };
}

// ---- Mount ------------------------------------------------------------------------------------

/**
 * `el` is the headline (`text`), the button (`button`, with its label in `.gl-text`), the box around
 * the `<img>` (`picture`) or the panel (`panel`, with a `.gl-screen` and a `.gl-text` heading).
 */
export function mount(el: HTMLElement, options: Partial<GlitchOptions> = {}): GlitchInstance {
  const opts = { ...defaults, ...options };
  opts.intensity = Math.min(1, Math.max(0, opts.intensity));
  const cleanups: (() => void)[] = [];
  let tier: GlitchTier = 'css';
  el.dataset.mounted = '';

  const textTarget =
    opts.kind === 'text'
      ? el
      : opts.kind === 'button' || opts.kind === 'panel'
        ? el.querySelector<HTMLElement>('.gl-text')
        : null;
  const screen = opts.kind === 'panel' ? el.querySelector<HTMLElement>('.gl-screen') : null;

  if (prefersReducedMotion()) {
    // No glitching. Text keeps a fixed, faint colour offset; the panel shows one still frame of static.
    tier = 'still';
    el.dataset.tier = tier;
    el.dataset.still = '';
    const noise = screen ? staticNoise(screen, true) : null;
    return {
      tier,
      glitch: () => false,
      destroy() {
        noise?.destroy();
        delete el.dataset.still;
        delete el.dataset.tier;
        delete el.dataset.mounted;
      },
    };
  }

  const sound = soundScope();
  cleanups.push(() => sound.dispose());

  // ---- What draws it
  let renderer: Renderer | null = null;
  if (textTarget) renderer = textRenderer(textTarget, opts);
  if (opts.kind === 'picture') {
    const img = el.querySelector('img');
    if (img) {
      const useCanvas = () => {
        renderer?.destroy();
        renderer = canvasRenderer(el, img);
        tier = 'canvas';
        el.dataset.tier = tier;
      };
      if (opts.webgl && webgl2Supported()) {
        tier = 'webgl';
        renderer = webglRenderer(el, img, () => {
          // WebGL went away: carry on with the 2D canvas.
          if (tier === 'webgl') useCanvas();
        });
      } else {
        useCanvas();
      }
    }
  }
  el.dataset.tier = tier;
  cleanups.push(() => renderer?.destroy());

  const noise = screen ? staticNoise(screen, false) : null;
  if (noise) cleanups.push(() => noise.destroy());
  const hum = screen ? sound.loop('glitch/static-loop', { gain: 0 }) : null;
  const chatter = opts.scroll ? sound.loop('backgrounds/data-chatter', { gain: 0, rate: 1.1 }) : null;

  // ---- Bursts
  let burst: { start: number; dur: number; peak: number } | null = null;
  let scrollLevel = 0;
  let rawSpeed = 0;
  let lastScrollAt = -1;
  let lastSeedAt = -1;
  let visible = false;
  let running = true; // the panel's own pause button
  let stopFrame: (() => void) | null = null;

  const k = opts.intensity;

  /** The button's box and the panel's screen break too: a band of it jumps sideways. */
  function boxBegin() {
    if (opts.kind !== 'button' && opts.kind !== 'panel') return;
    const top = Math.random() * 70;
    const band = 8 + Math.random() * 22;
    el.style.setProperty('--gl-cut-top', `${top.toFixed(1)}%`);
    el.style.setProperty('--gl-cut-bottom', `${Math.max(0, 100 - top - band).toFixed(1)}%`);
    el.style.setProperty('--gl-cut-dx', `${((Math.random() < 0.5 ? -1 : 1) * (4 + 14 * k)).toFixed(1)}px`);
  }

  function trigger(strength = 1): boolean {
    const now = performance.now();
    if (!renderer || (burst && now - burst.start < burst.dur)) return false;
    if (!allowFlash(now)) return false;
    lastSeedAt = now;
    burst = {
      start: now,
      dur: Math.min(MAX_BURST_MS, 120 + 180 * k * strength),
      peak: Math.min(1, (0.35 + 0.65 * k) * strength),
    };
    renderer.begin((Math.random() * 1e9) | 0);
    boxBegin();
    el.dataset.glitches = String(Number(el.dataset.glitches ?? 0) + 1);
    playBurst(strength);
    wake();
    return true;
  }

  function playBurst(strength: number) {
    if (opts.kind === 'button') {
      sound.play('glitch/glitch-hit', { gain: 0.45 * strength, vary: 0.1, throttle: 80 });
    } else if (opts.kind === 'panel') {
      sound.play('glitch/digital-tear', { gain: 0.35, vary: 0.08, throttle: 80 });
    } else {
      sound.play(['glitch/data-scramble', 'glitch/glitch-hit', 'glitch/digital-tear'], {
        gain: 0.32 + 0.2 * k,
        vary: 0.1,
        duration: burst ? burst.dur / 1000 + 0.08 : undefined,
        fadeOut: 0.06,
        throttle: 80,
      });
    }
  }

  function wake() {
    if (stopFrame) return;
    stopFrame = onFrame(frame);
  }

  function frame(time: number, deltaMs: number) {
    const now = performance.now();
    const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
    let amount = 0;
    let busy = false;

    if (burst) {
      const t = (now - burst.start) / burst.dur;
      if (t >= 1) {
        burst = null;
      } else {
        // Breaks at once, then decays, then snaps back.
        amount = burst.peak * (1 - t * t);
        busy = true;
      }
    }

    if (opts.scroll) {
      if (now - lastScrollAt > 90) rawSpeed = 0;
      const target = Math.min(1, rawSpeed / opts.maxSpeed);
      scrollLevel += (target - scrollLevel) * (1 - Math.exp(-dt * (target > scrollLevel ? 14 : 5)));
      if (scrollLevel < 0.02) scrollLevel = 0;
      if (scrollLevel > 0.08 && visible) {
        // Scrolling fast: a new set of slices now and then (counted like any burst), torn as hard as the speed.
        if (now - lastSeedAt > 340 && allowFlash(now)) {
          lastSeedAt = now;
          renderer?.begin((Math.random() * 1e9) | 0);
          sound.play('glitch/digital-tear', { gain: 0.15 + 0.3 * scrollLevel, vary: 0.12, throttle: 200 });
          el.dataset.glitches = String(Number(el.dataset.glitches ?? 0) + 1);
        }
        amount = Math.max(amount, scrollLevel * (0.4 + 0.6 * k));
        busy = true;
      }
      chatter?.set({ gain: scrollLevel < 0.05 ? 0 : scrollLevel * 0.5, rate: 0.9 + scrollLevel * 0.5 });
    }

    if (noise) {
      noise.setTear(amount);
      if (running && visible) noise.frame(time);
      hum?.set({ gain: running && visible ? 0.16 + amount * 0.25 : 0 });
      if (screen) screen.style.setProperty('--gl-jolt', amount.toFixed(3));
    }

    if (busy) {
      renderer?.update(amount, time);
      el.dataset.glitching = '';
      el.style.setProperty('--gl-amount', amount.toFixed(3));
    } else if (el.dataset.glitching !== undefined) {
      renderer?.end();
      delete el.dataset.glitching;
      el.style.removeProperty('--gl-amount');
    }

    // Idle: stop the loop (the panel keeps its static going while on screen and not paused).
    const keepNoise = !!noise && running && visible;
    if (!busy && !keepNoise && scrollLevel === 0) {
      stopFrame?.();
      stopFrame = null;
    }
  }

  cleanups.push(() => {
    stopFrame?.();
    stopFrame = null;
    if (el.dataset.glitching !== undefined) renderer?.end();
    delete el.dataset.glitching;
    delete el.dataset.glitches;
  });

  // ---- Triggers
  const stopView = onInView(el, (v) => {
    visible = v;
    if (v) {
      wake();
      schedule();
    } else {
      clearTimeout(timer);
    }
  });
  cleanups.push(stopView);

  // Periodic.
  let timer = 0;
  function schedule() {
    clearTimeout(timer);
    if (!opts.interval || !visible || !running) return;
    const wait = opts.interval * 1000 * (0.6 + Math.random() * 0.8);
    timer = window.setTimeout(() => {
      if (!document.hidden) trigger();
      schedule();
    }, wait);
  }
  cleanups.push(() => clearTimeout(timer));

  // Hover, focus and tap.
  if (opts.hover) {
    const area = opts.kind === 'panel' ? (textTarget ?? el) : el;
    let hoverTimer = 0;
    const again = () => {
      hoverTimer = window.setTimeout(
        () => {
          trigger(0.7);
          again();
        },
        900 + Math.random() * 700,
      );
    };
    const onEnter = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      trigger();
      clearTimeout(hoverTimer);
      again();
    };
    const onLeave = () => clearTimeout(hoverTimer);
    // A tap is the touch version of pointing; a button also glitches when pressed with a mouse.
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || opts.kind === 'button') trigger();
    };
    const onFocus = (e: FocusEvent) => {
      if ((e.target as HTMLElement).matches?.(':focus-visible')) trigger();
    };
    area.addEventListener('pointerenter', onEnter);
    area.addEventListener('pointerleave', onLeave);
    area.addEventListener('pointerdown', onDown);
    el.addEventListener('focusin', onFocus);
    cleanups.push(() => {
      clearTimeout(hoverTimer);
      area.removeEventListener('pointerenter', onEnter);
      area.removeEventListener('pointerleave', onLeave);
      area.removeEventListener('pointerdown', onDown);
      el.removeEventListener('focusin', onFocus);
    });
  }

  // Scroll speed.
  if (opts.scroll) {
    let lastY = window.scrollY;
    let lastT = performance.now();
    const onScroll = () => {
      const now = performance.now();
      const y = window.scrollY;
      const dt = Math.max(8, now - lastT) / 1000;
      const v = Math.abs(y - lastY) / dt;
      rawSpeed = now - lastScrollAt > 90 ? v : rawSpeed * 0.5 + v * 0.5;
      lastY = y;
      lastT = now;
      lastScrollAt = now;
      if (visible) wake();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    cleanups.push(() => window.removeEventListener('scroll', onScroll));
  }

  // The panel's pause button: stops the static and the glitches.
  const pauseButton = el.querySelector<HTMLButtonElement>('.gl-pause');
  if (pauseButton) {
    const onToggle = () => {
      running = !running;
      pauseButton.textContent = running ? 'Stop the static' : 'Start the static';
      el.dataset.running = String(running);
      if (running) {
        wake();
        schedule();
      } else {
        clearTimeout(timer);
        hum?.set({ gain: 0 });
      }
    };
    pauseButton.hidden = false;
    el.dataset.running = 'true';
    pauseButton.addEventListener('click', onToggle);
    cleanups.push(() => {
      pauseButton.removeEventListener('click', onToggle);
      pauseButton.hidden = true;
      pauseButton.textContent = 'Stop the static';
      delete el.dataset.running;
    });
  }

  return {
    get tier() {
      return tier;
    },
    glitch: () => trigger(),
    destroy() {
      cleanups
        .splice(0)
        .reverse()
        .forEach((fn) => fn());
      screen?.style.removeProperty('--gl-jolt');
      for (const v of ['--gl-amount', '--gl-cut-top', '--gl-cut-bottom', '--gl-cut-dx']) el.style.removeProperty(v);
      delete el.dataset.tier;
      delete el.dataset.mounted;
    },
  };
}
