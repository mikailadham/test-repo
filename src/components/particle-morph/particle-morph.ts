import { gsap } from 'gsap';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  PerspectiveCamera,
  Points,
  ShaderMaterial,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { usePointer } from '../../lib/pointer';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { createGLView, webglSupported, type GLView } from '../../lib/gl/view';
import { onFrame } from '../../lib/loop';
import { soundScope } from '../../lib/sound';
import { BOX_H, BOX_W, sampleShape, shapeLabel, type SampledShape, type ShapeSpec } from './shapes';
import './particle-morph.css';

export interface ParticleMorphOptions {
  /** The shapes, in order. */
  shapes: ShapeSpec[];
  /** Number of particles. 0 picks for the device: 36,000, or 12,000 on phones. */
  count: number;
  /** Seconds for one morph. */
  duration: number;
  /** Seconds between shapes when playing by itself. 0 = only on request. Stops after the first click. */
  autoplay: number;
  /** Particle size (in scene units; the shapes are about 3.4 wide). */
  size: number;
  /** How far particles fly out mid-morph (0–1). */
  swirl: number;
  /** How strongly the cursor pushes particles away (0–1). */
  repel: number;
  /** Particles drift gently and the shape sways while idle. Needs a frame loop while on screen. */
  float: boolean;
  maxDpr: number;
  onChange?: (index: number) => void;
}

export const defaults: ParticleMorphOptions = {
  shapes: [],
  count: 0,
  duration: 2,
  autoplay: 0,
  size: 0.016,
  swirl: 0.6,
  repel: 0.5,
  float: true,
  maxDpr: 2,
};

export interface ParticleMorphInstance {
  /** Morph to shape `index`. */
  show(index: number): void;
  readonly index: number;
  destroy(): void;
}

const FOV = 35;

const vertexShader = /* glsl */ `
uniform float uProgress;
uniform float uTime;
uniform float uSwirl;
uniform float uFloat;
uniform float uSize;
uniform float uScale;
uniform vec3 uMouse;
uniform float uRepel;
attribute vec3 aTo;
attribute vec3 aColor;
attribute vec3 aColorTo;
attribute vec4 aRand;
varying vec3 vColor;
const float PI = 3.141592653589793;
void main() {
  // Each particle starts a little later than the last, left to right with some randomness.
  float delay = mix(aRand.x, clamp(aTo.x / ${BOX_W.toFixed(1)} + 0.5, 0.0, 1.0), 0.45) * 0.4;
  float t = clamp((uProgress - delay) / 0.6, 0.0, 1.0);
  t = t * t * (3.0 - 2.0 * t);
  vec3 pos = mix(position, aTo, t);

  // Fly apart and swirl, most at the halfway point.
  float mid = sin(t * PI);
  vec3 seed = aRand.yzw * 6.2831;
  vec3 swirl = vec3(
    sin(pos.y * 2.3 + uTime * 1.3 + seed.x),
    sin(pos.z * 2.1 + uTime * 1.1 + seed.y),
    sin(pos.x * 2.7 + uTime * 1.7 + seed.z)
  );
  pos += (swirl * 0.55 + normalize(pos + 0.0001) * 0.35) * mid * uSwirl;

  // Gentle drift while idle.
  pos += vec3(sin(uTime * 0.7 + seed.x), cos(uTime * 0.9 + seed.y), sin(uTime * 0.5 + seed.z)) * 0.012 * uFloat;

  vec4 world = modelMatrix * vec4(pos, 1.0);
  // Push away from the cursor.
  vec3 away = world.xyz - uMouse;
  float push = exp(-dot(away.xy, away.xy) * 9.0) * uRepel;
  world.xyz += normalize(away + vec3(0.0, 0.0, 0.0001)) * push * 0.35;

  vec4 mv = viewMatrix * world;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.6 + aRand.w * 0.8) * uScale / -mv.z;
  vColor = mix(aColor, aColorTo, t);
}
`;

const fragmentShader = /* glsl */ `
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = 1.0 - smoothstep(0.15, 0.5, d);
  if (a <= 0.0) discard;
  a *= 0.85;
  gl_FragColor = vec4(vColor * a, a);
}
`;

