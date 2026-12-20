import { gsap } from 'gsap';
import {
  Camera,
  Color,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoColorSpace,
  ShaderMaterial,
  Texture,
  UnsignedByteType,
  Vector2,
  Vector4,
  WebGLRenderTarget,
  type BufferGeometry,
  type WebGLRenderer,
} from 'three';
import { usePointer } from '../../lib/pointer';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { createGLView, webglSupported, type GLView } from '../../lib/gl/view';
import { coverUv, fullScreenTriangle, simplexNoise2D } from '../../lib/gl/utils';
import { onFrame } from '../../lib/loop';
import { soundScope } from '../../lib/sound';
import './liquid-cursor-reveal.css';

export interface LiquidRevealOptions {
  /** Brush size, as a share of the element's height. */
  radius: number;
  /** Seconds for the trail to close up once the cursor stops. */
  close: number;
  /** How much the edge wobbles (0 = a clean blob). */
  wobble: number;
  /** How much the hidden picture bends at the edge, like looking through a lens (0 = none). */
  lens: number;
  /** A ring of colour along the edge, e.g. `#ff5c39`. Empty for none. */
  rim: string;
  /** Use WebGL. If false, or if WebGL isn't available, a CSS mask follows the pointer instead. */
  webgl: boolean;
  maxDpr: number;
  /** The swap button was used: true when the hidden picture is the one showing. */
  onSwap?: (swapped: boolean) => void;
}

export const defaults: LiquidRevealOptions = {
  radius: 0.21,
  close: 1.1,
  wobble: 0.6,
  lens: 0.5,
  rim: '',
  webgl: true,
  maxDpr: 2,
};

export type RevealTier = 'webgl' | 'css' | 'static';

export interface LiquidRevealInstance {
  readonly tier: RevealTier;
  /** Swap which picture is on top (the trail then shows the other one). */
  swap(): void;
  readonly swapped: boolean;
  destroy(): void;
}

const TRAIL_SIZE = 256;

const passVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// The trail: how "open" each spot is, 0..1. Each step it fades, spreads a little into its
// neighbours (so blobs run together like a liquid), and the brush paints along the cursor's path.
const trailFragment = /* glsl */ `
uniform sampler2D uPrev;
uniform vec2 uFrom;
uniform vec2 uTo;
uniform float uRadius;
uniform float uAspect;
uniform float uDecay;
uniform float uPaint;
uniform float uReset;
uniform vec2 uTexel;
varying vec2 vUv;

float segment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h);
}

void main() {
  if (uReset > 0.5) {
    gl_FragColor = vec4(0.0);
    return;
  }
  float c = texture2D(uPrev, vUv).r;
  float spread = (
    texture2D(uPrev, vUv + vec2(uTexel.x, 0.0)).r +
    texture2D(uPrev, vUv - vec2(uTexel.x, 0.0)).r +
    texture2D(uPrev, vUv + vec2(0.0, uTexel.y)).r +
    texture2D(uPrev, vUv - vec2(0.0, uTexel.y)).r
  ) * 0.25;
  float v = mix(c, spread, 0.35) * uDecay;
  // Ignore the last crumbs, so a closed trail is exactly closed.
  v = v < 0.004 ? 0.0 : v;

  vec2 p = vUv * vec2(uAspect, 1.0);
  float d = segment(p, uFrom * vec2(uAspect, 1.0), uTo * vec2(uAspect, 1.0));
  float brush = (1.0 - smoothstep(uRadius * 0.35, uRadius, d)) * uPaint;
  gl_FragColor = vec4(max(v, brush), 0.0, 0.0, 1.0);
}
`;

