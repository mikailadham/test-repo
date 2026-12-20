import { gsap } from 'gsap';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearSRGBColorSpace,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { getLenis } from '../../lib/scroll';
import { createGLView, webglSupported, type GLView } from '../../lib/gl/view';
import { createImageAtlas, type ImageAtlas } from '../../lib/gl/atlas';
import { onFrame } from '../../lib/loop';
import { soundScope } from '../../lib/sound';
import './hyperspace-tunnel.css';

export interface TunnelOptions {
  /** Rings of tiles down the tunnel. */
  rings: number;
  /** Tiles round each ring. */
  perRing: number;
  /** How far each ring is turned from the last (radians), so the tiles spiral. */
  twist: number;
  /** How hard it speeds up: 1 is a steady speed, higher starts slower and ends faster. */
  speedCurve: number;
  /** Light streaks flying past (0 = none). */
  streaks: number;
  /** The spinning object you come out at. */
  endObject: boolean;
  webgl: boolean;
  maxDpr: number;
}

export const defaults: TunnelOptions = {
  rings: 24,
  perRing: 8,
  twist: 0.2,
  speedCurve: 2.4,
  streaks: 320,
  endObject: true,
  webgl: true,
  maxDpr: 2,
};

export interface TunnelInstance {
  readonly tier: 'webgl' | 'list' | 'static';
  destroy(): void;
}

const R = 5; // tunnel radius
const CARD_ASPECT = 1.25; // tile length ÷ width
const FOG_NEAR = 12;
const FOG_FAR = 62;
/** Share of the scroll spent in the tunnel; the rest is coming out at the end. */
const EXIT_AT = 0.86;

const tileVertex = /* glsl */ `
attribute vec2 aPos;   // angle round the tunnel, z of the tile's centre
attribute vec4 aCell;
uniform float uTileAngle;
uniform float uTileLen;
varying vec2 vLocal;
varying vec4 vCell;
varying float vDepth;
void main() {
  vLocal = uv;
  vCell = aCell;
  float a = aPos.x + position.x * uTileAngle;
  // The top of each picture points down the tunnel, away from you.
  float z = aPos.y - position.y * uTileLen;
  vec3 p = vec3(sin(a) * ${R.toFixed(1)}, -cos(a) * ${R.toFixed(1)}, z);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const tileFragment = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uBg;
uniform vec3 uPlaceholder;
uniform vec2 uSize;
uniform float uCorner;
uniform float uBlur;
varying vec2 vLocal;
varying vec4 vCell;
varying float vDepth;
void main() {
  vec2 p = (vLocal - 0.5) * uSize;
  vec2 q = abs(p) - uSize * 0.5 + uCorner;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uCorner;
  float aa = fwidth(d);
  float alpha = 1.0 - smoothstep(-aa, aa, d);
  if (alpha < 0.01) discard;

  // Motion blur along the tunnel: average a few samples, more spread the faster you go.
  vec4 tex = vec4(0.0);
  float lo = vCell.y + 0.002;
  float hi = vCell.y + vCell.w - 0.002;
  for (int i = 0; i < 7; i++) {
    float o = (float(i) / 6.0 - 0.5) * uBlur;
    vec2 uv = vec2(vCell.x + vLocal.x * vCell.z, clamp(vCell.y + (vLocal.y + o) * vCell.w, lo, hi));
    tex += texture2D(uAtlas, uv);
  }
  tex /= 7.0;
  vec3 color = mix(uPlaceholder, tex.rgb, step(0.5, tex.a));
  float fog = smoothstep(${FOG_NEAR.toFixed(1)}, ${FOG_FAR.toFixed(1)}, vDepth);
  gl_FragColor = vec4(mix(color, uBg, fog), alpha);
}
`;

const streakVertex = /* glsl */ `
attribute vec3 aStart;  // x, y across the tunnel; z: where it sits along a loop of uSpan
attribute vec2 aCorner; // x: 0 = head, 1 = tail; y: -1 / 1 = which side
uniform float uCamZ;
uniform float uSpan;
uniform float uLen;
uniform float uWidth;
varying float vFade;
void main() {
  // Each streak stays put in the world and loops round to the far end once you've passed it.
  float rel = mod(uCamZ + aStart.z, uSpan);
  float z = uCamZ - 0.5 - rel + aCorner.x * uLen;
  // A thin quad along the tunnel, its width across the radius so it faces you.
  vec2 side = normalize(vec2(-aStart.y, aStart.x)) * uWidth * aCorner.y;
  vFade = smoothstep(0.0, 6.0, rel) * (1.0 - smoothstep(uSpan * 0.55, uSpan, rel)) * (1.0 - aCorner.x);
  gl_Position = projectionMatrix * viewMatrix * vec4(aStart.xy + side, z, 1.0);
}
`;

const streakFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying float vFade;
void main() {
  float a = vFade * uAlpha;
  gl_FragColor = vec4(uColor * a, a);
}
`;

const exitVertex = /* glsl */ `
varying vec2 vUv;
varying float vDepth;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const exitFragment = /* glsl */ `
uniform vec3 uBg;
uniform vec3 uLight;
varying vec2 vUv;
varying float vDepth;
void main() {
  // A glow at the end of the tunnel, brighter in the middle, that fills up as you get close.
  float r = length(vUv - 0.5) * 2.0;
  float near = 1.0 - smoothstep(8.0, ${(FOG_FAR * 2).toFixed(1)}, vDepth);
  float glow = mix(0.22, 1.0, near) * mix(1.0, 0.75, r * r * (1.0 - near));
  gl_FragColor = vec4(mix(uBg, uLight, glow), 1.0);
}
`;

const gemVertex = /* glsl */ `
varying vec3 vNormal;
void main() {
  vNormal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const gemFragment = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uShade;
varying vec3 vNormal;
void main() {
  float l = max(dot(normalize(vNormal), normalize(vec3(0.4, 0.8, 0.6))), 0.0);
  float rim = pow(1.0 - max(vNormal.z, 0.0), 2.0);
  gl_FragColor = vec4(mix(uShade, uColor, 0.25 + 0.75 * l) + rim * 0.12, 1.0);
}
`;

/** A small seeded random, so the tunnel is the same every visit. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Expects:
 *   <section class="ht">                        ← el: the scroll track
 *     <div class="ht-stage">                    sticky, one screen tall; the canvas goes in here
 *       <div class="ht-light"></div>            the light you come out into
 *       <ul class="ht-list"><li><a class="ht-link"><img>…</a></li>…</ul>
 *       <p class="ht-hint"></p>                 optional
 *       <div class="ht-end">…</div>             what's at the end
 * Without WebGL (or with reduced motion) it stays as it is in the HTML: a grid of the
 * projects, then the end.
 */
