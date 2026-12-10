import { prefersReducedMotion } from '../../lib/reduced-motion';
import { onFrame } from '../../lib/loop';
import { getKind, isLive, withDefaults } from './kinds';
import type { Env, KindImpl, LiveHandle, Options } from './types';
import './backdrop.css';

/** Each kind's drawing code, split into its own chunk. */
const loaders: Record<string, () => Promise<{ default: KindImpl }>> = {
  'felt-texture': () => import('./kinds/felt-texture'),
  'fluted-glass': () => import('./kinds/fluted-glass'),
  'thermal-gradients': () => import('./kinds/thermal-gradients'),
  'water-ripples': () => import('./kinds/water-ripples'),
  'speckled-graphite': () => import('./kinds/speckled-graphite'),
  'single-hue-landscape': () => import('./kinds/single-hue-landscape'),
  'blueprint-grid': () => import('./kinds/blueprint-grid'),
  halftone: () => import('./kinds/halftone'),
  'grainy-gradient': () => import('./kinds/grainy-gradient'),
  'grass-texture': () => import('./kinds/grass-texture'),
  'dithered-image': () => import('./kinds/dithered-image'),
  'paper-texture': () => import('./kinds/paper-texture'),
  'contour-lines': () => import('./kinds/contour-lines'),
  'cloud-sky': () => import('./kinds/cloud-sky'),
  'pixel-mosaic': () => import('./kinds/pixel-mosaic'),
  'lens-distortion': () => import('./kinds/lens-distortion'),
  'stippled-gradient': () => import('./kinds/stippled-gradient'),
  'square-dot-grid': () => import('./kinds/square-dot-grid'),
  'blurred-photo': () => import('./kinds/blurred-photo'),
  'iridescent-shapes': () => import('./kinds/iridescent-shapes'),
  'impressionist-painting': () => import('./kinds/impressionist-painting'),
  'ascii-art': () => import('./kinds/ascii-art'),
};

export async function loadKind(id: string): Promise<KindImpl> {
  const load = loaders[id];
  if (!load) throw new Error(`Unknown background: ${id}`);
  return (await load()).default;
}

const pictureCache = new Map<string, Promise<HTMLImageElement>>();

function loadPicture(url: string): Promise<HTMLImageElement> {
  let p = pictureCache.get(url);
  if (!p) {
    p = (async () => {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      return img;
    })();
    pictureCache.set(url, p);
    p.catch(() => pictureCache.delete(url));
  }
  return p;
}

export interface EnvInit {
  width: number;
  height: number;
  dpr: number;
  seed: number;
  pictures: Record<string, string>;
  signal?: AbortSignal;
}

/** What kinds draw with. Also used by the playground's Download and by the bake page. */
export function makeEnv(init: EnvInit): Env {
  const { signal } = init;
  const env: Env = {
    width: init.width,
    height: init.height,
    dpr: init.dpr,
    seed: init.seed,
    pictures: init.pictures,
    async source(spec, width, height) {
      if (spec.startsWith('picture:')) {
        const url = init.pictures[spec.slice(8)];
        if (!url) throw new Error(`No picture named ${spec.slice(8)}`);
        return loadPicture(url);
      }
      // Another background: its still, at this size.
      const kind = getKind(spec);
      const impl = await loadKind(spec);
      return impl.still(withDefaults(kind), makeEnv({ ...init, width, height, dpr: Math.min(init.dpr, 1.5) }));
    },
    yield() {
      return new Promise((resolve, reject) =>
        setTimeout(() => (signal?.aborted ? reject(new DOMException('Backdrop removed', 'AbortError')) : resolve()), 0),
      );
    },
  };
  return env;
}

/**
 * A kind drawn once at `width` × `height` CSS pixels times `dpr`, as a canvas: the playground's
 * Download and the bake script use it. Tiled kinds draw their tile and repeat it to fill.
 */
