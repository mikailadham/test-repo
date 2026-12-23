/**
 * A feather falling. It's cut into slices from root to tip; each slice feels the air it moves through on its own,
 * and together they make it swing, glide and turn. Nothing here is a path made up in advance: with the air taken
 * away the very same code lets it drop like a stone.
 */
import { Matrix3, Quaternion, Vector3 } from 'three';
import { G, plate } from '../engine/air.ts';

export const FEATHER = {
  length: 0.13,
  /** Kilograms. A tenth of a gram. */
  mass: 0.000106,
  /** How far the shaft bends, in metres. */
  bow: 0.0128,
};
const SLICES = 9;
/** Small beats inside each beat of the world: something this light reacts to the air very quickly. */
const PARTS = 16;

/** Half the width of the feather at `t` from root (0) to tip (1). */
export const halfWidth = (t: number) => {
  if (t < 0.1) return 0.0008;
  const u = (t - 0.1) / 0.9;
  return 0.0165 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.72)), 0.62) * (1 - 0.18 * u) + 0.0006;
};
/** The bow of the shaft: both ends up, like a little boat, which is how a feather likes to fall. */
export const bow = (t: number) => FEATHER.bow * ((2 * t - 1) ** 2 - 0.38);

interface Slice {
  t: number;
  slope: number;
  at: Vector3;
  facing: Vector3;
  area: number;
  chord: number;
  span: number;
}

/** Found by dropping it a few thousand times and keeping what rocked and drifted like a real one. */
const TUNE = { lift: 1.23, fluff: 0.143, front: 0.466, roll: 0.106, twist: 0.2, gust: 0.0294 };

const wind = new Vector3();
const local = new Vector3();
const push = new Vector3();
const arm = new Vector3();
const torque = new Vector3();
const total = new Vector3();
const turn = new Vector3();
const inverse = new Quaternion();
const spin = new Quaternion();
const point = new Vector3();
const speedThere = new Vector3();
const cross = new Vector3();
const impulse = new Vector3();

export class Falling {
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  readonly velocity = new Vector3();
  /** Radians a second, in the feather's own axes. */
  readonly turning = new Vector3();
  /** Round glass this far from the middle, when there is any. */
  within = Infinity;
  /** Lying still on the floor. */
  resting = false;
  touched = false;
  private readonly slices: Slice[] = [];
  /** Where it can touch the floor. */
  private readonly corners: Vector3[] = [];
  private readonly inertia = new Vector3();
  private readonly home = new Vector3();
  private quiet = 0;
  private time = 0;
  private gusts = [0, 0, 0, 0];

  readonly floor: number;

  constructor(floor = 0) {
    this.floor = floor;
    const mid = new Vector3();
    const bits: { at: Vector3; m: number }[] = [];
    let area = 0;
    for (let i = 0; i < SLICES; i++) area += halfWidth((i + 0.5) / SLICES);
    for (let i = 0; i < SLICES; i++) {
      const t = (i + 0.5) / SLICES;
      const at = new Vector3((t - 0.5) * FEATHER.length, bow(t), 0);
      // The shaft is thickest at the root; the soft part weighs almost nothing.
      const m = 0.62 * (halfWidth(t) / area) + (0.38 * 2 * (1 - 0.8 * t)) / (1.2 * SLICES);
      bits.push({ at, m });
      mid.addScaledVector(at, m);
    }
    const sum = bits.reduce((a, b) => a + b.m, 0);
    mid.divideScalar(sum);
    for (let i = 0; i < SLICES; i++) {
      const t = (i + 0.5) / SLICES;
      const w = halfWidth(t);
      const slope = (bow(t + 0.05) - bow(t - 0.05)) / (0.1 * FEATHER.length);
      const at = bits[i].at.clone().sub(mid);
      at.z += w * 0.08;
      this.slices.push({
        at,
        facing: new Vector3(-slope, 1, 0).normalize(),
        slope,
        t,
        area: (2 * w * FEATHER.length * 0.78) / SLICES,
        chord: 2 * w,
        span: FEATHER.length / SLICES,
      });
      const m = (bits[i].m / sum) * FEATHER.mass;
      const flat = (m * (2 * w) ** 2) / 12;
      this.inertia.x += m * (at.y ** 2 + at.z ** 2) + flat;
      this.inertia.y += m * (at.x ** 2 + at.z ** 2) + flat;
      this.inertia.z += m * (at.x ** 2 + at.y ** 2);
    }
    this.centre.copy(mid);
    for (const t of [0, 0.22, 0.5, 0.78, 1])
      for (const side of t === 0 || t === 1 ? [0] : [-1, 1])
        this.corners.push(
          new Vector3((t - 0.5) * FEATHER.length, bow(t) - (side ? 0.0032 : 0.0014), side * halfWidth(t)).sub(mid),
        );
  }
  /** The balance point, from the middle of the feather. The model has to hang from here. */
  readonly centre = new Vector3();

