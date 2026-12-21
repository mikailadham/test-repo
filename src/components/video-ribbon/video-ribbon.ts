import { gsap } from 'gsap';
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  LinearFilter,
  Mesh,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  Texture,
  VideoTexture,
  type WebGLRenderer,
} from 'three';
import { createGLView, webglSupported, type GLView } from '../../lib/gl/view';
import { onInView } from '../../lib/in-view';
import { onFrame } from '../../lib/loop';
import { usePointer } from '../../lib/pointer';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import './video-ribbon.css';

/** The path the ribbon takes: a wave across the element, a film strip curling down it, or a ring round a heading. */
export type RibbonShape = 'wave' | 'film' | 'ring';

export interface RibbonOptions {
  shape: RibbonShape;
  /** Ribbon width as a share of the element's height (on narrow screens, of its width). */
  width: number;
  /** How far it twists, in half-turns either way (0 = flat). */
  twist: number;
  /** Extra twist, in half-turns, by the time you've scrolled past it. */
  scrollTwist: number;
  /** How fast it flows on its own, in ribbon widths per second (0 = only when scrolled). */
  flow: number;
  /** How far it flows per pixel scrolled (1 = as fast as the page). */
  scrollFlow: number;
  /** How much the pointer bends it (0–1). */
  bend: number;
  /** Film only: how many frames the video is cut into across its width; each frame on the strip shows the next. */
  cells: number;
  /** Ring only: the element inside to wrap the ring round. */
  target: string;
  /** The video's width ÷ height. */
  aspect: number;
  /** Brightness of the ribbon (1 = as the video is). Lower it behind text. */
  dim: number;
  webgl: boolean;
  maxDpr: number;
}

export const defaults: RibbonOptions = {
  shape: 'wave',
  width: 0.2,
  twist: 1.2,
  scrollTwist: 1.5,
  flow: 0.35,
  scrollFlow: 0.8,
  bend: 0.6,
  cells: 4,
  target: 'h1, h2',
  aspect: 4,
  dim: 1,
  webgl: true,
  maxDpr: 2,
};

export interface RibbonInstance {
  readonly tier: 'webgl' | 'css';
  /** Start or stop the video (and the ribbon's own flow). */
  setPlaying(on: boolean): void;
  destroy(): void;
}

/** Segments along the ribbon. Fine enough that the twist and the curve stay smooth. */
const SEGMENTS = 520;

const vertexShader = /* glsl */ `
uniform float uRepeat;
uniform float uFlow;
varying vec2 vUv;
varying float vS;
varying vec3 vNormal;
varying vec3 vView;
varying float vZ;
void main() {
  vS = uv.x;
  vUv = vec2(uv.x * uRepeat - uFlow, uv.y);
  vec4 world = modelMatrix * vec4(position, 1.0);
  vZ = world.z;
  vec4 mv = viewMatrix * world;
  vView = -mv.xyz;
  vNormal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}
`;

