import { createShaderView, renderStill, type ShaderRunner, type Uniforms } from '../../../lib/gl/shader';
import { onFrame } from '../../../lib/loop';
import { random } from '../color';
import type { Env, KindImpl, LiveContext, LiveHandle, Options } from '../types';

/** A blank canvas of this pixel size. */
export function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

/** Pixel size for the env's box (or a tile), capped at 4096 on the long side. */
export function pixels(env: Env, width = env.width, height = env.height) {
  let scale = env.dpr;
  const longest = Math.max(width, height) * scale;
  if (longest > 4096) scale *= 4096 / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale };
}

type Sized = { width: number; height: number };
const sizeOf = (img: HTMLCanvasElement | HTMLImageElement): Sized =>
  img instanceof HTMLImageElement ? { width: img.naturalWidth, height: img.naturalHeight } : img;

/**
 * UV scale and offset that fit a picture to a box like CSS `object-fit: cover`.
 * In a shader: `uv * uCover.xy + uCover.zw` (uv 0–1, y up).
 */
export function coverUv(img: HTMLCanvasElement | HTMLImageElement, box: Sized): [number, number, number, number] {
  const { width, height } = sizeOf(img);
  const b = box.width / box.height;
  const i = width / height;
  const sx = Math.min(1, b / i);
  const sy = Math.min(1, i / b);
  return [sx, sy, 0.5 - sx / 2, 0.5 - sy / 2];
}

