import { gsap } from 'gsap';
import { onFrame } from '../loop';

/**
 * A small WebGL 2 runner for full-screen fragment shaders, without Three.js.
 *
 * Backgrounds are one shader over the whole box, so they don't need a scene graph:
 * this compiles a fragment shader, draws one triangle that covers the canvas, and
 * sets uniforms by name. Two ways to use it:
 *
 * - `renderStill()`: draw once with one context shared by the whole page, and copy
 *   the result into an ordinary canvas. The GPU is free again straight away, so a page
 *   can show any number of still backgrounds with a single WebGL context.
 * - `createShaderView()`: a live canvas inside an element, which holds its own context
 *   only while the element is near the screen and draws only while it's on screen.
 *
 * Every fragment shader gets `uResolution` (CSS pixels), `uDpr`, `uTime` (seconds),
 * `uSeed` and `uPointer` (CSS pixels from the top left; z is how strongly it's pressing),
 * plus `vUv` (0–1, y up). Write `outColor`. See `glsl.ts` for the shared helpers.
 */

const VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
out vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

/** A texture input: an image, a canvas, or a render target from `createTarget()`. */
export interface TextureSpec {
  image?: TexImageSource;
  target?: RenderTarget;
  wrap?: 'repeat' | 'clamp' | 'mirror';
  filter?: 'linear' | 'nearest';
  /** Bump when the image's pixels changed, to upload them again. */
  version?: number;
}

export type UniformValue = number | boolean | readonly number[] | Float32Array | TextureSpec;
export type Uniforms = Record<string, UniformValue>;

export interface RenderTarget {
  readonly width: number;
  readonly height: number;
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
}

interface UniformInfo {
  location: WebGLUniformLocation;
  type: number;
  size: number;
}

interface ProgramInfo {
  program: WebGLProgram;
  uniforms: Map<string, UniformInfo>;
}

/** Wraps one WebGL 2 context. */
export class ShaderRunner {
  readonly gl: WebGL2RenderingContext;
  readonly canvas: HTMLCanvasElement;
  private programs = new Map<string, ProgramInfo>();
  private textures = new WeakMap<object, { texture: WebGLTexture; version: number; key: string }>();
  private ownedTextures: WebGLTexture[] = [];
  private targets: RenderTarget[] = [];
  private vao: WebGLVertexArrayObject;
  private buffer: WebGLBuffer;
  readonly floatTargets: boolean;

