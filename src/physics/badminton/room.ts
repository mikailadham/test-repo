/** Badminton on your own. Tap the floor, and the racket hits the next shuttlecock so it comes down right there. */
import {
  DynamicDrawUsage,
  Group,
  InterleavedBufferAttribute,
  PerspectiveCamera,
  Plane,
  Quaternion,
  Raycaster,
  Vector2,
  Vector3,
  type InstancedInterleavedBuffer,
} from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import type { MakeRoom } from '../app';
import { drag } from '../engine/air';
import { Sounds } from '../engine/audio';
import { clamp, ease, mix, smooth } from '../engine/noise';
import type { Room } from '../engine/stage';
import { groups, RAPIER, World, WORLD, type Thing } from '../engine/world';
import { frame, freeSpace } from '../feather/framing';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { buildHall, floorMarks, HALL } from './hall';
import { makeRacket, makeStand } from './racket';
import { contactHeight, SHUTTLE, solve, tape, type Shot } from './shot';
import { RIM, shuttleModel } from './shuttle';

/** Shuttlecocks fly past each other. They only meet the floor, the walls and the net. */
const SHUTTLES = 2;
const KEEP = 12;
/** Where the shuttlecock waits to be hit. */
const SPOT = { x: 0.72, z: 5.35 };

interface Shuttle {
  thing: Thing;
  body: RAPIER.RigidBody;
  group: Group;
  state: 'flying' | 'down';
  age: number;
  /** Everywhere it has been this flight. */
  path: number[];
  shot: Shot;
}
interface Marks {
  high: { x: number; y: number; z: number };
  /** Height as it passed the net, or null if it didn't. */
  net: number | null;
  low: { x: number; z: number } | null;
  /** Metres between the tap and where it landed. */
  miss: number | null;
  time: number;
  speed: number;
  hitNet: boolean;
}

export interface BadmintonLab {
  hit(x: number, z: number, strength?: number): void;
  setStrength(value: number): void;
  run(seconds: number): void;
  /** Pixels on the page for a spot on the floor. */
  pixel(x: number, z: number): { x: number; y: number };
  state(): {
    strength: number;
    target: { x: number; z: number };
    flying: number;
    down: number;
    waiting: boolean;
    marks: Marks | null;
  };
}

const Z = new Vector3(0, 0, 1);

