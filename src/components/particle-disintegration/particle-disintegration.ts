import { gsap } from 'gsap';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  LinearSRGBColorSpace,
  Mesh,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  TorusGeometry,
  TorusKnotGeometry,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { createGLView, webglSupported, type GLView } from '../../lib/gl/view';
import { simplexNoise3D } from '../../lib/gl/utils';
import { onFrame } from '../../lib/loop';
import { soundScope } from '../../lib/sound';
import './particle-disintegration.css';

export type ShapeName = 'knot' | 'sphere' | 'torus' | 'box';
export type BreakDirection = 'up' | 'down' | 'left' | 'right' | 'out';

export interface DisintegrateOptions {
  /** The object you start with. */
  shape: ShapeName;
  /** What the dust re-forms as, halfway down. `null`: it just blows away. */
  next: ShapeName | null;
  /** The side that breaks first. */
  direction: BreakDirection;
  /** Particles. Fewer on small screens. */
  dust: number;
  webgl: boolean;
  maxDpr: number;
}

export const defaults: DisintegrateOptions = {
  shape: 'knot',
  next: 'sphere',
  direction: 'up',
  dust: 18000,
  webgl: true,
  maxDpr: 2,
};

export interface DisintegrateInstance {
  readonly tier: 'webgl' | 'static';
  destroy(): void;
}

/** How long (in dissolve units, 0–1) a particle glows and drifts before it's dust. */
const LIFE = 0.28;
const SEED_A = 0.0;
const SEED_B = 7.31;

const DIRECTIONS: Record<BreakDirection, [number, number, number]> = {
  up: [0, 1, 0],
  down: [0, -1, 0],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  out: [0, 0, 0],
};

/** The moment (0–1) each surface point breaks: noise, leaning toward one side. Same in both shaders. */
const dissolveChunk = /* glsl */ `
${simplexNoise3D}
uniform vec3 uDir;
float dissolveValue(vec3 p, float seed) {
  float n = snoise(p * 1.25 + seed) * 0.5 + 0.5;
  float along = dot(uDir, uDir) > 0.5
    ? 0.5 - 0.5 * dot(p, uDir) / 1.45   // the side the direction points at goes first
    : 1.0 - clamp(length(p) / 1.6, 0.0, 1.0); // 'out': the outermost parts go first
  return clamp(mix(n, along, 0.5), 0.0, 1.0);
}
`;

const meshVertex = /* glsl */ `
varying vec3 vPos;
varying vec3 vNormal;
void main() {
  vPos = position;
  vNormal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const meshFragment = /* glsl */ `
${dissolveChunk}
uniform float uThreshold;
uniform float uSeed;
uniform float uOpacity;
uniform vec3 uColor;
uniform vec3 uEdge;
varying vec3 vPos;
varying vec3 vNormal;
void main() {
  float edge = dissolveValue(vPos, uSeed) - uThreshold;
  if (edge < 0.0) discard;
  vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  float diffuse = max(dot(n, normalize(vec3(0.45, 0.8, 0.6))), 0.0);
  float rim = pow(1.0 - max(n.z, 0.0), 2.5);
  vec3 color = uColor * (0.22 + 0.78 * diffuse) + rim * 0.18;
  if (!gl_FrontFacing) color *= 0.45; // the inside, seen through the holes
  // A hot rim where it's breaking.
  float glow = 1.0 - smoothstep(0.0, 0.045, edge);
  color = mix(color, uEdge * 1.5, glow);
  gl_FragColor = vec4(color, uOpacity);
}
`;

const pointsVertex = /* glsl */ `
${dissolveChunk}
attribute vec3 aA;
attribute vec3 aNA;
attribute vec3 aB;
attribute float aSeed;
uniform mat4 uMatA;
uniform mat4 uMatB;
uniform float uThA;
uniform float uThB;
uniform float uPhase;   // 0: the first object breaking; 1: the dust forming the next one
uniform float uLinger;  // how bright the dust stays once it's drifted off
uniform float uSize;
uniform float uScale;
uniform vec3 uWind;
varying float vAlpha;
varying float vHeat;

/** Where a particle is, t (0–1) after it broke off. Only depends on t: scrubbing back is exact. */
vec3 drift(vec3 base, vec3 normal, float t, float seed) {
  vec3 swirl = vec3(sin(seed * 12.9 + t * 3.1), cos(seed * 7.3 + t * 2.3), sin(seed * 4.1 + t * 2.7));
  return base + normal * t * 0.55 + uWind * t * t * 1.7 + swirl * t * 0.4;
}

