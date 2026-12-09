import { gsap } from 'gsap';
import { WebGLRenderer } from 'three';
import { onFrame } from '../loop';

/**
 * What a component plugs into a GL view. The view owns the canvas and the
 * WebGL context; the scene owns everything drawn with it.
 */
export interface GLScene {
  /**
   * Create GPU resources (materials, textures, render targets) for this renderer.
   * Runs each time a context is created: on first use, and again when the element
   * comes back near the screen after its context was released.
   */
  setup(renderer: WebGLRenderer): void | Promise<void>;
  /** The canvas changed size, in CSS pixels. Also runs once right after setup. */
  resize(width: number, height: number): void;
  /**
   * Runs every frame while the element is on screen. Draw only when something
   * changed: a canvas you don't draw to keeps showing its last frame.
   * `force` is true after setup and resize, when you must draw.
   */
  frame(time: number, deltaMs: number, force: boolean): void;
  /** Free every GPU resource made in setup. The renderer is disposed right after. */
  teardown(): void;
}

/**
 * - `ready`: the canvas has drawn and is showing.
 * - `released`: the context was freed (far off screen, or lost). Show the plain fallback.
 * - `failed`: no WebGL here, or the context kept getting lost. Use the fallback for good.
 */
export type GLState = 'ready' | 'released' | 'failed';

export interface GLViewOptions {
  /** Highest device pixel ratio to render at. Default 2. */
  maxDpr?: number;
  /** Transparent canvas. Default true. */
  alpha?: boolean;
  antialias?: boolean;
  onState?(state: GLState): void;
}

export interface GLView {
  readonly state: GLState | 'idle';
  /** The current canvas, or null while no context is held. */
  readonly canvas: HTMLCanvasElement | null;
  destroy(): void;
}

let supported: boolean | null = null;

/** True if this browser can make a WebGL 2 context (which Three.js needs). Checked once. */
export function webglSupported(): boolean {
  if (supported === null) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      supported = !!gl;
      gl?.getExtension('WEBGL_lose_context')?.loseContext(); // free the test context now
    } catch {
      supported = false;
    }
  }
  return supported;
}

const MAX_LOSSES = 2;

/**
 * A WebGL canvas that lives inside `host` and covers it.
 *
 * Because the canvas is part of the page, it scrolls with the page and can't drift
 * out of line with the DOM, even during native touch scrolling. To stay well under
 * the browser's limit on WebGL contexts (about 16), a view only holds a context while
 * its element is within one screen height of the viewport, and frees it after that.
 */
export function createGLView(host: HTMLElement, scene: GLScene, options: GLViewOptions = {}): GLView {
  const { maxDpr = 2, alpha = true, antialias = false, onState } = options;

  let state: GLState | 'idle' = 'idle';
  let renderer: WebGLRenderer | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let near = false;
  let visible = false;
  let losses = 0;
  let generation = 0; // bumps on release, so a slow async setup can tell it's stale
  let width = Math.max(1, host.clientWidth);
  let height = Math.max(1, host.clientHeight);
  let needsForce = false;
  let destroyed = false;

  const setState = (next: GLState) => {
    if (state === next) return;
    state = next;
    onState?.(next);
  };

  function applySize() {
    if (!renderer) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(width, height, false);
    scene.resize(width, height);
    needsForce = true;
  }

  function onContextLost() {
    // Lost by the browser (GPU reset, too many contexts), not by us.
    losses++;
    release();
    if (losses >= MAX_LOSSES) setState('failed');
    else if (near) requestAnimationFrame(acquire);
  }

  async function acquire() {
    if (renderer || destroyed || state === 'failed' || !near) return;
    if (!webglSupported()) return setState('failed');

    const gen = generation;
    canvas = document.createElement('canvas');
    canvas.className = 'gl-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
    try {
      renderer = new WebGLRenderer({ canvas, alpha, antialias, premultipliedAlpha: true, powerPreference: 'default' });
    } catch (err) {
      console.warn('WebGL view: could not create a context', err);
      canvas = null;
      return setState('failed');
    }
    renderer.setClearColor(0x000000, 0);
    canvas.addEventListener('webglcontextlost', onContextLost);

    try {
      await scene.setup(renderer);
    } catch (err) {
      console.warn('WebGL view: setup failed', err);
      if (gen === generation) release();
      return setState('failed');
    }
    if (gen !== generation || destroyed) return; // released or destroyed while setting up

    host.append(canvas);
    applySize();
    // Draw before the canvas is shown, so it never flashes empty.
    scene.frame(gsap.ticker.time, 16, true);
    needsForce = false;
    setState('ready');
  }

  function release() {
    generation++;
    if (!renderer) return;
    canvas?.removeEventListener('webglcontextlost', onContextLost);
    try {
      scene.teardown();
    } catch (err) {
      console.warn('WebGL view: teardown failed', err);
    }
    renderer.dispose();
    renderer.forceContextLoss(); // free the context now instead of at garbage collection
    canvas?.remove();
    renderer = null;
    canvas = null;
    if (state === 'ready') setState('released');
  }

  // Hold a context while within one screen height of the viewport.
  const nearObserver = new IntersectionObserver(
    ([entry]) => {
      near = entry.isIntersecting;
      if (near) acquire();
      else release();
    },
    { rootMargin: '100% 0px 100% 0px' },
  );
  // Only draw while actually on screen.
  const visibleObserver = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
  });
  nearObserver.observe(host);
  visibleObserver.observe(host);

  const resizeObserver = new ResizeObserver(([entry]) => {
    width = Math.max(1, Math.round(entry.contentRect.width));
    height = Math.max(1, Math.round(entry.contentRect.height));
    applySize();
  });
  resizeObserver.observe(host);

  const stopFrame = onFrame((time, delta) => {
    if (!renderer || !visible || state !== 'ready') return;
    const force = needsForce;
    needsForce = false;
    scene.frame(time, delta, force);
  });

  return {
    get state() {
      return state;
    },
    get canvas() {
      return canvas;
    },
    destroy() {
      destroyed = true;
      stopFrame();
      nearObserver.disconnect();
      visibleObserver.disconnect();
      resizeObserver.disconnect();
      release();
    },
  };
}