/** Draw a picture over the whole canvas like `object-fit: cover`. */
export function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement | HTMLImageElement,
  w: number,
  h: number,
) {
  const { width, height } = sizeOf(img);
  const scale = Math.max(w / width, h / height);
  const dw = width * scale;
  const dh = height * scale;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

/** A source (picture or another background) drawn to cover a canvas of this pixel size. */
export async function sourcePixels(env: Env, spec: string, width: number, height: number) {
  const img = await env.source(spec, env.width, env.height);
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  drawCover(ctx, img, width, height);
  return { canvas, ctx, data: ctx.getImageData(0, 0, width, height) };
}

/** Film grain over a canvas, `amount` 0–1, blended with overlay. */
export function addGrain(ctx: CanvasRenderingContext2D, width: number, height: number, amount: number, seed: number) {
  if (amount <= 0) return;
  const size = 256;
  const tile = makeCanvas(size, size);
  const tctx = tile.getContext('2d')!;
  const img = tctx.createImageData(size, size);
  const r = random(seed + 991);
  for (let i = 0; i < size * size; i++) {
    const v = Math.round(128 + (r() - 0.5) * 255);
    img.data.set([v, v, v, 255], i * 4);
  }
  tctx.putImageData(img, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = Math.min(1, amount * 0.55);
  ctx.fillStyle = ctx.createPattern(tile, 'repeat')!;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

/** A still from a fragment shader, through the page's one shared WebGL context. */
export function shaderStill(fragment: string, uniforms: Uniforms, env: Env, width = env.width, height = env.height) {
  return renderStill(fragment, { uSeed: env.seed, ...uniforms }, width, height, env.dpr);
}

/** The pointer over the backdrop, eased. `strength` rises while it moves and falls when it leaves. */
export function trackPointer(root: HTMLElement, onMove?: () => void) {
  const state = { x: -1e4, y: -1e4, tx: -1e4, ty: -1e4, strength: 0, target: 0, moved: 0 };
  const move = (e: PointerEvent) => {
    const rect = root.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (state.target === 0 && state.strength < 0.01) {
      state.x = x;
      state.y = y;
    }
    state.tx = x;
    state.ty = y;
    state.target = 1;
    state.moved = performance.now();
    onMove?.();
  };
  const leave = () => {
    state.target = 0;
    onMove?.();
  };
  root.addEventListener('pointermove', move);
  root.addEventListener('pointerdown', move);
  root.addEventListener('pointerleave', leave);
  root.addEventListener('pointercancel', leave);
  return {
    state,
    /** Ease toward the pointer. Returns true while still moving. */
    step(deltaMs: number, rate = 10) {
      const k = 1 - Math.exp((-Math.min(deltaMs, 64) / 1000) * rate);
      state.x += (state.tx - state.x) * k;
      state.y += (state.ty - state.y) * k;
      state.strength += (state.target - state.strength) * k * 0.6;
      if (Math.abs(state.target - state.strength) < 0.002) state.strength = state.target;
      return Math.abs(state.tx - state.x) + Math.abs(state.ty - state.y) > 0.3 || state.strength !== state.target;
    },
    get uniform(): [number, number, number] {
      return [state.x, state.y, state.strength];
    },
    destroy() {
      root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerdown', move);
      root.removeEventListener('pointerleave', leave);
      root.removeEventListener('pointercancel', leave);
    },
  };
}

export interface LiveShaderSpec {
  fragment: string;
  /** Load textures; runs for each new context. */
  setup?(runner: ShaderRunner): Promise<void> | void;
  /** Uniforms for this frame. */
  uniforms(time: number, deltaMs: number, size: Sized): Uniforms;
  /** Draw every frame while true (otherwise only when something changed). */
  animating?(): boolean;
  /** Extra passes before the final draw (simulations). */
  passes?(runner: ShaderRunner, time: number, deltaMs: number, size: Sized): Uniforms | void;
  /** Pointer interaction: the frame loop runs while the pointer eases. */
  pointer?: boolean;
  /** New options: apply them and return true, or return false to rebuild. */
  onUpdate?(o: Options): boolean;
  teardown?(): void;
}

/**
 * A live single-shader background in the context's layer, with optional pointer easing.
 * Calls `ctx.ready()` on the first frame, or with an error if WebGL fails.
 */
export function liveShader(ctx: LiveContext, spec: LiveShaderSpec): LiveHandle & { requestDraw(): void } {
  let pointer: ReturnType<typeof trackPointer> | null = null;
  let easing = false;
  let readyCalled = false;
  const view = createShaderView(
    ctx.layer,
    {
      setup: spec.setup,
      animating: () => easing || !!spec.animating?.(),
      draw(runner, time, delta, size) {
        if (pointer) easing = pointer.step(delta);
        const extra = spec.passes?.(runner, time, delta, size) ?? {};
        runner.draw(
          spec.fragment,
          {
            uSeed: ctx.env.seed,
            uTime: time,
            uPointer: pointer?.uniform ?? [-1e4, -1e4, 0],
            ...spec.uniforms(time, delta, size),
            ...extra,
          },
          size,
        );
      },
      teardown: spec.teardown,
    },
    {
      onState(state) {
        if (state === 'ready' && !readyCalled) {
          readyCalled = true;
          ctx.ready();
        } else if (state === 'failed') ctx.ready(new Error('WebGL failed'));
      },
    },
  );
  if (spec.pointer) pointer = trackPointer(ctx.root, () => view.requestDraw());
  return {
    requestDraw: () => view.requestDraw(),
    update(o) {
      if (!spec.onUpdate?.(o)) return false;
      view.requestDraw();
      return true;
    },
    destroy() {
      pointer?.destroy();
      view.destroy();
    },
  };
}

/** Run `cb` every frame until the returned function is called. */
export const everyFrame = onFrame;

/** Shallow-compare two option objects on the given keys. */
export const sameOn = (a: Options, b: Options, keys: string[]) => keys.every((k) => a[k] === b[k]);

/** Draw SVG markup to an image of this size (for stills of the SVG looks). */
export async function svgImage(svg: string, width: number, height: number): Promise<HTMLImageElement> {
  const sized = svg.replace(
    /^<svg([^>]*?)\swidth="[^"]*"\sheight="[^"]*"/,
    `<svg$1 xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"`,
  );
  const url = URL.createObjectURL(new Blob([sized], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * GLSL for filters: `sourceAt(px)` reads the source picture at a point in CSS pixels,
 * fitted like `object-fit: cover` through `uCover` (set from `coverUv`).
 */
export const SOURCE_GLSL = /* glsl */ `
uniform sampler2D uSource;
uniform vec4 uCover;
uniform vec2 uTone;
vec3 sourceAt(vec2 px) {
  vec2 uv = clamp(vec2(px.x / uResolution.x, 1.0 - px.y / uResolution.y), 0.0, 1.0);
  return texture(uSource, uv * uCover.xy + uCover.zw).rgb;
}
/** Brightness 0–1, stretched to the source's own range (set uTone with \`toneRange\`). */
float toneOf(vec3 c) {
  return clamp((luma(c) - uTone.x) / max(uTone.y - uTone.x, 0.05), 0.0, 1.0);
}
vec3 stretched(vec3 c) {
  return clamp((c - uTone.x) / max(uTone.y - uTone.x, 0.05), 0.0, 1.0);
}
`;

/**
 * The darkest and brightest brightness in a picture (2nd and 98th percentile), so filters
 * that work from tone use its whole range: a dark photo still gets light and dark dots.
 */
export function toneRange(source: HTMLCanvasElement | ImageData): [number, number] {
  let data: Uint8ClampedArray;
  if (source instanceof HTMLCanvasElement) {
    const small = makeCanvas(96, Math.max(1, Math.round((96 * source.height) / source.width)));
    const ctx = small.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(source, 0, 0, small.width, small.height);
    data = ctx.getImageData(0, 0, small.width, small.height).data;
  } else data = source.data;
  const counts = new Uint32Array(256);
  const n = data.length / 4;
  for (let i = 0; i < n; i++)
    counts[Math.round(0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2])]++;
  const at = (share: number) => {
    let sum = 0;
    for (let v = 0; v < 256; v++) {
      sum += counts[v];
      if (sum >= n * share) return v / 255;
    }
    return 1;
  };
  const lo = at(0.02);
  const hi = Math.max(at(0.98), lo + 0.1);
  return [lo, Math.min(1, hi)];
}

/** `uSource` and `uTone` for a filter. */
export async function sourceUniforms(env: Env, spec: string): Promise<Uniforms> {
  const image = await sourceCanvas(env, spec);
  return { uSource: { image }, uTone: toneRange(image) };
}

/**
 * A filter's source drawn to cover the box at its pixel size (at most 2048 on the long side),
 * so shaders read a picture already the right size instead of a big one they would alias.
 */
export async function sourceCanvas(env: Env, spec: string): Promise<HTMLCanvasElement> {
  const img = await env.source(spec, env.width, env.height);
  const { width, height } = pixels(env);
  const fit = Math.min(1, 2048 / Math.max(width, height));
  const canvas = makeCanvas(width * fit, height * fit);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  drawCover(ctx, img, canvas.width, canvas.height);
  return canvas;
}

export interface ShaderKindDef {
  fragment: string;
  /** Uniforms for these options and box size. `loaded` is what `load` returned. */
  uniforms(o: Options, size: Sized, loaded: Uniforms): Uniforms;
  /** Textures that take loading (a source picture). A `uSource` texture gets `uCover` set for it. */
  load?(o: Options, env: Env): Promise<Uniforms>;
  /** Options that change what `load` makes: changing one rebuilds the live canvas. */
  reloadOn?: string[];
  /** Live: draw every frame while true. */
  animating?(o: Options): boolean;
  /** Live: the shader reads the pointer. */
  pointer?(o: Options): boolean;
  /** Live: how fast `uTime` runs, in seconds per second. Stills draw at time 0. */
  rate?(o: Options): number;
}

const withCover = (loaded: Uniforms, size: Sized): Uniforms => {
  const source = loaded.uSource as { image?: HTMLCanvasElement } | undefined;
  return source?.image ? { ...loaded, uCover: coverUv(source.image, size) } : loaded;
};

/** A kind drawn by one fragment shader: a still through the shared context, or live. */
export function shaderKind(def: ShaderKindDef): KindImpl {
  return {
    async still(o, env) {
      const loaded = (await def.load?.(o, env)) ?? {};
      const size = { width: env.width, height: env.height };
      return shaderStill(def.fragment, { ...withCover(loaded, size), ...def.uniforms(o, size, loaded) }, env);
    },
    live(o, ctx) {
      let opts = o;
      let clock = 0;
      let loaded: Uniforms = {};
      const loading = def.load ? def.load(o, ctx.env) : Promise.resolve({});
      loading.catch(() => {}); // reported by setup
      return liveShader(ctx, {
        fragment: def.fragment,
        async setup() {
          loaded = await loading;
        },
        uniforms(_time, delta, size) {
          clock += (Math.min(delta, 100) / 1000) * (def.rate?.(opts) ?? 0);
          return { ...withCover(loaded, size), ...def.uniforms(opts, size, loaded), uTime: clock };
        },
        animating: () => !!def.animating?.(opts),
        pointer: !!def.pointer?.(o),
        onUpdate(next) {
          if (!!def.pointer?.(next) !== !!def.pointer?.(opts)) return false;
          if (def.reloadOn && !sameOn(next, opts, def.reloadOn)) return false;
          opts = next;
          return true;
        },
      });
    },
  };
}

/** Offsets at which to draw a mark again so a tile of size `tile` wraps: 0, and ±tile near an edge. */
export function wrapOffsets(v: number, margin: number, tile: number): number[] {
  const out = [0];
  if (v < margin) out.push(tile);
  if (v > tile - margin) out.push(-tile);
  return out;
}
