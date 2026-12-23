/**
 * One car, from fresh to wrecked. The body is Rapier's, the metal bends in metal.ts, and this decides what a bend
 * means: which parts come loose, when a window goes, and when the engine has had enough.
 */
import { Group, Matrix4, Mesh, Quaternion, Vector3, type Material, type Scene } from 'three';
import type { EngineHandle, SoundHandle } from '../../lib/sound';
import type { Sounds } from '../engine/audio';
import { clamp, ease, smooth } from '../engine/noise';
import { groups, RAPIER, WORLD, type Thing, type World } from '../engine/world';
import { Drive, HARD_REVS, SETUPS, type Controls, type Wheel } from './drive';
import type { Effects } from './effects';
import { Metal } from './metal';
import type { Model } from './model';
import { latticeShadow, materialFor, onLattice, skinUniforms, type SkinUniforms } from './skin';

type State = 'on' | 'loose' | 'off';

interface Part {
  name: string;
  group: Group;
  uniforms: SkinUniforms;
  materials: Material[];
  middle: Vector3;
  min: Vector3;
  max: Vector3;
  state: State;
  hinge?: { at: Vector3; axis: Vector3; latch: Vector3; most: number };
  angle: number;
  /** Too bent to shut further than this. */
  shut: number;
  spin: number;
  mass: number;
  thing?: Thing;
  glass: boolean;
}

export interface CarOptions {
  world: World;
  scene: Scene;
  model: Model;
  effects: Effects;
  sounds: Sounds;
  tier: number;
  /** A collision group of its own: 2, 4, 8… */
  group: number;
  at: Vector3;
  /** Radians, 0 looks along +Z. */
  heading: number;
  /** Parked cars can be hit, but not driven. */
  parked?: boolean;
}

export type Wreck = 'revs' | 'crash' | null;

const p = new Vector3();
const p2 = new Vector3();
const p3 = new Vector3();
const n = new Vector3();
const q = new Quaternion();
const q2 = new Quaternion();
const m4 = new Matrix4();
const LEFT = new Vector3(1, 0, 0);
const UP = new Vector3(0, 1, 0);
const none: Controls = { rev: false, back: false, steer: 0, handbrake: true };

/** How much hurt each part takes before it lets go. Loose, then off. */
const HOLD: Record<string, [number, number]> = {
  bonnet: [0.42, 0.86],
  boot: [0.42, 0.9],
  door: [0.5, 0.95],
  bumper: [0.5, 0.62],
  mirror: [0.3, 0.4],
  spoiler: [0.5, 0.6],
  bullbar: [0.7, 0.85],
  rollbar: [0.85, 0.97],
  spots: [0.45, 0.6],
};
const WEIGHT: Record<string, number> = {
  bonnet: 17,
  boot: 15,
  door: 26,
  bumper: 7,
  mirror: 1.2,
  spoiler: 5,
  bullbar: 24,
  rollbar: 20,
  spots: 3,
};

export class Car {
  readonly root = new Group();
  readonly body: RAPIER.RigidBody;
  readonly metal: Metal;
  readonly drive: Drive | null;
  readonly thing: Thing;
  readonly model: Model;
  /** Why the engine died, and how long ago. */
  wreck: Wreck = null;
  since = 0;
  burning = 0;
  /** The hardest hit so far this moment, 0 to 1, for the camera. */
  jolt = 0;
  controls: Controls = { ...none };
  onWreck: (why: Wreck) => void = () => {};
  onHardRev: (count: number) => void = () => {};
  private readonly o: CarOptions;
  private readonly parts: Part[] = [];
  private readonly wheels: {
    wheel: Wheel | null;
    group: Group;
    still: Group;
    home: Vector3;
    off: boolean;
    left: boolean;
  }[] = [];
  private readonly extras: Thing[] = [];
  private readonly shared: Material[] = [];
  private readonly stops: (() => void)[] = [];
  private readonly was = new Vector3();
  private readonly felt = new Vector3(0, 9.81, 0);
  private quiet = 0;
  private readonly blow = new Vector3();
  private blowTime = 0;
  private calm = 0;
  private lastHit = 0;
  private crushed = 0;
  private emit = 0;
  private revHurt = 0;
  private engine: EngineHandle | null = null;
  private loops: Partial<Record<'squeal' | 'scrape' | 'knock' | 'hiss' | 'fire', SoundHandle>> = {};
  private second = false;