  /** Held still, a little crooked, as fingers would. */
  hold(at: Vector3, random: () => number) {
    this.position.copy(at);
    this.home.copy(at);
    this.rotation.setFromAxisAngle(turn.set(0, 1, 0), 0.35 + (random() - 0.5) * 1.1);
    spin.setFromAxisAngle(turn.set(1, 0, 0), (random() - 0.5) * 0.3);
    this.rotation.multiply(spin);
    spin.setFromAxisAngle(turn.set(0, 0, 1), (random() - 0.5) * 0.3);
    this.rotation.multiply(spin);
    // A feather is never quite flat, and handling it changes how: it twists a little towards the tip, one way or
    // the other. That's why no two drops look the same.
    const twist = TUNE.twist * (random() * 2.4 - 1.2);
    const lean = TUNE.twist * 0.25 * (random() - 0.5);
    for (const s of this.slices) s.facing.set(-s.slope, 1, twist * (s.t - 0.45) + lean).normalize();
    this.velocity.set(0, 0, 0);
    this.turning.set(0, 0, 0);
    this.resting = this.touched = false;
    this.quiet = this.time = 0;
    this.gusts = [random() * 7, random() * 7, random() * 7, random() * 7];
  }

  /** How far its lowest point hangs under its balance point. */
  hang() {
    let low = 0;
    for (const c of this.corners) low = Math.min(low, point.copy(c).applyQuaternion(this.rotation).y);
    return -low;
  }

  /** One beat of the world. `density` is the air's, from 0 to 1.2 kilograms per cubic metre. */
  step(dt: number, density: number) {
    if (this.resting) return;
    // The same order as Rapier, so that without air it keeps exact pace with anything else.
    const h = dt / PARTS;
    for (let i = 0; i < PARTS; i++) this.part(h, density);
    this.time += dt;
    if (this.touched && this.velocity.lengthSq() < 0.0009 && this.turning.lengthSq() < 0.6) {
      this.quiet += dt;
      if (this.quiet > 0.15) this.resting = true;
    } else this.quiet = 0;
  }

