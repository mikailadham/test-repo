import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  Camera,
  CustomBlending,
  Mesh,
  NoBlending,
  OneFactor,
  Points,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  ZeroFactor,
  type WebGLRenderer,
} from 'three';
import { createGLView, webglSupported, type GLView } from '../../lib/gl/view';
import { fullScreenTriangle, simplexNoise2D } from '../../lib/gl/utils';
import { onFrame } from '../../lib/loop';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope, type SoundHandle } from '../../lib/sound';
import './galaxy-hover-reveal.css';

export interface GalaxyOptions {
  /** Star colours from the core out to the tips of the arms. */
  palette: [string, string, string];
  /** The glowing dust along the arms. */
  nebula: string;
  /** Deep space behind it all. */
  space: string;
  /** Number of spiral arms. */
  arms: number;
  /** How far the arms wind round, in turns from the core to the edge. */
  twist: number;
  /** Stars in the galaxy (the 2D fallback draws about a third). */
  stars: number;
  /** Turns per minute. */
  spin: number;
  /** Degrees from face-on. */
  tilt: number;
  /** Degrees the tilted disc is turned on the screen. */
  roll: number;
  /** Galaxy radius, as a share of the element's longer side. */
  size: number;
  /** Where its core sits, as shares of the width and height. */
  center: [number, number];
  /** Size of the reveal when the pointer arrives, as a share of the element's shorter side. */
  radius: number;
  /** How much bigger the reveal grows while the pointer stays (1 = it doesn't). */
  grow: number;
  /** Seconds to grow to full size. */
  growTime: number;
  /** Seconds (about) for the reveal to catch up with the pointer. */
  lag: number;
  /** How wobbly the edge is (0 = a clean soft circle). */
  edge: number;
  /** `surface`: the galaxy fills the element. `text`: it shows through the letters only. */
  through: 'surface' | 'text';
  /** Touch: a tap opens the whole element, the next tap closes it (on a link: follows it). */
  tapToggle: boolean;
  /** A click opens the whole element for a moment (default: on buttons). */
  clickBurst: boolean | null;
  /** Use WebGL. If false, or if WebGL isn't available, a 2D canvas draws a simpler galaxy. */
  webgl: boolean;
  maxDpr: number;
}

export const defaults: GalaxyOptions = {
  palette: ['#fff1d6', '#ff8fd8', '#6d6bff'],
  nebula: '#8b5cf6',
  space: '#05040d',
  arms: 3,
  twist: 0.55,
  stars: 6000,
  spin: 0.9,
  tilt: 52,
  roll: -18,
  size: 0.62,
  center: [0.5, 0.5],
  radius: 0.42,
  grow: 2.1,
  growTime: 3,
  lag: 0.13,
  edge: 0.6,
  through: 'surface',
  tapToggle: true,
  clickBurst: null,
  webgl: true,
  maxDpr: 2,
};

export type GalaxyTier = 'webgl' | '2d';

export interface GalaxyInstance {
  readonly tier: GalaxyTier;
  /** Open the whole element (as a tap or keyboard focus does), or close it again. */
  setFull(full: boolean): void;
  destroy(): void;
}

/** Seconds a closed reveal keeps its canvas (and WebGL context) before giving it back. */
const LINGER = 3;
/** Shared across every galaxy on the page, so sweeping over a grid doesn't stack up sounds. */
let lastOpenSound = -Infinity;

interface Stars {
  /** Galaxy stars: radius (0–1), angle, height. Field stars: -1, x, y in clip space. */
  position: Float32Array;
  color: Float32Array;
  /** Size, twinkle phase. */
  seed: Float32Array;
  count: number;
}

function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full =
    h.length === 3
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h;
  const n = parseInt(full.slice(0, 6), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);