export async function exportImage(init: {
  kind: string;
  options?: Options;
  seed?: number;
  width: number;
  height: number;
  dpr?: number;
  pictures?: Record<string, string>;
  /** Tiled kinds: return the bare tile instead of filling the size. */
  tileOnly?: boolean;
}): Promise<HTMLCanvasElement> {
  const kind = getKind(init.kind);
  const o = withDefaults(kind, init.options);
  const impl = await loadKind(kind.id);
  const dpr = init.dpr ?? 1;
  const env = (w: number, h: number) =>
    makeEnv({ width: w, height: h, dpr, seed: init.seed ?? 1, pictures: init.pictures ?? {} });
  if (!kind.tiled) return impl.still(o, env(init.width, init.height));
  const tile = Number(o.tile);
  const still = await impl.still(o, env(tile, tile));
  if (init.tileOnly) return still;
  const out = document.createElement('canvas');
  out.width = Math.round(init.width * dpr);
  out.height = Math.round(init.height * dpr);
  const ctx = out.getContext('2d')!;
  const pattern = ctx.createPattern(still, 'repeat')!;
  // The tile was drawn at `dpr` (maybe capped): scale the pattern so one tile is `tile` CSS pixels.
  pattern.setTransform(new DOMMatrix().scale((tile * dpr) / still.width, (tile * dpr) / still.height));
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, out.width, out.height);
  return out;
}

export interface BackdropInit {
  kind: string;
  options?: Options;
  seed?: number;
  /** `still` draws one frame even for live kinds (the overview's tiles). */
  motion?: 'auto' | 'still';
  pictures?: Record<string, string>;
}

export interface BackdropInstance {
  update(options: Options, seed?: number): void;
  destroy(): void;
}

/**
 * Expects:
 *   <div class="bd" data-kind="…">      ← root
 *     <div class="bd-layer">             CSS looks (rendered on the server)
 *     <div class="bd-draw">              where stills and live canvases go
 *     <div class="bd-content">…</div>
 *
 * Sets `data-state` (loading, ready, failed) and `data-mode` (css, still, live) on root.
 * While loading, and if it fails, the baked image set as `--bd-fallback` shows instead.
 */