const displayFragment = /* glsl */ `
uniform sampler2D uCover;
uniform sampler2D uHidden;
uniform sampler2D uTrail;
uniform vec4 uCoverUv;
uniform vec4 uHiddenUv;
uniform vec2 uTexel;
uniform float uAspect;
uniform float uTime;
uniform float uWobble;
uniform float uLens;
uniform float uSwap;
uniform vec3 uRim;
uniform float uRimOn;
varying vec2 vUv;
${simplexNoise2D}
void main() {
  float t = texture2D(uTrail, vUv).r;
  // Noise only matters near the trail: it makes the edge liquid instead of a soft circle.
  vec2 q = vUv * vec2(uAspect, 1.0);
  float n = snoise(q * 2.6 + vec2(0.0, uTime * 0.4)) * 0.65 + snoise(q * 6.0 - uTime * 0.3) * 0.35;
  float v = t + n * 0.32 * uWobble * smoothstep(0.02, 0.4, t);
  float m = smoothstep(0.46, 0.54, v);

  // The slope of the trail points across the edge: bend the hidden picture along it.
  vec2 g = vec2(
    texture2D(uTrail, vUv + vec2(uTexel.x * 2.0, 0.0)).r - texture2D(uTrail, vUv - vec2(uTexel.x * 2.0, 0.0)).r,
    texture2D(uTrail, vUv + vec2(0.0, uTexel.y * 2.0)).r - texture2D(uTrail, vUv - vec2(0.0, uTexel.y * 2.0)).r
  );
  vec2 bend = g * uLens * 0.25;

  vec3 a = texture2D(uCover, vUv * uCoverUv.xy + uCoverUv.zw).rgb;
  vec3 aBent = texture2D(uCover, (vUv - bend) * uCoverUv.xy + uCoverUv.zw).rgb;
  vec3 b = texture2D(uHidden, (vUv - bend) * uHiddenUv.xy + uHiddenUv.zw).rgb;
  vec3 bFlat = texture2D(uHidden, vUv * uHiddenUv.xy + uHiddenUv.zw).rgb;

  vec3 base = mix(a, bFlat, uSwap);
  vec3 under = mix(b, aBent, uSwap);
  vec3 color = mix(base, under, m);
  float ring = smoothstep(0.41, 0.5, v) * (1.0 - smoothstep(0.5, 0.59, v));
  color = mix(color, uRim, ring * uRimOn);
  gl_FragColor = vec4(color, 1.0);
}
`;

/**
 * Expects:
 *   <div class="lr">              ← el
 *     <img class="lr-cover">      the picture you see
 *     <img class="lr-hidden">     the one underneath, revealed by the cursor
 *     <button class="lr-swap">    optional: swaps them, for keyboards and reduced motion
 */