/** A small seeded random, so each galaxy looks the same every visit. */
function random(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** Thousands of stars in spiral arms, plus a sprinkling of field stars across the element. */
function makeStars(opts: GalaxyOptions, count: number): Stars {
  const rand = random(opts.arms * 7919 + Math.round(opts.twist * 1000) + count);
  const gauss = () => {
    const u = Math.max(rand(), 1e-6);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(Math.PI * 2 * rand());
  };
  const [core, mid, edge] = opts.palette.map(rgb);
  const white = [1, 1, 1];
  const field = Math.round(count * 0.1);
  const position = new Float32Array(count * 3);
  const color = new Float32Array(count * 3);
  const seed = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    let c: number[];
    let size = 0.55 + Math.pow(rand(), 7) * 2.6 + rand() * 0.5;
    if (i < field) {
      position.set([-1, rand() * 2.1 - 1.05, rand() * 2.1 - 1.05], i * 3);
      c = mix(white, edge, rand() * 0.35);
      c = c.map((v) => v * (0.35 + rand() * 0.5));
      size *= 0.8;
    } else {
      const bulge = rand() < 0.12;
      let r: number;
      let angle: number;
      let y: number;
      if (bulge) {
        r = Math.min(1, Math.abs(gauss()) * 0.11);
        angle = rand() * Math.PI * 2;
        y = gauss() * 0.05 * (1 - r * 4);
      } else {
        r = Math.min(1.08, 0.04 + Math.pow(rand(), 1.35) * 1.02);
        const arm = Math.floor(rand() * opts.arms);
        const spread = gauss() * (0.12 + r * 0.32);
        angle = (arm / opts.arms) * Math.PI * 2 + opts.twist * Math.PI * 2 * r + spread / Math.max(r, 0.18);
        y = gauss() * 0.025 * (1.2 - r);
      }
      const t = Math.min(1, r);
      c = t < 0.32 ? mix(core, mid, t / 0.32) : mix(mid, edge, (t - 0.32) / 0.68);
      if (rand() < 0.12) c = mix(c, white, 0.65); // hot blue-white stars
      const bright = bulge ? 0.4 + rand() * 0.35 : 0.4 + rand() * 0.6;
      c = c.map((v) => v * bright);
      position.set([r, angle, y], i * 3);
    }
    color.set(c, i * 3);
    seed.set([size, rand() * 6.283], i * 2);
  }
  return { position, color, seed, count };
}

// ---- Shaders -------------------------------------------------------------------------------

// The reveal: a soft round window around the pointer whose edge wobbles with noise.
const revealGlsl = /* glsl */ `
uniform vec2 uMouse;   // device pixels, origin bottom left
uniform float uR;      // device pixels
uniform float uEdge;
uniform float uTime;
uniform float uFade;
${simplexNoise2D}
float reveal(vec2 p) {
  vec2 d = p - uMouse;
  float len = length(d);
  vec2 q = d / max(len, 1e-3);
  float n = snoise(q * 1.3 + vec2(uTime * 0.11, -uTime * 0.07)) * 0.65
          + snoise(q * 3.1 - uTime * 0.17) * 0.35
          + snoise(p * 0.035 + uTime * 0.2) * 0.18;
  float rr = uR * (1.0 + n * 0.17 * uEdge);
  float soft = max(uR * 0.4, 2.0);
  return (1.0 - smoothstep(rr - soft, rr, len)) * uFade;
}
`;

// Where a galaxy point lands on screen: the disc lies flat, tilts away and turns on the page.
const projectGlsl = /* glsl */ `
uniform vec2 uCenter;   // clip space
uniform vec2 uScale;    // galaxy radius in clip units, x and y
uniform vec2 uRoll;     // cos, sin
uniform float uCosTilt;
uniform float uSinTilt;
uniform vec2 uParallax;
`;

const starsVertex = /* glsl */ `
attribute vec3 aColor;
attribute vec2 aSeed;
uniform float uTime;
uniform float uSpin;
uniform float uPointPx;
uniform float uTwinkle;
${projectGlsl}
varying vec3 vColor;
varying float vBright;
void main() {
  float tw = 1.0 - uTwinkle * 0.5 * (0.5 + 0.5 * sin(uTime * (1.2 + aSeed.y * 0.45) + aSeed.y * 17.0));
  vColor = aColor;
  if (position.x < 0.0) {
    // A field star, fixed in place with a touch of parallax.
    gl_Position = vec4(position.yz + uParallax * 0.35, 0.0, 1.0);
    gl_PointSize = uPointPx * aSeed.x;
    vBright = tw;
    return;
  }
  float r = position.x;
  // The core turns a little faster than the arms.
  float a = position.y + uTime * uSpin * (1.0 + 1.4 * exp(-r * 10.0));
  vec3 p = vec3(cos(a) * r, position.z, sin(a) * r);
  vec2 s = vec2(p.x, p.z * uCosTilt + p.y * uSinTilt);
  s = vec2(s.x * uRoll.x - s.y * uRoll.y, s.x * uRoll.y + s.y * uRoll.x);
  gl_Position = vec4(uCenter + uParallax + s * uScale, 0.0, 1.0);
  gl_PointSize = uPointPx * aSeed.x;
  vBright = tw * (1.0 + 0.2 * exp(-r * 6.0));
}
`;

