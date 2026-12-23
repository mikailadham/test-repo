/**
 * What makes the car go: an engine with a gearbox, and four tyres on springs. Tyres only push as hard as they're
 * pressed down, and slide when you ask for more, so it spins its wheels, runs wide and rolls over by itself.
 */
import { Quaternion, Vector3 } from 'three';
import { clamp, ease, mix } from '../engine/noise';
import { groups, RAPIER, type World } from '../engine/world';

export type WheelName = 'fl' | 'fr' | 'rl' | 'rr';
export const WHEELS: WheelName[] = ['fl', 'fr', 'rl', 'rr'];

/** How each car drives. */
export interface Setup {
  idle: number;
  redline: number;
  /** Newton metres at its best. */
  torque: number;
  /** Where on the way to the redline that is, 0 to 1. */
  best: number;
  gears: number[];
  final: number;
  driven: 'front' | 'rear' | 'all';
  grip: number;
  /** Spring travel in metres, and how far it sags standing still. */
  travel: number;
  sag: number;
  steer: number;
  /** Engine recordings, by rpm. */
  sound: number[];
  smoky?: boolean;
}

export const SETUPS: Record<string, Setup> = {
  coupe: {
    idle: 850,
    redline: 7200,
    torque: 520,
    best: 0.6,
    gears: [3.1, 2.05, 1.5, 1.16, 0.92],
    final: 3.7,
    driven: 'rear',
    grip: 1.12,
    travel: 0.16,
    sag: 0.06,
    steer: 0.58,
    sound: [900, 2500, 4500, 7000],
  },
  saloon: {
    idle: 800,
    redline: 6000,
    torque: 215,
    best: 0.55,
    gears: [3.4, 2.0, 1.4, 1.05, 0.82],
    final: 3.9,
    driven: 'front',
    grip: 0.9,
    travel: 0.2,
    sag: 0.09,
    steer: 0.6,
    sound: [800, 2200, 4000, 6000],
  },
  hatch: {
    idle: 950,
    redline: 7300,
    torque: 395,
    best: 0.58,
    gears: [3.2, 2.2, 1.65, 1.28, 1.02],
    final: 3.9,
    driven: 'all',
    grip: 1.05,
    travel: 0.24,
    sag: 0.1,
    steer: 0.64,
    sound: [900, 2500, 4500, 7200],
  },
  pickup: {
    idle: 700,
    redline: 4300,
    torque: 620,
    best: 0.45,
    gears: [3.9, 2.3, 1.5, 1.1, 0.86],
    final: 3.4,
    driven: 'rear',
    grip: 0.88,
    travel: 0.3,
    sag: 0.12,
    steer: 0.58,
    sound: [700, 1600, 2800, 4200],
    smoky: true,
  },
};

export interface Controls {
  /** The rev button is held. */
  rev: boolean;
  back: boolean;
  /** -1 right to 1 left. */
  steer: number;
  handbrake: boolean;
}

export interface Wheel {
  name: WheelName;
  front: boolean;
  left: boolean;
  /** Where the hub sits on an undamaged car standing still, in car space. */
  home: Vector3;
  /** Where the hub is now, in car space. */
  hub: Vector3;
  on: boolean;
  spin: number;
  turn: number;
  steer: number;
  /** Newtons on the ground. */
  load: number;
  /** How much it slides, 0 to about 2. */
  slide: number;
  ground: Vector3 | null;
  squeeze: number;
  /** How fast the spring is being pushed in. */
  bump: number;
}

/** Shorter than this and letting go counts as a hard rev. */
export const TAP = 0.26;
export const HARD_REVS = 10;

const point = new Vector3();
const dir = new Vector3();
const up = new Vector3();
const fwd = new Vector3();
const side = new Vector3();
const vel = new Vector3();
const push = new Vector3();
const arm = new Vector3();
const lin = new Vector3();
const ang = new Vector3();
const com = new Vector3();
const q = new Quaternion();
const yaw = new Quaternion();
const o = new Vector3();

export class Drive {
  rpm = 0;
  gear = 1;
  throttle = 0;
  /** Seconds left of a hard rev. */
  flare = 0;
  hardRevs = 0;
  /** False once the engine is wrecked. */
  alive = true;
  /** Set on the beat a hard rev starts. */
  onHardRev: (count: number) => void = () => {};
  onShift: () => void = () => {};
  readonly wheels: Wheel[];
  speed = 0;
  private held = 0;
  private was = false;
  private shifting = 0;
  private reversing = false;
  private steer = 0;
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  private readonly filter: number;
  private readonly spring: number;
  private readonly damper: number;