export function mount(root: HTMLElement, init: BackdropInit): BackdropInstance {
  const draw = root.querySelector<HTMLElement>('.bd-draw')!;
  const kind = getKind(init.kind);
  const pictures = init.pictures ?? {};
  const reduced = prefersReducedMotion();
  let options: Options = init.options ?? {};
  let seed = init.seed ?? 1;
  let generation = 0;
  let live: LiveHandle | null = null;
  let liveKey = '';
  let controller: AbortController | null = null;
  let objectUrl: string | null = null;
  let resizeTimer = 0;
  let drawnSize = { width: 0, height: 0 };
  let stopParallax: (() => void) | null = null;
  let destroyed = false;

  const setState = (state: 'loading' | 'ready' | 'failed', mode?: 'css' | 'still' | 'live') => {
    root.dataset.state = state;
    if (mode) root.dataset.mode = mode;
  };

  function clearDrawn() {
    controller?.abort();
    controller = null;
    live?.destroy();
    live = null;
    liveKey = '';
    stopParallax?.();
    stopParallax = null;
    draw.replaceChildren();
    draw.style.backgroundImage = '';
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }

  function envFor(width: number, height: number) {
    controller?.abort();
    controller = new AbortController();
    return makeEnv({
      width,
      height,
      dpr: Math.min(window.devicePixelRatio || 1, 2),
      seed,
      pictures,
      signal: controller.signal,
    });
  }

  async function start() {
    const gen = ++generation;
    const o = withDefaults(kind, options);
    const wantLive = init.motion !== 'still' && !reduced && isLive(kind, o);

    // A live kind whose new options can be applied in place.
    const key = `${wantLive}/${seed}`;
    if (wantLive && live && liveKey === key && live.update(o)) return;

    clearDrawn();
    if (kind.tier === 'css' && !wantLive) {
      // The look is plain CSS, already on the page. Only extras need the script.
      if (kind.id === 'single-hue-landscape' && o.parallax && !reduced) stopParallax = parallax(root);
      return setState('ready', 'css');
    }

    setState('loading');
    try {
      const impl = await loadKind(kind.id);
      if (gen !== generation || destroyed) return;
      if (wantLive && impl.live) {
        const box = draw.getBoundingClientRect();
        const env = envFor(Math.max(1, box.width), Math.max(1, box.height));
        liveKey = key;
        live = impl.live(o, {
          root,
          layer: draw,
          env,
          ready(error) {
            if (gen !== generation || destroyed) return;
            if (!error) return setState('ready', 'live');
            console.warn(`Backdrop ${kind.id}: live version failed, drawing a still`, error);
            live?.destroy();
            live = null;
            drawStill(gen, impl);
          },
        });
        return;
      }
      await drawStill(gen, impl);
    } catch (err) {
      if (gen !== generation || destroyed || (err as Error)?.name === 'AbortError') return;
      console.warn(`Backdrop ${kind.id}: could not draw`, err);
      setState('failed');
    }
  }

  async function drawStill(gen: number, impl: KindImpl) {
    const o = withDefaults(kind, options);
    const box = draw.getBoundingClientRect();
    const tile = kind.tiled ? Number(o.tile) : 0;
    const width = tile || Math.max(1, Math.round(box.width));
    const height = tile || Math.max(1, Math.round(box.height));
    setState('loading');
    try {
      const canvas = await impl.still(o, envFor(width, height));
      if (gen !== generation || destroyed) return;
      draw.replaceChildren();
      if (tile) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
        if (gen !== generation || destroyed || !blob) return;
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = URL.createObjectURL(blob);
        draw.style.backgroundImage = `url("${objectUrl}")`;
        draw.style.backgroundSize = `${tile}px ${tile}px`;
      } else {
        canvas.className = 'bd-still';
        canvas.setAttribute('aria-hidden', 'true');
        draw.append(canvas);
      }
      drawnSize = { width: box.width, height: box.height };
      setState('ready', 'still');
    } catch (err) {
      if (gen !== generation || destroyed || (err as Error)?.name === 'AbortError') return;
      console.warn(`Backdrop ${kind.id}: could not draw`, err);
      setState('failed');
    }
  }

  // Stills that fill the box are drawn again when it changes size a lot (not tiles).
  const resizeObserver = new ResizeObserver(([entry]) => {
    if (kind.tiled || root.dataset.mode !== 'still') return;
    const { width, height } = entry.contentRect;
    const grew = width > drawnSize.width * 1.15 || height > drawnSize.height * 1.15;
    const shrank = width < drawnSize.width * 0.6 || height < drawnSize.height * 0.6;
    if (!grew && !shrank) return;
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(async () => {
      const gen = ++generation;
      try {
        const impl = await loadKind(kind.id);
        if (gen === generation && !destroyed) await drawStill(gen, impl);
      } catch {
        /* drawStill reports its own errors */
      }
    }, 250);
  });
  resizeObserver.observe(draw);

  root.dataset.mounted = '';
  start();

  return {
    update(next, nextSeed) {
      options = next;
      if (nextSeed !== undefined) seed = nextSeed;
      start();
    },
    destroy() {
      destroyed = true;
      generation++;
      window.clearTimeout(resizeTimer);
      resizeObserver.disconnect();
      clearDrawn();
      delete root.dataset.mounted;
      delete root.dataset.state;
      delete root.dataset.mode;
    },
  };
}

/** Landscape layers slide at different speeds as the page scrolls past. */
function parallax(root: HTMLElement) {
  const layers = Array.from(root.querySelectorAll<SVGPathElement>('.bd-layer path[data-depth]'));
  let last = NaN;
  const stop = onFrame(() => {
    const rect = root.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > innerHeight) return;
    const p = (innerHeight - rect.top) / (innerHeight + rect.height) - 0.5; // -0.5 … 0.5 across the screen
    if (Math.abs(p - last) < 0.001) return;
    last = p;
    for (const layer of layers) {
      const depth = Number(layer.dataset.depth);
      layer.style.transform = `translateY(${(-p * depth * 120).toFixed(1)}px)`;
    }
  });
  return () => {
    stop();
    for (const layer of layers) layer.style.transform = '';
  };
}