const starsFragment = /* glsl */ `
varying vec3 vColor;
varying float vBright;
${revealGlsl}
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d2 = dot(c, c);
  float a = exp(-d2 * 30.0) + 0.22 * exp(-d2 * 8.0);
  float m = reveal(gl_FragCoord.xy);
  // Light adds up; the alpha written by the space pass stays as it is.
  gl_FragColor = vec4(vColor * a * vBright * m, 0.0);
}
`;

const spaceVertex = /* glsl */ `
varying vec2 vClip;
void main() {
  vClip = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const spaceFragment = /* glsl */ `
uniform vec3 uSpace;
uniform vec3 uNebula;
uniform vec3 uCore;
uniform float uArms;
uniform float uTwist;
uniform float uSpin;
${projectGlsl}
varying vec2 vClip;
${revealGlsl}
void main() {
  float m = reveal(gl_FragCoord.xy);
  if (m <= 0.0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  // Back from the screen into the plane of the disc.
  vec2 g = (vClip - uCenter - uParallax) / uScale;
  g = vec2(g.x * uRoll.x + g.y * uRoll.y, -g.x * uRoll.y + g.y * uRoll.x);
  g.y /= max(uCosTilt, 0.2);
  float r = length(g);
  float turn = uTime * uSpin;
  float ang = atan(g.y, g.x) - turn;
  vec2 rest = vec2(cos(ang), sin(ang)) * r;
  float arm = pow(0.5 + 0.5 * cos((ang - uTwist * 6.2831853 * r) * uArms), 3.0);
  float dust = snoise(rest * 2.6 + 4.0) * 0.5 + 0.5;
  float fine = snoise(rest * 7.0 - 2.0) * 0.5 + 0.5;
  float arms = arm * smoothstep(1.1, 0.12, r) * (0.3 + 0.7 * dust) * (0.7 + 0.3 * fine);
  float core = exp(-r * r * 26.0);
  float halo = exp(-r * 2.4);
  vec3 col = uSpace + uNebula * (arms * 0.5 + halo * 0.16) + uCore * (core * 0.55 + halo * 0.06);
  // A faint rim of light where the window opens.
  float edgeGlow = smoothstep(0.0, 0.5, m) * (1.0 - smoothstep(0.5, 1.0, m));
  col += uNebula * edgeGlow * 0.35;
  gl_FragColor = vec4(col * m, m);
}
`;

/**
 * Expects any element with dark content inside, e.g.
 *   <a class="gx" href="…">…</a>   ← el
 * A layer is added as its first child, under the content (over it, blended, for `through: 'text'`).
 */
export function mount(el: HTMLElement, options: Partial<GalaxyOptions> = {}): GalaxyInstance {
  const opts: GalaxyOptions = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const isLink = el.matches('a[href]');
  const clickBurst = opts.clickBurst ?? el.matches('button, [role="button"]');
  // A button already reacts to a tap (with a burst), so a tap doesn't also hold it open.
  const tapToggle = opts.tapToggle && !clickBurst;

  const layer = document.createElement('span');
  layer.className = 'gx-layer';
  layer.setAttribute('aria-hidden', 'true');
  el.prepend(layer);
  el.dataset.through = opts.through;
  el.dataset.reveal = 'closed';
  if (reduced) el.dataset.motion = 'still';

  let tier: GalaxyTier = opts.webgl && webglSupported() ? 'webgl' : '2d';
  el.dataset.tier = tier;

  // ---- The reveal's state, in CSS pixels relative to the element --------------------------
  let width = Math.max(1, el.clientWidth);
  let height = Math.max(1, el.clientHeight);
  const ro = new ResizeObserver(() => {
    width = Math.max(1, el.clientWidth);
    height = Math.max(1, el.clientHeight);
  });
  ro.observe(el);

  const spot = { x: width / 2, y: height / 2, tx: width / 2, ty: height / 2, r: 0, fade: reduced ? 0 : 1 };
  let hovering = false;
  let pressing = false;
  let tapFull = false;
  let focusFull = false;
  let burstUntil = 0;
  let hoverTime = 0;
  let clock = 0;
  let lastTarget = 0;
  let closedFor = 0;
  let blockClick = false;
  let blockTimer = 0;
  let downAt: { x: number; y: number; t: number } | null = null;
  let parallaxX = 0;
  let parallaxY = 0;

  const isFull = () => tapFull || focusFull || clock < burstUntil;
  const baseRadius = () => Math.min(width, height) * opts.radius;
  const fullRadius = () => {
    const dx = Math.max(spot.tx, width - spot.tx);
    const dy = Math.max(spot.ty, height - spot.ty);
    return Math.hypot(dx, dy) * 1.9 + 8;
  };

  function targetRadius() {
    if (isFull()) return fullRadius();
    if (hovering || pressing) {
      if (reduced) return baseRadius() * 1.35;
      const g = Math.min(1, hoverTime / Math.max(0.01, opts.growTime));
      return baseRadius() * (1 + (opts.grow - 1) * (1 - Math.pow(1 - g, 3)));
    }
    return 0;
  }

  /** Advance the reveal by dt seconds. Returns true while anything is changing. */
  function update(dt: number): boolean {
    clock += dt;
    const target = targetRadius();
    if (hovering || pressing) hoverTime += dt;
    else hoverTime = 0;

    // Sound: a soft rising shimmer as it opens, a breath of air as it closes.
    if (target > 0 && lastTarget === 0) {
      const now = performance.now();
      if (now - lastOpenSound > 160) {
        lastOpenSound = now;
        sound.play('tools/swell', { gain: 0.2, vary: 0.06, varyGain: 0.15 });
      }
    } else if (target === 0 && lastTarget > 0 && spot.r > baseRadius() * 0.4) {
      sound.play('tools/whoosh-2', { gain: 0.07, rate: 1.25, duration: 0.8, fadeOut: 0.35, throttle: 250 });
    }
    lastTarget = target;

    const before = spot.r + spot.x + spot.y + spot.fade;
    if (reduced) {
      // A still galaxy: the window jumps to the pointer and fades in and out.
      spot.x = spot.tx;
      spot.y = spot.ty;
      if (target > 0) spot.r = target;
      const k = 1 - Math.exp(-dt / 0.06);
      spot.fade += ((target > 0 ? 1 : 0) - spot.fade) * k;
      if (spot.fade < 0.01 && target === 0) {
        spot.fade = 0;
        spot.r = 0;
      }
    } else {
      const k = 1 - Math.exp(-dt / Math.max(0.01, opts.lag));
      spot.x += (spot.tx - spot.x) * k;
      spot.y += (spot.ty - spot.y) * k;
      const kr = 1 - Math.exp(-dt / (target > spot.r ? (isFull() ? 0.32 : 0.2) : 0.26));
      spot.r += (target - spot.r) * kr;
      if (target === 0 && spot.r < 0.5) spot.r = 0;
      const px = ((spot.x / width) * 2 - 1) * 0.025;
      const py = ((spot.y / height) * 2 - 1) * 0.025;
      parallaxX += (px - parallaxX) * k;
      parallaxY += (py - parallaxY) * k;
    }
    const open = spot.r > 0 && spot.fade > 0;
    const state = isFull() ? 'full' : target > 0 || open ? 'open' : 'closed';
    if (el.dataset.reveal !== state) el.dataset.reveal = state;

    // The hum follows how open it is.
    const amount = open ? Math.min(1, (spot.r / Math.max(1, baseRadius() * opts.grow)) * spot.fade) : 0;
    hum?.set({ gain: amount * 0.26, filter: { freq: 200 + amount * 650 } });
    sparkle?.set({ gain: reduced ? 0 : amount * 0.06 });

    const changed = Math.abs(spot.r + spot.x + spot.y + spot.fade - before) > 0.01;
    return open || changed || target > 0;
  }

  // ---- Sound ------------------------------------------------------------------------------
  const sound = soundScope();
  let hum: SoundHandle | null = null;
  let sparkle: SoundHandle | null = null;
  function startLoops() {
    if (hum) return;
    hum = sound.loop('tools/drone', { gain: 0, filter: { type: 'lowpass', freq: 200, q: 0.7 } });
    sparkle = sound.loop('backgrounds/shimmer', { gain: 0, filter: { type: 'highpass', freq: 1800 } });
  }
  function stopLoops() {
    hum?.stop(0.4);
    sparkle?.stop(0.4);
    hum = sparkle = null;
  }

  // ---- Renderers: made on first use, given back after the reveal has been closed a while ----
  let renderer: { draw(force: boolean): void; destroy(): void } | null = null;
  let stopLoop: (() => void) | null = null;
  let starsCache: Stars | null = null;
  const stars = () => (starsCache ??= makeStars(opts, Math.max(200, Math.round(opts.stars))));

  function kick() {
    if (!renderer) ensureRenderer();
    closedFor = 0;
  }

  function ensureRenderer() {
    if (renderer) return;
    renderer = tier === 'webgl' ? startWebGL() : start2d();
    startLoops();
  }

  function releaseRenderer() {
    renderer?.destroy();
    renderer = null;
    stopLoop?.();
    stopLoop = null;
    stopLoops();
    delete el.dataset.active;
  }

  /** One step of the shared loop: update, draw, and let the canvas go once closed for a while. */
  function step(dt: number, draw: (force: boolean) => void, force: boolean) {
    const busy = update(dt);
    if (busy || force) draw(force);
    if (busy) {
      closedFor = 0;
      if (!('active' in el.dataset)) el.dataset.active = '';
    } else {
      if ('active' in el.dataset) {
        draw(true); // clear the last frame
        delete el.dataset.active;
      }
      closedFor += dt;
      if (closedFor > LINGER) queueMicrotask(releaseRenderer);
    }
  }

  function galaxyGeometry() {
    const longer = Math.max(width, height);
    const radiusPx = longer * opts.size;
    const roll = (opts.roll * Math.PI) / 180;
    const tilt = (opts.tilt * Math.PI) / 180;
    return {
      cx: opts.center[0],
      cy: opts.center[1],
      radiusPx,
      roll,
      cosTilt: Math.cos(tilt),
      sinTilt: Math.sin(tilt),
      spin: reduced ? 0 : (opts.spin * Math.PI * 2) / 60,
    };
  }

  // ---- WebGL --------------------------------------------------------------------------------
  function startWebGL() {
    const camera = new Camera();
    const scene = new Scene();
    let gl: WebGLRenderer | null = null;
    let geometry: BufferGeometry | null = null;
    let tri: BufferGeometry | null = null;
    let starMat: ShaderMaterial | null = null;
    let spaceMat: ShaderMaterial | null = null;
    let pr = 1;
    const shared = {
      uMouse: { value: new Vector2() },
      uR: { value: 0 },
      uEdge: { value: opts.edge },
      uTime: { value: reduced ? 14 : 0 },
      uFade: { value: 1 },
      uCenter: { value: new Vector2() },
      uScale: { value: new Vector2(1, 1) },
      uRoll: { value: new Vector2(1, 0) },
      uCosTilt: { value: 1 },
      uSinTilt: { value: 0 },
      uParallax: { value: new Vector2() },
      uSpin: { value: 0 },
    };

    function syncUniforms() {
      const g = galaxyGeometry();
      shared.uMouse.value.set(spot.x * pr, (height - spot.y) * pr);
      shared.uR.value = spot.r * pr;
      shared.uFade.value = spot.fade;
      shared.uTime.value = reduced ? 14 : clock + 20;
      shared.uCenter.value.set(g.cx * 2 - 1, 1 - g.cy * 2);
      shared.uScale.value.set((g.radiusPx / width) * 2, (g.radiusPx / height) * 2);
      shared.uRoll.value.set(Math.cos(g.roll), Math.sin(g.roll));
      shared.uCosTilt.value = g.cosTilt;
      shared.uSinTilt.value = g.sinTilt;
      shared.uSpin.value = g.spin;
      shared.uParallax.value.set(parallaxX, -parallaxY);
    }

    function draw() {
      if (!gl) return;
      syncUniforms();
      gl.render(scene, camera);
    }

    const view: GLView = createGLView(
      layer,
      {
        setup(r) {
          gl = r;
          pr = r.getPixelRatio();
          const s = stars();
          geometry = new BufferGeometry();
          geometry.setAttribute('position', new BufferAttribute(s.position, 3));
          geometry.setAttribute('aColor', new BufferAttribute(s.color, 3));
          geometry.setAttribute('aSeed', new BufferAttribute(s.seed, 2));
          starMat = new ShaderMaterial({
            vertexShader: starsVertex,
            fragmentShader: starsFragment,
            uniforms: {
              ...shared,
              uPointPx: { value: 2 * pr },
              uTwinkle: { value: reduced ? 0 : 1 },
            },
            depthTest: false,
            depthWrite: false,
            blending: CustomBlending,
            blendEquation: AddEquation,
            blendSrc: OneFactor,
            blendDst: OneFactor,
            blendSrcAlpha: ZeroFactor,
            blendDstAlpha: OneFactor,
          });
          spaceMat = new ShaderMaterial({
            vertexShader: spaceVertex,
            fragmentShader: spaceFragment,
            uniforms: {
              ...shared,
              uSpace: { value: new Vector3(...rgb(opts.space)) },
              uNebula: { value: new Vector3(...rgb(opts.nebula)) },
              uCore: { value: new Vector3(...rgb(opts.palette[0])) },
              uArms: { value: opts.arms },
              uTwist: { value: opts.twist },
            },
            depthTest: false,
            depthWrite: false,
            blending: NoBlending,
          });
          tri = fullScreenTriangle();
          const space = new Mesh(tri, spaceMat);
          const points = new Points(geometry, starMat);
          space.frustumCulled = points.frustumCulled = false;
          space.renderOrder = 0;
          points.renderOrder = 1;
          scene.add(space, points);
        },
        resize() {
          if (!gl) return;
          pr = gl.getPixelRatio();
          if (starMat) starMat.uniforms.uPointPx.value = 2 * pr;
        },
        frame(_time, deltaMs, force) {
          const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
          step(dt, draw, force);
        },
        teardown() {
          scene.clear();
          geometry?.dispose();
          tri?.dispose();
          starMat?.dispose();
          spaceMat?.dispose();
          gl = null;
          geometry = tri = null;
          starMat = spaceMat = null;
        },
      },
      {
        maxDpr: opts.maxDpr,
        onState(state) {
          el.classList.toggle('gx--ready', state === 'ready');
          if (state === 'failed') {
            // No WebGL after all: carry on with the 2D version.
            queueMicrotask(() => {
              const wasOpen = !!renderer;
              releaseRenderer();
              tier = '2d';
              el.dataset.tier = tier;
              if (wasOpen) ensureRenderer();
            });
          }
        },
      },
    );

    return {
      draw,
      destroy() {
        view.destroy();
        el.classList.remove('gx--ready');
      },
    };
  }

  // ---- 2D canvas: the disc drawn once into a sprite, turned each frame ----------------------
  function start2d() {
    const canvas = document.createElement('canvas');
    canvas.className = 'gx-canvas';
    const ctx = canvas.getContext('2d');
    layer.append(canvas);
    let dpr = 1;
    let sprite: HTMLCanvasElement | null = null;
    let spriteFor = '';
    const s = stars();
    const fieldCount = Math.round(s.count * 0.1);

    function size() {
      dpr = Math.min(window.devicePixelRatio || 1, opts.maxDpr);
      const w = Math.round(width * dpr);
      const h = Math.round(height * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    }

    function makeSprite(radiusPx: number) {
      const key = `${Math.round(radiusPx)}:${dpr}`;
      if (sprite && spriteFor === key) return sprite;
      const R = Math.max(8, Math.round(radiusPx * dpr));
      const c = document.createElement('canvas');
      c.width = c.height = R * 2;
      const g = c.getContext('2d');
      if (!g) return null;
      const [nr, ng, nb] = rgb(opts.nebula).map((v) => Math.round(v * 255));
      const [cr, cg, cb] = rgb(opts.palette[0]).map((v) => Math.round(v * 255));
      // Dust along the arms: soft blobs on the spiral.
      g.globalCompositeOperation = 'lighter';
      const rand = random(opts.arms * 31 + 7);
      for (let i = 0; i < 260; i++) {
        const r = Math.pow(rand(), 1.2) * 0.95;
        const arm = Math.floor(rand() * opts.arms);
        const a = (arm / opts.arms) * Math.PI * 2 + opts.twist * Math.PI * 2 * r + (rand() - 0.5) * 0.5;
        const x = R + Math.cos(a) * r * R;
        const y = R + Math.sin(a) * r * R;
        const br = R * (0.06 + rand() * 0.1) * (1.2 - r);
        const grad = g.createRadialGradient(x, y, 0, x, y, br);
        grad.addColorStop(0, `rgba(${nr},${ng},${nb},${0.1 * (1 - r)})`);
        grad.addColorStop(1, `rgba(${nr},${ng},${nb},0)`);
        g.fillStyle = grad;
        g.fillRect(x - br, y - br, br * 2, br * 2);
      }
      const core = g.createRadialGradient(R, R, 0, R, R, R * 0.35);
      core.addColorStop(0, `rgba(${cr},${cg},${cb},0.85)`);
      core.addColorStop(0.35, `rgba(${cr},${cg},${cb},0.25)`);
      core.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      g.fillStyle = core;
      g.fillRect(0, 0, R * 2, R * 2);
      // Every third galaxy star.
      for (let i = fieldCount; i < s.count; i += 3) {
        const r = s.position[i * 3];
        const a = s.position[i * 3 + 1];
        const x = R + Math.cos(a) * r * R;
        const y = R + Math.sin(a) * r * R;
        const c3 = [s.color[i * 3], s.color[i * 3 + 1], s.color[i * 3 + 2]].map((v) => Math.round(v * 255));
        const sz = Math.max(1, s.seed[i * 2] * dpr * 1.1);
        g.fillStyle = `rgb(${c3[0]},${c3[1]},${c3[2]})`;
        g.fillRect(x - sz / 2, y - sz / 2, sz, sz);
      }
      sprite = c;
      spriteFor = key;
      return c;
    }

    function draw() {
      if (!ctx) return;
      size();
      const w = canvas.width;
      const h = canvas.height;
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, w, h);
      if (spot.r <= 0 || spot.fade <= 0) return;
      const g = galaxyGeometry();
      ctx.fillStyle = opts.space;
      ctx.fillRect(0, 0, w, h);
      // Field stars, twinkling.
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < fieldCount; i++) {
        const x = ((s.position[i * 3 + 1] + 1) / 2) * w;
        const y = ((1 - s.position[i * 3 + 2]) / 2) * h;
        const tw = reduced
          ? 1
          : 0.6 + 0.4 * Math.sin(clock * (1.2 + s.seed[i * 2 + 1] * 0.45) + s.seed[i * 2 + 1] * 17);
        const v = Math.round(255 * Math.min(1, s.color[i * 3] * 1.6) * tw);
        const sz = Math.max(1, s.seed[i * 2] * dpr);
        ctx.fillStyle = `rgb(${v},${v},${Math.min(255, v + 20)})`;
        ctx.fillRect(x, y, sz, sz);
      }
      // The disc: turned, tilted and rolled.
      const spr = makeSprite(g.radiusPx);
      if (spr) {
        ctx.save();
        ctx.translate(g.cx * w + parallaxX * w * 0.5, g.cy * h + parallaxY * h * 0.5);
        ctx.rotate(g.roll);
        ctx.scale(1, g.cosTilt);
        ctx.rotate(clock * g.spin + (reduced ? 0.8 : 0));
        ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
        ctx.restore();
      }
      // Cut it to the window: a soft circle with a wobbly edge.
      ctx.globalCompositeOperation = 'destination-in';
      const cx = spot.x * dpr;
      const cy = spot.y * dpr;
      const r = spot.r * dpr;
      const t = reduced ? 3 : clock;
      ctx.beginPath();
      for (let k = 0; k <= 64; k++) {
        const a = (k / 64) * Math.PI * 2;
        const n =
          Math.sin(a * 3 + t * 0.7) * 0.5 + Math.sin(a * 5 - t * 1.1 + 1.3) * 0.3 + Math.sin(a * 9 + t * 0.4) * 0.2;
        const rr = r * (1 + n * 0.12 * opts.edge);
        if (k === 0) ctx.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
        else ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      const grad = ctx.createRadialGradient(cx, cy, Math.max(0, r * 0.6), cx, cy, r * 1.12);
      grad.addColorStop(0, `rgba(0,0,0,${spot.fade})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }

    stopLoop = onFrame((_t, deltaMs) => {
      const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
      if (renderer) step(dt, draw, false);
    });
    el.classList.add('gx--ready');
    return {
      draw,
      destroy() {
        canvas.remove();
        sprite = null;
        el.classList.remove('gx--ready');
      },
    };
  }

  // ---- Input ------------------------------------------------------------------------------
  function aim(e: PointerEvent | { clientX: number; clientY: number }, jump = false) {
    const rect = el.getBoundingClientRect();
    spot.tx = e.clientX - rect.left;
    spot.ty = e.clientY - rect.top;
    // Arriving: open where the pointer is, don't slide in from wherever it closed.
    if (jump || spot.r < 1) {
      spot.x = spot.tx;
      spot.y = spot.ty;
    }
  }

  const onEnter = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    hovering = true;
    aim(e);
    kick();
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch' && !pressing) return;
    if (e.pointerType !== 'touch') hovering = true;
    aim(e);
    kick();
  };
  const onLeave = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    hovering = false;
  };
  const onDown = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    pressing = true;
    downAt = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    if (!isFull()) aim(e, true);
    kick();
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    pressing = false;
    const held = downAt ? e.timeStamp - downAt.t : 0;
    const still = !!downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 12;
    const tap = still && held < 350;
    downAt = null;
    if (isLink && still && !tap) {
      // Holding to look isn't a press of the link: the browser may still send a click.
      blockClick = true;
      window.clearTimeout(blockTimer);
      blockTimer = window.setTimeout(() => (blockClick = false), 400);
    }
    if (!tap || !tapToggle) return;
    if (isLink && tapFull) return; // second tap: follow the link
    if (isLink) {
      blockClick = true;
      window.clearTimeout(blockTimer);
      blockTimer = window.setTimeout(() => (blockClick = false), 700);
    }
    if (!tapFull) aim(e);
    setFull(!tapFull);
  };
  const onCancel = () => {
    pressing = false;
    downAt = null;
  };
  const onClick = (e: MouseEvent) => {
    if (blockClick) {
      e.preventDefault();
      blockClick = false;
      return;
    }
    if (clickBurst) {
      if (e.detail === 0) {
        // From the keyboard: open from the middle.
        spot.tx = width / 2;
        spot.ty = height / 2;
      } else aim(e);
      burstUntil = clock + 1.1;
      sound.play('components/shimmer', { gain: 0.2, vary: 0.05 });
      kick();
    }
  };
  const onFocusIn = () => {
    if (!el.matches(':focus-visible') && !el.querySelector(':focus-visible')) return;
    focusFull = true;
    if (spot.r < 1) {
      spot.tx = spot.x = width / 2;
      spot.ty = spot.y = height / 2;
    }
    kick();
  };
  const onFocusOut = () => {
    focusFull = false;
    kick();
  };
  // A tap somewhere else closes a tapped-open element.
  const onDocDown = (e: PointerEvent) => {
    if (tapFull && !el.contains(e.target as Node)) setFull(false);
  };
  // Holding a finger on a link would open the browser's menu instead.
  const onContextMenu = (e: Event) => {
    if (pressing) e.preventDefault();
  };
  // Off screen: close and give the canvas back.
  const io = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting || !renderer) return;
    hovering = pressing = tapFull = false;
    spot.r = 0;
    lastTarget = 0;
    el.dataset.reveal = 'closed';
    releaseRenderer();
  });
  io.observe(el);

  function setFull(full: boolean) {
    if (full && !tapFull) sound.play('components/shimmer', { gain: 0.18, vary: 0.05 });
    tapFull = full;
    kick();
  }

  el.addEventListener('pointerenter', onEnter);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerleave', onLeave);
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onCancel);
  el.addEventListener('click', onClick);
  el.addEventListener('focusin', onFocusIn);
  el.addEventListener('focusout', onFocusOut);
  el.addEventListener('contextmenu', onContextMenu);
  document.addEventListener('pointerdown', onDocDown);
  el.dataset.mounted = '';

  return {
    get tier() {
      return tier;
    },
    setFull,
    destroy() {
      releaseRenderer();
      ro.disconnect();
      io.disconnect();
      window.clearTimeout(blockTimer);
      el.removeEventListener('pointerenter', onEnter);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('click', onClick);
      el.removeEventListener('focusin', onFocusIn);
      el.removeEventListener('focusout', onFocusOut);
      el.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('pointerdown', onDocDown);
      sound.dispose();
      layer.remove();
      for (const key of ['through', 'reveal', 'motion', 'tier', 'active', 'mounted']) delete el.dataset[key];
    },
  };
}