const make: MakeRoom = async (stage, hud) => {
  const slider = hud.querySelector<HTMLInputElement>('[data-strength]')!;
  const out = (name: string) => hud.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
  const show = { high: out('high'), net: out('net'), time: out('time'), speed: out('speed') };
  const highTag = hud.querySelector<HTMLElement>('[data-tag="high"]')!;
  const lowTag = hud.querySelector<HTMLElement>('[data-tag="low"]')!;
  const said = hud.querySelector<HTMLElement>('[data-said]')!;
  const calm = prefersReducedMotion();

  const hall = buildHall(stage);
  const { scene } = hall;
  const world = new World();
  const sounds = new Sounds();
  const camera = new PerspectiveCamera(42, 1, 0.1, 60);
  const EYE = new Vector3(0, 4.5, 10.9);
  camera.position.copy(EYE);
  camera.lookAt(0, 1.25, -5.1);
  const looking = camera.quaternion.clone();
  sounds.listen(camera);

  // The floor and walls.
  const box = (hx: number, hy: number, hz: number, x: number, y: number, z: number) =>
    world.rapier.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setTranslation(x, y, z)
        .setFriction(0.55)
        .setRestitution(0.36)
        .setCollisionGroups(groups(WORLD)),
    );
  box(12, 0.5, 16, 0, -0.5, 0);
  box(12, 7, 0.5, 0, 6, HALL.back - 0.5);
  box(12, 7, 0.5, 0, 6, HALL.front + 0.5);
  box(0.5, 7, 16, -HALL.half - 0.5, 6, 0);
  box(0.5, 7, 16, HALL.half + 0.5, 6, 0);

  // The net is cloth, held along the top and at the posts.
  const { NU, NV, rest } = hall;
  const edges: number[] = [];
  const sheet: number[] = [];
  const pins: number[] = [];
  for (let j = 0; j < NV; j++)
    for (let i = 0; i < NU; i++) {
      const a = j * NU + i;
      if (j === 0 || i === 0 || i === NU - 1) pins.push(a);
      if (i < NU - 1) edges.push(a, a + 1);
      if (j < NV - 1) edges.push(a, a + NU);
      if (i < NU - 1 && j < NV - 1) {
        edges.push(a, a + NU + 1);
        sheet.push(a, a + NU, a + 1, a + 1, a + NU, a + NU + 1);
      }
    }
  const cord = RAPIER.SoftBodyMaterial.uniform(8, 0.18);
  const net = world.rapier.createSoftBody(
    new RAPIER.SoftBodyDesc(new Float32Array(rest.flatMap((p) => p.toArray())))
      .setParticleMass(0.006)
      .setEdges(new Uint32Array(edges))
      .setSurface(new Uint32Array(sheet))
      .setOriented(false)
      .setPinnedParticles(new Uint32Array(pins))
      .setMaterial(cord)
      .setLinearDamping(1.2)
      .setParticleRadius(0.012)
      .setSurfaceCollider(
        RAPIER.ColliderDesc.ball(0.01).setFriction(0.8).setRestitution(0).setCollisionGroups(groups(WORLD)),
      ),
  );

  const model = shuttleModel();
  const racket = makeRacket();
  const stand = makeStand();
  scene.add(racket.racket, stand.stand);
  stand.stand.position.set(SPOT.x - stand.LONG, 0, SPOT.z - 0.02);

  const marks3d = floorMarks();
  scene.add(marks3d.target, marks3d.landed);

  // The path in the air: a fine line, and a dotted one from the highest point straight down.
  const MOST = 900;
  const line = (color: string, width: number, points: number, dashed = false) => {
    const geometry = new LineGeometry();
    geometry.setPositions(new Float32Array(points * 3));
    const material = new LineMaterial({
      color,
      linewidth: width,
      transparent: true,
      opacity: dashed ? 0.65 : 0.92,
      depthWrite: false,
      dashed,
      dashSize: 0.09,
      gapSize: 0.09,
      toneMapped: false,
    });
    const l = new Line2(geometry, material);
    l.frustumCulled = false;
    l.renderOrder = 6;
    l.visible = false;
    scene.add(l);
    return l;
  };
  const trail = line('#ff5c39', 2.6, MOST);
  const drop = line('#ff5c39', 1.8, 2, true);
  const trailBuffer = (trail.geometry.getAttribute('instanceStart') as InterleavedBufferAttribute)
    .data as InstancedInterleavedBuffer;
  trailBuffer.setUsage(DynamicDrawUsage);

  // What's going on.
  let strength = Number(slider.value) / 100;
  let reach = contactHeight(strength);
  const target = { x: -1.2, z: -4.4 };
  let best: Marks | null = null;
  let followed: Shuttle | null = null;
  const shuttles: Shuttle[] = [];
  let pending: { shot: Shot; wait: number; strength: number } | null = null;
  let queued: { x: number; z: number } | null = null;
  let refill = 0;
  let was = 0;
  let lean = 0;
  let leanTo = 0;

  // The next one, on the stand.
  const next = model.make();
  scene.add(next);
  const way = new Vector3(0, 0.3, -1).normalize();
  const spot = new Vector3();
  const towards = new Quaternion();
  const v = new Vector3();
  const push = new Vector3();
  const axis = new Vector3();
  const spin = new Vector3();
  const q = new Quaternion();

  let planned: { key: string; shot: Shot } | null = null;
  function plan() {
    const key = `${target.x.toFixed(3)} ${target.z.toFixed(3)} ${strength.toFixed(2)}`;
    if (planned?.key !== key)
      planned = { key, shot: solve({ x: SPOT.x, y: contactHeight(strength), z: SPOT.z }, target, strength) };
    return planned.shot;
  }
  function getReady() {
    const { velocity } = plan();
    way.set(velocity.x, velocity.y, velocity.z).normalize();
    spot.set(SPOT.x, contactHeight(strength), SPOT.z);
    racket.aim(spot.clone().addScaledVector(way, -SHUTTLE.tip), way, strength);
  }

  function hit(x: number, z: number) {
    aimAt(x, z);
    if (pending) {
      queued = { x: target.x, z: target.z };
      return;
    }
    reach = contactHeight(strength);
    // Nobody can reach the very last corner, or drop it straight down behind the net. The mark goes to the
    // nearest spot that works, so what you see is what you get.
    const { lands } = plan();
    if (Math.hypot(lands.x - target.x, lands.z - target.z) > 0.03) aimAt(lands.x, lands.z);
    getReady();
    const lead = racket.swing();
    sounds.play('swing', { gain: mix(0.18, 0.55, strength), rate: mix(0.85, 1.12, strength), at: spot });
    pending = { shot: plan(), wait: lead, strength };
    marks3d.landed.visible = false;
    refill = 0;
    next.visible = true;
  }

  /** The strings meet the cork. */
  function strike({ shot, strength: s }: { shot: Shot; strength: number }) {
    const { from, velocity } = shot;
    const body = world.rapier.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(from.x, from.y, from.z)
        .setLinvel(velocity.x, velocity.y, velocity.z)
        .setCcdEnabled(true)
        .setAngularDamping(0.4)
        .setAdditionalMassProperties(
          SHUTTLE.mass,
          { x: 0, y: 0, z: 0 },
          { x: 3.2e-6, y: 3.2e-6, z: 1.4e-6 },
          { x: 0, y: 0, z: 0, w: 1 },
        ),
    );
    const mine = groups(SHUTTLES, WORLD);
    world.rapier.createCollider(
      RAPIER.ColliderDesc.ball(0.0128)
        .setDensity(0)
        .setTranslation(0, 0, SHUTTLE.tip - 0.0128)
        .setRestitution(0.42)
        .setFriction(0.5)
        .setCollisionGroups(mine),
      body,
    );
    const rim: number[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      rim.push(Math.cos(a) * RIM.r, Math.sin(a) * RIM.r, RIM.z);
      if (i % 2) rim.push(Math.cos(a) * 0.012, Math.sin(a) * 0.012, 0);
    }
    const skirt = RAPIER.ColliderDesc.convexHull(new Float32Array(rim));
    if (skirt)
      world.rapier.createCollider(
        skirt.setDensity(0).setRestitution(0.2).setFriction(0.35).setCollisionGroups(mine),
        body,
      );
    // The cork was hit, so it leaves tail first and has to turn round in the air.
    q.setFromUnitVectors(Z, way.set(-velocity.x, -velocity.y, -velocity.z).normalize());
    body.setRotation(q, true);
    body.setAngvel({ x: (Math.random() - 0.5) * 30, y: (Math.random() - 0.5) * 30, z: 12 }, true);
    const group = model.make();
    scene.add(group);
    const shuttle: Shuttle = {
      thing: world.add({ kind: 'shuttle', body, object: group }),
      body,
      group,
      state: 'flying',
      age: 0,
      path: [from.x, from.y, from.z],
      shot,
    };
    shuttles.push(shuttle);
    followed = shuttle;
    best = {
      high: { x: from.x, y: from.y, z: from.z },
      net: null,
      low: null,
      miss: null,
      time: 0,
      speed: shot.speed * 3.6,
      hitNet: false,
    };
    trailBuffer.array.set(shuttle.path, 0);
    trail.geometry.instanceCount = 0;
    trail.visible = true;
    // Soft and hard are different sounds. In the middle you hear a bit of both.
    const hard = smooth(0.28, 0.55, s);
    if (hard < 0.98) sounds.play('racket-soft', { at: spot, gain: (1 - hard) * mix(0.45, 1, s * 2) });
    if (hard > 0.02) sounds.play('racket-hard', { at: spot, gain: hard * mix(0.45, 1, s), rate: mix(0.92, 1.05, s) });
    stand.flick(s);
    next.visible = false;
    refill = 0.32;
    leanTo = calm ? 0 : clamp(shot.lands.x / 4, -1, 1);

    write();
  }

  /** Old ones are cleared away. */
  function tidy() {
    while (shuttles.filter((o) => o.state === 'down').length > KEEP) {
      const [gone] = shuttles.splice(
        shuttles.findIndex((o) => o.state === 'down'),
        1,
      );
      world.remove(gone.thing);
      scene.remove(gone.group);
    }
  }

  const offBefore = world.beforeStep((dt) => {
    if (pending) {
      pending.wait -= dt;
      if (pending.wait <= 0) {
        const p = pending;
        pending = null;
        strike(p);
        if (queued) {
          const q0 = queued;
          queued = null;
          hit(q0.x, q0.z);
        }
      }
    }
    for (const s of shuttles) {
      if (s.body.isSleeping()) continue;
      const lv = s.body.linvel();
      v.set(lv.x, lv.y, lv.z);
      drag(push, v, SHUTTLE.area, SHUTTLE.cd);
      s.body.resetForces(false);
      s.body.addForce(push, true);
      // The feathers catch the air behind the cork, so it swings round to point the way it flies.
      const speed = v.length();
      if (speed < 0.4) continue;
      const r = s.body.rotation();
      q.set(r.x, r.y, r.z, r.w);
      axis.copy(Z).applyQuaternion(q);
      v.divideScalar(speed);
      const pull = Math.min(9 * speed * speed, 13000);
      const w = s.body.angvel();
      spin.set(w.x, w.y, w.z);
      const roll = spin.dot(axis);
      const damp = s.state === 'flying' ? 0.44 * Math.sqrt(pull) : 0.9 * Math.sqrt(pull);
      spin.addScaledVector(axis, -roll).multiplyScalar(1 / (1 + damp * dt));
      spin.addScaledVector(axis.cross(v), pull * dt);
      axis.copy(Z).applyQuaternion(q);
      // It turns round its own middle as it flies, faster when it's faster.
      const turning = s.state === 'flying' ? ease(roll, Math.min(60, 4 + speed * 1.6), 0.12, dt) : roll;
      spin.addScaledVector(axis, turning);
      s.body.setAngvel(spin, true);
    }
  });

  const offAfter = world.afterStep((dt) => {
    for (const s of shuttles) {
      if (s.state !== 'flying') continue;
      s.age += dt;
      const p = s.body.translation();
      const lv = s.body.linvel();
      const n = s.path.length;
      const before = s.path[n - 1];
      if (n < MOST * 3) s.path.push(p.x, p.y, p.z);
      const speed = Math.hypot(lv.x, lv.y, lv.z) || 1;
      const mine = s === followed && best;
      if (mine) {
        mine.time = s.age;
        if (p.y > mine.high.y) mine.high = { x: p.x, y: p.y, z: p.z };
        if (before > 0 && p.z <= 0 && mine.net === null) mine.net = mix(s.path[n - 2], p.y, before / (before - p.z));
      }
      const tipY = p.y + (lv.y / speed) * SHUTTLE.tip;
      const stopped = s.shot.velocity.z < -1 && lv.z > -0.35 && Math.abs(p.z) < 0.4 && p.y < tape(p.x) + 0.05;
      if (mine && stopped && !mine.hitNet) {
        mine.hitNet = true;
        sounds.play('net-1', { gain: 0.6, at: new Vector3(p.x, p.y, 0) });
      }
      if ((tipY < 0.006 && lv.y <= 0.5) || (p.y < 0.05 && lv.y > 0) || s.age > 9) {
        s.state = 'down';
        s.body.setLinearDamping(0.5);
        s.body.setAngularDamping(2.2);
        const low = {
          x: p.x + (lv.y < 0 ? lv.x / speed : 0) * SHUTTLE.tip,
          z: p.z + (lv.y < 0 ? lv.z / speed : 0) * SHUTTLE.tip,
        };
        sounds.play('shuttle-floor', {
          at: new Vector3(low.x, 0, low.z),
          gain: mix(0.35, 1, clamp(speed / 14)),
          reach: 11,
        });
        if (mine) {
          mine.low = low;
          mine.miss = Math.hypot(low.x - target.x, low.z - target.z);
          marks3d.landed.position.set(low.x, 0.013, low.z);
          marks3d.landed.visible = true;
        }
      }
    }
    tidy();
  });

  // Words and numbers.
  let words = '';
  function write() {
    if (best) {
      show.high.textContent = `${best.high.y.toFixed(1)} m`;
      show.net.textContent = best.hitNet
        ? 'Caught it'
        : best.net === null
          ? '–'
          : `${Math.max(0, best.net - tape(0)).toFixed(1)} m`;
      show.time.textContent = `${best.time.toFixed(1)} s`;
      show.speed.textContent = `${Math.round(best.speed)} km/h`;
      highTag.textContent = `High point ${best.high.y.toFixed(1)} m`;
      if (best.miss !== null) {
        const cm = Math.round(best.miss * 100);
        lowTag.textContent = cm < 1 ? 'Low point, right on your mark' : `Low point, ${cm} cm from your mark`;
      }
      const text =
        best.miss === null
          ? ''
          : `Landed. High point ${best.high.y.toFixed(1)} metres, ${Math.round(best.miss * 100)} centimetres from your mark.`;
      if (text !== words) said.textContent = words = text;
    }
  }

  function aimAt(x: number, z: number) {
    target.x = clamp(x, -HALL.half + 0.25, HALL.half - 0.25);
    target.z = clamp(z, HALL.back + 0.25, 6.6);
    marks3d.target.position.set(target.x, 0.011, target.z);
    slider.dataset.target = `${target.x.toFixed(2)},${target.z.toFixed(2)}`;
  }

  // Tapping, sliding and keys.
  const view = stage.host;
  const ray = new Raycaster();
  const ground = new Plane(new Vector3(0, 1, 0), 0);
  const wall = new Plane(new Vector3(0, 0, 1), -HALL.back);
  const at = new Vector3();
  function floorAt(e: PointerEvent) {
    const b = view.getBoundingClientRect();
    ray.setFromCamera(
      new Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2),
      camera,
    );
    if (ray.ray.intersectPlane(ground, at) && at.z > HALL.back) return at;
    // Above the floor: straight down from where you pointed on the far wall.
    return ray.ray.intersectPlane(wall, at) ? at : null;
  }
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || !e.isPrimary) return;
    const p = floorAt(e);
    if (!p) return;
    e.preventDefault();
    hit(p.x, p.z);
  };
  const hoverMark = { x: 0, z: 0, on: false };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || pending || (followed && followed.state === 'flying')) return;
    const p = floorAt(e);
    if (!p) return;
    hoverMark.on = true;
    hoverMark.x = p.x;
    hoverMark.z = p.z;
  };
  view.addEventListener('pointerdown', onDown);
  view.addEventListener('pointermove', onMove);
  function setStrength(value: number) {
    strength = clamp(value);
    slider.value = String(Math.round(strength * 100));
    const text =
      strength < 0.2
        ? 'Very gentle'
        : strength < 0.42
          ? 'Gentle'
          : strength < 0.62
            ? 'In between'
            : strength < 0.85
              ? 'Fast'
              : 'Smash';
    slider.setAttribute('aria-valuetext', text);
    const name = hud.querySelector<HTMLElement>('[data-force]');
    if (name) name.textContent = text;
    hud.style.setProperty('--at', `${strength * 100}%`);
  }
  const onSlide = () => setStrength(Number(slider.value) / 100);
  slider.addEventListener('input', onSlide);
  const onKey = (e: KeyboardEvent) => {
    const el = e.target instanceof HTMLElement ? e.target : null;
    if (el?.closest('a, button')) return;
    const step = e.shiftKey ? 1 : 0.3;
    const onSlider = el === slider;
    if (e.key === '+' || e.key === '=') setStrength(strength + 0.05);
    else if (e.key === '-' || e.key === '_') setStrength(strength - 0.05);
    else if (e.key === 'Enter' || e.key === ' ') {
      if (!e.repeat) hit(target.x, target.z);
    } else if (onSlider) return;
    else if (e.key === 'ArrowLeft') aimAt(target.x - step, target.z);
    else if (e.key === 'ArrowRight') aimAt(target.x + step, target.z);
    else if (e.key === 'ArrowUp') aimAt(target.x, target.z - step);
    else if (e.key === 'ArrowDown') aimAt(target.x, target.z + step);
    else return;
    hoverMark.on = false;
    e.preventDefault();
  };
  addEventListener('keydown', onKey);

  let width = 1;
  let height = 1;
  const project = (x: number, y: number, z: number) => {
    v.set(x, y, z).project(camera);
    return { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height };
  };
  /** Puts a label by a spot in the room, inside the screen and clear of the other label. */
  function place(tag: HTMLElement, x: number, y: number, z: number, lift: number, clear?: { x: number; y: number }) {
    const p = project(x, y, z);
    const half = tag.offsetWidth / 2 + 8;
    const spotX = clamp(p.x, half, width - half);
    let spotY = clamp(p.y + lift, 74, height - 30);
    if (clear && Math.abs(clear.x - spotX) < half * 2 && Math.abs(clear.y - spotY) < 30) spotY = clear.y - 32;
    tag.style.transform = `translate(${spotX}px, ${spotY}px) translate(-50%, -50%)`;
    return { x: spotX, y: spotY };
  }

  const cameraTo = new Vector3();
  function grow(group: Group) {
    // Far away it's drawn a little bigger, so it stays easy to follow.
    const far = group.position.distanceTo(camera.position);
    group.scale.setScalar(mix(1, 1.9, smooth(5, 16, far)));
  }

  const room: Room & BadmintonLab = {
    scene,
    camera,
    glow: 0.14,
    update(seconds) {
      world.advance(seconds);
      // The racket keeps the world's time, so it always meets the cork.
      const now = world.time + world.alpha * world.dt;
      const passed = now - was;
      was = now;
      if (hoverMark.on && !pending && followed?.state !== 'flying') {
        hoverMark.on = false;
        // Pointing only moves the mark. What you've just hit stays up until the next one.
        aimAt(hoverMark.x, hoverMark.z);
      }
      // The next shuttlecock, on its stand.
      reach = ease(reach, contactHeight(strength), 0.06, seconds);
      if (!pending) getReady();
      if (refill > 0) {
        refill -= seconds;
        if (refill <= 0) next.visible = true;
      }
      next.scale.setScalar(ease(next.visible ? next.scale.x : 0.2, next.visible ? 1 : 0.2, 0.05, seconds));
      next.position.set(SPOT.x, reach, SPOT.z);
      towards.setFromUnitVectors(Z, push.copy(way).negate());
      if (!pending) next.quaternion.slerp(towards, 1 - 2 ** (-seconds / 0.05));
      v.set(0, 0.024, RIM.z * 0.9).applyQuaternion(next.quaternion);
      stand.stand.position.set(SPOT.x - stand.LONG + v.x, 0, SPOT.z + v.z);
      stand.move(reach + v.y, seconds);
      racket.move(passed);

      for (const s of shuttles) if (s.state === 'flying' || !s.body.isSleeping()) grow(s.group);

      if (!net.isSleeping()) hall.drape(net.particlePositions());

      if (followed && best) {
        // Draw the path up to now.
        const { path } = followed;
        const points = path.length / 3;
        const a = trailBuffer.array;
        for (let i = 0; i < points - 1; i++) for (let k = 0; k < 6; k++) a[i * 6 + k] = path[i * 3 + k];
        trailBuffer.needsUpdate = followed.state === 'flying' || trail.geometry.instanceCount !== points - 1;
        trail.geometry.instanceCount = Math.max(0, points - 1);
        const { high } = best;
        const past = followed.state === 'down' || followed.body.linvel().y < 0;
        highTag.hidden = !past;
        drop.visible = past;
        if (past) {
          (drop.geometry as LineGeometry).setPositions([high.x, high.y, high.z, high.x, 0.01, high.z]);
          drop.computeLineDistances();
        }
        lowTag.hidden = best.low === null;
        write();
      }
      lean = ease(lean, leanTo, 0.35, seconds);
      if (followed?.state === 'down') leanTo = 0;
      camera.quaternion.copy(looking);
      camera.rotateY(-lean * 0.022);
      camera.position.copy(cameraTo.copy(EYE).setX(lean * 0.18));
      camera.updateMatrixWorld();
      if (best) {
        const low = best.low ? place(lowTag, best.low.x, 0, best.low.z, 28) : undefined;
        place(highTag, best.high.x, best.high.y, best.high.z, -26, low);
      }
      const px = clamp(marks3d.target.position.distanceTo(camera.position) / 14, 0.6, 1.25);
      marks3d.target.scale.setScalar(0.52 * px);
      marks3d.landed.scale.setScalar(0.11 * px);
    },
    resize(w, h) {
      width = w;
      height = h;
      frame(camera, w, h, freeSpace(hud, w, h), { tall: 12.5, wide: 7.6, away: 16 });
      for (const l of [trail, drop]) l.material.resolution.set(w, h);
    },
    dispose() {
      offBefore();
      offAfter();
      view.removeEventListener('pointerdown', onDown);
      view.removeEventListener('pointermove', onMove);
      slider.removeEventListener('input', onSlide);
      removeEventListener('keydown', onKey);
      highTag.hidden = lowTag.hidden = true;
      sounds.dispose();
      world.dispose();
      racket.dispose();
      stand.dispose();
      model.dispose();
      marks3d.dispose();
      for (const l of [trail, drop]) {
        l.geometry.dispose();
        l.material.dispose();
      }
      hall.dispose();
    },
    hit(x, z, s) {
      if (s !== undefined) setStrength(s);
      hit(x, z);
    },
    setStrength,
    run(seconds) {
      for (let i = 0; i < Math.round(seconds * 120); i++) world.step();
    },
    pixel(x, z) {
      const b = view.getBoundingClientRect();
      const p = project(x, 0, z);
      return { x: p.x + b.left, y: p.y + b.top };
    },
    state: () => ({
      strength,
      target: { ...target },
      flying: shuttles.filter((s) => s.state === 'flying').length,
      down: shuttles.filter((s) => s.state === 'down').length,
      waiting: next.visible,
      marks: best && { ...best },
    }),
  };

  setStrength(strength);
  aimAt(target.x, target.z);
  getReady();
  racket.move(1);
  for (const o of [racket.racket, stand.stand, next, marks3d.target]) o.visible = false;
  hall.photograph();
  for (const o of [racket.racket, stand.stand, next, marks3d.target]) o.visible = true;
  sounds.loop('hall', { gain: 0.16 });
  sounds.scope.preload([
    'physics/racket-soft-1',
    'physics/racket-hard-1',
    'physics/swing-1',
    'physics/shuttle-floor-1',
  ]);
  return room;
};
export default make;