  constructor(options: CarOptions) {
    this.o = options;
    const { world, scene, model, group, at, heading, parked, tier } = options;
    const { spec, id } = model;
    this.model = model;
    const setup = SETUPS[id];
    scene.add(this.root);

    // The stiff middle: floor, seats and engine mounts. The metal around it weighs the rest.
    const shell = spec.mass * 0.3;
    const core = spec.mass - shell;
    q.setFromAxisAngle(UP, heading);
    this.body = world.rapier.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(at.x, at.y + 0.02, at.z)
        .setRotation(q)
        .setCcdEnabled(true)
        .setAngularDamping(0.12)
        .setAdditionalMassProperties(
          core,
          { x: 0, y: spec.comY - 0.09, z: (spec.wheels.fl[2] + spec.wheels.rl[2]) / 2 + 0.08 },
          {
            x: (core * (spec.length ** 2 + spec.height ** 2)) / 15,
            y: (core * (spec.length ** 2 + spec.width ** 2)) / 14,
            z: (core * (spec.width ** 2 + spec.height ** 2)) / 11,
          },
          { x: 0, y: 0, z: 0, w: 1 },
        ),
    );
    const { min, max } = spec.cabin;
    const floor = min[1];
    const deep = (max[1] - min[1]) * 0.3;
    world.rapier.createCollider(
      RAPIER.ColliderDesc.cuboid(spec.width * 0.35, deep / 2, (max[2] - min[2]) / 2)
        .setTranslation(0, floor + deep / 2 + 0.03, (max[2] + min[2]) / 2)
        .setDensity(0)
        .setFriction(0.4)
        .setCollisionGroups(groups(group, 0xffff & ~group)),
      this.body,
    );
    this.metal = new Metal(world, this.body, model.outline, {
      group,
      mass: shell,
      cabin: spec.cabin,
      strength: { coupe: 1, saloon: 0.78, hatch: 0.92, pickup: 1.5 }[id],
    });
    this.thing = world.add({ kind: 'car', body: this.body, object: this.root, data: this });

    if (parked) {
      this.drive = null;
      for (const w of Object.values(spec.wheels))
        world.rapier.createCollider(
          RAPIER.ColliderDesc.ball(spec.wheelRadius)
            .setTranslation(w[0], w[1], w[2])
            .setDensity(0)
            .setFriction(0.8)
            .setCollisionGroups(groups(group, 0xffff & ~group)),
          this.body,
        );
    } else {
      this.drive = new Drive(world, this.body, setup, spec.wheels, spec.wheelRadius, spec.mass, group);
      this.drive.onHardRev = (count) => this.hardRev(count);
      this.stops.push(world.beforeStep((dt) => this.drive!.step(this.controls, dt)));
    }
    this.stops.push(world.afterStep((dt) => this.feel(dt)));