const fragmentShader = /* glsl */ `
uniform sampler2D uMap;
uniform float uFilm;
uniform float uCells;
uniform float uFrameAspect;
uniform float uSide;
uniform float uFadeEnds;
uniform float uBackDim;
uniform float uDim;
uniform vec3 uBase;
varying vec2 vUv;
varying float vS;
varying vec3 vNormal;
varying vec3 vView;
varying float vZ;

float roundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  // The ring is drawn twice: the half in front of the heading, then the half behind it.
  if (uSide > 0.5 && vZ < 0.0) discard;
  if (uSide < -0.5 && vZ >= 0.0) discard;

  float v = vUv.y;
  float alpha = 1.0;
  vec3 col;
  if (uFilm > 0.5) {
    // A film strip: dark base, sprocket holes along both edges, a frame of the video in each cell.
    float k = floor(vUv.x);
    float lx = fract(vUv.x);
    float cell = mod(k, uCells);
    float m = 0.15;
    float gap = 0.035;
    vec2 pic = vec2((lx - gap) / (1.0 - 2.0 * gap), (v - m) / (1.0 - 2.0 * m));
    vec2 aa = fwidth(pic) * 1.2;
    float inside = smoothstep(0.0, aa.x, pic.x) * smoothstep(1.0, 1.0 - aa.x, pic.x)
      * smoothstep(0.0, aa.y, pic.y) * smoothstep(1.0, 1.0 - aa.y, pic.y);
    vec3 video = texture2D(uMap, vec2((cell + clamp(pic.x, 0.002, 0.998)) / uCells, clamp(pic.y, 0.0, 1.0))).rgb;
    col = mix(uBase, video, inside);
    // Four holes per frame along each edge, in units where the strip is 1 wide.
    float edge = v < 0.5 ? v : 1.0 - v;
    vec2 hp = vec2((fract(lx * 4.0) - 0.5) * uFrameAspect / 4.0, edge - m * 0.5);
    float d = roundedBox(hp, vec2(0.032, 0.034), 0.012);
    alpha *= smoothstep(-fwidth(d), fwidth(d), d);
  } else {
    col = texture2D(uMap, vec2(fract(vUv.x), v)).rgb;
  }

  // Light: brighter where it faces the light, darker edge-on, a sheen where the twist catches it.
  vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 view = normalize(vView);
  vec3 light = normalize(vec3(-0.35, 0.55, 0.75));
  float facing = abs(dot(n, view));
  float diffuse = max(dot(n, light), 0.0);
  float sheen = pow(max(dot(n, normalize(light + view)), 0.0), 48.0);
  col *= (0.8 + 0.26 * diffuse) * mix(0.55, 1.0, smoothstep(0.0, 0.7, facing)) * uDim;
  if (!gl_FrontFacing) col *= uBackDim;
  col += sheen * 0.42 * vec3(1.0, 0.97, 0.9);
  col += pow(1.0 - facing, 3.0) * 0.12;

  // Soft long edges (antialiasing) and faded ends.
  float fw = fwidth(v) * 1.5;
  alpha *= smoothstep(0.0, fw, v) * smoothstep(1.0, 1.0 - fw, v);
  alpha *= mix(1.0, smoothstep(0.0, 0.05, vS) * smoothstep(1.0, 0.95, vS), uFadeEnds);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

/** Per-shape settings that aren't options: lens, how far ends fade, how dark the back is. */
const SHAPES = {
  wave: { fov: 32, fade: 1, backDim: 0.62 },
  film: { fov: 32, fade: 1, backDim: 0.55 },
  ring: { fov: 22, fade: 0, backDim: 0.42 },
} as const;

/**
 * Expects:
 *   <div class="vr">                                ← el
 *     <div class="vr-stage" aria-hidden="true">
 *       <div class="vr-strip"><video class="vr-video" muted playsinline loop preload="none" poster="…">…</video></div>
 *     </div>
 *     <div class="vr-content">… a heading …</div>
 *     <button class="vr-toggle" hidden>Pause video</button>
 *   </div>
 * Without WebGL the strip (a flat, skewed band) plays the video; with WebGL the same video is the
 * texture of a long, twisting ribbon drawn into a canvas inside the stage.
 */
export function mount(el: HTMLElement, options: Partial<RibbonOptions> = {}): RibbonInstance {
  const opts = { ...defaults, ...options };
  const shape = SHAPES[opts.shape];
  const reduced = prefersReducedMotion();
  const stage = el.querySelector<HTMLElement>('.vr-stage') ?? el;
  const video = el.querySelector<HTMLVideoElement>('video.vr-video');
  const toggle = el.querySelector<HTMLButtonElement>('.vr-toggle');
  el.dataset.mounted = '';
  el.dataset.shape = opts.shape;
  if (video) {
    // Muted and inline, or phones won't play it without a tap (React doesn't render `muted` on the server).
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
  }

  // ---- The video: plays only while on screen, the tab is showing and nobody paused it ------------------
  let visible = false;
  // Reduced motion starts paused on the poster; the button plays it.
  let userPaused = reduced;
  let blocked = false; // the browser refused to autoplay: wait for a press of the button
  let playing = false;

  function updateToggle() {
    if (!toggle) return;
    toggle.hidden = !video;
    toggle.textContent = playing || (!userPaused && !blocked) ? 'Pause video' : 'Play video';
  }

  function syncVideo() {
    if (!video) return;
    const want = visible && !userPaused && !blocked && !document.hidden;
    if (want && video.paused) {
      video.play().catch((err: DOMException) => {
        // Low-power modes and strict autoplay settings refuse; the poster stays and the button plays it.
        if (err?.name === 'NotAllowedError') {
          blocked = true;
          updateToggle();
        }
      });
    } else if (!want && !video.paused) {
      video.pause();
    }
  }

  const onPlaying = () => {
    playing = true;
    el.dataset.state = 'playing';
    updateToggle();
  };
  const onPause = () => {
    playing = false;
    el.dataset.state = 'paused';
    updateToggle();
  };
  const onVisibility = () => syncVideo();
  const onToggle = () => {
    if (playing || (!userPaused && !blocked)) {
      userPaused = true;
    } else {
      userPaused = false;
      blocked = false;
    }
    syncVideo();
    updateToggle();
  };
  video?.addEventListener('playing', onPlaying);
  video?.addEventListener('pause', onPause);
  document.addEventListener('visibilitychange', onVisibility);
  toggle?.addEventListener('click', onToggle);
  el.dataset.state = 'paused';
  updateToggle();

  const stopInView = onInView(el, (v) => {
    visible = v;
    syncVideo();
    if (!v) hush();
  });

  // ---- Scroll: progress through the element and speed ----------------------------------------------------
  let lastScroll = window.scrollY;
  let scrollSpeed = 0; // smoothed, -1..1
  let progress = 0.5; // 0: just coming into view at the bottom, 1: just gone off the top
  function readScroll(dt: number) {
    const y = window.scrollY;
    // Capped per frame, so coming back on screen after a long jump doesn't fling it.
    const delta = gsap.utils.clamp(-160, 160, y - lastScroll);
    lastScroll = y;
    const rect = el.getBoundingClientRect();
    const vh = window.innerHeight || 1;
    progress = gsap.utils.clamp(0, 1, (vh - rect.top) / (vh + rect.height));
    const raw = gsap.utils.clamp(-1, 1, delta / dt / 2600);
    scrollSpeed += (raw - scrollSpeed) * (1 - Math.exp(-dt * (Math.abs(raw) > Math.abs(scrollSpeed) ? 12 : 3)));
    if (Math.abs(scrollSpeed) < 1e-3) scrollSpeed = 0;
    return delta;
  }

  // ---- Sound: a soft rush of air that follows how fast the ribbon is moving ----------------------------
  const sound = soundScope();
  const air = sound.loop('components/air-loop', { gain: 0, filter: { type: 'lowpass', freq: 400, q: 0.7 } });
  let airLevel = 0;
  let gusting = false;
  /** Called every frame while on screen with how fast it's moving (0–1). */
  function moveSound(motion: number) {
    airLevel += (Math.min(1, motion) - airLevel) * 0.15;
    if (airLevel < 0.01) airLevel = 0;
    air.set({ gain: airLevel * 0.5, rate: 0.85 + airLevel * 0.4, filter: { freq: 380 + airLevel * 3200 } });
    // A whoosh as a fast flick starts.
    if (!gusting && motion > 0.55) {
      gusting = true;
      sound.play(['components/whoosh-1', 'components/whoosh-2'], { gain: 0.32, vary: 0.08, throttle: 700 });
    } else if (gusting && motion < 0.25) gusting = false;
  }
  function hush() {
    airLevel = 0;
    gusting = false;
    air.set({ gain: 0 });
  }

  // ---- No WebGL: the flat strip plays the video and drifts a little with the scroll ----------------------
  if (!opts.webgl || !webglSupported() || !video) {
    el.dataset.tier = 'css';
    let stopStrip: (() => void) | null = null;
    const stopWatch = reduced
      ? () => {}
      : onInView(el, (v) => {
          if (v && !stopStrip) {
            lastScroll = window.scrollY;
            stopStrip = onFrame((_time, deltaMs) => {
              const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
              readScroll(dt);
              el.style.setProperty('--vr-p', progress.toFixed(4));
              moveSound(Math.abs(scrollSpeed) * 1.3);
            });
          } else if (!v && stopStrip) {
            stopStrip();
            stopStrip = null;
          }
        });
    return finish(() => {
      stopWatch();
      stopStrip?.();
    });
  }

  // ---- WebGL ---------------------------------------------------------------------------------------------
  el.dataset.tier = 'webgl';
  const pointer = usePointer();
  const scene = new Scene();
  const camera = new PerspectiveCamera(shape.fov, 1, 1, 10_000);
  const count = (SEGMENTS + 1) * 2;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const index: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const s = i / SEGMENTS;
    uvs.set([s, 0, s, 1], i * 4);
    if (i < SEGMENTS) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  // The centre line, its tangents and the width direction, per point along the ribbon.
  const cx = new Float32Array(SEGMENTS + 1);
  const cy = new Float32Array(SEGMENTS + 1);
  const cz = new Float32Array(SEGMENTS + 1);
  const ax = new Float32Array(SEGMENTS + 1); // ring: the band's own up direction
  const ay = new Float32Array(SEGMENTS + 1);
  const az = new Float32Array(SEGMENTS + 1);

  let renderer: WebGLRenderer | null = null;
  let material: ShaderMaterial | null = null;
  let geometry: BufferGeometry | null = null;
  let mesh: Mesh | null = null;
  let posterTexture: Texture | null = null;
  let videoTexture: VideoTexture | null = null;
  let videoReady = false;
  let dirty = true;

  // Layout, in CSS pixels (one world unit is one pixel on the plane z = 0).
  let W = 1;
  let H = 1;
  let ribbonW = 1;
  let length = 1;
  let repeat = 1;
  let unit = 1; // length of one video (or one film frame) along the ribbon, px
  // Ring: centre, radii and tilt.
  let ring = { x: 0, y: 0, rx: 1, rz: 1, tilt: 0.3 };

  // Motion state.
  let flowPx = 0;
  let phase = 0; // the path's own slow undulation
  let bendX = 0; // smoothed pointer position in the element (px from centre) and how much it bends
  let bendY = 0;
  let bendAmt = 0;
  let lastFlow = NaN;
  let lastTwist = NaN;
  let lastBend = NaN;
  let lastProgress = NaN;
  let shownAt = -1;

  const front = opts.shape === 'ring' ? document.createElement('canvas') : null;
  const frontCtx = front?.getContext('2d') ?? null;
  if (front) {
    front.className = 'vr-front';
    front.setAttribute('aria-hidden', 'true');
    el.append(front);
  }

  const poster = new Image();
  poster.decoding = 'async';
  const posterSrc = video.getAttribute('poster');
  const onPosterLoad = () => {
    if (posterTexture) posterTexture.needsUpdate = true;
    dirty = true;
  };
  poster.addEventListener('load', onPosterLoad);
  if (posterSrc) poster.src = posterSrc;

  const onLoaded = () => {
    videoReady = true;
    if (material && videoTexture) material.uniforms.uMap.value = videoTexture;
    dirty = true;
  };
  video.addEventListener('loadeddata', onLoaded);

  function twistAt(m: number, amount: number) {
    // A travelling wave of twist: m is the distance along the ribbon's material, so twists flow with the video.
    return amount * (Math.PI / 2) * Math.sin((m / length) * Math.PI * 2 * 1.15 + phase * 0.6);
  }

  /** Where the centre of the ribbon is at s (0–1), before the pointer bends it. */
  function centre(s: number, i: number) {
    const TAU = Math.PI * 2;
    if (opts.shape === 'ring') {
      // Clockwise seen from above, so the half in front reads left to right.
      const t = -s * TAU;
      const rock = reduced ? 0 : (progress - 0.5) * 0.22;
      const tilt = ring.tilt + rock + (bendY / H) * 0.25 * opts.bend * bendAmt;
      const roll = -0.06 + (reduced ? 0 : Math.sin(phase * 0.5) * 0.03) - (bendX / W) * 0.18 * opts.bend * bendAmt;
      // A circle in the horizontal plane, tipped towards you, then rolled a little.
      const x0 = Math.cos(t) * ring.rx;
      const z0 = Math.sin(t) * ring.rz;
      const ripple = reduced ? 0 : Math.sin(t * 3 + phase) * 0.04 * ring.rz;
      const y1 = -z0 * Math.sin(tilt) + ripple;
      const z1 = z0 * Math.cos(tilt);
      const cr = Math.cos(roll);
      const sr = Math.sin(roll);
      cx[i] = ring.x + x0 * cr - y1 * sr;
      cy[i] = ring.y + x0 * sr + y1 * cr;
      cz[i] = z1;
      // The band stands up along the ring's axis.
      const ux = 0;
      const uy = Math.cos(tilt);
      const uz = Math.sin(tilt);
      ax[i] = ux * cr - uy * sr;
      ay[i] = ux * sr + uy * cr;
      az[i] = uz;
      return;
    }
    // On a tall, narrow screen the path runs further past the sides, so it still lies across the screen.
    const narrow = W < H;
    if (opts.shape === 'wave') {
      const span = narrow ? 1.6 : 1.28;
      cx[i] = (s - 0.5) * span * W;
      cy[i] =
        H *
        ((narrow ? 0.11 : 0.16) * Math.sin(TAU * (narrow ? 0.8 : 0.62) * s + phase * 0.9 + 0.6) +
          0.05 * Math.sin(TAU * 1.45 * s - phase * 1.3 + progress * 2.4) +
          (narrow ? 0.06 : (s - 0.5) * 0.28));
      cz[i] = H * (narrow ? 0.22 : 0.34) * Math.sin(TAU * 0.7 * s + phase * 0.7 + progress * 1.5);
    } else {
      // Film: a strip that sweeps down across the element in a long S, coming towards you and going away.
      const span = narrow ? 1.7 : 1.24;
      cx[i] = (s - 0.5) * span * W + W * 0.05 * Math.sin(TAU * 0.9 * s + phase);
      cy[i] =
        H * (narrow ? 0.3 - 0.34 * s : 0.26 - 0.52 * s) +
        H * (narrow ? 0.07 : 0.12) * Math.sin(TAU * 0.85 * s + phase * 0.8 + progress * 2);
      cz[i] = H * (narrow ? 0.3 : 0.42) * Math.sin(TAU * 0.55 * s + 0.4 + phase * 0.6 + progress * 1.2);
    }
  }

  function layout(w: number, h: number) {
    W = w;
    H = h;
    const dist = h / 2 / Math.tan(((shape.fov / 2) * Math.PI) / 180);
    camera.aspect = w / h;
    camera.near = Math.max(1, dist * 0.05);
    camera.far = dist * 4;
    camera.position.set(0, 0, dist);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    ribbonW = opts.width * Math.min(h, Math.max(w * 0.75, h * 0.5));

    if (opts.shape === 'ring') {
      // Wrap the ring round the target heading: wide enough to clear it, tipped enough that the front of
      // the ring passes under it and the back over it.
      const box = el.getBoundingClientRect();
      const target = el.querySelector<HTMLElement>(opts.target);
      const t = target ? (textBox(target) ?? target.getBoundingClientRect()) : null;
      const cxPx = t ? t.left + t.width / 2 - box.left : box.width / 2;
      const cyPx = t ? t.top + t.height / 2 - box.top : box.height / 2;
      const tw = t?.width ?? w * 0.6;
      const th = t?.height ?? h * 0.2;
      ribbonW = opts.width * Math.min(h, w * 0.9);
      const rx = Math.min(w * 0.47, Math.max(tw / 2 + ribbonW, w * 0.3));
      const rz = Math.min(rx, dist * 0.32);
      const need = th / 2 + ribbonW * 0.75;
      ring = {
        x: cxPx - w / 2,
        y: h / 2 - cyPx,
        rx,
        rz,
        tilt: Math.asin(Math.min(0.9, need / rz)),
      };
    }

    // Length along the centre line (at rest), so the video keeps its shape on the ribbon.
    const prevProgress = progress;
    const prevPhase = phase;
    progress = 0.5;
    phase = 0;
    length = 0;
    for (let i = 0; i <= SEGMENTS; i++) {
      centre(i / SEGMENTS, i);
      if (i) length += Math.hypot(cx[i] - cx[i - 1], cy[i] - cy[i - 1], cz[i] - cz[i - 1]);
    }
    progress = prevProgress;
    phase = prevPhase;
    const aspect = opts.aspect;
    if (opts.shape === 'film') {
      // One cell of the video per frame, with the film's border round it.
      unit = (ribbonW * 0.7 * (aspect / opts.cells)) / 0.93;
    } else {
      unit = ribbonW * aspect;
    }
    repeat = length / unit;
    // The ring is closed: a whole number of videos round it, so there's no seam.
    if (opts.shape === 'ring') repeat = Math.max(1, Math.round(repeat));
    unit = length / repeat;
    if (material) {
      material.uniforms.uRepeat.value = repeat;
      material.uniforms.uFrameAspect.value = unit / ribbonW;
    }
    if (front && renderer) {
      const dpr = renderer.getPixelRatio();
      front.width = Math.round(w * dpr);
      front.height = Math.round(h * dpr);
    }
    dirty = true;
  }

  /** Build the ribbon's vertices for the current state. */
  function build() {
    const twist = opts.twist + opts.scrollTwist * (reduced ? 0 : progress);
    // The pointer, against where each point of the centre line is on screen: the ribbon bulges towards
    // you round it and eases aside, most a little way out from the pointer and smoothly to nothing beyond.
    const camZ = camera.position.z;
    const reach = Math.max(W, H) * 0.2;
    const push = bendAmt * opts.bend;
    for (let i = 0; i <= SEGMENTS; i++) {
      centre(i / SEGMENTS, i);
      if (push > 0 && opts.shape !== 'ring') {
        const k = camZ / Math.max(1, camZ - cz[i]);
        const dx = cx[i] * k - bendX;
        const dy = cy[i] * k - bendY;
        const f = Math.exp(-(dx * dx + dy * dy) / (reach * reach)) * push;
        cx[i] += dx * f * 0.5;
        cy[i] += dy * f * 0.5;
        cz[i] += f * Math.min(H, W) * 0.3;
      }
    }
    for (let i = 0; i <= SEGMENTS; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(SEGMENTS, i + 1);
      let tx = cx[b] - cx[a];
      let ty = cy[b] - cy[a];
      let tz = cz[b] - cz[a];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl;
      ty /= tl;
      tz /= tl;
      // Base width direction: the ring's axis, or across the path facing you (z × t).
      let bx: number, by: number, bz: number;
      if (opts.shape === 'ring') {
        bx = ax[i];
        by = ay[i];
        bz = az[i];
      } else {
        bx = -ty;
        by = tx;
        bz = 0;
      }
      // Make it exactly perpendicular to the tangent.
      const dot = bx * tx + by * ty + bz * tz;
      bx -= dot * tx;
      by -= dot * ty;
      bz -= dot * tz;
      const bl = Math.hypot(bx, by, bz) || 1;
      bx /= bl;
      by /= bl;
      bz /= bl;
      // n = t × b
      const nx = ty * bz - tz * by;
      const ny = tz * bx - tx * bz;
      const nz = tx * by - ty * bx;
      // Twist: turn the width direction round the tangent.
      const m = (i / SEGMENTS) * length - flowPx;
      const ang = twistAt(m, twist);
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      const wx = bx * c + nx * s;
      const wy = by * c + ny * s;
      const wz = bz * c + nz * s;
      // …and the normal with it: n·cos − b·sin.
      const nnx = nx * c - bx * s;
      const nny = ny * c - by * s;
      const nnz = nz * c - bz * s;
      const half = ribbonW / 2;
      const p = i * 6;
      positions[p] = cx[i] - wx * half;
      positions[p + 1] = cy[i] - wy * half;
      positions[p + 2] = cz[i] - wz * half;
      positions[p + 3] = cx[i] + wx * half;
      positions[p + 4] = cy[i] + wy * half;
      positions[p + 5] = cz[i] + wz * half;
      normals[p] = normals[p + 3] = nnx;
      normals[p + 1] = normals[p + 4] = nny;
      normals[p + 2] = normals[p + 5] = nnz;
    }
    if (geometry) {
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.normal.needsUpdate = true;
    }
    lastTwist = twist;
  }

  const view: GLView = createGLView(
    stage,
    {
      async setup(r) {
        // Start on the poster, so the ribbon never shows up blank.
        if (posterSrc) await poster.decode().catch(() => {});
        renderer = r;
        posterTexture = new Texture(poster);
        posterTexture.minFilter = LinearFilter;
        posterTexture.generateMipmaps = false;
        if (poster.complete && poster.naturalWidth) posterTexture.needsUpdate = true;
        videoTexture = new VideoTexture(video!);
        videoTexture.minFilter = LinearFilter;
        videoTexture.magFilter = LinearFilter;
        videoTexture.generateMipmaps = false;
        geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        geometry.setAttribute('normal', new BufferAttribute(normals, 3));
        geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
        geometry.setIndex(index);
        const film = opts.shape === 'film';
        material = new ShaderMaterial({
          vertexShader,
          fragmentShader,
          side: DoubleSide,
          transparent: true,
          uniforms: {
            uMap: { value: videoReady ? videoTexture : posterTexture },
            uRepeat: { value: repeat },
            uFlow: { value: 0 },
            uFilm: { value: film ? 1 : 0 },
            uCells: { value: film ? opts.cells : 1 },
            uFrameAspect: { value: unit / ribbonW },
            uSide: { value: 0 },
            uFadeEnds: { value: shape.fade },
            uBackDim: { value: shape.backDim },
            uDim: { value: opts.dim },
            uBase: { value: [0.07, 0.065, 0.06] },
          },
        });
        mesh = new Mesh(geometry, material);
        mesh.frustumCulled = false;
        scene.add(mesh);
        dirty = true;
      },
      resize(w, h) {
        layout(w, h);
      },
      frame(time, deltaMs, force) {
        if (!renderer || !material) return;
        const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
        // Reduced motion: a still ribbon, whatever the scroll.
        const scrolled = reduced ? 0 : readScroll(dt);
        const moving = !reduced && !userPaused && !blocked;
        if (!reduced) {
          // Flow: on its own while playing, and with the scroll either way.
          flowPx += scrolled * opts.scrollFlow + (moving ? opts.flow * ribbonW * dt : 0);
          if (moving) phase += dt * 0.35;
          // The pointer: over the element with a mouse, or a finger held down on it.
          const rect = el.getBoundingClientRect();
          const p = pointer.state;
          const inside =
            p.active &&
            p.x >= rect.left &&
            p.x <= rect.right &&
            p.y >= rect.top &&
            p.y <= rect.bottom &&
            (p.type === 'mouse' || p.pressed);
          const k = 1 - Math.exp(-dt * 5);
          if (inside) {
            bendX += (p.x - rect.left - rect.width / 2 - bendX) * k;
            bendY += (rect.top + rect.height / 2 - p.y - bendY) * k;
          }
          bendAmt += ((inside ? 1 : 0) - bendAmt) * (1 - Math.exp(-dt * (inside ? 3 : 2.4)));
          if (bendAmt < 1e-3) bendAmt = 0;
          moveSound(Math.abs(scrollSpeed) * 1.3 + (inside ? Math.min(1, p.speed / 1800) * 0.6 : 0));
        }
        const twist = opts.twist + opts.scrollTwist * (reduced ? 0 : progress);
        // Draw only when something moved (including the last step of a bend settling to nothing).
        const changed =
          force ||
          dirty ||
          moving ||
          playing ||
          flowPx !== lastFlow ||
          twist !== lastTwist ||
          bendAmt !== lastBend ||
          progress !== lastProgress;
        if (!changed) return;
        dirty = false;
        lastFlow = flowPx;
        lastBend = bendAmt;
        lastProgress = progress;
        build();
        const u = material.uniforms;
        const cells = opts.shape === 'film' ? opts.cells : 1;
        // Keep the shader's number small: it only needs the flow modulo one full set of cells.
        u.uFlow.value = (((flowPx / unit) % cells) + cells) % cells;
        u.uMap.value = videoReady ? videoTexture : posterTexture;
        // For tests and styling: how far it has flowed (in videos or frames) and how much it twists.
        if (time - shownAt > 0.15) {
          shownAt = time;
          el.style.setProperty('--vr-flow', (flowPx / unit).toFixed(3));
          el.style.setProperty('--vr-twist', twist.toFixed(3));
        }
        if (front && frontCtx && view.canvas) {
          // The half of the ring in front of the heading goes on a canvas above it; the rest stays behind.
          u.uSide.value = 1;
          renderer.render(scene, camera);
          frontCtx.clearRect(0, 0, front.width, front.height);
          frontCtx.drawImage(view.canvas, 0, 0, front.width, front.height);
          u.uSide.value = -1;
        }
        renderer.render(scene, camera);
      },
      teardown() {
        if (mesh) scene.remove(mesh);
        geometry?.dispose();
        material?.dispose();
        posterTexture?.dispose();
        videoTexture?.dispose();
        mesh = null;
        geometry = null;
        material = null;
        posterTexture = null;
        videoTexture = null;
        renderer = null;
        if (front && frontCtx) frontCtx.clearRect(0, 0, front.width, front.height);
      },
    },
    {
      maxDpr: opts.maxDpr,
      antialias: true,
      onState(state) {
        el.classList.toggle('vr--gl', state === 'ready');
        if (state === 'failed') el.dataset.tier = 'css';
      },
    },
  );

  // Fonts arriving change the heading's size: wrap the ring round it again.
  let fontsGone = false;
  if (opts.shape === 'ring') {
    document.fonts?.ready.then(() => {
      if (!fontsGone && renderer) layout(W, H);
    });
  }

  return finish(() => {
    fontsGone = true;
    view.destroy();
    pointer.release();
    poster.removeEventListener('load', onPosterLoad);
    video.removeEventListener('loadeddata', onLoaded);
    front?.remove();
    el.classList.remove('vr--gl');
    el.style.removeProperty('--vr-flow');
    el.style.removeProperty('--vr-twist');
  });

  function finish(cleanup: () => void): RibbonInstance {
    return {
      get tier() {
        return el.dataset.tier === 'webgl' ? 'webgl' : 'css';
      },
      setPlaying(on: boolean) {
        userPaused = !on;
        if (on) blocked = false;
        syncVideo();
        updateToggle();
      },
      destroy() {
        cleanup();
        stopInView();
        sound.dispose();
        video?.removeEventListener('playing', onPlaying);
        video?.removeEventListener('pause', onPause);
        document.removeEventListener('visibilitychange', onVisibility);
        toggle?.removeEventListener('click', onToggle);
        if (video && !video.paused) video.pause();
        if (toggle) toggle.hidden = true;
        el.style.removeProperty('--vr-p');
        delete el.dataset.state;
        delete el.dataset.shape;
        delete el.dataset.tier;
        delete el.dataset.mounted;
      },
    };
  }
}

/** The box round an element's text: the lines themselves, not the full width of the blocks they're in. */
function textBox(target: HTMLElement): DOMRect | null {
  const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) {
      if (!r.width || !r.height) continue;
      left = Math.min(left, r.left);
      top = Math.min(top, r.top);
      right = Math.max(right, r.right);
      bottom = Math.max(bottom, r.bottom);
    }
  }
  return left < right ? new DOMRect(left, top, right - left, bottom - top) : null;
}
