import { gsap } from 'gsap';
import {
  Camera,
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
import { onFrame } from '../../lib/loop';
import { usePointer } from '../../lib/pointer';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { createGLView, webglSupported, type GLView } from '../../lib/gl/view';
import { soundScope, type SoundScope } from '../../lib/sound';
import { coverUv, fullScreenTriangle, simplexNoise2D } from '../../lib/gl/utils';
import './liquid-distortion.css';

export interface LiquidDistortionOptions {
  /** How far the image can be pushed, as a share of its size. */
  strength: number;
  /** Size of the cursor's brush, as a share of the image height. */
  radius: number;
  /** Seconds the liquid takes to settle back once the cursor stops. */
  settle: number;
  /** Size of the ripples in the liquid. Higher = smaller, busier ripples. */
  frequency: number;
  /** Colour fringing where the image moves (0 = none). */
  rgbSplit: number;
  /**
   * The cursor always stirs the image. On top of that:
   * - `hover`: nothing else.
   * - `always`: a slow invisible brush keeps stirring it.
   * - `scroll`: the image wobbles while the page scrolls, more when it scrolls faster.
   */
  trigger: 'hover' | 'always' | 'scroll';
  /** A ripple spreads from every tap or click. */
  ripple: boolean;
  /** Use WebGL. If false, or if WebGL isn't available, a simpler SVG filter is used instead. */
  webgl: boolean;
  /** Highest device pixel ratio to render at. */
  maxDpr: number;
}

export const defaults: LiquidDistortionOptions = {
  strength: 0.1,
  radius: 0.28,
  settle: 1.4,
  frequency: 2.5,
  rgbSplit: 0.5,
  trigger: 'hover',
  ripple: true,
  webgl: true,
  maxDpr: 2,
};

export type LiquidTier = 'webgl' | 'svg' | 'static';

export interface LiquidDistortionInstance {
  readonly tier: LiquidTier;
  destroy(): void;
}

const FLOW_SIZE = 128;
const MAX_RIPPLES = 4;
const RIPPLE_LIFE = 1.6;

const passVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// The flow map: a small texture that remembers which way the liquid is moving.
// rg = velocity (stored around 0.5 so it can go negative), b = how stirred it is.
const flowFragment = /* glsl */ `
uniform sampler2D uPrev;
uniform vec2 uPoint;
uniform vec2 uVelocity;
uniform float uRadius;
uniform float uAspect;
uniform float uDecay;
uniform float uBrush;
uniform float uReset;
varying vec2 vUv;
void main() {
  if (uReset > 0.5) {
    gl_FragColor = vec4(0.5, 0.5, 0.0, 1.0);
    return;
  }
  vec3 prev = texture2D(uPrev, vUv).rgb;
  vec2 velocity = (prev.rg - 0.5) * 2.0 * uDecay;
  float amount = prev.b * uDecay;
  vec2 d = vUv - uPoint;
  d.x *= uAspect;
  float brush = (1.0 - smoothstep(0.0, uRadius, length(d))) * uBrush;
  velocity = mix(velocity, uVelocity, brush);
  amount = mix(amount, clamp(length(uVelocity) * 1.5, 0.0, 1.0), brush);
  gl_FragColor = vec4(velocity * 0.5 + 0.5, amount, 1.0);
}
`;

const displayFragment = /* glsl */ `
uniform sampler2D uImage;
uniform sampler2D uFlow;
uniform vec4 uCover;
uniform float uStrength;
uniform float uRgbSplit;
uniform float uFrequency;
uniform float uTime;
uniform float uWave;
uniform float uAspect;
uniform vec4 uRipples[${MAX_RIPPLES}];
varying vec2 vUv;
${simplexNoise2D}
void main() {
  vec3 flow = texture2D(uFlow, vUv).rgb;
  vec2 velocity = (flow.rg - 0.5) * 2.0;
  // Ignore tiny leftovers, so a settled image is exactly the original.
  velocity = sign(velocity) * max(abs(velocity) - 0.012, 0.0);
  float amount = max(flow.b - 0.012, 0.0);

  vec2 offset = velocity * uStrength;

  // Liquid wobble wherever the image is stirred (or while scrolling).
  vec2 p = vUv * vec2(uAspect, 1.0) * uFrequency;
  vec2 wobble = vec2(snoise(p + uTime * 0.35), snoise(p + 17.0 - uTime * 0.35));
  offset += wobble * uStrength * 0.8 * clamp(amount + uWave, 0.0, 1.0);

  // Ripples from taps: a ring that spreads out and fades.
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec4 r = uRipples[i];
    if (r.z < 0.0) continue;
    vec2 d = vUv - r.xy;
    d.x *= uAspect;
    float dist = length(d);
    float life = r.z / ${RIPPLE_LIFE.toFixed(1)};
    float ring = exp(-pow((dist - r.z * 0.55) * 12.0, 2.0)) * (1.0 - life) * (1.0 - life);
    vec2 dir = d / max(dist, 0.0001);
    dir.x /= uAspect;
    offset += dir * ring * uStrength * 0.9;
  }

  vec2 uv = (vUv - offset) * uCover.xy + uCover.zw;
  vec2 split = offset * uRgbSplit;
  vec4 base = texture2D(uImage, uv);
  float red = texture2D(uImage, uv + split).r;
  float blue = texture2D(uImage, uv - split).b;
  gl_FragColor = vec4(red, base.g, blue, base.a);
}
`;

let uid = 0;

/**
 * Expects `<div><img></div>`. The image stays in the page the whole time (for
 * screen readers, and as the fallback); the effect draws on top of it.
 */
export function mount(el: HTMLElement, options: Partial<LiquidDistortionOptions> = {}): LiquidDistortionInstance {
  const opts = { ...defaults, ...options };
  const img = el.querySelector('img');
  if (!img) throw new Error('liquid-distortion: expected an <img> inside the element');

  let tier: LiquidTier = 'static';
  let stopTier: (() => void) | null = null;

  // Sound: water swirling as the cursor stirs it (faster stir, louder and brighter), a drip for
  // each tap's ripple, a slosh while the page scrolls in `scroll` mode. Nothing with reduced motion.
  let sound: SoundScope | null = null;
  let stir = 0; // 0–1, set by the tier each frame it draws
  let stirAt = -1;
  let stopSound = () => {};
  function startSound() {
    const s = (sound = soundScope());
    const water = s.loop('components/water-loop', { gain: 0, filter: { type: 'lowpass', freq: 800, q: 0.5 } });
    stopSound = onFrame((time) => {
      const level = time - stirAt < 0.2 ? stir : 0;
      water.set({
        gain: level < 0.01 ? 0 : level * 0.38,
        rate: 0.9 + level * 0.25,
        filter: { freq: 500 + level * 3800 },
      });
    });
  }
  const drip = () =>
    sound?.play(['components/water-drop-1', 'components/water-drop-2', 'components/water-drop-3'], {
      gain: 0.3,
      vary: 0.12,
      varyGain: 0.2,
      throttle: 60,
    });

  const setTier = (next: LiquidTier) => {
    tier = next;
    el.dataset.tier = next;
  };

  if (prefersReducedMotion()) {
    setTier('static'); // the plain image, nothing moves
  } else if (opts.webgl && webglSupported()) {
    startSound();
    startWebGL();
  } else {
    startSound();
    startSvg();
  }
  el.dataset.mounted = '';

  // ---- Tier B: WebGL flow map ----------------------------------------
  function startWebGL() {
    setTier('webgl');
    const pointer = usePointer();
    const camera = new Camera();
    const brush = { x: 0.5, y: 0.5, vx: 0, vy: 0, inside: false };
    const ripples: { x: number; y: number; start: number }[] = [];
    let wave = 0;
    let lastTop: number | null = null;
    let hotUntil = -1;
    let wasHot = false;
    let aspect = 1;

    let renderer: WebGLRenderer | null = null;
    let texture: Texture | null = null;
    let targets: WebGLRenderTarget[] = [];
    let geometry: BufferGeometry | null = null;
    let flowMaterial: ShaderMaterial | null = null;
    let displayMaterial: ShaderMaterial | null = null;
    let flowMesh: Mesh | null = null;
    let displayMesh: Mesh | null = null;

    const setActive = (on: boolean) => {
      if (on) el.dataset.active = '';
      else delete el.dataset.active;
    };

    function resetFlow() {
      if (!renderer || !flowMaterial || !flowMesh) return;
      flowMaterial.uniforms.uReset.value = 1;
      flowMaterial.uniforms.uPrev.value = null; // never sample the texture being written
      for (const target of targets) {
        renderer.setRenderTarget(target);
        renderer.render(flowMesh, camera);
      }
      flowMaterial.uniforms.uReset.value = 0;
      renderer.setRenderTarget(null);
    }

    function stepFlow(dt: number, brushStrength: number, vx: number, vy: number) {
      if (!renderer || !flowMaterial || !flowMesh) return;
      const u = flowMaterial.uniforms;
      u.uPrev.value = targets[0].texture;
      u.uPoint.value.set(brush.x, brush.y);
      // Map uv/second to the -1..1 range the flow map stores. The curve saturates, so a
      // gentle move already shows (0.3 image widths/s gives about half) and a flick can't overshoot.
      const gain = 1 / (Math.hypot(vx, vy) + 0.35);
      u.uVelocity.value.set(vx * gain, vy * gain);
      u.uBrush.value = brushStrength;
      u.uDecay.value = Math.pow(0.01, dt / opts.settle);
      renderer.setRenderTarget(targets[1]);
      renderer.render(flowMesh, camera);
      renderer.setRenderTarget(null);
      targets.reverse();
    }

    function draw(time: number) {
      if (!renderer || !displayMaterial || !displayMesh) return;
      const u = displayMaterial.uniforms;
      u.uFlow.value = targets[0].texture;
      u.uTime.value = time;
      u.uWave.value = wave;
      for (let i = 0; i < MAX_RIPPLES; i++) {
        const r = ripples[i];
        u.uRipples.value[i].set(r?.x ?? 0, r?.y ?? 0, r ? time - r.start : -1, 0);
      }
      renderer.render(displayMesh, camera);
    }

    const onDown = (e: PointerEvent) => {
      if (!opts.ripple || !view.canvas) return;
      drip();
      const rect = el.getBoundingClientRect();
      ripples.push({
        x: (e.clientX - rect.left) / rect.width,
        y: 1 - (e.clientY - rect.top) / rect.height,
        start: gsap.ticker.time,
      });
      if (ripples.length > MAX_RIPPLES) ripples.shift();
    };
    el.addEventListener('pointerdown', onDown);

    const view: GLView = createGLView(
      el,
      {
        async setup(r) {
          await img!.decode();
          renderer = r;
          texture = new Texture(img!);
          texture.colorSpace = NoColorSpace; // pass the pixels through untouched, like the <img>
          texture.needsUpdate = true;

          const ext = r.extensions;
          const floatOk = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float');
          const type = floatOk ? HalfFloatType : UnsignedByteType;
          targets = [0, 1].map(
            () =>
              new WebGLRenderTarget(FLOW_SIZE, FLOW_SIZE, {
                type,
                minFilter: LinearFilter,
                magFilter: LinearFilter,
                depthBuffer: false,
              }),
          );

          geometry = fullScreenTriangle();
          flowMaterial = new ShaderMaterial({
            vertexShader: passVertex,
            fragmentShader: flowFragment,
            depthTest: false,
            depthWrite: false,
            uniforms: {
              uPrev: { value: null },
              uPoint: { value: new Vector2() },
              uVelocity: { value: new Vector2() },
              uRadius: { value: opts.radius },
              uAspect: { value: 1 },
              uDecay: { value: 1 },
              uBrush: { value: 0 },
              uReset: { value: 0 },
            },
          });
          displayMaterial = new ShaderMaterial({
            vertexShader: passVertex,
            fragmentShader: displayFragment,
            depthTest: false,
            depthWrite: false,
            uniforms: {
              uImage: { value: texture },
              uFlow: { value: null },
              uCover: { value: new Vector4(1, 1, 0, 0) },
              uStrength: { value: opts.strength },
              uRgbSplit: { value: opts.rgbSplit },
              uFrequency: { value: opts.frequency },
              uTime: { value: 0 },
              uWave: { value: 0 },
              uAspect: { value: 1 },
              uRipples: { value: Array.from({ length: MAX_RIPPLES }, () => new Vector4(0, 0, -1, 0)) },
            },
          });
          flowMesh = new Mesh(geometry, flowMaterial);
          displayMesh = new Mesh(geometry, displayMaterial);
          flowMesh.frustumCulled = displayMesh.frustumCulled = false;
          resetFlow();
        },

        resize(width, height) {
          aspect = width / height;
          if (!displayMaterial || !flowMaterial) return;
          displayMaterial.uniforms.uCover.value.set(...coverUv(width, height, img!.naturalWidth, img!.naturalHeight));
          displayMaterial.uniforms.uAspect.value = aspect;
          flowMaterial.uniforms.uAspect.value = aspect;
        },

        frame(time, deltaMs, force) {
          const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
          const rect = el.getBoundingClientRect();
          const p = pointer.state;

          // Where the cursor (or a finger that is down) is, in uv space with y up.
          const usable = p.active && (p.type !== 'touch' || p.pressed);
          const ux = (p.x - rect.left) / rect.width;
          const uy = 1 - (p.y - rect.top) / rect.height;
          const inside = usable && ux >= 0 && ux <= 1 && uy >= 0 && uy <= 1;
          if (inside) {
            if (!brush.inside) {
              brush.x = ux; // entering: start from here, so there's no jump
              brush.y = uy;
              brush.vx = brush.vy = 0;
            }
            // Velocity relative to the image, so scrolling under a still cursor stirs it too.
            const k = 1 - Math.exp(-dt * 30);
            brush.vx += ((ux - brush.x) / dt - brush.vx) * k;
            brush.vy += ((uy - brush.y) / dt - brush.vy) * k;
            brush.x = ux;
            brush.y = uy;
          }
          brush.inside = inside;

          // The brush only paints while it moves, so a cursor that stops lets the liquid settle
          // on its own instead of wiping it out.
          let brushStrength = inside ? Math.min(1, Math.hypot(brush.vx, brush.vy) * 4) : 0;
          let vx = brush.vx;
          let vy = brush.vy;
          if (!inside && opts.trigger === 'always') {
            // A slow invisible brush on a looping path.
            brush.x = 0.5 + 0.32 * Math.sin(time * 0.53);
            brush.y = 0.5 + 0.3 * Math.sin(time * 0.71 + 1.3);
            // Its velocity, worked out from the path (not from the last position, which may be the cursor's).
            vx = 0.32 * 0.53 * Math.cos(time * 0.53) * 6;
            vy = 0.3 * 0.71 * Math.cos(time * 0.71 + 1.3) * 6;
            brushStrength = 0.6;
          }

          if (opts.trigger === 'scroll') {
            const top = rect.top;
            const speed = lastTop === null ? 0 : Math.abs(top - lastTop) / dt;
            lastTop = top;
            const target = Math.min(speed / 1800, 1);
            // Rise quickly, fall back over the settle time.
            wave += (target - wave) * (target > wave ? 1 - Math.exp(-dt * 12) : 1 - Math.pow(0.01, dt / opts.settle));
            if (wave < 0.002) wave = 0;
          }

          while (ripples.length && time - ripples[0].start > RIPPLE_LIFE) ripples.shift();

          const stirring = inside && Math.hypot(brush.vx, brush.vy) > 0.02;
          stir = Math.max(
            inside ? Math.min(1, Math.hypot(brush.vx, brush.vy) * 0.9) : 0,
            wave,
            !inside && opts.trigger === 'always' ? 0.12 : 0,
          );
          stirAt = time;
          if (stirring || ripples.length || wave > 0 || opts.trigger === 'always') {
            hotUntil = time + opts.settle * 1.6;
          }
          const hot = time < hotUntil;

          if (hot) {
            stepFlow(dt, brushStrength, vx, vy);
            draw(time);
          } else if (wasHot) {
            // Settled: clear what's left and draw the untouched image once.
            resetFlow();
            draw(time);
          } else if (force) {
            draw(time);
          }
          if (hot !== wasHot) setActive(hot);
          wasHot = hot;
        },

        teardown() {
          texture?.dispose();
          targets.forEach((t) => t.dispose());
          geometry?.dispose();
          flowMaterial?.dispose();
          displayMaterial?.dispose();
          renderer = null;
          texture = null;
          targets = [];
          geometry = null;
          flowMaterial = displayMaterial = null;
          flowMesh = displayMesh = null;
          wasHot = false;
          hotUntil = -1;
          setActive(false);
        },
      },
      {
        maxDpr: opts.maxDpr,
        onState(state) {
          el.classList.toggle('ld--gl', state === 'ready');
          if (state === 'failed') {
            // No WebGL after all: fall back to the SVG filter.
            stopTier?.();
            startSvg();
          }
        },
      },
    );

    stopTier = () => {
      el.removeEventListener('pointerdown', onDown);
      view.destroy();
      pointer.release();
      el.classList.remove('ld--gl');
      setActive(false);
    };
  }

  // ---- Tier A: SVG filter (no WebGL) ----------------------------------
  function startSvg() {
    setTier('svg');
    const id = `ld-filter-${++uid}`;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'ld-svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.innerHTML =
      `<filter id="${id}" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB">` +
      '<feTurbulence type="fractalNoise" baseFrequency="0.01" numOctaves="2" seed="4" result="noise"/>' +
      '<feDisplacementMap in="SourceGraphic" in2="noise" scale="0" xChannelSelector="R" yChannelSelector="G"/>' +
      '</filter>';
    el.append(svg);
    const turbulence = svg.querySelector('feTurbulence')!;
    const displacement = svg.querySelector('feDisplacementMap')!;

    const s = { hover: 0, pulse: 0, wave: 0 };
    const base = opts.trigger === 'always' ? 0.35 : 0;
    let lastTop: number | null = null;
    let applied = false;

    const onEnter = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') gsap.to(s, { hover: 1, duration: 0.6, ease: 'power2.out', overwrite: true });
    };
    const onLeave = () => gsap.to(s, { hover: 0, duration: opts.settle, ease: 'power2.out', overwrite: true });
    const onDown = (e: PointerEvent) => {
      if (!opts.ripple || e.pointerType === 'mouse') return;
      drip();
      gsap.fromTo(s, { pulse: 1 }, { pulse: 0, duration: opts.settle, ease: 'power2.out', overwrite: true });
    };
    // How fast the cursor moves over the image, for the sound (image widths per second).
    let moveSpeed = 0;
    let lastMove: { x: number; y: number; t: number } | null = null;
    const onMove = (e: PointerEvent) => {
      if (lastMove && e.timeStamp - lastMove.t < 100) {
        const dt = Math.max(8, e.timeStamp - lastMove.t) / 1000;
        const d = Math.hypot(e.clientX - lastMove.x, e.clientY - lastMove.y) / Math.max(1, el.clientWidth);
        moveSpeed = Math.max(moveSpeed, d / dt);
      }
      lastMove = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerenter', onEnter);
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('pointerdown', onDown);

    const stop = onFrame((time, deltaMs) => {
      if (opts.trigger === 'scroll') {
        const top = el.getBoundingClientRect().top;
        const speed = lastTop === null ? 0 : Math.abs(top - lastTop) / (Math.max(deltaMs, 1) / 1000);
        lastTop = top;
        s.wave += (Math.min(speed / 1800, 1) - s.wave) * 0.1;
      }
      const amount = Math.min(1, base + s.hover + s.pulse + s.wave);
      moveSpeed *= Math.exp(-deltaMs / 120);
      stir = Math.min(1, Math.max(s.hover * Math.min(1, moveSpeed * 0.9), s.pulse * 0.6, s.wave, base * 0.35));
      stirAt = time;
      if (amount < 0.002) {
        if (applied) {
          img!.style.filter = '';
          applied = false;
        }
        return;
      }
      if (!applied) {
        img!.style.filter = `url(#${id})`;
        applied = true;
      }
      const f = opts.frequency * 0.004;
      turbulence.setAttribute(
        'baseFrequency',
        `${(f * (1 + 0.15 * Math.sin(time * 0.9))).toFixed(5)} ${(f * 1.4 * (1 + 0.15 * Math.cos(time * 0.7))).toFixed(5)}`,
      );
      displacement.setAttribute('scale', (amount * opts.strength * el.clientWidth * 0.9).toFixed(1));
    });

    stopTier = () => {
      stop();
      gsap.killTweensOf(s);
      el.removeEventListener('pointerenter', onEnter);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      img!.style.filter = '';
      svg.remove();
    };
  }

  return {
    get tier() {
      return tier;
    },
    destroy() {
      stopTier?.();
      stopTier = null;
      stopSound();
      sound?.dispose();
      delete el.dataset.mounted;
      delete el.dataset.tier;
    },
  };
}