export function mount(el: HTMLElement, options: Partial<TunnelOptions> = {}): TunnelInstance {
  const opts = { ...defaults, ...options };
  const stage = el.querySelector<HTMLElement>('.ht-stage')!;
  const light = el.querySelector<HTMLElement>('.ht-light');
  const hint = el.querySelector<HTMLElement>('.ht-hint');
  const end = el.querySelector<HTMLElement>('.ht-end');
  const imgs = [...el.querySelectorAll<HTMLImageElement>('.ht-list img')];
  const n = imgs.length;
  el.dataset.mounted = '';

  const plain = (tier: 'list' | 'static'): TunnelInstance => {
    el.dataset.tier = tier;
    return {
      tier,
      destroy() {
        delete el.dataset.tier;
        delete el.dataset.mounted;
      },
    };
  };
  if (prefersReducedMotion()) return plain('static');
  if (!opts.webgl || !webglSupported() || !n) return plain('list');
  el.dataset.tier = 'webgl';

  const sources = imgs.map((img) => img.currentSrc || img.src);
  let dirty = true;
  const atlas: ImageAtlas = createImageAtlas(sources, {
    cellWidth: 320,
    aspect: CARD_ASPECT,
    onLoad: () => (dirty = true),
  });

  // ---- The path ------------------------------------------------------------------------------
  const slotAngle = (Math.PI * 2) / opts.perRing;
  const tileAngle = slotAngle * 0.86;
  const tileW = R * tileAngle;
  const tileLen = tileW * CARD_ASPECT;
  const ringGap = tileLen * 1.12;
  const tunnelEnd = -opts.rings * ringGap; // where the light is
  const objectZ = tunnelEnd - 9;
  const startZ = 7;
  const finalZ = objectZ + 6.5;

  /** Camera z for scroll progress 0–1: speeding up all the way down, then easing out into the light. */
  function pathZ(p: number) {
    if (p < EXIT_AT) return startZ + (tunnelEnd - 0.4 - startZ) * Math.pow(p / EXIT_AT, opts.speedCurve);
    const t = (p - EXIT_AT) / (1 - EXIT_AT);
    return tunnelEnd - 0.4 + (finalZ - tunnelEnd + 0.4) * (1 - Math.pow(1 - t, 3));
  }

  /** Scroll progress through the track, 0–1. */
  function progress() {
    const rect = el.getBoundingClientRect();
    const run = rect.height - window.innerHeight;
    return run > 0 ? gsap.utils.clamp(0, 1, -rect.top / run) : 0;
  }

  // Keyboard: anything focused at the end brings you to the end.
  const onFocusIn = (e: FocusEvent) => {
    if (!end?.contains(e.target as Node) || progress() > 0.97) return;
    const y = el.getBoundingClientRect().bottom + window.scrollY - window.innerHeight;
    const lenis = getLenis();
    if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
    else window.scrollTo(0, y);
  };
  el.addEventListener('focusin', onFocusIn);

  // The pointer turns your head a little.
  const look = { x: 0, y: 0 };
  const lookTo = { x: 0, y: 0 };
  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const rect = stage.getBoundingClientRect();
    lookTo.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    lookTo.y = ((e.clientY - rect.top) / rect.height) * 2 - 1;
  };
  stage.addEventListener('pointermove', onPointerMove);

  // ---- WebGL -----------------------------------------------------------------------------------
  const scene = new Scene();
  const camera = new PerspectiveCamera(70, 1, 0.1, 400);
  const styles = getComputedStyle(el);
  const color = (name: string, fallback: string) =>
    new Color().setStyle(styles.getPropertyValue(name).trim() || fallback, LinearSRGBColorSpace);
  let renderer: WebGLRenderer | null = null;
  let texture: Texture | null = null;
  const disposables: { dispose(): void }[] = [];
  let tiles: ShaderMaterial | null = null;
  let streaks: ShaderMaterial | null = null;
  let gem: Mesh | null = null;
  let streakMesh: Mesh | null = null;

  let camZ = pathZ(progress());
  let lastZ = camZ;
  let speed = 0;
  let phase = '';
  let shownEnd = -1;

  // Sound: a rush that rises in pitch and level with your speed down the tunnel, with air on
  // top that brightens as the streaks stretch, and a whoosh as you burst out into the light.
  const sound = soundScope();
  const rush = sound.loop('components/tunnel-rush', { gain: 0, filter: { type: 'lowpass', freq: 600, q: 0.5 } });
  const air = sound.loop('components/air-loop', { gain: 0, filter: { type: 'lowpass', freq: 600, q: 0.5 } });
  let level = 0;
  let heardAt = -1; // the view stops drawing off screen; the sound stops with it
  const stopSound = onFrame((time) => {
    const l = time - heardAt < 0.2 ? level : 0;
    rush.set({ gain: l * 0.5, rate: 0.6 + l * 0.9, filter: { freq: 350 + l * 3200 } });
    air.set({ gain: l < 0.15 ? 0 : (l - 0.15) * 0.4, rate: 0.8 + l * 0.6, filter: { freq: 600 + l * 3500 } });
  });

  const view: GLView = createGLView(
    stage,
    {
      setup(r) {
        renderer = r;
        texture = atlas.createTexture();
        const bg = color('--ht-bg', '#0f0f0e');
        const lightColor = color('--ht-light', '#f2efe8');

        // Tiles: one instanced mesh, every ring turned a little further.
        const rand = random(17);
        const count = opts.rings * opts.perRing;
        const pos = new Float32Array(count * 2);
        const cell = new Float32Array(count * 4);
        let prev = -1;
        for (let ring = 0, k = 0; ring < opts.rings; ring++) {
          for (let s = 0; s < opts.perRing; s++, k++) {
            pos[k * 2] = s * slotAngle + ring * opts.twist;
            pos[k * 2 + 1] = -ring * ringGap - tileLen / 2;
            let item = Math.floor(rand() * n);
            if (item === prev && n > 1) item = (item + 1) % n; // no picture twice in a row
            prev = item;
            const c = atlas.cells[item];
            cell.set([c.u, c.v, c.w, c.h], k * 4);
          }
        }
        const tileGeo = new PlaneGeometry(1, 1, 12, 1);
        tileGeo.setAttribute('aPos', new InstancedBufferAttribute(pos, 2));
        tileGeo.setAttribute('aCell', new InstancedBufferAttribute(cell, 4));
        tiles = new ShaderMaterial({
          vertexShader: tileVertex,
          fragmentShader: tileFragment,
          transparent: true,
          uniforms: {
            uAtlas: { value: texture },
            uTileAngle: { value: tileAngle },
            uTileLen: { value: tileLen },
            uSize: { value: [tileW, tileLen] },
            uCorner: { value: tileW * 0.05 },
            uBlur: { value: 0 },
            uBg: { value: bg },
            uPlaceholder: { value: color('--ht-placeholder', '#1d1c1a') },
          },
        });
        const tileMesh = new InstancedMesh(tileGeo, tiles, count);
        tileMesh.frustumCulled = false;
        scene.add(tileMesh);
        disposables.push(tileGeo, tiles);

        // Light streaks.
        if (opts.streaks > 0) {
          const span = FOG_FAR * 1.1;
          const count = opts.streaks;
          const start = new Float32Array(count * 4 * 3);
          const corner = new Float32Array(count * 4 * 2);
          const index: number[] = [];
          for (let i = 0; i < count; i++) {
            const a = rand() * Math.PI * 2;
            const r = R * (0.3 + 0.62 * Math.sqrt(rand()));
            const z = rand() * span;
            for (let c = 0; c < 4; c++) {
              start.set([Math.sin(a) * r, Math.cos(a) * r, z], (i * 4 + c) * 3);
              corner.set([c >> 1, c & 1 ? 1 : -1], (i * 4 + c) * 2);
            }
            const k = i * 4;
            index.push(k, k + 2, k + 1, k + 2, k + 3, k + 1); // facing the camera
          }
          const geo = new BufferGeometry();
          geo.setAttribute('position', new BufferAttribute(new Float32Array(count * 4 * 3), 3));
          geo.setAttribute('aStart', new BufferAttribute(start, 3));
          geo.setAttribute('aCorner', new BufferAttribute(corner, 2));
          geo.setIndex(index);
          streaks = new ShaderMaterial({
            vertexShader: streakVertex,
            fragmentShader: streakFragment,
            transparent: true,
            depthWrite: false,
            blending: AdditiveBlending,
            uniforms: {
              uCamZ: { value: camZ },
              uSpan: { value: span },
              uLen: { value: 0.05 },
              uWidth: { value: 0.02 },
              uAlpha: { value: 0.2 },
              uColor: { value: color('--ht-streak', '#ffffff') },
            },
          });
          streakMesh = new Mesh(geo, streaks);
          streakMesh.frustumCulled = false;
          scene.add(streakMesh);
          disposables.push(geo, streaks);
        }

        // The light at the end.
        const exitGeo = new CircleGeometry(R * 1.05, 64);
        const exitMat = new ShaderMaterial({
          vertexShader: exitVertex,
          fragmentShader: exitFragment,
          uniforms: { uBg: { value: bg }, uLight: { value: lightColor } },
        });
        const exit = new Mesh(exitGeo, exitMat);
        exit.position.z = tunnelEnd - 0.2;
        scene.add(exit);
        disposables.push(exitGeo, exitMat);

        // What you come out at.
        if (opts.endObject) {
          const gemGeo = new IcosahedronGeometry(1.7, 0);
          const gemMat = new ShaderMaterial({
            vertexShader: gemVertex,
            fragmentShader: gemFragment,
            uniforms: {
              uColor: { value: color('--ht-accent', '#ff5c39') },
              uShade: { value: color('--ht-shade', '#3a1b12') },
            },
          });
          gem = new Mesh(gemGeo, gemMat);
          gem.position.set(0, 1.25, objectZ);
          gem.visible = false;
          scene.add(gem);
          disposables.push(gemGeo, gemMat);
        }
        dirty = true;
      },
      resize(w, h) {
        const aspect = w / h;
        camera.aspect = aspect;
        // Tall screens get a wider lens, so the tunnel still feels like a tunnel.
        camera.fov = aspect < 0.8 ? 88 : aspect < 1.2 ? 78 : 68;
        camera.updateProjectionMatrix();
        dirty = true;
      },
      frame(time, deltaMs, force) {
        if (!renderer || !tiles) return;
        const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
        const p = progress();
        const target = pathZ(p);
        camZ += (target - camZ) * (1 - Math.exp(-dt * 10));
        if (Math.abs(target - camZ) < 1e-3) camZ = target;
        const v = Math.abs(camZ - lastZ) / dt;
        lastZ = camZ;
        speed += (v - speed) * (1 - Math.exp(-dt * 6));
        look.x += (lookTo.x - look.x) * (1 - Math.exp(-dt * 3));
        look.y += (lookTo.y - look.y) * (1 - Math.exp(-dt * 3));

        // HTML: the light you come out into, the end, the hint.
        // (The light at the end fills the screen just before you pass through it, so the switch can't be seen.)
        const out = gsap.utils.clamp(0, 1, (tunnelEnd + 0.4 - camZ) / 0.3);
        const endT = gsap.utils.clamp(0, 1, (p - 0.93) / 0.06);
        if (light) light.style.opacity = String(out);
        if (hint) hint.style.opacity = String(1 - gsap.utils.clamp(0, 1, p / 0.04));
        if (end && Math.abs(endT - shownEnd) > 1e-3) {
          shownEnd = endT;
          end.style.opacity = String(endT);
          end.style.transform = `translateY(${(1 - endT) * 24}px)`;
          // Not hidden from keyboards: Tab still reaches the links, and focusing one brings you here.
          end.style.pointerEvents = endT > 0.5 ? 'auto' : 'none';
        }
        const nextPhase = out < 1 ? 'tunnel' : endT < 1 ? 'exit' : 'end';
        if (phase === 'tunnel' && nextPhase === 'exit' && speed > 2)
          sound.play(['components/whoosh-1', 'components/whoosh-2'], {
            gain: 0.25 + Math.min(0.2, speed / 300),
            rate: 0.8,
          });
        if (nextPhase !== phase) el.dataset.phase = phase = nextPhase;
        // Out in the light the rush dies away.
        level = out >= 1 ? level * 0.94 : Math.min(1, speed / 70);
        heardAt = time;

        const inLight = out >= 1;
        const moving = speed > 0.01 || Math.abs(lookTo.x - look.x) + Math.abs(lookTo.y - look.y) > 1e-3;
        if (!moving && !dirty && !force && !(gem && camZ < tunnelEnd + 30)) return;
        dirty = false;

        camera.position.set(look.x * 0.4, -look.y * 0.3, camZ);
        camera.rotation.set(-look.y * 0.06, -look.x * 0.08, inLight ? 0 : camZ * 0.006);
        const blur = gsap.utils.clamp(0, 0.6, speed / 260);
        tiles.uniforms.uBlur.value = blur;
        if (streaks && streakMesh) {
          streakMesh.visible = !inLight;
          streaks.uniforms.uCamZ.value = camZ;
          // Dust when you're still; long bright streaks the faster you go.
          streaks.uniforms.uLen.value = gsap.utils.clamp(0.06, 24, speed * 0.14);
          streaks.uniforms.uWidth.value = 0.02 + gsap.utils.clamp(0, 0.05, speed * 0.0008);
          streaks.uniforms.uAlpha.value = gsap.utils.clamp(0.35, 0.9, speed / 25);
        }
        if (gem) {
          gem.visible = camZ < tunnelEnd + 30;
          gem.rotation.set(time * 0.3 + camZ * 0.05, time * 0.5, 0);
        }
        renderer.render(scene, camera);
      },
      teardown() {
        scene.clear();
        disposables.splice(0).forEach((d) => d.dispose());
        texture?.dispose();
        texture = null;
        tiles = null;
        streaks = null;
        streakMesh = null;
        gem = null;
        renderer = null;
      },
    },
    {
      maxDpr: opts.maxDpr,
      antialias: true,
      onState(state) {
        // Once the tunnel has shown, keep the tall track even when the context is freed far
        // away, so the page doesn't change height under you.
        if (state === 'ready') el.classList.add('ht--gl');
        if (state === 'failed') {
          el.classList.remove('ht--gl');
          el.dataset.tier = 'list';
          for (const node of [light, hint, end]) node?.removeAttribute('style');
        }
      },
    },
  );

  return {
    get tier() {
      return el.dataset.tier === 'webgl' ? 'webgl' : 'list';
    },
    destroy() {
      view.destroy();
      atlas.dispose();
      stopSound();
      sound.dispose();
      el.removeEventListener('focusin', onFocusIn);
      stage.removeEventListener('pointermove', onPointerMove);
      el.classList.remove('ht--gl');
      for (const node of [light, hint, end]) node?.removeAttribute('style');
      delete el.dataset.tier;
      delete el.dataset.phase;
      delete el.dataset.mounted;
    },
  };
}