  constructor(canvas: HTMLCanvasElement, attributes: WebGLContextAttributes = {}) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: 'default',
      ...attributes,
    });
    if (!gl) throw new Error('WebGL 2 is not available');
    this.gl = gl;
    this.canvas = canvas;
    this.floatTargets = !!gl.getExtension('EXT_color_buffer_float');
    this.vao = gl.createVertexArray()!;
    this.buffer = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  /** Largest canvas side this context can draw. */
  get maxSize() {
    const dims = this.gl.getParameter(this.gl.MAX_VIEWPORT_DIMS) as Int32Array;
    return Math.min(4096, dims[0], dims[1]);
  }

  setSize(width: number, height: number) {
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  private program(fragment: string): ProgramInfo {
    const cached = this.programs.get(fragment);
    if (cached) return cached;
    const { gl } = this;
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        const log = gl.getShaderInfoLog(shader);
        const numbered = source
          .split('\n')
          .map((line, i) => `${i + 1}: ${line}`)
          .join('\n');
        throw new Error(`Shader did not compile: ${log}\n${numbered}`);
      }
      return shader;
    };
    const program = gl.createProgram()!;
    const vs = compile(gl.VERTEX_SHADER, VERTEX);
    const fs = compile(gl.FRAGMENT_SHADER, fragment);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.bindAttribLocation(program, 0, 'aPosition');
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`Shader did not link: ${gl.getProgramInfoLog(program)}`);
    }
    const uniforms = new Map<string, UniformInfo>();
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(program, i);
      if (!info) continue;
      const name = info.name.replace(/\[0\]$/, '');
      const location = gl.getUniformLocation(program, info.name);
      if (location) uniforms.set(name, { location, type: info.type, size: info.size });
    }
    const made = { program, uniforms };
    this.programs.set(fragment, made);
    return made;
  }

  /** Upload (or reuse) a texture for an image or canvas. */
  private texture(spec: TextureSpec): WebGLTexture {
    const { gl } = this;
    if (spec.target) {
      this.applySampling(spec.target.texture, spec);
      return spec.target.texture;
    }
    const image = spec.image!;
    const version = spec.version ?? 0;
    const key = `${spec.wrap ?? 'clamp'}/${spec.filter ?? 'linear'}`;
    const cached = this.textures.get(image);
    if (cached && cached.version === version && cached.key === key) return cached.texture;
    const texture = cached?.texture ?? gl.createTexture()!;
    if (!cached) this.ownedTextures.push(texture);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    this.applySampling(texture, spec);
    this.textures.set(image, { texture, version, key });
    return texture;
  }

  private applySampling(texture: WebGLTexture, spec: TextureSpec) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const wrap = spec.wrap === 'repeat' ? gl.REPEAT : spec.wrap === 'mirror' ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE;
    const filter = spec.filter === 'nearest' ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  }

  /** A texture you can draw into, for simulations. Half-float when the GPU allows it. */
  createTarget(width: number, height: number): RenderTarget {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (this.floatTargets) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const framebuffer = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const target = { width, height, texture, framebuffer };
    this.targets.push(target);
    return target;
  }

  /**
   * Draw `fragment` over the whole canvas (or into `target`). `size` is the box in CSS
   * pixels the shader should think it covers; the canvas or target may be bigger (dpr).
   */
  draw(fragment: string, uniforms: Uniforms, size: { width: number; height: number }, target?: RenderTarget) {
    const { gl } = this;
    if (gl.isContextLost()) return;
    const { program, uniforms: slots } = this.program(fragment);
    const pixelWidth = target ? target.width : this.canvas.width;
    const pixelHeight = target ? target.height : this.canvas.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.framebuffer : null);
    gl.viewport(0, 0, pixelWidth, pixelHeight);
    gl.useProgram(program);
    gl.bindVertexArray(this.vao);
    const all: Uniforms = {
      uResolution: [size.width, size.height],
      uDpr: pixelWidth / size.width,
      uTime: 0,
      uSeed: 0,
      uPointer: [-1e4, -1e4, 0],
      ...uniforms,
    };
    let unit = 0;
    for (const [name, slot] of slots) {
      const value = all[name];
      if (value === undefined) continue;
      unit = this.setUniform(slot, value, unit);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private setUniform(slot: UniformInfo, value: UniformValue, unit: number): number {
    const { gl } = this;
    const { location, type } = slot;
    if (typeof value === 'object' && !Array.isArray(value) && !(value instanceof Float32Array)) {
      // Select the unit first: uploading binds the texture to whichever unit is active, and
      // must not displace a texture an earlier uniform of this draw bound there.
      gl.activeTexture(gl.TEXTURE0 + unit);
      const texture = this.texture(value as TextureSpec);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(location, unit);
      return unit + 1;
    }
    const v = typeof value === 'boolean' ? (value ? 1 : 0) : value;
    const list = typeof v === 'number' ? [v] : Array.from(v as ArrayLike<number>);
    switch (type) {
      case gl.FLOAT:
        gl.uniform1fv(location, list);
        break;
      case gl.FLOAT_VEC2:
        gl.uniform2fv(location, list);
        break;
      case gl.FLOAT_VEC3:
        gl.uniform3fv(location, list);
        break;
      case gl.FLOAT_VEC4:
        gl.uniform4fv(location, list);
        break;
      case gl.INT:
      case gl.BOOL:
        gl.uniform1iv(location, list.map(Math.round));
        break;
      default:
        throw new Error(`Unsupported uniform type ${type}`);
    }
    return unit;
  }

  /** Free every texture and target made so far (stills keep nothing between draws). */
  freeResources() {
    const { gl } = this;
    for (const texture of this.ownedTextures) gl.deleteTexture(texture);
    for (const target of this.targets) {
      gl.deleteTexture(target.texture);
      gl.deleteFramebuffer(target.framebuffer);
    }
    this.ownedTextures = [];
    this.targets = [];
    this.textures = new WeakMap();
  }

  dispose() {
    const { gl } = this;
    for (const { program } of this.programs.values()) gl.deleteProgram(program);
    for (const texture of this.ownedTextures) gl.deleteTexture(texture);
    for (const target of this.targets) {
      gl.deleteTexture(target.texture);
      gl.deleteFramebuffer(target.framebuffer);
    }
    gl.deleteBuffer(this.buffer);
    gl.deleteVertexArray(this.vao);
    this.programs.clear();
    this.ownedTextures = [];
    this.targets = [];
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

let webgl2: boolean | null = null;

/** True if this browser can make a WebGL 2 context. Checked once. */
export function webgl2Supported(): boolean {
  if (webgl2 === null) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      webgl2 = !!gl;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      webgl2 = false;
    }
  }
  return webgl2;
}

// ---- Stills, with one shared context ----------------------------------------------

let shared: ShaderRunner | null = null;

function sharedRunner(): ShaderRunner {
  if (shared && !shared.gl.isContextLost()) return shared;
  if (!webgl2Supported()) throw new Error('WebGL 2 is not available');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  shared = new ShaderRunner(canvas, { preserveDrawingBuffer: true, alpha: true });
  canvas.addEventListener('webglcontextlost', () => {
    shared = null;
  });
  return shared;
}