  constructor(
    private readonly world: World,
    private readonly body: RAPIER.RigidBody,
    readonly setup: Setup,
    places: Record<WheelName, [number, number, number]>,
    readonly radius: number,
    readonly mass: number,
    group: number,
  ) {
    this.filter = groups(group, 0xffff & ~group);
    this.rpm = setup.idle;
    this.spring = (mass * 9.81) / 4 / setup.sag;
    this.damper = 2 * 0.42 * Math.sqrt((this.spring * mass) / 4);
    this.wheels = WHEELS.map((name) => ({
      name,
      front: name[0] === 'f',
      left: name[1] === 'l',
      home: new Vector3(...places[name]),
      hub: new Vector3(...places[name]),
      on: true,
      spin: 0,
      turn: 0,
      steer: 0,
      load: 0,
      slide: 0,
      ground: null,
      squeeze: setup.sag,
      bump: 0,
    }));
  }

  get onGround() {
    return this.wheels.some((w) => w.on && w.ground);
  }

  private engineTorque(rpm: number) {
    const { idle, redline, torque, best } = this.setup;
    const t = clamp((rpm - idle * 0.6) / (redline - idle * 0.6), 0, 1.1);
    return torque * clamp(1 - 1.5 * (t - best) ** 2, 0.35, 1);
  }

