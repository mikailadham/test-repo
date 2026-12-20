import { gsap } from 'gsap';
import {
  CapsuleGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  MeshPhysicalMaterial,
  PerspectiveCamera,
  PMREMGenerator,
  Quaternion,
  Scene,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { onFrame } from '../../lib/loop';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import { createGLView, webglSupported, type GLView } from '../../lib/gl/view';
import './click-momentum.css';

export type ShapeName = 'jack' | 'cube' | 'capsule' | 'sphere';

export interface MomentumOptions {
  /** How many objects. */
  count: number;
  /** Which shapes, mixed evenly. */
  shapes: ShapeName[];
  /** Colour sets; each click moves to the next. */
  palettes: string[][];
  /** `center`: they float in a cluster. `down`: they fall into a pile in a box. */
  gravity: 'center' | 'down';
  /** How hard a click knocks them. */
  knock: number;
  webgl: boolean;
  maxDpr: number;
  /** The palette changed (index into `palettes`). */
  onPalette?: (index: number) => void;
}

export const defaults: MomentumOptions = {
  count: 60,
  shapes: ['jack', 'cube', 'capsule'],
  palettes: [
    ['#ff5c39', '#f2efe8', '#1d1c1a'],
    ['#2f6bff', '#a9c7ff', '#0e1a3a'],
    ['#f7c948', '#2e8b57', '#f2efe8'],
    ['#ff7eb6', '#7d5cff', '#160f2e'],
  ],
  gravity: 'center',
  knock: 1,
  webgl: true,
  maxDpr: 2,
};

export interface MomentumInstance {
  readonly tier: 'webgl' | '2d';
  /** Knock everything outward from the middle and change colour, as a click there would. */
  knock(): void;
  destroy(): void;
}

// ---- Physics -------------------------------------------------------------------------------

interface Body {
  shape: number; // index into the shapes in use
  slot: number; // which colour of the palette
  pos: Vector3;
  vel: Vector3;
  quat: Quaternion;
  spin: Vector3; // angular velocity, radians per second
  scale: number;
  radius: number;
}

/** Collision radius of each shape at scale 1 (a single sphere each). */
const RADIUS: Record<ShapeName, number> = { jack: 0.62, cube: 0.56, capsule: 0.5, sphere: 0.5 };
const SUBSTEPS = 3;
const RESTITUTION = 0.35;
const MAX_SPEED = 40; // world units per second: well under a radius per substep, so nothing tunnels
const BOX = { x: 4.6, y: 3.2, z: 1.7 }; // half-sizes of the box for `down`
const CURSOR_RADIUS = 1.3;

/** A small seeded random, so the arrangement is the same every visit. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shapeGeometry(name: ShapeName): BufferGeometry {
  switch (name) {
    case 'jack': {
      // Three crossed rods with round ends.
      const rod = new CapsuleGeometry(0.13, 0.86, 6, 16);
      const x = rod.clone().rotateZ(Math.PI / 2);
      const z = rod.clone().rotateX(Math.PI / 2);
      const hub = new SphereGeometry(0.2, 16, 12);
      const merged = mergeGeometries([rod, x, z, hub])!;
      [rod, x, z, hub].forEach((g) => g.dispose());
      return merged;
    }
    case 'cube':
      return new RoundedBoxGeometry(0.78, 0.78, 0.78, 4, 0.16);
    case 'capsule':
      return new CapsuleGeometry(0.3, 0.5, 8, 20).rotateZ(Math.PI / 4);
    case 'sphere':
      return new SphereGeometry(0.5, 32, 20);
  }
}

/**
 * Expects:
 *   <div class="om">            ← el (give it a height)
 *     <button class="om-knock">  optional: knocks them from the keyboard
 * The canvas goes inside. Objects are pulled toward the middle (or fall into a pile), push
 * each other apart, get shoved by the cursor, and fly off when you click.
 */
export function mount(el: HTMLElement, options: Partial<MomentumOptions> = {}): MomentumInstance {
  const opts = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const button = el.querySelector<HTMLButtonElement>('.om-knock');
  const shapes = opts.shapes.length ? opts.shapes : defaults.shapes;
  el.dataset.mounted = '';

  // ---- Bodies ------------------------------------------------------------------------------
  const rand = random(7);
  const bodies: Body[] = [];
  for (let i = 0; i < opts.count; i++) {
    const shape = i % shapes.length;
    const scale = 0.85 + rand() * 0.5;
    const dir = new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
    bodies.push({
      shape,
      slot: Math.floor(rand() * 3),
      pos: dir.multiplyScalar(2 + rand() * 5),
      vel: new Vector3(),
      quat: new Quaternion().setFromAxisAngle(new Vector3(rand(), rand(), rand()).normalize(), rand() * Math.PI * 2),
      spin: new Vector3(),
      scale,
      radius: RADIUS[shapes[shape]] * scale,
    });
  }

  // Sound: every real hit makes a click of hard glossy plastic, as loud as the hit is fast.
  // Only hits from the live simulation count (not the settling done before the first frame).
  const sound = soundScope();
  const IMPACTS = ['components/impact-1', 'components/impact-2', 'components/impact-3', 'components/impact-4'];
  let listening = false;
  let hitPeak = 0; // fastest hit since the last sound, in units per second
  let hitCount = 0;
  let lastHit = 0;
  const hit = (speed: number) => {
    if (!listening || speed < 1.2) return;
    hitCount++;
    if (speed > hitPeak) hitPeak = speed;
  };
  function impacts() {
    const now = performance.now();
    if (!hitPeak || now - lastHit < 45) return;
    lastHit = now;
    const g = Math.min(1, (hitPeak - 1.2) / 16);
    sound.play(IMPACTS, {
      gain: 0.04 + 0.5 * Math.pow(g, 0.8),
      rate: 0.9 + 0.25 * g,
      vary: 0.08,
      varyGain: 0.15,
      pan: (Math.random() - 0.5) * 0.6,
    });
    // A burst of many hits at once: a second, quieter click a moment later, like a scatter.
    if (hitCount > 6)
      sound.play(IMPACTS, { gain: 0.03 + 0.25 * g, rate: 1.05, vary: 0.1, delay: 0.025 + Math.random() * 0.03 });
    hitPeak = 0;
    hitCount = 0;
  }

  const cursor = { pos: new Vector3(0, 0, 100), vel: new Vector3(), active: false };
  let resting = false;
  let restFrames = 0;
  const tmp = new Vector3();
  const tmp2 = new Vector3();
  const dq = new Quaternion();

  function step(dt: number) {
    for (const b of bodies) {
      if (opts.gravity === 'center') {
        // A spring to the middle, flattened in depth so the cluster faces you.
        b.vel.x -= b.pos.x * 2.2 * dt;
        b.vel.y -= b.pos.y * 2.2 * dt;
        b.vel.z -= b.pos.z * 4 * dt;
      } else {
        b.vel.y -= 18 * dt;
      }
      // Air drag, and a lot more once nearly still, so a pile comes to rest instead of jittering.
      const slow = b.vel.lengthSq() < 0.6;
      b.vel.multiplyScalar(Math.exp(-((opts.gravity === 'center' ? 1.6 : 0.4) + (slow ? 4 : 0)) * dt));
      if (b.vel.lengthSq() > MAX_SPEED * MAX_SPEED) b.vel.setLength(MAX_SPEED);
      b.pos.addScaledVector(b.vel, dt);
      b.spin.multiplyScalar(Math.exp(-(slow ? 4 : 1.2) * dt));
      const angle = b.spin.length() * dt;
      if (angle > 1e-6) {
        dq.setFromAxisAngle(tmp.copy(b.spin).normalize(), angle);
        b.quat.premultiply(dq).normalize();
      }
    }

    // Pairs: push apart, bounce, and spin each other by the glancing part of the hit.
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        const min = a.radius + b.radius;
        tmp.subVectors(a.pos, b.pos);
        const d2 = tmp.lengthSq();
        if (d2 >= min * min || d2 < 1e-9) continue;
        const d = Math.sqrt(d2);
        const n = tmp.divideScalar(d);
        const overlap = (min - d) * 0.5;
        a.pos.addScaledVector(n, overlap);
        b.pos.addScaledVector(n, -overlap);
        const rel = tmp2.subVectors(a.vel, b.vel);
        const vn = rel.dot(n);
        if (vn < 0) {
          hit(-vn);
          const impulse = (-(1 + RESTITUTION) * vn) / 2;
          a.vel.addScaledVector(n, impulse);
          b.vel.addScaledVector(n, -impulse);
          // Only real hits spin things; the gentle jostling of a resting cluster doesn't.
          if (vn < -0.4) {
            rel.addScaledVector(n, -vn); // what's left is the glancing part
            const spin = rel.cross(n).multiplyScalar(0.9);
            a.spin.addScaledVector(spin, -1 / a.radius);
            b.spin.addScaledVector(spin, -1 / b.radius);
          }
        }
      }
    }

    // The cursor: an invisible ball that shoves without being shoved.
    if (cursor.active) {
      for (const b of bodies) {
        const min = b.radius + CURSOR_RADIUS;
        tmp.subVectors(b.pos, cursor.pos);
        const d2 = tmp.lengthSq();
        if (d2 >= min * min || d2 < 1e-9) continue;
        const d = Math.sqrt(d2);
        const n = tmp.divideScalar(d);
        b.pos.addScaledVector(n, min - d);
        const vn = tmp2.subVectors(b.vel, cursor.vel).dot(n);
        if (vn < 0) b.vel.addScaledVector(n, -(1 + RESTITUTION) * vn);
        if (cursor.vel.lengthSq() > 0.25) b.spin.addScaledVector(tmp2.crossVectors(n, cursor.vel), 0.3);
      }
    }

    // The box, for `down`.
    if (opts.gravity === 'down') {
      for (const b of bodies) {
        for (const axis of ['x', 'y', 'z'] as const) {
          const lim = BOX[axis] - b.radius;
          if (b.pos[axis] < -lim) {
            b.pos[axis] = -lim;
            if (b.vel[axis] < 0) hit(-b.vel[axis]);
            if (b.vel[axis] < 0) b.vel[axis] *= -RESTITUTION;
            if (axis === 'y') {
              // Floor friction: slow the slide, turn it into roll.
              b.vel.x *= 0.96;
              b.vel.z *= 0.96;
              b.spin.x += b.vel.z * 0.4;
              b.spin.z -= b.vel.x * 0.4;
            }
          } else if (b.pos[axis] > lim) {
            b.pos[axis] = lim;
            if (b.vel[axis] > 0) hit(b.vel[axis]);
            if (b.vel[axis] > 0) b.vel[axis] *= -RESTITUTION;
          }
        }
      }
    }
  }

  /** Run the simulation until it settles, without drawing: the starting arrangement. */
  function settle(seconds: number) {
    for (let t = 0; t < seconds * 60; t++) for (let s = 0; s < SUBSTEPS; s++) step(1 / 60 / SUBSTEPS);
    for (const b of bodies) {
      b.vel.set(0, 0, 0);
      b.spin.set(0, 0, 0);
    }
  }
  settle(4);

  function energy() {
    let e = 0;
    for (const b of bodies) e += b.vel.lengthSq() + b.spin.lengthSq() * 0.05;
    return e / bodies.length;
  }

  // ---- Colour ------------------------------------------------------------------------------
  let paletteIndex = 0;
  const palette = (i: number) => opts.palettes[i % opts.palettes.length].map((c) => new Color(c));
  const shown = palette(0); // the colours on screen (tweened)
  const mix = { t: 1 };
  let from = palette(0);
  let to = palette(0);
  let colorsDirty = true;

  function nextPalette() {
    paletteIndex = (paletteIndex + 1) % opts.palettes.length;
    from = shown.map((c) => c.clone());
    to = palette(paletteIndex);
    gsap.killTweensOf(mix);
    mix.t = 0;
    gsap.to(mix, {
      t: 1,
      duration: reduced ? 0.01 : 0.6,
      ease: 'power2.out',
      onUpdate: () => {
        shown.forEach((c, i) => c.copy(from[i]).lerp(to[i], mix.t));
        colorsDirty = true;
        wake();
      },
    });
    el.dataset.palette = String(paletteIndex);
    opts.onPalette?.(paletteIndex);
  }
  el.dataset.palette = '0';

  // ---- Camera and input --------------------------------------------------------------------
  const camera = new PerspectiveCamera(32, 1, 0.1, 100);
  camera.position.set(0, opts.gravity === 'down' ? 1.5 : 0, 19);
  camera.lookAt(0, opts.gravity === 'down' ? -0.5 : 0, 0);
  const ray = new Vector3();

  /** The point under the pointer on the plane z = 0. */
  function worldAt(clientX: number, clientY: number, out: Vector3) {
    const rect = el.getBoundingClientRect();
    ray.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1, 0.5);
    ray.unproject(camera).sub(camera.position).normalize();
    const t = -camera.position.z / ray.z;
    return out.copy(camera.position).addScaledVector(ray, t);
  }

  const lastPointer = new Vector3();
  let lastPointerTime = 0;
  const onPointerMove = (e: PointerEvent) => {
    if (reduced) return;
    const p = worldAt(e.clientX, e.clientY, tmp.set(0, 0, 0)).clone();
    const now = performance.now();
    const dt = Math.max(8, now - lastPointerTime) / 1000;
    if (cursor.active && now - lastPointerTime < 100) {
      cursor.vel.lerp(tmp2.subVectors(p, lastPointer).divideScalar(dt), 0.5);
    } else cursor.vel.set(0, 0, 0);
    cursor.pos.copy(p);
    lastPointer.copy(p);
    lastPointerTime = now;
    cursor.active = true;
    wake();
  };
  const onPointerLeave = () => {
    cursor.active = false;
    cursor.pos.set(0, 0, 100);
  };

  function knockAt(point: Vector3) {
    nextPalette();
    // The click itself: a soft knock (with reduced motion, only the colours change: a light tap).
    sound.play('components/knock', { gain: reduced ? 0.12 : 0.3, rate: reduced ? 1.2 : 1, vary: 0.05 });
    if (reduced) return;
    for (const b of bodies) {
      tmp.subVectors(b.pos, point);
      const d = Math.max(0.5, tmp.length());
      const push = (opts.knock * 26) / (1 + d * 0.35);
      b.vel.addScaledVector(tmp.normalize(), push);
      b.vel.z += (Math.random() - 0.5) * push * 0.4;
      b.spin.add(tmp2.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(push * 0.8));
    }
    wake();
  }
  const onClick = (e: MouseEvent) => {
    if ((e.target as Element).closest('.om-knock')) return;
    knockAt(worldAt(e.clientX, e.clientY, new Vector3()));
  };
  const onButton = () => knockAt(new Vector3());
  el.addEventListener('pointermove', onPointerMove);
  el.addEventListener('pointerleave', onPointerLeave);
  el.addEventListener('pointercancel', onPointerLeave);
  el.addEventListener('click', onClick);
  button?.addEventListener('click', onButton);

  /** Advance the simulation for a frame. Returns whether anything moved. */
  function simulate(deltaMs: number) {
    if (reduced || resting) return false;
    const dt = Math.min(deltaMs, 50) / 1000 / SUBSTEPS;
    listening = true;
    for (let s = 0; s < SUBSTEPS; s++) step(dt);
    listening = false;
    impacts();
    // Stop when everything has (nearly) stopped, until something wakes it.
    // A cursor sitting still doesn't keep it awake.
    const pushing = cursor.active && performance.now() - lastPointerTime < 250;
    const e = energy();
    if (e < 0.01 && !pushing) {
      if (++restFrames > 20) {
        resting = true;
        el.dataset.moving = 'false';
      }
    } else restFrames = 0;
    return true;
  }
  function wake() {
    if (reduced) return; // nothing moves; a colour change draws on its own
    resting = false;
    restFrames = 0;
    el.dataset.moving = 'true';
  }
  el.dataset.moving = 'false';
  resting = true;

  // ---- Drawing: WebGL ----------------------------------------------------------------------
  const matrix = new Matrix4();
  const scaleVec = new Vector3();
  const useGL = opts.webgl && webglSupported();
  let view: GLView | null = null;
  let stop2d: (() => void) | null = null;
  let canvas2d: HTMLCanvasElement | null = null;
  let io: IntersectionObserver | null = null;

  if (useGL) {
    el.dataset.tier = 'webgl';
    const scene = new Scene();
    let renderer: WebGLRenderer | null = null;
    let env: Texture | null = null;
    const meshes: InstancedMesh[] = [];
    const geometries: BufferGeometry[] = [];
    let material: MeshPhysicalMaterial | null = null;
    const counts = shapes.map((_, s) => bodies.filter((b) => b.shape === s).length);

    view = createGLView(
      el,
      {
        setup(r) {
          renderer = r;
          const pmrem = new PMREMGenerator(r);
          const room = new RoomEnvironment();
          env = pmrem.fromScene(room, 0.04).texture;
          room.dispose();
          pmrem.dispose();
          scene.environment = env;
          material = new MeshPhysicalMaterial({
            roughness: 0.28,
            metalness: 0,
            clearcoat: 1,
            clearcoatRoughness: 0.12,
          });
          shapes.forEach((name, s) => {
            const geo = shapeGeometry(name);
            geometries.push(geo);
            const mesh = new InstancedMesh(geo, material!, counts[s]);
            mesh.frustumCulled = false;
            mesh.setColorAt(0, shown[0]); // creates the colour buffer
            meshes.push(mesh);
            scene.add(mesh);
          });
          colorsDirty = true;
        },
        resize(w, h) {
          camera.aspect = w / h;
          // Keep the whole cluster in view on tall screens.
          camera.fov = w / h < 1 ? 32 / Math.max(0.55, w / h) : 32;
          camera.updateProjectionMatrix();
        },
        frame(_time, deltaMs, force) {
          if (!renderer || !material) return;
          const moved = simulate(deltaMs);
          if (!moved && !colorsDirty && !force) return;
          const next = shapes.map(() => 0);
          for (const b of bodies) {
            const mesh = meshes[b.shape];
            const k = next[b.shape]++;
            matrix.compose(b.pos, b.quat, scaleVec.setScalar(b.scale));
            mesh.setMatrixAt(k, matrix);
            if (colorsDirty) mesh.setColorAt(k, shown[b.slot]);
          }
          for (const mesh of meshes) {
            mesh.instanceMatrix.needsUpdate = true;
            if (colorsDirty && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
          }
          colorsDirty = false;
          renderer.render(scene, camera);
        },
        teardown() {
          for (const mesh of meshes) {
            scene.remove(mesh);
            mesh.dispose();
          }
          meshes.length = 0;
          geometries.splice(0).forEach((g) => g.dispose());
          material?.dispose();
          env?.dispose();
          scene.environment = null;
          material = null;
          env = null;
          renderer = null;
        },
      },
      {
        maxDpr: opts.maxDpr,
        antialias: true,
        onState(state) {
          el.classList.toggle('om--gl', state === 'ready');
          if (state === 'failed') start2d();
        },
      },
    );
  } else {
    start2d();
  }

  // ---- Drawing: 2D fallback (no WebGL) ------------------------------------------------------
  /** The same objects, drawn as shaded balls on a 2D canvas. */
  function start2d() {
    if (stop2d) return;
    view?.destroy();
    view = null;
    el.dataset.tier = '2d';
    canvas2d = document.createElement('canvas');
    canvas2d.className = 'om-canvas';
    canvas2d.setAttribute('aria-hidden', 'true');
    el.append(canvas2d);
    const ctx = canvas2d.getContext('2d')!;
    let visible = false;
    let dirty = true;
    io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      dirty = true;
    });
    io.observe(el);
    const projected = new Vector3();
    stop2d = onFrame((_t, deltaMs) => {
      if (!visible || !canvas2d) return;
      const w = el.clientWidth;
      const h = el.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas2d.width !== Math.round(w * dpr) || canvas2d.height !== Math.round(h * dpr)) {
        canvas2d.width = Math.round(w * dpr);
        canvas2d.height = Math.round(h * dpr);
        camera.aspect = w / h;
        camera.fov = w / h < 1 ? 32 / Math.max(0.55, w / h) : 32;
        camera.updateProjectionMatrix();
        dirty = true;
      }
      const moved = simulate(deltaMs);
      if (!moved && !colorsDirty && !dirty) return;
      dirty = colorsDirty = false;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const order = [...bodies].sort((a, b) => a.pos.z - b.pos.z);
      const focal = h / 2 / Math.tan((camera.fov * Math.PI) / 180 / 2);
      for (const b of order) {
        projected.copy(b.pos).project(camera);
        const x = (projected.x * 0.5 + 0.5) * w;
        const y = (-projected.y * 0.5 + 0.5) * h;
        const r = (b.radius * focal) / camera.position.distanceTo(b.pos);
        const c = shown[b.slot];
        const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
        g.addColorStop(
          0,
          `#${c
            .clone()
            .lerp(new Color(1, 1, 1), 0.5)
            .getHexString()}`,
        );
        g.addColorStop(1, `#${c.getHexString()}`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  return {
    get tier() {
      return el.dataset.tier === 'webgl' ? 'webgl' : '2d';
    },
    knock: onButton,
    destroy() {
      gsap.killTweensOf(mix);
      view?.destroy();
      stop2d?.();
      io?.disconnect();
      canvas2d?.remove();
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerleave', onPointerLeave);
      el.removeEventListener('pointercancel', onPointerLeave);
      el.removeEventListener('click', onClick);
      button?.removeEventListener('click', onButton);
      sound.dispose();
      el.classList.remove('om--gl');
      for (const key of ['tier', 'palette', 'moving', 'mounted']) delete el.dataset[key];
    },
  };
}