export function mount(el: HTMLElement, options: Partial<LiquidRevealOptions> = {}): LiquidRevealInstance {
  const opts = { ...defaults, ...options };
  const coverEl = el.querySelector<HTMLImageElement>('.lr-cover');
  const hiddenEl = el.querySelector<HTMLImageElement>('.lr-hidden');
  const swapButton = el.querySelector<HTMLButtonElement>('.lr-swap');
  if (!coverEl || !hiddenEl) throw new Error('liquid-cursor-reveal: expected .lr-cover and .lr-hidden images');
  const cover: HTMLImageElement = coverEl;
  const hidden: HTMLImageElement = hiddenEl;

  let tier: RevealTier = 'static';
  let swapped = false;
  let stopTier: (() => void) | null = null;
  /** The active tier's reaction to a swap. */
  let onSwapTier: (() => void) | null = null;

  // Sound: water trailing the cursor (faster, louder and brighter), a splash for a tap, and a
  // slosh when the two pictures swap. With reduced motion only the swap makes a sound.
  const sound = soundScope();
  const reducedMotion = prefersReducedMotion();
  const water = reducedMotion
    ? null
    : sound.loop('components/water-loop', { gain: 0, filter: { type: 'lowpass', freq: 800, q: 0.5 } });
  let trail = 0; // 0–1, set by the tier while it draws
  let trailAt = -1;
  const stopSound = water
    ? onFrame((time) => {
        const level = time - trailAt < 0.2 ? trail : 0;
        water.set({
          gain: level < 0.01 ? 0 : level * 0.36,
          rate: 0.95 + level * 0.25,
          filter: { freq: 600 + level * 3600 },
        });
      })
    : () => {};
  const splashSound = () =>
    sound.play(['components/water-drop-1', 'components/water-drop-2', 'components/water-drop-3'], {
      gain: 0.32,
      rate: 0.9,
      vary: 0.12,
      throttle: 60,
    });

  const setTier = (next: RevealTier) => {
    tier = next;
    el.dataset.tier = next;
  };

  function swap() {
    sound.play(['components/water-drop-1', 'components/water-drop-2'], {
      gain: reducedMotion ? 0.12 : 0.22,
      rate: reducedMotion ? 1 : 0.7,
      vary: 0.05,
    });
    swapped = !swapped;
    el.toggleAttribute('data-swapped', swapped);
    swapButton?.setAttribute('aria-pressed', String(swapped));
    onSwapTier?.();
    opts.onSwap?.(swapped);
  }
  swapButton?.addEventListener('click', swap);

  if (reducedMotion)
    setTier('static'); // the button crossfades; nothing follows the cursor
  else if (opts.webgl && webglSupported()) startWebGL();
  else startCss();
  el.dataset.mounted = '';

  // ---- WebGL: a liquid trail -------------------------------------------------------------
  function startWebGL() {
    setTier('webgl');
    const pointer = usePointer();
    const camera = new Camera();
    const brush = { x: 0.5, y: 0.5, px: 0.5, py: 0.5, inside: false };
    const swapState = { v: swapped ? 1 : 0 };
    let splash = 0;
    let hotUntil = -1;
    let wasHot = false;
    let aspect = 1;

    let renderer: WebGLRenderer | null = null;
    let textures: Texture[] = [];
    let targets: WebGLRenderTarget[] = [];
    let geometry: BufferGeometry | null = null;
    let trailMaterial: ShaderMaterial | null = null;
    let displayMaterial: ShaderMaterial | null = null;
    let trailMesh: Mesh | null = null;
    let displayMesh: Mesh | null = null;

    const heat = (seconds: number) => (hotUntil = Math.max(hotUntil, gsap.ticker.time + seconds));

    function resetTrail() {
      if (!renderer || !trailMaterial || !trailMesh) return;
      trailMaterial.uniforms.uReset.value = 1;
      trailMaterial.uniforms.uPrev.value = null;
      for (const target of targets) {
        renderer.setRenderTarget(target);
        renderer.render(trailMesh, camera);
      }
      trailMaterial.uniforms.uReset.value = 0;
      renderer.setRenderTarget(null);
    }

    function stepTrail(dt: number, paint: number, radius: number) {
      if (!renderer || !trailMaterial || !trailMesh) return;
      const u = trailMaterial.uniforms;
      u.uPrev.value = targets[0].texture;
      u.uFrom.value.set(brush.px, brush.py);
      u.uTo.value.set(brush.x, brush.y);
      u.uRadius.value = radius;
      u.uPaint.value = paint;
      // A fully painted spot drops below the edge (50%) after about 0.6 × close seconds,
      // and the last of the trail is gone at about `close`.
      u.uDecay.value = Math.pow(0.01, dt / (opts.close * 4));
      renderer.setRenderTarget(targets[1]);
      renderer.render(trailMesh, camera);
      renderer.setRenderTarget(null);
      targets.reverse();
    }

    function draw(time: number) {
      if (!renderer || !displayMaterial || !displayMesh) return;
      const u = displayMaterial.uniforms;
      u.uTrail.value = targets[0].texture;
      u.uTime.value = time;
      u.uSwap.value = swapState.v;
      renderer.render(displayMesh, camera);
    }

    onSwapTier = () => {
      gsap.to(swapState, { v: swapped ? 1 : 0, duration: 0.7, ease: 'power2.inOut', overwrite: true });
      heat(0.8);
    };

    // A tap or click leaves a splash that closes up again.
    const onDown = (e: PointerEvent) => {
      if ((e.target as Element).closest('button, a')) return;
      splash = 1;
      splashSound();
      heat(opts.close * 2.5);
    };
    el.addEventListener('pointerdown', onDown);

    const view: GLView = createGLView(
      el,
      {
        async setup(r) {
          await Promise.all([cover.decode(), hidden.decode()]);
          renderer = r;
          textures = [cover, hidden].map((img) => {
            const t = new Texture(img);
            t.colorSpace = NoColorSpace;
            t.needsUpdate = true;
            return t;
          });
          const ext = r.extensions;
          const floatOk = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float');
          targets = [0, 1].map(
            () =>
              new WebGLRenderTarget(TRAIL_SIZE, TRAIL_SIZE, {
                type: floatOk ? HalfFloatType : UnsignedByteType,
                minFilter: LinearFilter,
                magFilter: LinearFilter,
                depthBuffer: false,
              }),
          );
          geometry = fullScreenTriangle();
          const texel = new Vector2(1 / TRAIL_SIZE, 1 / TRAIL_SIZE);
          trailMaterial = new ShaderMaterial({
            vertexShader: passVertex,
            fragmentShader: trailFragment,
            depthTest: false,
            depthWrite: false,
            uniforms: {
              uPrev: { value: null },
              uFrom: { value: new Vector2() },
              uTo: { value: new Vector2() },
              uRadius: { value: opts.radius },
              uAspect: { value: 1 },
              uDecay: { value: 1 },
              uPaint: { value: 0 },
              uReset: { value: 0 },
              uTexel: { value: texel },
            },
          });
          const rim = new Color();
          if (opts.rim) rim.setStyle(opts.rim, NoColorSpace);
          displayMaterial = new ShaderMaterial({
            vertexShader: passVertex,
            fragmentShader: displayFragment,
            depthTest: false,
            depthWrite: false,
            uniforms: {
              uCover: { value: textures[0] },
              uHidden: { value: textures[1] },
              uTrail: { value: null },
              uCoverUv: { value: new Vector4(1, 1, 0, 0) },
              uHiddenUv: { value: new Vector4(1, 1, 0, 0) },
              uTexel: { value: texel },
              uAspect: { value: 1 },
              uTime: { value: 0 },
              uWobble: { value: opts.wobble },
              uLens: { value: opts.lens },
              uSwap: { value: swapState.v },
              uRim: { value: rim },
              uRimOn: { value: opts.rim ? 0.9 : 0 },
            },
          });
          trailMesh = new Mesh(geometry, trailMaterial);
          displayMesh = new Mesh(geometry, displayMaterial);
          trailMesh.frustumCulled = displayMesh.frustumCulled = false;
          resetTrail();
        },

        resize(width, height) {
          aspect = width / height;
          if (!displayMaterial || !trailMaterial) return;
          const u = displayMaterial.uniforms;
          u.uCoverUv.value.set(...coverUv(width, height, cover.naturalWidth, cover.naturalHeight));
          u.uHiddenUv.value.set(...coverUv(width, height, hidden.naturalWidth, hidden.naturalHeight));
          u.uAspect.value = aspect;
          trailMaterial.uniforms.uAspect.value = aspect;
        },

        frame(time, deltaMs, force) {
          const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
          const rect = el.getBoundingClientRect();
          const p = pointer.state;
          const usable = p.active && (p.type !== 'touch' || p.pressed);
          const ux = (p.x - rect.left) / rect.width;
          const uy = 1 - (p.y - rect.top) / rect.height;
          const inside = usable && ux >= 0 && ux <= 1 && uy >= 0 && uy <= 1;

          brush.px = brush.x;
          brush.py = brush.y;
          if (inside) {
            if (!brush.inside) {
              brush.px = ux; // entering: no streak from wherever it left
              brush.py = uy;
            }
            brush.x = ux;
            brush.y = uy;
          }
          brush.inside = inside;

          // Faster moves paint a wider, stronger stroke; a still cursor keeps a small pool open.
          const moved = Math.hypot((brush.x - brush.px) * aspect, brush.y - brush.py) / dt;
          const speed = Math.min(moved / 1.5, 1);
          trail = inside ? speed : 0;
          trailAt = time;
          let paint = inside ? 0.85 + speed * 0.25 : 0;
          let radius = opts.radius * (0.8 + speed * 0.5);
          if (splash > 0) {
            paint = 1;
            radius = opts.radius * 1.7;
            splash = 0;
          }
          if (inside) heat(opts.close * 2.5);
          const hot = time < hotUntil;

          if (hot) {
            stepTrail(dt, paint, radius);
            draw(time);
          } else if (wasHot) {
            resetTrail();
            draw(time);
          } else if (force) {
            draw(time);
          }
          if (hot !== wasHot) el.toggleAttribute('data-active', hot);
          wasHot = hot;
        },

        teardown() {
          textures.forEach((t) => t.dispose());
          targets.forEach((t) => t.dispose());
          geometry?.dispose();
          trailMaterial?.dispose();
          displayMaterial?.dispose();
          renderer = null;
          textures = [];
          targets = [];
          geometry = null;
          trailMaterial = displayMaterial = null;
          trailMesh = displayMesh = null;
          wasHot = false;
          hotUntil = -1;
          el.removeAttribute('data-active');
        },
      },
      {
        maxDpr: opts.maxDpr,
        onState(state) {
          el.classList.toggle('lr--gl', state === 'ready');
          if (state === 'failed') {
            stopTier?.();
            startCss();
          }
        },
      },
    );

    stopTier = () => {
      el.removeEventListener('pointerdown', onDown);
      gsap.killTweensOf(swapState);
      view.destroy();
      pointer.release();
      el.classList.remove('lr--gl');
      el.removeAttribute('data-active');
      onSwapTier = null;
    };
  }

  // ---- No WebGL: a soft round mask that follows the pointer --------------------------------
  function startCss() {
    setTier('css');
    const spot = { x: 0, y: 0, r: 0 };
    const apply = () => {
      el.style.setProperty('--lr-x', `${spot.x.toFixed(1)}px`);
      el.style.setProperty('--lr-y', `${spot.y.toFixed(1)}px`);
      el.style.setProperty('--lr-r', `${spot.r.toFixed(1)}px`);
    };
    const toX = gsap.quickTo(spot, 'x', { duration: 0.35, ease: 'power3.out', onUpdate: apply });
    const toY = gsap.quickTo(spot, 'y', { duration: 0.35, ease: 'power3.out', onUpdate: apply });
    let shrink: gsap.core.Tween | null = null;
    const open = (scale = 1) => {
      shrink?.kill();
      gsap.to(spot, {
        r: el.clientHeight * opts.radius * 1.4 * scale,
        duration: 0.3,
        ease: 'power2.out',
        onUpdate: apply,
        overwrite: 'auto',
      });
      shrink = gsap.to(spot, { r: 0, duration: opts.close, delay: 0.35, ease: 'power2.in', onUpdate: apply });
    };
    let cssSpeed = 0;
    let last: { x: number; y: number; t: number } | null = null;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' && !e.buttons) return;
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (spot.r < 1) {
        spot.x = x;
        spot.y = y;
      }
      toX(x);
      toY(y);
      open();
      // Cursor speed in picture heights per second, for the sound.
      if (last && e.timeStamp - last.t < 100) {
        const dt = Math.max(8, e.timeStamp - last.t) / 1000;
        cssSpeed = Math.max(cssSpeed, Math.hypot(x - last.x, y - last.y) / Math.max(1, el.clientHeight) / dt);
      }
      last = { x, y, t: e.timeStamp };
    };
    const stopCssSound = onFrame((time, deltaMs) => {
      cssSpeed *= Math.exp(-deltaMs / 120);
      trail = Math.min(1, cssSpeed / 1.5);
      trailAt = time;
    });
    const onDown = (e: PointerEvent) => {
      if ((e.target as Element).closest('button, a')) return;
      onMove(e);
      open(1.5);
      splashSound();
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerdown', onDown);
    stopTier = () => {
      stopCssSound();
      gsap.killTweensOf(spot);
      shrink?.kill();
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerdown', onDown);
      for (const prop of ['--lr-x', '--lr-y', '--lr-r']) el.style.removeProperty(prop);
    };
  }

  return {
    get tier() {
      return tier;
    },
    swap,
    get swapped() {
      return swapped;
    },
    destroy() {
      stopTier?.();
      stopTier = null;
      swapButton?.removeEventListener('click', swap);
      stopSound();
      sound.dispose();
      el.removeAttribute('data-swapped');
      delete el.dataset.tier;
      delete el.dataset.mounted;
    },
  };
}