  /** @param c what's being pressed  @param dt one beat */
  step(c: Controls, dt: number) {
    const { setup, body } = this;
    const pose = body.translation();
    const r = body.rotation();
    q.set(r.x, r.y, r.z, r.w);
    o.set(pose.x, pose.y, pose.z);
    const l = body.linvel();
    const a = body.angvel();
    const m = body.worldCom();
    lin.set(l.x, l.y, l.z);
    ang.set(a.x, a.y, a.z);
    com.set(m.x, m.y, m.z);
    up.set(0, 1, 0).applyQuaternion(q);
    fwd.set(0, 0, 1).applyQuaternion(q);
    this.speed = lin.dot(fwd);

    // Holding the button drives. A quick tap throws the engine to the red line: that's a hard rev.
    if (c.rev && !this.was) this.held = 0;
    if (c.rev) this.held += dt;
    if (!c.rev && this.was && this.held < TAP && this.alive) {
      this.flare = 0.55;
      this.hardRevs++;
      this.onHardRev(this.hardRevs);
    }
    this.was = c.rev;
    this.flare = Math.max(0, this.flare - dt);

    const rolling = Math.abs(this.speed);
    this.reversing = c.back && !c.rev && (this.reversing || this.speed < 0.6);
    const braking = c.back && !this.reversing;
    const want = !this.alive ? 0 : this.flare > 0 ? 1 : c.rev ? 1 : this.reversing ? 0.65 : 0;
    this.throttle = ease(this.throttle, want, want > this.throttle ? 0.09 : 0.05, dt);

    // Gears.
    const driven = this.wheels.filter(
      (w) => w.on && (setup.driven === 'all' || (setup.driven === 'front') === w.front),
    );
    const spin = driven.length ? driven.reduce((s, w) => s + w.spin, 0) / driven.length : 0;
    const ratio = (this.reversing ? -3.3 : setup.gears[this.gear - 1]) * setup.final;
    const fromWheels = Math.abs((spin * ratio * 60) / (Math.PI * 2));
    this.shifting = Math.max(0, this.shifting - dt);
    if (this.alive && !this.reversing && this.shifting <= 0) {
      const road = (rolling / this.radius) * setup.final * 9.55;
      if (
        this.gear < setup.gears.length &&
        fromWheels > setup.redline * 0.87 &&
        road * setup.gears[this.gear] > setup.idle * 1.7
      ) {
        this.gear++;
        this.shifting = 0.16;
        this.onShift();
      } else if (this.gear > 1 && fromWheels < setup.redline * 0.36) {
        this.gear--;
        this.shifting = 0.12;
      }
    }

    // The engine turns with the wheels, or freely when a hard rev or a slow start lets the clutch slip.
    let target: number;
    if (!this.alive) target = 0;
    else if (this.flare > 0) target = setup.redline * (1.03 + 0.03 * Math.sin(this.world.time * 95));
    else
      target = Math.max(setup.idle + this.throttle * setup.redline * 0.3, Math.min(fromWheels, setup.redline * 1.02));
    this.rpm = ease(
      this.rpm,
      target,
      !this.alive ? 0.35 : this.flare > 0 ? 0.045 : this.throttle > 0.1 ? 0.05 : 0.14,
      dt,
    );
    let drive = 0;
    if (this.alive && this.shifting <= 0 && driven.length) {
      drive = this.engineTorque(this.rpm) * this.throttle * ratio * 0.88;
      // From standing still the clutch comes in once it's clear you're holding, so taps only make noise.
      if (rolling < 2.5 && c.rev && this.flare <= 0) drive *= clamp((this.held - 0.1) / (TAP - 0.1));
      // A hard rev kicks a rolling car along. Standing still the clutch is in, and it only makes noise.
      if (this.flare > 0) drive *= rolling > 2.5 ? 1.35 : 0;
      // Ease off when the tyres start to spin, like a careful foot would. A hard rev doesn't.
      else drive *= 1 - 0.8 * clamp((Math.max(...driven.map((w) => w.slide)) - 0.25) / 0.6);
      if (this.throttle < 0.05 && rolling > 1) drive = -Math.sign(spin) * this.setup.torque * 0.05 * Math.abs(ratio);
      drive /= driven.length;
    }

    // Steering eases off with speed, or every corner would be a spin.
    const most = setup.steer / (1 + (rolling / 13) ** 1.5);
    this.steer = ease(this.steer, c.steer * most, 0.06, dt);

    for (const w of this.wheels) {
      w.ground = null;
      w.slide = ease(w.slide, 0, 0.05, dt);
      if (!w.on) continue;
      w.steer = w.front ? this.steer : 0;
      const reach = setup.travel;
      // From the top of the spring's travel, straight down the car.
      point.copy(w.home).add(w.hub).sub(w.home); // the hub, as bent
      const topY = w.hub.y + reach - setup.sag;
      point.set(w.hub.x, topY, w.hub.z).applyQuaternion(q).add(o);
      dir.copy(up).negate();
      this.ray.origin = point;
      this.ray.dir = dir;
      const far = reach + this.radius;
      const hit = this.world.rapier.castRayAndGetNormal(this.ray, far, true, undefined, this.filter);
      const before = w.squeeze;
      if (!hit || hit.normal.x * up.x + hit.normal.y * up.y + hit.normal.z * up.z < 0.25) {
        w.squeeze = Math.max(0, w.squeeze - 2.5 * dt);
        w.load = 0;
        w.bump = 0;
        this.roll(w, drive, driven.includes(w), braking, c.handbrake, dt, 0, 0);
        continue;
      }
      const toi = hit.timeOfImpact;
      w.squeeze = clamp(far - toi, 0, reach);
      w.bump = (w.squeeze - before) / dt;
      const over = far - toi - reach; // past the end of the spring: the wheel is in the arch
      let load = this.spring * w.squeeze + this.damper * clamp(w.bump, -3, 6);
      if (w.squeeze > reach * 0.8) load += this.spring * 5 * (w.squeeze - reach * 0.8);
      if (over > 0) load += this.spring * 9 * over;
      load = clamp(load, 0, this.mass * 9.81 * 6);
      w.load = load;
      w.ground = (w.ground ?? new Vector3()).copy(point).addScaledVector(dir, toi);

      const n = side.set(hit.normal.x, hit.normal.y, hit.normal.z);
      const nx = n.x;
      const ny = n.y;
      const nz = n.z;
      // How the ground moves under the tyre.
      arm.copy(w.ground).sub(com);
      vel.crossVectors(ang, arm).add(lin);
      const other = hit.collider.parent();
      if (other?.isDynamic()) {
        const ov = other.linvel();
        vel.x -= ov.x;
        vel.y -= ov.y;
        vel.z -= ov.z;
      }
      yaw.setFromAxisAngle(up, w.steer);
      dir.copy(fwd).applyQuaternion(yaw);
      dir.addScaledVector(n, -dir.dot(n)).normalize(); // forwards along the ground
      side.crossVectors(n, dir); // to the left
      const vf = vel.dot(dir);
      const vs = vel.dot(side);
      const forward = this.roll(w, drive, driven.includes(w), braking, c.handbrake, dt, vf, load, vs);

      push.set(nx * load, ny * load, nz * load);
      const across = this.across;
      push.addScaledVector(dir, forward).addScaledVector(side, across);
      // Pushing a bit above the ground stops it falling over at every corner.
      arm.copy(w.ground).addScaledVector(up, 0.16);
      push.multiplyScalar(dt);
      body.applyImpulseAtPoint(push, arm, true);
      if (other?.isDynamic()) {
        push.negate();
        other.applyImpulseAtPoint(push, w.ground, true);
      }
    }
    // Leaning on one side pushes the other down, like an anti-roll bar.
    for (const [x, y] of [
      [0, 1],
      [2, 3],
    ]) {
      const [L, R] = [this.wheels[x], this.wheels[y]];
      if (!L.on || !R.on || (!L.ground && !R.ground)) continue;
      const f = (L.squeeze - R.squeeze) * this.spring * 0.45 * dt;
      for (const [w, s] of [
        [L, 1],
        [R, -1],
      ] as const) {
        point.copy(w.hub).applyQuaternion(q).add(o);
        push.copy(up).multiplyScalar(f * s);
        body.applyImpulseAtPoint(push, point, true);
      }
    }
    // Air.
    const v = lin.length();
    if (v > 1) {
      push.copy(lin).multiplyScalar(-0.42 * v * dt);
      body.applyImpulse(push, true);
    }
  }