/** Pixel size for a box, capped so neither side passes `max`. */
export function pixelSize(width: number, height: number, dpr: number, max = 4096) {
  let scale = dpr;
  const longest = Math.max(width, height) * scale;
  if (longest > max) scale *= max / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Draw a shader once at `width` × `height` CSS pixels (times `dpr`) and return it as an
 * ordinary 2D canvas. Uses one WebGL context for the whole page, so stills are free once drawn.
 * `passes` runs first, for shaders that draw into targets before the final picture.
 */
export function renderStill(
  fragment: string,
  uniforms: Uniforms,
  width: number,
  height: number,
  dpr = 1,
  passes?: (runner: ShaderRunner) => Uniforms | void,
): HTMLCanvasElement {
  const runner = sharedRunner();
  const px = pixelSize(width, height, dpr, runner.maxSize);
  runner.setSize(px.width, px.height);
  const extra = passes?.(runner) ?? {};
  runner.draw(fragment, { ...uniforms, ...extra }, { width, height });
  const out = document.createElement('canvas');
  out.width = px.width;
  out.height = px.height;
  out.getContext('2d')!.drawImage(runner.canvas, 0, 0);
  // Pictures and targets were for this still only: don't keep them on the GPU.
  runner.freeResources();
  return out;
}

// ---- Live views -------------------------------------------------------------------

export interface ShaderScene {
  /** Load textures and make targets. Runs for each new context. */
  setup?(runner: ShaderRunner): void | Promise<void>;
  /** Draw a frame. `size` is the canvas box in CSS pixels. */
  draw(runner: ShaderRunner, time: number, deltaMs: number, size: { width: number; height: number }): void;
  /** Keep drawing every frame while this is true. Otherwise only after `requestDraw()`. */
  animating?(): boolean;
  /** Free what setup made. The runner frees its own programs and textures. */
  teardown?(): void;
}

export interface ShaderView {
  readonly state: 'idle' | 'ready' | 'released' | 'failed';
  readonly canvas: HTMLCanvasElement | null;
  requestDraw(): void;
  destroy(): void;
}

export interface ShaderViewOptions {
  maxDpr?: number;
  alpha?: boolean;
  onState?(state: 'ready' | 'released' | 'failed'): void;
}

/**
 * A live shader canvas that covers `host`. Holds a context only while `host` is within one
 * screen of the viewport, draws only while it's on screen, and only when the scene asks.
 */
export function createShaderView(host: HTMLElement, scene: ShaderScene, options: ShaderViewOptions = {}): ShaderView {
  const { maxDpr = 2, alpha = false, onState } = options;
  let state: ShaderView['state'] = 'idle';
  let runner: ShaderRunner | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let near = false;
  let visible = false;
  let losses = 0;
  let generation = 0;
  let width = Math.max(1, host.clientWidth);
  let height = Math.max(1, host.clientHeight);
  let dirty = true;
  let destroyed = false;

  const setState = (next: 'ready' | 'released' | 'failed') => {
    if (state === next) return;
    state = next;
    onState?.(next);
  };

  function applySize() {
    if (!runner || !canvas) return;
    const px = pixelSize(width, height, Math.min(window.devicePixelRatio || 1, maxDpr), runner.maxSize);
    runner.setSize(px.width, px.height);
    dirty = true;
  }

  function onLost(e: Event) {
    e.preventDefault();
    losses++;
    release();
    if (losses >= 2) setState('failed');
    else if (near) requestAnimationFrame(acquire);
  }

  async function acquire() {
    if (runner || destroyed || state === 'failed' || !near) return;
    if (!webgl2Supported()) return setState('failed');
    const gen = generation;
    canvas = document.createElement('canvas');
    canvas.className = 'shader-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
    try {
      runner = new ShaderRunner(canvas, { alpha });
      canvas.addEventListener('webglcontextlost', onLost);
      applySize();
      await scene.setup?.(runner);
    } catch (err) {
      console.warn('Shader view: setup failed', err);
      if (gen === generation) release();
      return setState('failed');
    }
    if (gen !== generation || destroyed) return;
    host.append(canvas);
    try {
      scene.draw(runner, gsap.ticker.time, 16, { width, height });
    } catch (err) {
      console.warn('Shader view: draw failed', err);
      release();
      return setState('failed');
    }
    dirty = false;
    setState('ready');
  }

  function release() {
    generation++;
    if (!runner) return;
    canvas?.removeEventListener('webglcontextlost', onLost);
    try {
      scene.teardown?.();
    } catch (err) {
      console.warn('Shader view: teardown failed', err);
    }
    runner.dispose();
    canvas?.remove();
    runner = null;
    canvas = null;
    if (state === 'ready') setState('released');
  }

  const nearObserver = new IntersectionObserver(
    ([entry]) => {
      near = entry.isIntersecting;
      if (near) acquire();
      else release();
    },
    { rootMargin: '100% 0px 100% 0px' },
  );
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
    if (!runner || !visible || state !== 'ready') return;
    if (!dirty && !scene.animating?.()) return;
    dirty = false;
    scene.draw(runner, time, delta, { width, height });
  });

  return {
    get state() {
      return state;
    },
    get canvas() {
      return canvas;
    },
    requestDraw() {
      dirty = true;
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