void main() {
  vec3 baseA = (uMatA * vec4(aA, 1.0)).xyz;
  vec3 normalA = normalize(mat3(uMatA) * aNA);
  vec3 pos;
  if (uPhase < 0.5) {
    float t = (uThA - dissolveValue(aA, ${SEED_A.toFixed(2)})) / ${LIFE.toFixed(2)};
    float tc = clamp(t, 0.0, 1.0);
    pos = drift(baseA, normalA, tc, aSeed);
    vAlpha = step(0.0, t) * mix(1.0, uLinger, smoothstep(0.35, 1.0, tc));
    vHeat = 1.0 - smoothstep(0.0, 0.4, tc);
  } else {
    vec3 dust = drift(baseA, normalA, 1.0, aSeed);
    vec3 baseB = (uMatB * vec4(aB, 1.0)).xyz;
    // It sets off a little before its spot on the next object appears, and lands as it does.
    float u = clamp((dissolveValue(aB, ${SEED_B.toFixed(2)}) + ${LIFE.toFixed(2)} - uThB) / ${LIFE.toFixed(2)}, 0.0, 1.0);
    float e = u * u * (3.0 - 2.0 * u);
    pos = mix(dust, baseB, e);
    vAlpha = mix(uLinger, 1.0, smoothstep(0.0, 0.3, u)) * (1.0 - smoothstep(0.86, 1.0, u));
    vHeat = smoothstep(0.55, 1.0, u);
  }
  vec4 mv = viewMatrix * vec4(pos, 1.0);
  gl_PointSize = uSize * uScale * (1.0 + vHeat * 0.7) / -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const pointsFragment = /* glsl */ `
uniform vec3 uEdge;
uniform vec3 uDust;
varying float vAlpha;
varying float vHeat;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.05, d) * vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(mix(uDust, uEdge * 1.4, vHeat), a);
}
`;

function shapeGeometry(name: ShapeName): BufferGeometry {
  switch (name) {
    case 'knot':
      return new TorusKnotGeometry(0.95, 0.3, 260, 36);
    case 'sphere':
      return new IcosahedronGeometry(1.25, 12);
    case 'torus':
      return new TorusGeometry(1.0, 0.42, 48, 140).rotateX(0.5);
    case 'box':
      return new RoundedBoxGeometry(1.75, 1.75, 1.75, 6, 0.22);
  }
}

/**
 * Expects:
 *   <section class="pd">                ← el: the scroll track
 *     <div class="pd-stage"></div>      sticky, one screen tall; the canvas goes in here
 *     <div class="pd-steps"><div class="pd-step">…</div>…</div>   text that scrolls past
 */
export function mount(el: HTMLElement, options: Partial<DisintegrateOptions> = {}): DisintegrateInstance {
  const opts = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const stage = el.querySelector<HTMLElement>('.pd-stage')!;
  el.dataset.mounted = '';

  if (!opts.webgl || !webglSupported()) {
    el.dataset.tier = 'static';
    el.classList.add('pd--static');
    return {
      tier: 'static',
      destroy() {
        el.classList.remove('pd--static');
        delete el.dataset.tier;
        delete el.dataset.mounted;
      },
    };
  }
  el.dataset.tier = 'webgl';

  /** Scroll progress through the track, 0–1. */
  function target() {
    const rect = el.getBoundingClientRect();
    const run = rect.height - window.innerHeight;
    return run > 0 ? gsap.utils.clamp(0, 1, -rect.top / run) : 0;
  }
  let progress = target();
  let phaseName = '';

  // Sound: sand pouring away while the object breaks into dust (and back while it forms),
  // as fast as the scroll drives it. Reduced motion crossfades: one soft hush as it passes the middle.
  const sound = soundScope();
  const sand = sound.loop('components/sand-loop', { gain: 0, filter: { type: 'lowpass', freq: 3000, q: 0.5 } });
  let pour = 0; // 0–1
  let pourAt = -1; // the view stops drawing off screen; so does the sand
  let lastSoundP = progress;
  const stopSound = onFrame((time) => {
    const level = time - pourAt < 0.2 ? pour : 0;
    sand.set({
      gain: level < 0.01 ? 0 : level * 0.42,
      rate: 0.85 + level * 0.3,
      filter: { freq: 3000 + level * 8000 },
    });
  });

  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0, 6.2);
  const styles = getComputedStyle(el);
  const color = (name: string, fallback: string) =>
    new Color().setStyle(styles.getPropertyValue(name).trim() || fallback, LinearSRGBColorSpace);

  let renderer: WebGLRenderer | null = null;
  let groupA: Group | null = null;
  let groupB: Group | null = null;
  let meshA: Mesh | null = null;
  let meshB: Mesh | null = null;
  let points: Points | null = null;
  let pointsMat: ShaderMaterial | null = null;
  const disposables: { dispose(): void }[] = [];
  let spin = 0;
  let drawn = -1;

  function meshMaterial(seed: number) {
    return new ShaderMaterial({
      vertexShader: meshVertex,
      fragmentShader: meshFragment,
      side: DoubleSide,
      transparent: true,
      uniforms: {
        uDir: { value: new Vector3(...DIRECTIONS[opts.direction]) },
        uThreshold: { value: -0.1 },
        uSeed: { value: seed },
        uOpacity: { value: 1 },
        uColor: { value: color('--pd-color', '#d9d4ca') },
        uEdge: { value: color('--pd-edge', '#ff5c39') },
      },
    });
  }

  const view: GLView = createGLView(
    stage,
    {
      setup(r) {
        renderer = r;
        const geoA = shapeGeometry(opts.shape);
        const matA = meshMaterial(SEED_A);
        meshA = new Mesh(geoA, matA);
        groupA = new Group().add(meshA);
        scene.add(groupA);
        disposables.push(geoA, matA);
        if (opts.next) {
          const geoB = shapeGeometry(opts.next);
          const matB = meshMaterial(SEED_B);
          meshB = new Mesh(geoB, matB);
          groupB = new Group().add(meshB);
          scene.add(groupB);
          disposables.push(geoB, matB);
        }

        // Dust: points on the first object's surface, each paired with one on the next.
        if (!reduced) {
          const count = Math.round(opts.dust * (window.innerWidth < 700 ? 0.6 : 1));
          const samplerA = new MeshSurfaceSampler(meshA).build();
          const samplerB = meshB ? new MeshSurfaceSampler(meshB).build() : null;
          const a = new Float32Array(count * 3);
          const na = new Float32Array(count * 3);
          const b = new Float32Array(count * 3);
          const seed = new Float32Array(count);
          const p = new Vector3();
          const nrm = new Vector3();
          for (let i = 0; i < count; i++) {
            samplerA.sample(p, nrm);
            a.set([p.x, p.y, p.z], i * 3);
            na.set([nrm.x, nrm.y, nrm.z], i * 3);
            if (samplerB) samplerB.sample(p);
            b.set([p.x, p.y, p.z], i * 3);
            seed[i] = (i * 0.618034) % 1;
          }
          const geo = new BufferGeometry();
          geo.setAttribute('position', new BufferAttribute(a, 3)); // only for the draw count
          geo.setAttribute('aA', new BufferAttribute(a, 3));
          geo.setAttribute('aNA', new BufferAttribute(na, 3));
          geo.setAttribute('aB', new BufferAttribute(b, 3));
          geo.setAttribute('aSeed', new BufferAttribute(seed, 1));
          pointsMat = new ShaderMaterial({
            vertexShader: pointsVertex,
            fragmentShader: pointsFragment,
            transparent: true,
            depthWrite: false,
            blending: AdditiveBlending,
            uniforms: {
              uDir: { value: new Vector3(...DIRECTIONS[opts.direction]) },
              uMatA: { value: groupA.matrixWorld },
              uMatB: { value: (groupB ?? groupA).matrixWorld },
              uThA: { value: -1 },
              uThB: { value: 2 },
              uPhase: { value: 0 },
              uLinger: { value: opts.next ? 0.22 : 0 },
              uSize: { value: 0.032 },
              uScale: { value: 400 },
              uWind: { value: new Vector3(0.9, 0.55, -0.2) },
              uEdge: { value: color('--pd-edge', '#ff5c39') },
              uDust: { value: color('--pd-dust', '#ffd9b8') },
            },
          });
          points = new Points(geo, pointsMat);
          points.frustumCulled = false;
          points.renderOrder = 1; // after the objects, so they hide the dust behind them
          scene.add(points);
          disposables.push(geo, pointsMat);
        }
      },
      resize(w, h) {
        drawn = -1;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        const wide = w / h > 1.1;
        // Beside the text on wide screens; above it, and sized to fit across, on tall ones.
        const halfH = Math.tan((camera.fov * Math.PI) / 360) * camera.position.z;
        const halfW = halfH * camera.aspect;
        const size = wide ? Math.min(1, (halfH * 0.85) / 1.45) : gsap.utils.clamp(0.45, 1, (halfW * 0.9) / 1.45);
        for (const g of [groupA, groupB]) {
          g?.position.set(wide ? Math.min(1.25, halfW * 0.35) : 0, wide ? 0 : halfH * 0.3, 0);
          g?.scale.setScalar(size);
        }
        if (pointsMat) {
          const dpr = Math.min(window.devicePixelRatio || 1, opts.maxDpr);
          pointsMat.uniforms.uScale.value = (h * dpr) / (2 * Math.tan((camera.fov * Math.PI) / 360));
        }
      },
      frame(time, deltaMs, force) {
        if (!renderer || !groupA || !meshA) return;
        const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
        const goal = target();
        progress += (goal - progress) * (reduced ? 1 : 1 - Math.exp(-dt * 7));
        if (Math.abs(goal - progress) < 1e-4) progress = goal;
        const p = progress;
        // Sound: how fast the dust moves, from the scroll speed while something breaks or forms.
        // Reduced motion: the two states crossfade at the midpoint, so a single soft hush there.
        if (reduced && p !== lastSoundP && p >= 0.5 !== lastSoundP >= 0.5)
          sound.play('components/sand-loop', { gain: 0.3, rate: 1.1, duration: 0.9, fadeOut: 0.6, throttle: 400 });
        const busy = phaseName === 'breaking' || phaseName === 'forming' ? 1 : 0.15;
        const rate = reduced ? 0 : Math.abs(p - lastSoundP) / dt;
        lastSoundP = p;
        pour += (Math.min(1, rate * 4) * busy - pour) * (1 - Math.exp(-dt * 8));
        pourAt = time;
        // With reduced motion nothing turns, so only draw when the scroll moved.
        if (reduced && p === drawn && !force) return;
        drawn = p;

        // Turning slowly on its own, and with the scroll.
        if (!reduced) spin += dt * 0.18;
        const turn = spin + p * 2.2;
        groupA.rotation.set(0.35, turn, 0);
        groupB?.rotation.set(0.35, turn, 0);
        scene.updateMatrixWorld();

        const matA = meshA.material as ShaderMaterial;
        const matB = meshB?.material as ShaderMaterial | undefined;
        const end = 1 + LIFE + 0.05;
        let name: string;
        if (reduced) {
          // No dust: the two states crossfade.
          const fade = gsap.utils.clamp(0, 1, (p - 0.42) / 0.16);
          matA.uniforms.uOpacity.value = 1 - fade;
          meshA.visible = fade < 1;
          if (meshB && matB) {
            matB.uniforms.uOpacity.value = fade;
            meshB.visible = fade > 0;
          }
          name = fade < 0.5 ? 'whole' : meshB ? 'formed' : 'dust';
        } else if (!meshB || p < 0.5) {
          const span = meshB ? 0.42 : 0.84;
          const pa = gsap.utils.clamp(0, 1, (p - 0.06) / span);
          const th = -0.1 + (end + 0.1) * pa;
          matA.uniforms.uThreshold.value = th;
          meshA.visible = pa < 1;
          if (meshB) meshB.visible = false;
          if (pointsMat) {
            pointsMat.uniforms.uPhase.value = 0;
            pointsMat.uniforms.uThA.value = th;
          }
          name = pa <= 0 ? 'whole' : pa < 1 ? 'breaking' : 'dust';
        } else {
          const pb = gsap.utils.clamp(0, 1, (p - 0.52) / 0.42);
          const th = end - (end + 0.1) * pb;
          meshA.visible = false;
          meshB.visible = pb > 0;
          matB!.uniforms.uThreshold.value = th;
          if (pointsMat) {
            pointsMat.uniforms.uPhase.value = 1;
            pointsMat.uniforms.uThB.value = th;
          }
          name = pb <= 0 ? 'dust' : pb < 1 ? 'forming' : 'formed';
        }
        if (name !== phaseName) el.dataset.phase = phaseName = name;
        renderer.render(scene, camera);
      },
      teardown() {
        scene.clear();
        disposables.splice(0).forEach((d) => d.dispose());
        renderer = null;
        groupA = groupB = null;
        meshA = meshB = null;
        points = null;
        pointsMat = null;
      },
    },
    {
      maxDpr: opts.maxDpr,
      antialias: true,
      onState(state) {
        if (state !== 'failed') return;
        el.dataset.tier = 'static';
        el.classList.add('pd--static');
      },
    },
  );

  return {
    get tier() {
      return el.dataset.tier === 'webgl' ? 'webgl' : 'static';
    },
    destroy() {
      view.destroy();
      stopSound();
      sound.dispose();
      el.classList.remove('pd--static');
      delete el.dataset.tier;
      delete el.dataset.phase;
      delete el.dataset.mounted;
    },
  };
}