  private across = 0;

  /** Turns one wheel, and works out how hard the tyre pushes along (returned) and across. */
  private roll(
    w: Wheel,
    drive: number,
    driven: boolean,
    braking: boolean,
    handbrake: boolean,
    dt: number,
    vf: number,
    load: number,
    vs = 0,
  ) {
    const r = this.radius;
    const inertia = 1.4;
    const most = this.setup.grip * load * (w.front ? 1 : 1.03);
    let torque = driven ? drive : 0;
    const free = !this.alive && !braking ? 0.02 : 0;
    const slow = Math.max(Math.abs(vf), 2.6);
    // One pass with the slip it had, then the wheel speed is solved ahead of time so it can't chatter.
    const slip = (w.spin * r - vf) / slow / 0.11;
    const drift = vs / slow / 0.15;
    const s = Math.hypot(slip, drift);
    const curve = s < 1 ? 1.5 - 0.5 * s * s : Math.max(0.76, 1 - 0.07 * (s - 1)) / s;
    const f0 = most * curve * slip;
    const k = (most * Math.max(curve, 0.05) * r) / slow / 0.11;
    let brake = braking ? this.mass * 9.81 * 0.27 * r * (w.front ? 1.25 : 0.75) : 0;
    if (handbrake && !w.front) brake = this.mass * 9.81 * 0.5 * r;
    if (free) brake = this.mass * 9.81 * free * r;
    let spin = w.spin + (dt * (torque - f0 * r)) / (inertia + dt * k * r);
    const stop = (brake * dt) / (inertia + dt * k * r);
    spin = Math.abs(spin) <= stop ? 0 : spin - Math.sign(spin) * stop;
    w.spin = clamp(spin, -260, 260);
    w.turn = (w.turn + w.spin * dt) % (Math.PI * 2);
    const slip1 = (w.spin * r - vf) / slow / 0.11;
    const s1 = Math.hypot(slip1, drift);
    const curve1 = s1 < 1 ? 1.5 - 0.5 * s1 * s1 : Math.max(0.76, 1 - 0.07 * (s1 - 1)) / s1;
    this.across = -most * curve1 * drift;
    // Standing still means standing still.
    if (Math.abs(vf) < 0.5 && Math.abs(vs) < 0.5) this.across = clamp(-vs * this.mass * 0.25 * 40, -most, most);
    if (load > 0)
      w.slide = mix(
        w.slide,
        clamp((s1 - 0.9) * 0.6, 0, 2) * clamp((Math.abs(w.spin * r) + Math.hypot(vf, vs)) / 5),
        0.3,
      );
    if (!driven && !brake && Math.abs(vf) < 0.4 && load > 0)
      return clamp(-vf * this.mass * 0.25 * 12, -most * 0.3, most * 0.3);
    return most * curve1 * slip1;
  }
}