    this.dress(tier);
    if (!parked) {
      const { sounds } = options;
      this.engine = sounds.scope.engine({
        samples: setup.sound.map((rpm) => ({ name: `physics/${id}-${rpm}`, rpm })),
        rpm: setup.idle,
        load: 0,
        gain: 0,
      });
      for (const [name, file] of [
        ['squeal', 'anatomy/tyre-squeal'],
        ['scrape', 'scrape'],
        ['knock', 'knock'],
        ['hiss', 'hiss'],
        ['fire', 'fire'],
      ] as const)
        this.loops[name] = sounds.loop(file, { gain: 0, randomStart: true });
    }
  }

  // ---- looks ----------------------------------------------------------------------------------------

  private dress(tier: number) {
    const { model } = this;
    const { spec, id } = model;
    const V = (a: [number, number, number]) => new Vector3(...a);
    for (const [name, { pieces, middle, min, max }] of model.parts) {
      if (name.startsWith('brake')) continue; // Those go with the wheels.
      const uniforms = skinUniforms(this.metal);
      uniforms.fireAt.value = spec.engine;
      const group = new Group();
      group.name = name;
      const depth = latticeShadow(uniforms);
      const materials: Material[] = [depth];
      for (const piece of pieces) {
        const { material, kind } = materialFor(piece.material, id, tier);
        onLattice(material, uniforms, kind);
        materials.push(material);
        const mesh = new Mesh(piece.geometry, material);
        mesh.frustumCulled = false;
        mesh.castShadow = !material.transparent;
        mesh.receiveShadow = true;
        mesh.customDepthMaterial = depth;
        if (material.transparent) mesh.renderOrder = 2;
        group.add(mesh);
      }
      this.root.add(group);
      const family = name.split('_')[0];
      const part: Part = {
        name,
        group,
        uniforms,
        materials,
        middle,
        min,
        max,
        state: 'on',
        angle: 0,
        shut: 0,
        spin: 0,
        mass: WEIGHT[family] ?? 4,
        glass: name.startsWith('glass'),
      };
      if (name === 'bonnet')
        part.hinge = { at: V(spec.bonnet.hinge), latch: V(spec.bonnet.latch), axis: LEFT.clone(), most: 1.7 };
      if (name === 'boot')
        part.hinge = { at: V(spec.boot.hinge), latch: V(spec.boot.latch), axis: LEFT.clone(), most: 1.6 };
      if (family === 'door') {
        const at = V(spec.doors[name]?.hinge ?? [middle.x, middle.y, max.z]);
        part.hinge = { at, latch: new Vector3(at.x, at.y, min.z), axis: UP.clone(), most: 1.25 };
      }
      if (part.hinge) {
        // Which way is open: up for lids, out for doors, down for a tailgate.
        const { at, axis } = part.hinge;
        const out =
          family === 'door'
            ? new Vector3(Math.sign(middle.x), 0, 0)
            : id === 'pickup' && name === 'boot'
              ? new Vector3(0, 0, -1)
              : UP;
        p.copy(middle).sub(at);
        if (p2.copy(p).applyAxisAngle(axis, 0.05).sub(p).dot(out) < 0) axis.negate();
      }
      this.parts.push(part);
    }

    const make = (pieces: typeof model.wheel) =>
      pieces.map((piece) => {
        const { material } = materialFor(piece.material, id, tier);
        this.shared.push(material);
        return { piece, material };
      });
    const round = make(model.wheel);
    (['fl', 'fr', 'rl', 'rr'] as const).forEach((name, i) => {
      const left = name[1] === 'l';
      const home = new Vector3(...spec.wheels[name]);
      const group = new Group();
      const still = new Group();
      const add = (to: Group, list: typeof round, at?: Vector3) => {
        for (const { piece, material } of list) {
          const mesh = new Mesh(piece.geometry, material);
          mesh.castShadow = mesh.receiveShadow = true;
          if (at) mesh.position.copy(at).negate();
          to.add(mesh);
        }
      };
      add(group, round);
      // The calliper steers and moves with the wheel, but doesn't turn with it.
      add(still, make(model.parts.get(`brake_${name}`)?.pieces ?? []), home);
      this.root.add(group, still);
      this.wheels.push({ wheel: this.drive?.wheels[i] ?? null, group, still, home, off: false, left });
    });
    this.placeWheels();
  }

  private placeWheels() {
    const setup = SETUPS[this.model.id];
    for (const w of this.wheels) {
      if (w.off) continue;
      const up = w.wheel ? w.wheel.squeeze - setup.sag : 0;
      const hub = w.wheel?.hub ?? w.home;
      // A pushed-in corner leans its wheel.
      p.copy(hub).sub(w.home);
      const lean = clamp(p.y * 1.4 + Math.abs(p.x) * 1.2, -0.5, 0.5) * (w.left ? 1 : -1);
      const toe = clamp(p.z * 1.6, -0.6, 0.6) * (w.left ? -1 : 1);
      for (const g of [w.group, w.still]) {
        g.position.set(hub.x, hub.y + up, hub.z);
        g.quaternion.setFromAxisAngle(UP, (w.wheel?.steer ?? 0) + toe);
        q2.setFromAxisAngle(p2.set(0, 0, 1), lean);
        g.quaternion.multiply(q2);
      }
      // One wheel model for both sides, turned round on the right.
      if (!w.left) w.group.quaternion.multiply(q2.setFromAxisAngle(UP, Math.PI));
      if (w.wheel) {
        q2.setFromAxisAngle(LEFT, w.left ? w.wheel.turn : -w.wheel.turn);
        w.group.quaternion.multiply(q2);
      }
    }
  }

  // ---- what happens to it ---------------------------------------------------------------------------

  /** After every beat: how hard was that? */
  private feel(dt: number) {
    const l = this.body.linvel();
    p.set(l.x, l.y, l.z);
    const change = p2.copy(p).sub(this.was);
    // What people inside feel, which is also what swings loose doors about.
    this.felt.lerp(
      p3
        .copy(change)
        .multiplyScalar(-1 / dt)
        .add(n.set(0, -9.81, 0)),
      0.25,
    );
    const g = change.length() / dt / 9.81;
    // Tyres can't stop a car this hard, so sideways this is always a knock. Up and down it takes more: that's the springs.
    const flat = Math.hypot(change.x, change.z) / dt / 9.81;
    if (g > 7 || flat > 2) {
      // Crumpling spreads a stop over time, so add it up for a moment before saying how hard it was.
      this.blow.add(change);
      this.blowTime += dt;
    }
    const over = g <= 7 && flat <= 2;
    if (this.blowTime > 0 && (this.blowTime > 0.045 || over))
      this.jolt = Math.max(this.jolt, clamp(this.blow.length() / 20));
    this.calm = over ? this.calm + dt : 0;
    if (this.calm > 0.03) {
      this.blow.set(0, 0, 0);
      this.blowTime = 0;
    }
    this.was.copy(p);
  }

  /** From car space to the world, as the screen shows it. */
  toWorld(point: Vector3, out = new Vector3()) {
    this.metal.move(point, out);
    return out.applyQuaternion(this.root.quaternion).add(this.root.position);
  }
  get velocity() {
    const l = this.body.linvel();
    return new Vector3(l.x, l.y, l.z);
  }
  get speed() {
    const l = this.body.linvel();
    return Math.hypot(l.x, l.y, l.z);
  }

  private hardRev(count: number) {
    const { sounds, effects } = this.o;
    this.revHurt = count / HARD_REVS;
    sounds.play('backfire', { at: this.root.position, gain: 0.55 + count * 0.04 });
    for (const e of this.model.spec.exhausts) {
      this.toWorld(p.set(...e), p2);
      n.set(0, 0.05, -1).applyQuaternion(this.root.quaternion);
      for (let i = 0; i < 4 + count; i++)
        effects.smoke.add({
          at: p2,
          velocity: p3
            .copy(n)
            .multiplyScalar(2 + effects.rnd() * 3)
            .add(this.velocity)
            .add(new Vector3(effects.spread(0.4), effects.rnd() * 0.5, effects.spread(0.4))),
          size: [0.15, 1 + effects.rnd() * 1.4],
          life: 0.8 + effects.rnd(),
          color: grey(0.42 - this.revHurt * 0.3),
          alpha: 0.24 + this.revHurt * 0.3,
          drag: 2.4,
          lift: 0.3,
        });
      if (count > 2)
        for (let i = 0; i < 3; i++)
          effects.fire.add({ at: p2, velocity: p3.copy(n).multiplyScalar(3), size: [0.14, 0.34], life: 0.13, drag: 3 });
    }
    this.onHardRev(count);
    if (count >= HARD_REVS) this.kill('revs');
  }

  /** The engine lets go. */
  kill(why: Wreck) {
    if (this.wreck || !this.drive) return;
    this.wreck = why;
    this.since = 0;
    this.drive.alive = false;
    const { sounds, effects } = this.o;
    const engine = this.toWorld(p.set(...this.model.spec.engine), new Vector3());
    sounds.play('blow', { at: engine, gain: why === 'revs' ? 1 : 0.7, reach: 30 });
    const bonnet = this.parts.find((x) => x.name === 'bonnet');
    if (bonnet && bonnet.state === 'on') {
      bonnet.state = 'loose';
      bonnet.spin = why === 'revs' ? 7.5 : 3;
      bonnet.shut = why === 'revs' ? 0.34 : 0.12;
    }
    const v = this.velocity;
    for (let i = 0; i < 16; i++)
      effects.fire.add({
        at: p2.copy(engine).add(n.set(effects.spread(0.4), 0.25, effects.spread(0.4))),
        velocity: n.set(effects.spread(2.5), 2 + effects.rnd() * 3, effects.spread(2.5)).add(v),
        size: [0.3, 1.1],
        life: 0.18 + effects.rnd() * 0.22,
        drag: 3,
      });
    effects.sparkle(engine, n.copy(v).add(p3.set(0, 4, 0)), 50, 5);
    for (let i = 0; i < 12; i++)
      effects.smoke.add({
        at: engine,
        velocity: n.set(effects.spread(3), 1.5 + effects.rnd() * 2.5, effects.spread(3)).add(v),
        size: [0.4, 2.4],
        life: 1.4 + effects.rnd(),
        color: grey(0.3),
        alpha: 0.4,
        drag: 2,
        lift: 0.5,
      });
    // Bits of engine thrown out of the top.
    this.body.applyImpulseAtPoint({ x: 0, y: -this.model.spec.mass * 0.9, z: 0 }, engine, true);
    this.jolt = Math.max(this.jolt, 0.45);
    this.onWreck(why);
  }

  // ---- parts ----------------------------------------------------------------------------------------

  private loosen(part: Part, push = 0) {
    if (part.state !== 'on') return;
    part.state = 'loose';
    part.spin = push;
  }

  /** Takes a part off the car and gives it to the world, bent as it is. */
  private drop(part: Part, kick = 0) {
    if (part.state === 'off') return;
    part.state = 'off';
    const { world, scene, group, effects } = this.o;
    const pose = this.body.translation();
    const turn = this.body.rotation();
    q.set(turn.x, turn.y, turn.z, turn.w);
    // Its shape now, thinned out, for Rapier.
    const points: number[] = [];
    const mid = new Vector3();
    let count = 0;
    for (const mesh of part.group.children as Mesh[]) {
      const pos = mesh.geometry.getAttribute('position');
      const every = Math.max(1, Math.floor(pos.count / 60));
      for (let i = 0; i < pos.count; i += every) {
        this.metal.move(p.fromBufferAttribute(pos, i), p2);
        p2.applyMatrix4(part.uniforms.part.value);
        points.push(p2.x, p2.y, p2.z);
        mid.add(p2);
        count++;
      }
    }
    mid.divideScalar(count);
    for (let i = 0; i < points.length; i += 3) {
      points[i] -= mid.x;
      points[i + 1] -= mid.y;
      points[i + 2] -= mid.z;
    }
    part.uniforms.bentMap.value = this.metal.freeze();
    part.uniforms.part.value = part.uniforms.part.value.clone();
    const holder = new Group();
    this.root.remove(part.group);
    part.group.position.copy(mid).negate();
    holder.add(part.group);
    scene.add(holder);
    const at = mid
      .clone()
      .applyQuaternion(q)
      .add(p.set(pose.x, pose.y, pose.z));
    const v = this.body.velocityAtPoint(at);
    const w = this.body.angvel();
    const out = p
      .copy(mid)
      .setY(mid.y - 0.5)
      .normalize()
      .applyQuaternion(q)
      .multiplyScalar(1.4 + kick);
    const body = world.rapier.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(at.x, at.y, at.z)
        .setRotation(q)
        .setLinvel(v.x + out.x, v.y + out.y + 0.6, v.z + out.z)
        .setAngvel({ x: w.x + effects.spread(2), y: w.y + effects.spread(2), z: w.z + effects.spread(2) })
        .setLinearDamping(0.05)
        .setAngularDamping(0.25),
    );
    const shape =
      RAPIER.ColliderDesc.convexHull(new Float32Array(points)) ?? RAPIER.ColliderDesc.cuboid(0.4, 0.05, 0.3);
    const collider = world.rapier.createCollider(
      shape
        .setMass(part.mass)
        .setFriction(0.55)
        .setRestitution(0.18)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(part.mass * 90)
        .setCollisionGroups(groups(WORLD, 0xffff & ~group)),
      body,
    );
    part.thing = world.add({ kind: 'panel', body, object: holder });
    this.extras.push(part.thing);
    // Once it's clear of the car, they can bump into each other.
    let wait = 0.5;
    const stop = world.afterStep((dt) => {
      if ((wait -= dt) > 0) return;
      stop();
      if (collider.isValid()) collider.setCollisionGroups(groups(WORLD));
    });
    this.stops.push(() => {
      wait = Infinity;
    });
    // A door takes its window along.
    if (part.name.startsWith('door')) {
      const glass = this.parts.find((x) => x.name === part.name.replace('door', 'glass'));
      if (glass) this.smash(glass);
    }
  }

  private smash(part: Part) {
    if (part.state === 'off') return;
    part.state = 'off';
    part.group.visible = false;
    const at = this.toWorld(part.middle, new Vector3());
    const wide = Math.max(part.max.x - part.min.x, part.max.z - part.min.z) * 0.45;
    this.o.effects.shatter(at, this.velocity, part.name === 'glass_f' || part.name === 'glass_r' ? 80 : 40, wide);
    this.o.sounds.play('glass', { at, gain: 0.7, throttle: 70 });
  }

  private loseWheel(i: number) {
    const w = this.wheels[i];
    if (w.off) return;
    w.off = true;
    if (w.wheel) w.wheel.on = false;
    const { world, scene, effects, sounds, group } = this.o;
    const { wheelRadius: r, wheelWidth } = this.model.spec;
    const at = w.group.getWorldPosition(new Vector3());
    w.group.getWorldQuaternion(q);
    this.root.remove(w.group, w.still);
    scene.add(w.group);
    const v = this.body.velocityAtPoint(at);
    n.set(w.left ? 1 : -1, 0.3, 0)
      .applyQuaternion(this.root.quaternion)
      .multiplyScalar(2.5);
    const body = world.rapier.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(at.x + n.x * 0.06, at.y, at.z + n.z * 0.06)
        .setRotation(q)
        .setLinvel(v.x + n.x, v.y + 1.2, v.z + n.z)
        .setAngvel(p2.set(clamp(v.z / r, -40, 40), 0, clamp(-v.x / r, -40, 40)))
        .setCcdEnabled(true),
    );
    q2.setFromAxisAngle(p2.set(0, 0, 1), Math.PI / 2);
    world.rapier.createCollider(
      RAPIER.ColliderDesc.roundCylinder(wheelWidth / 2 - 0.04, r - 0.04, 0.04)
        .setRotation(q2)
        .setMass(19)
        .setFriction(0.8)
        .setRestitution(0.45)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(2500)
        .setCollisionGroups(groups(WORLD, 0xffff & ~group)),
      body,
    );
    this.extras.push(world.add({ kind: 'wheel', body, object: w.group }));
    effects.sparkle(at, this.velocity, 24, 3);
    sounds.play('wheel-bounce', { at, gain: 0.8 });
  }

  /** Looks at how bent everything is, and lets go of what can't hold on. */
  private inspect(hit: number) {
    const { effects } = this.o;
    for (const part of this.parts) {
      if (part.state === 'off') continue;
      const hurt = this.metal.move(part.middle, p);
      if (part.glass) {
        if (hurt > 0.2 + 0.1 * effects.rnd() || (hit > 0.75 && effects.rnd() < 0.5)) this.smash(part);
        continue;
      }
      const hold = HOLD[part.name.split('_')[0]];
      if (!hold) {
        if (part.name.startsWith('light') && hurt > 0.34) this.breakLight(part);
        continue;
      }
      let worst = hurt;
      if (part.hinge) {
        const a = this.metal.move(part.hinge.latch, p2);
        worst = Math.max(worst, a);
        const moved = p2.distanceTo(part.hinge.latch);
        if (part.state === 'on' && (worst > hold[0] || moved > 0.12)) this.loosen(part, hit * 5 + 0.5);
        const root = this.metal.move(part.hinge.at, p3);
        if (hit > 0.25 && root > hold[1] * 0.75 && hurt > hold[1] * 0.8) this.drop(part, hit * 3);
      } else if (worst > hold[1] && hit > 0.12) this.drop(part, hit * 2);
    }
    this.wheels.forEach((w, i) => {
      if (w.off) return;
      const hurt = this.metal.move(w.home, p);
      if (w.wheel) {
        w.wheel.hub.copy(p).lerp(w.home, 0.35);
        w.wheel.hub.y = w.home.y + clamp((p.y - w.home.y) * 0.5, -0.05, 0.16);
      }
      const far = p.distanceTo(w.home);
      if ((far > 0.34 && hit > 0.3) || (hurt > 0.8 && hit > 0.45)) this.loseWheel(i);
    });
    if (this.drive && !this.wreck) {
      const at = p3.set(...this.model.spec.engine);
      const hurt = this.metal.move(at, p);
      if (
        (hurt > 0.62 && hit > 0.5) ||
        (p.distanceTo(at) > 0.36 && hurt > 0.45) ||
        (hit > 0.9 && this.metal.total > 26)
      )
        this.kill('crash');
    }
  }

  private breakLight(part: Part) {
    if (part.state !== 'on') return;
    part.state = 'loose'; // broken, but still there
    for (const mesh of part.group.children as Mesh[]) {
      const material = mesh.material as Material & { emissiveIntensity?: number };
      if (material.transparent) mesh.visible = false;
      if (material.emissiveIntensity) material.emissiveIntensity = 0;
    }
    this.o.effects.shatter(this.toWorld(part.middle, p2), this.velocity, 14, 0.2, [0.7, 0.7, 0.72]);
  }

  /** Doors and lids that have come undone swing with the car. */
  private swing(part: Part, dt: number) {
    if (part.state !== 'loose' || !part.hinge) return;
    const { at, axis, most } = part.hinge;
    this.metal.move(at, p);
    // Its weight, as felt in the car, pushing on the lid's middle.
    p2.copy(part.middle).sub(at).applyAxisAngle(axis, part.angle);
    q.copy(this.root.quaternion).invert();
    p3.copy(this.felt).applyQuaternion(q).clampLength(0, 260);
    // Wind gets under a bonnet, and shuts a door.
    n.copy(this.velocity).applyQuaternion(q);
    const wind = n.z * Math.abs(n.z);
    if (part.name === 'bonnet' && part.angle > 0.04 && part.angle < 1.5) p3.y += wind * 0.05;
    if (part.name.startsWith('door')) p3.z -= wind * 0.03;
    const length = Math.max(0.2, p2.lengthSq());
    const torque = n.crossVectors(p2, p3).dot(axis);
    part.spin += (torque / (length * 1.35)) * dt;
    part.spin *= Math.exp(-(part.angle < part.shut + 0.02 ? 8 : 0.9) * dt);
    part.angle += part.spin * dt;
    if (part.angle < part.shut && part.spin < 0) {
      part.angle = part.shut;
      part.spin *= -0.25;
    }
    if (part.angle > most) {
      const slam = part.spin;
      part.angle = most;
      part.spin *= -0.3;
      if (slam > 9) return this.drop(part, 2);
    }
    m4.makeTranslation(p.x, p.y, p.z);
    part.uniforms.part.value
      .makeRotationAxis(axis, part.angle)
      .premultiply(m4)
      .multiply(m4.makeTranslation(-p.x, -p.y, -p.z));
  }

  // ---- every frame ----------------------------------------------------------------------------------

  frame(dt: number) {
    const { sounds, effects } = this.o;
    const awake = !this.body.isSleeping();
    if (awake || this.metal.fresh > 0) {
      this.metal.fresh = 0;
      this.metal.read();
    }
    const fresh = this.metal.fresh;
    const at = this.root.position;

    // Hits. The first moment of one says how hard it is; the crushing after it keeps the metal screaming.
    this.quiet -= dt;
    this.crushed = ease(this.crushed, 0, 0.12, dt) + fresh;
    const hit = this.jolt;
    if (this.quiet <= 0) this.lastHit = 0;
    if (hit > 0.02 && hit > this.lastHit * 1.6) {
      const spot = this.worst(p2);
      sounds.hit(hit, spot);
      if (hit > 0.45) sounds.play('crush', { at: spot, gain: hit * 0.5, delay: 0.06, throttle: 900 });
      this.quiet = 0.2;
      this.lastHit = hit;
      if (hit > 0.12 && this.metal.total > 0.5) {
        effects.sparkle(spot, this.velocity, Math.round(hit * 46), 2 + hit * 5);
        effects.dust(spot, Math.round(hit * 9), 2 + hit * 5);
      }
    } else if (this.crushed > 0.35 && this.quiet <= 0) {
      // Crushed slowly, like under a press.
      sounds.play('crush', { at, gain: 0.5, throttle: 1300 });
      sounds.play('creak', { at, gain: 0.6, throttle: 500 });
    }
    if (this.metal.hurt) {
      for (const part of this.parts) part.uniforms.bentOn.value = 1;
      if (fresh > 0.02 || hit > 0.1) this.inspect(hit);
    }
    for (const part of this.parts) this.swing(part, dt);
    this.placeWheels();
    if (this.drive) this.running(this.drive, dt);
    if (this.wreck) this.dying(dt);
    this.jolt = 0;
  }

  /** The place that has moved the most, which is where it's being hit. */
  private worst(out: Vector3) {
    const { rest, bent } = this.metal;
    let most = 0;
    let which = 0;
    for (let i = 0; i < rest.length / 3; i++) {
      const d = bent[i * 4] ** 2 + bent[i * 4 + 1] ** 2 + bent[i * 4 + 2] ** 2;
      if (d > most) [most, which] = [d, i];
    }
    out.set(
      rest[which * 3] + bent[which * 4],
      rest[which * 3 + 1] + bent[which * 4 + 1],
      rest[which * 3 + 2] + bent[which * 4 + 2],
    );
    return out.applyQuaternion(this.root.quaternion).add(this.root.position);
  }

  private running(drive: Drive, dt: number) {
    const { sounds, effects } = this.o;
    const at = this.root.position;
    const place = sounds.place(at, 18);
    const { redline, idle, smoky } = drive.setup;
    const work = clamp((drive.rpm - idle) / (redline - idle));
    const rough = this.revHurt > 0.5 ? 1 + Math.sin(this.o.world.time * 41) * 0.02 * this.revHurt : 1;
    this.engine?.set(
      {
        rpm: Math.max(1, drive.rpm * rough),
        load: drive.throttle,
        gain: (drive.alive ? 0.95 + 0.5 * work + 0.35 * drive.throttle : drive.rpm > 120 ? 0.5 : 0) * place.gain,
      },
      0.04,
    );
    let slide = 0;
    n.set(1, 0, 0).applyQuaternion(this.root.quaternion);
    this.wheels.forEach((w, i) => {
      const s = w.wheel?.on && w.wheel.ground ? w.wheel.slide : 0;
      slide = Math.max(slide, s);
      effects.skids.mark(i, s > 0 ? w.wheel!.ground : null, n, this.model.spec.wheelWidth * 0.85, s);
      if (s > 0.55 && effects.rnd() < dt * 34 * s)
        effects.smoke.add({
          at: w.wheel!.ground!,
          velocity: p
            .copy(this.velocity)
            .multiplyScalar(0.25)
            .add(p2.set(effects.spread(0.7), 0.5, effects.spread(0.7))),
          size: [0.35, 1.8 + effects.rnd() * 1.6],
          life: 0.9 + effects.rnd() * 1.1,
          color: [0.5, 0.5, 0.51],
          alpha: 0.13,
          floor: this.ground,
          drag: 1.8,
          lift: 0.35,
        });
    });
    this.loops.squeal?.set({ gain: clamp((slide - 0.35) * 0.55, 0, 0.5) * place.gain, rate: 0.85 + slide * 0.12 });
    this.loops.knock?.set({
      gain: drive.alive ? smooth(0.55, 1, this.revHurt) * 0.6 * place.gain : 0,
      rate: clamp(drive.rpm / 1200, 0.5, 3),
    });

    // Bare metal on the ground.
    const v = this.speed;
    let scrape = 0;
    if (v > 1.2 && this.metal.hurt) {
      const low = this.lowest(p2);
      if (low < 0.07) {
        scrape = clamp(v / 12) * 0.7;
        if (effects.rnd() < dt * 40) effects.sparkle(p2, p3.copy(this.velocity).multiplyScalar(0.7), 3, 1.6);
      }
    }
    this.loops.scrape?.set({ gain: scrape * place.gain, rate: 0.8 + v * 0.02 });

    // A tired engine shows: smoke from the pipe, then steam from under the bonnet.
    if (!drive.alive) return;
    this.emit += dt;
    if (this.emit < 0.05) return;
    this.emit = 0;
    const dirty = Math.max(this.revHurt > 0.25 ? this.revHurt * 0.5 : 0, smoky ? drive.throttle * 0.35 : 0);
    if (dirty > 0.05 && effects.rnd() < dirty * 1.6)
      for (const e of this.model.spec.exhausts)
        effects.smoke.add({
          at: this.toWorld(p.set(...e), p2),
          velocity: p3
            .set(0, 0.2, -1.6)
            .applyQuaternion(this.root.quaternion)
            .add(p.copy(this.velocity).multiplyScalar(0.6)),
          size: [0.14, 1.1],
          life: 1.2,
          color: grey(0.2),
          alpha: dirty * 0.5,
          drag: 2,
          lift: 0.4,
        });
    if (this.revHurt > 0.55 && effects.rnd() < this.revHurt * 0.7) this.vent(0.5, 0.14 * this.revHurt, 1);
  }

  private lowest(out: Vector3) {
    const { rest, bent } = this.metal;
    let low = Infinity;
    q.copy(this.root.quaternion);
    for (let i = 0; i < rest.length / 3; i++) {
      p.set(
        rest[i * 3] + bent[i * 4],
        rest[i * 3 + 1] + bent[i * 4 + 1],
        rest[i * 3 + 2] + bent[i * 4 + 2],
      ).applyQuaternion(q);
      if (p.y < low) {
        low = p.y;
        out.copy(p);
      }
    }
    out.add(this.root.position);
    return out.y - this.ground;
  }
  /** Height of the ground under the car, kept by the room. */
  ground = 0;

  /** Smoke from the engine bay, out of the edges of the bonnet, or straight up when it's gone. */
  private vent(shade: number, alpha: number, count: number, big = 1) {
    const { effects } = this.o;
    const e = this.model.spec.engine;
    const s = this.model.spec.engineSize;
    const v = this.velocity;
    for (let i = 0; i < count; i++) {
      this.toWorld(p.set(e[0] + effects.spread(s[0] * 0.7), e[1] + s[1] * 0.45, e[2] + effects.spread(s[2] * 0.6)), p2);
      effects.smoke.add({
        at: p2,
        velocity: p3
          .set(effects.spread(0.4), 0.9 + effects.rnd() * 0.8, effects.spread(0.4))
          .add(p.copy(v).multiplyScalar(0.55)),
        size: [0.35 * big, (2.2 + effects.rnd() * 1.8) * big],
        life: (2 + effects.rnd() * 1.6) * (0.7 + big * 0.35),
        color: grey(shade),
        alpha,
        drag: 0.9,
        lift: 0.75,
      });
    }
  }

  /** First the bang, then a second or two of nothing much, then smoke, then fire. */
  private dying(dt: number) {
    const { effects, sounds } = this.o;
    const before = this.since;
    this.since += dt;
    const t = this.since;
    const passed = (s: number) => before < s && t >= s;
    const e = this.model.spec.engine;
    const place = sounds.place(this.root.position, 16);

    if (passed(0.5)) effects.spill(this.toWorld(p.set(e[0], 0, e[2] - 0.3), p2).setY(this.ground));
    const smoke = smooth(1.2, 3.4, t);
    this.loops.hiss?.set({ gain: (smooth(0.2, 1, t) - smooth(5, 9, t) * 0.8) * 0.35 * place.gain });
    this.emit += dt;
    const rate = 0.03 + 0.05 * (1 - smoke);
    if (smoke > 0 && this.emit > rate) {
      this.emit = 0;
      // White steam first, then it goes black.
      const black = smooth(2.4, 6, t);
      this.vent(
        0.46 - black * 0.41,
        0.13 + smoke * 0.3,
        1 + Math.round(this.burning),
        0.7 + smoke * 0.5 + this.burning * 0.7,
      );
    }
    if (passed(4.2)) {
      sounds.play('fire-catch', { at: this.root.position, gain: 0.9 });
      for (let i = 0; i < 14; i++) this.flame(1.5);
    }
    this.burning = smooth(4.2, 11, t);
    if (t > 4.2) {
      const hot = 0.3 + 0.7 * this.burning;
      let count = hot * dt * 70;
      while (count > 0) {
        if (count >= 1 || effects.rnd() < count) this.flame(0.55 + 0.75 * hot);
        count--;
      }
      if (effects.rnd() < dt * 9 * hot)
        effects.sparks.add({
          at: this.toWorld(p.set(e[0] + effects.spread(0.5), e[1] + 0.3, e[2]), p2),
          velocity: p3.set(effects.spread(0.8), 2 + effects.rnd() * 2.5, effects.spread(0.8)),
          size: [0.035, 0.012],
          life: 1.2 + effects.rnd() * 1.4,
          color: [1, 0.45, 0.12],
          lift: 0.8,
          drag: 0.7,
        });
      const flicker = 0.75 + 0.25 * Math.sin(t * 23) * Math.sin(t * 7.3) + effects.rnd() * 0.12;
      effects.glow.position.copy(this.toWorld(p.set(e[0], e[1] + 0.7, e[2]), p2));
      effects.glow.intensity = 26 * hot * flicker;
    }
    this.loops.fire?.set({ gain: smooth(4.2, 7, t) * 0.65 * place.gain });
    const burnt = smooth(4.5, 26, t);
    for (const part of this.parts) {
      if (part.state === 'off') continue;
      part.uniforms.burnt.value = burnt;
      part.uniforms.heat.value = this.burning * (0.7 + 0.3 * Math.sin(t * 5));
    }
    // The heat gets to the windows.
    if (t > 8.5) for (const g of this.parts) if (g.glass && g.state === 'on' && effects.rnd() < dt * 0.3) this.smash(g);
    if (!this.second && t > 13) {
      this.second = true;
      sounds.play('fire-catch', { at: this.root.position, gain: 1.1, rate: 0.75 });
      for (let i = 0; i < 40; i++) this.flame(2.3);
      const lid = this.parts.find((x) => x.name === 'bonnet' && x.state === 'loose');
      if (lid) lid.spin += 5;
    }
  }

  private flame(size: number) {
    const { effects } = this.o;
    const e = this.model.spec.engine;
    const s = this.model.spec.engineSize;
    this.toWorld(p.set(e[0] + effects.spread(s[0] * 0.6), e[1] + s[1] * 0.35, e[2] + effects.spread(s[2] * 0.6)), p2);
    const v = p.copy(this.velocity).multiplyScalar(0.6);
    effects.fire.add({
      at: p2,
      velocity: p3.set(effects.spread(0.3), 1 + effects.rnd() * 1.2, effects.spread(0.3)).add(v),
      size: [0.4 * size, (0.85 + effects.rnd() * 0.6) * size],
      life: 0.45 + effects.rnd() * 0.5,
      alpha: 0.85,
      lift: 2.2,
      drag: 1.2,
    });
  }

  dispose() {
    for (const stop of this.stops) stop();
    const { world, scene } = this.o;
    for (const t of this.extras) {
      if (t.object) scene.remove(t.object);
      world.remove(t);
    }
    this.metal.dispose();
    world.remove(this.thing);
    scene.remove(this.root);
    for (const part of this.parts) {
      for (const material of part.materials) material.dispose();
      if (part.uniforms.bentMap.value !== this.metal.bentMap) part.uniforms.bentMap.value.dispose();
    }
    for (const material of this.shared) material.dispose();
    this.engine?.stop(0.1);
    for (const l of Object.values(this.loops)) l?.stop(0.1);
  }
}

const grey = (v: number): [number, number, number] => [v, v, v];