/**
 * Expects `<figure><div class="pm-stage"></div>…</figure>`, optionally with
 * `.pm-controls button[data-index]` and a `.pm-current` element for the shape's name.
 */
export function mount(el: HTMLElement, options: Partial<ParticleMorphOptions> = {}): ParticleMorphInstance {
  const opts = { ...defaults, ...options };
  if (!opts.shapes.length) throw new Error('particle-morph: no shapes');
  const reduced = prefersReducedMotion();
  const stage = el.querySelector<HTMLElement>('.pm-stage')!;
  const buttons = [...el.querySelectorAll<HTMLButtonElement>('.pm-controls [data-index]')];
  const currentLabel = el.querySelector<HTMLElement>('.pm-current');

  const small = window.matchMedia('(max-width: 700px), (pointer: coarse)').matches;
  const count = opts.count > 0 ? Math.round(opts.count) : small ? 12000 : 36000;
  // Fewer particles: make each one a little bigger so shapes stay solid.
  const size = opts.size * Math.sqrt(36000 / count) * (small ? 0.85 : 1);

  // Shapes are sampled once each, the first right away, the rest in the background.
  const samples = new Map<number, Promise<SampledShape>>();
  const sample = (i: number) => {
    if (!samples.has(i)) samples.set(i, sampleShape(opts.shapes[i], count));
    return samples.get(i)!;
  };

  // Particle data on the CPU, kept across WebGL contexts.
  const from = new Float32Array(count * 3);
  const to = new Float32Array(count * 3);
  const fromColor = new Float32Array(count * 3);
  const toColor = new Float32Array(count * 3);
  const rand = new Float32Array(count * 4);
  for (let i = 0; i < rand.length; i++) rand[i] = Math.random();

  const state = { progress: 0 };
  let index = -1; // shape shown (or being morphed to)
  let target = 0;
  let morphing = false;
  let pending: number | null = null;
  let userPicked = false;
  let autoTime = 0;
  let tween: gsap.core.Tween | null = null;
  let destroyed = false;
  let redraw2d: (() => void) | null = null;
  let stop2d: (() => void) | null = null;

  // Sound: a shimmer each time the particles leave one shape for the next, with a fine hiss
  // of dust that swells while they're furthest apart. Reduced motion swaps shapes: a short sparkle.
  const sound = soundScope();
  const dust = sound.noise({ color: 'white', gain: 0, filter: { type: 'highpass', freq: 5200, q: 0.4 } });
  let pushHiss = 0; // the cursor shoving particles, set by the view
  let pushAt = -1;
  const stopDust = onFrame((time) => {
    const spread = morphing ? Math.sin(Math.PI * state.progress) * opts.swirl : 0;
    const push = time - pushAt < 0.2 ? pushHiss : 0;
    dust.set({ gain: Math.min(0.05, spread * 0.05 + push * 0.025) });
  });

  function setButtons(i: number) {
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.index) === i)));
    if (currentLabel) currentLabel.textContent = shapeLabel(opts.shapes[i]);
    el.dataset.shape = String(i);
  }

  async function show(i: number) {
    i = ((i % opts.shapes.length) + opts.shapes.length) % opts.shapes.length;
    target = i;
    setButtons(i);
    opts.onChange?.(i);
    const shape = await sample(i);
    if (destroyed || target !== i) return; // a later request won
    if (morphing) {
      pending = i;
      return;
    }
    start(i, shape);
  }

  function start(i: number, shape: SampledShape) {
    if (i === index) return;
    const first = index < 0;
    index = i;
    to.set(shape.positions);
    toColor.set(shape.colors);
    if (!first && reduced) sound.play('components/shimmer', { gain: 0.14, rate: 1.1, vary: 0.04 });
    else if (!first) {
      // One shimmer as the particles lift off, a lighter one as they land.
      sound.play('components/shimmer', { gain: 0.26, rate: 0.85, vary: 0.04 });
      sound.play('components/shimmer', { gain: 0.14, rate: 1.15, vary: 0.04, delay: opts.duration * 0.8 });
    }
    if (first || reduced) {
      // Appear in place (reduced motion: switch without the morph).
      from.set(to);
      fromColor.set(toColor);
      state.progress = 0;
      markDirty();
      return;
    }
    morphing = true;
    el.dataset.morphing = '';
    markDirty();
    tween = gsap.fromTo(
      state,
      { progress: 0 },
      {
        progress: 1,
        duration: opts.duration,
        ease: 'none',
        onComplete: () => {
          from.set(to);
          fromColor.set(toColor);
          state.progress = 0;
          morphing = false;
          tween = null;
          delete el.dataset.morphing;
          markDirty();
          if (pending !== null && pending !== index) {
            const next = pending;
            pending = null;
            sample(next).then((s) => !destroyed && target === next && start(next, s));
          }
          pending = null;
        },
      },
    );
  }

  // ---- WebGL -------------------------------------------------------------
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 50);
  const pointer = usePointer();
  const mouse = new Vector3(0, 0, 100);
  let repel = 0;
  let sway = { x: 0, y: 0 };
  let geometry: BufferGeometry | null = null;
  let material: ShaderMaterial | null = null;
  let points: Points | null = null;
  let renderer: WebGLRenderer | null = null;
  let dirty = true;

  function markDirty() {
    dirty = true;
    const g = geometry;
    if (g) {
      (['position', 'aTo', 'aColor', 'aColorTo'] as const).forEach((name) => (g.getAttribute(name).needsUpdate = true));
    }
    redraw2d?.();
  }

  let view: GLView | null = null;
  if (webglSupported()) {
    view = createGLView(
      stage,
      {
        setup(r) {
          renderer = r;
          geometry = new BufferGeometry();
          geometry.setAttribute('position', new BufferAttribute(from, 3));
          geometry.setAttribute('aTo', new BufferAttribute(to, 3));
          geometry.setAttribute('aColor', new BufferAttribute(fromColor, 3));
          geometry.setAttribute('aColorTo', new BufferAttribute(toColor, 3));
          geometry.setAttribute('aRand', new BufferAttribute(rand, 4));
          material = new ShaderMaterial({
            vertexShader,
            fragmentShader,
            transparent: true,
            depthWrite: false,
            depthTest: false,
            blending: AdditiveBlending,
            premultipliedAlpha: true,
            uniforms: {
              uProgress: { value: 0 },
              uTime: { value: 0 },
              uSwirl: { value: reduced ? 0 : opts.swirl },
              uFloat: { value: opts.float && !reduced ? 1 : 0 },
              uSize: { value: size },
              uScale: { value: 1 },
              uMouse: { value: mouse },
              uRepel: { value: 0 },
            },
          });
          points = new Points(geometry, material);
          points.frustumCulled = false;
          dirty = true;
        },
        resize(w, h) {
          camera.aspect = w / h;
          const tan = Math.tan((FOV * Math.PI) / 360);
          // Far enough back that the shape box (plus room to swirl) fits either way.
          const distance = Math.max((BOX_H * 0.62) / tan, (BOX_W * 0.62) / (tan * camera.aspect));
          camera.position.set(0, 0, distance);
          camera.updateProjectionMatrix();
          if (material && renderer) {
            material.uniforms.uScale.value = (h * renderer.getPixelRatio()) / (2 * tan);
          }
          dirty = true;
        },
        frame(time, deltaMs, force) {
          if (!renderer || !material || !points) return;
          const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
          const live = !reduced;

          // Cursor (or a finger that's down) over the stage pushes particles away.
          const rect = stage.getBoundingClientRect();
          const p = pointer.state;
          const u = (p.x - rect.left) / rect.width;
          const v = (p.y - rect.top) / rect.height;
          const inside = p.active && (p.type !== 'touch' || p.pressed) && u >= 0 && u <= 1 && v >= 0 && v <= 1;
          const k = 1 - Math.exp(-dt * 6);
          const repelTarget = inside && live ? opts.repel : 0;
          const repelBefore = repel;
          repel += (repelTarget - repel) * k;
          pushHiss = inside ? repel * Math.min(1, p.speed / 1500) : 0;
          pushAt = time;
          if (Math.abs(repel - repelTarget) < 0.002) repel = repelTarget;
          if (inside) {
            const tan = Math.tan((FOV * Math.PI) / 360);
            const d = camera.position.z;
            mouse.set((u * 2 - 1) * tan * camera.aspect * d, (1 - v * 2) * tan * d, 0);
          }

          // Slow sway, leaning a little toward the cursor.
          if (live && opts.float) {
            const tx = Math.sin(time * 0.25) * 0.3 + (inside ? (u - 0.5) * 0.5 : 0);
            const ty = inside ? (v - 0.5) * 0.25 : Math.sin(time * 0.19) * 0.06;
            sway = { x: sway.x + (tx - sway.x) * k, y: sway.y + (ty - sway.y) * k };
            points.rotation.set(sway.y, sway.x, 0);
          }

          // Autoplay, only while on screen and until the user picks a shape.
          if (opts.autoplay > 0 && !userPicked && !morphing && index >= 0) {
            autoTime += dt;
            if (autoTime >= opts.autoplay) {
              autoTime = 0;
              show(index + 1);
            }
          }

          const moving = morphing || repel !== repelBefore || repel > 0 || (live && opts.float);
          if (!(moving || dirty || force)) return;
          dirty = false;
          const uniforms = material.uniforms;
          uniforms.uProgress.value = state.progress;
          uniforms.uTime.value = time;
          uniforms.uRepel.value = repel;
          renderer.render(points, camera);
        },
        teardown() {
          geometry?.dispose();
          material?.dispose();
          geometry = null;
          material = null;
          points = null;
          renderer = null;
        },
      },
      {
        maxDpr: opts.maxDpr,
        onState(s) {
          el.dataset.gl = s;
          if (s === 'failed') start2d();
        },
      },
    );
  } else {
    start2d();
  }

  // ---- No WebGL: a still drawing of the shape -------------------------
  function start2d() {
    if (stop2d) return;
    el.dataset.gl = 'failed';
    const canvas = document.createElement('canvas');
    canvas.className = 'pm-still';
    canvas.setAttribute('aria-hidden', 'true');
    stage.append(canvas);
    const ctx = canvas.getContext('2d')!;
    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const scale = Math.min(w / (BOX_W * 1.15), h / (BOX_H * 1.15));
      const n = Math.min(count, 14000);
      ctx.globalAlpha = 0.85;
      for (let k = 0; k < n; k++) {
        const r = Math.round(fromColor[k * 3] * 255);
        const g = Math.round(fromColor[k * 3 + 1] * 255);
        const b = Math.round(fromColor[k * 3 + 2] * 255);
        ctx.fillStyle = `rgb(${r} ${g} ${b})`;
        ctx.fillRect(w / 2 + from[k * 3] * scale, h / 2 - from[k * 3 + 1] * scale, 1.6, 1.6);
      }
    };
    redraw2d = () => requestAnimationFrame(draw);
    const ro = new ResizeObserver(() => redraw2d?.());
    ro.observe(stage);
    redraw2d();
    stop2d = () => {
      ro.disconnect();
      canvas.remove();
      redraw2d = null;
    };
  }

  // ---- Controls -------------------------------------------------------
  const onClick = (e: MouseEvent) => {
    const button = (e.target as HTMLElement).closest<HTMLButtonElement>('.pm-controls [data-index]');
    if (!button) return;
    userPicked = true;
    show(Number(button.dataset.index));
  };
  el.addEventListener('click', onClick);
  buttons.forEach((b) => (b.disabled = false));

  // Sample the first shape now and the rest one at a time when the browser is idle.
  const idle = (cb: () => void) =>
    'requestIdleCallback' in window ? requestIdleCallback(cb, { timeout: 1500 }) : setTimeout(cb, 200);
  const sampleRest = (i: number) => {
    if (destroyed || i >= opts.shapes.length) return;
    sample(i).finally(() => idle(() => sampleRest(i + 1)));
  };
  show(0).then(() => idle(() => sampleRest(1)));
  el.dataset.mounted = '';

  return {
    show(i: number) {
      userPicked = true;
      show(i);
    },
    get index() {
      return target;
    },
    destroy() {
      destroyed = true;
      tween?.kill();
      stopDust();
      sound.dispose();
      el.removeEventListener('click', onClick);
      view?.destroy();
      stop2d?.();
      pointer.release();
      buttons.forEach((b) => (b.disabled = true));
      delete el.dataset.morphing;
      delete el.dataset.gl;
      delete el.dataset.shape;
      delete el.dataset.mounted;
    },
  };
}