  private part(h: number, density: number) {
    const { rotation, velocity, turning, inertia } = this;
    total.set(0, 0, 0);
    torque.set(0, 0, 0);
    let added = 0;
    if (density > 0) {
      inverse.copy(rotation).invert();
      // Air in a room is never quite still.
      const [a, b, c, d] = this.gusts;
      const t = this.time;
      wind.set(Math.sin(t * 0.9 + a) + Math.sin(t * 2.3 + b), 0.4 * Math.sin(t * 1.3 + c), Math.sin(t * 1.1 + d));
      wind.multiplyScalar(TUNE.gust);
      // It drifts slowly back to the middle, away from the walls.
      wind.x -= 0.22 * (this.position.x - this.home.x);
      wind.z -= 0.22 * (this.position.z - this.home.z);
      wind.negate().add(velocity).applyQuaternion(inverse);
      for (const s of this.slices) {
        local.copy(turning).cross(s.at).add(wind);
        plate(push, local, s.facing, s.area * TUNE.lift, density);
        // Fluff drags whichever way it moves.
        const speed = Math.max(1e-6, local.length());
        push.addScaledVector(local, -0.5 * density * s.area * TUNE.fluff * speed);
        total.add(push);
        // At small angles the push sits near the front edge, which is what tips it over and back.
        const along = local.z / speed;
        const flat = 1 - (local.dot(s.facing) / speed) ** 2;
        arm.copy(s.at);
        arm.z += along * flat * TUNE.front * s.chord;
        arm.x += (local.x / speed) * flat * TUNE.front * 0.5 * s.span;
        torque.add(cross.crossVectors(arm, push));
        // Turning round its own shaft also means pushing air.
        const roll = density * s.chord ** 3 * s.span;
        torque.x -= turning.x * roll * (TUNE.roll * speed + 0.05 * s.chord * Math.abs(turning.x));
        added += 0.2 * density * s.chord ** 2 * s.span;
      }
      total.applyQuaternion(rotation);
    }
    // Something this light has to push air along with it, so it can't change speed as fast.
    const mass = FEATHER.mass + added;
    velocity.x += (total.x / mass) * h;
    velocity.y += (total.y / mass - (G * FEATHER.mass) / mass) * h;
    velocity.z += (total.z / mass) * h;

    const slow = (added * 0.0004) / 3;
    const ix = inertia.x + slow * 0.3;
    const iy = inertia.y;
    const iz = inertia.z + added * 0.001;
    torque.x -= (iz - iy) * turning.y * turning.z;
    torque.y -= (ix - iz) * turning.z * turning.x;
    torque.z -= (iy - ix) * turning.x * turning.y;
    turning.x += (torque.x / ix) * h;
    turning.y += (torque.y / iy) * h;
    turning.z += (torque.z / iz) * h;
    const fast = turning.length();
    if (fast > 90) turning.multiplyScalar(90 / fast);

    this.position.addScaledVector(velocity, h);
    turn.copy(turning).multiplyScalar(h);
    const angle = turn.length();
    if (angle > 1e-9) rotation.multiply(spin.setFromAxisAngle(turn.divideScalar(angle), angle)).normalize();
    if (this.position.y < this.floor + FEATHER.length) this.meetFloor();
    const out = Math.hypot(this.position.x, this.position.z);
    if (out > this.within) {
      // The glass: it slides along instead of going through.
      const nx = this.position.x / out;
      const nz = this.position.z / out;
      this.position.x = nx * this.within;
      this.position.z = nz * this.within;
      const into = velocity.x * nx + velocity.z * nz;
      if (into > 0) {
        velocity.x -= 1.2 * into * nx;
        velocity.z -= 1.2 * into * nz;
      }
    }
  }

  private readonly m = new Matrix3();
  private meetFloor() {
    const { rotation, velocity, turning, position } = this;
    let deep = 0;
    for (const c of this.corners) {
      point.copy(c).applyQuaternion(rotation);
      const y = position.y + point.y - this.floor;
      if (y > 0) continue;
      this.touched = true;
      deep = Math.min(deep, y);
      // Turning speed in the room's axes.
      turn.copy(turning).applyQuaternion(rotation);
      speedThere.crossVectors(turn, point).add(velocity);
      if (speedThere.y < 0) {
        const give = 1 / FEATHER.mass + this.leverage(point, 1);
        impulse.set(0, (-speedThere.y * 0.55) / give, 0);
        const slide = Math.hypot(speedThere.x, speedThere.z);
        if (slide > 1e-6) {
          const grip = Math.min(0.6 * impulse.y, (slide * 0.4) / give) / slide;
          impulse.x = -speedThere.x * grip;
          impulse.z = -speedThere.z * grip;
        }
        velocity.addScaledVector(impulse, 1 / FEATHER.mass);
        cross.crossVectors(point, impulse).applyQuaternion(inverse.copy(rotation).invert());
        turning.x += cross.x / this.inertia.x;
        turning.y += cross.y / this.inertia.y;
        turning.z += cross.z / this.inertia.z;
        turning.multiplyScalar(0.985);
      }
    }
    if (deep < 0) position.y -= deep;
  }
  /** How easily a push up at `at` turns it, per newton. */
  private leverage(at: Vector3, up: number) {
    cross.set(0, up, 0);
    turn.crossVectors(at, cross).applyQuaternion(inverse.copy(this.rotation).invert());
    turn.set(turn.x / this.inertia.x, turn.y / this.inertia.y, turn.z / this.inertia.z);
    turn.applyQuaternion(this.rotation);
    return Math.max(0, turn.cross(at).y);
  }
}
