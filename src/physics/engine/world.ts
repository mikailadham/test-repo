/**
 * The world everything falls in. Rapier does the moving, bumping and bending; this keeps it at a steady beat,
 * smooths it for the screen, and tells the rest of the page what hit what, and how hard.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { Matrix4, Object3D, Quaternion, Vector3, type InstancedMesh } from 'three';

export { RAPIER };

let started: Promise<void> | null = null;
/** Loads Rapier once. */
export const startRapier = () => (started ??= RAPIER.init());

/** Who can touch what: things in the world touch everything, a car never touches its own parts. */
export const WORLD = 1;
/** Ramps: wheels and frames use them, but a low bumper skims over instead of digging in. */
export const RAMP = 0x4000;
export const groups = (member: number, touches = 0xffff) => ((member & 0xffff) << 16) | (touches & 0xffff);

/** Something in the world: a body, what it looks like, and what it sounds like when it's hit. */
export interface Thing {
  kind: string;
  body: RAPIER.RigidBody;
  /** Moves this object with the body… */
  object?: Object3D;
  /** …or this copy in an instanced mesh. */
  copy?: { mesh: InstancedMesh; index: number };
  /** Set by whoever made it. */
  data?: unknown;
}

export interface Hit {
  a: Thing | null;
  b: Thing | null;
  /** Newtons, over this beat. */
  force: number;
  /** How fast they met, in metres a second (a good guess from the force and the lighter mass). */
  speed: number;
  point: Vector3;
}

interface Tracked extends Thing {
  p0: Vector3;
  q0: Quaternion;
  p1: Vector3;
  q1: Quaternion;
  still: boolean;
}

const one = new Vector3(1, 1, 1);
const m = new Matrix4();
const p = new Vector3();
const q = new Quaternion();

export class World {
  readonly rapier: RAPIER.World;
  readonly dt = 1 / 120;
  time = 0;
  private left = 0;
  private beat = 0;
  private readonly events = new RAPIER.EventQueue(true);
  private readonly things = new Map<number, Tracked>();
  private readonly before: ((dt: number) => void)[] = [];
  private readonly after: ((dt: number) => void)[] = [];
  private readonly listeners: ((hit: Hit) => void)[] = [];
  /** How far between two beats the screen is, 0 to 1. */
  alpha = 1;

  constructor(gravity = -9.81) {
    this.rapier = new RAPIER.World({ x: 0, y: gravity, z: 0 });
    this.rapier.timestep = this.dt;
  }

  /** Runs before every beat: the place for forces. */
  beforeStep(fn: (dt: number) => void) {
    this.before.push(fn);
    return () => void this.before.splice(this.before.indexOf(fn), 1);
  }
  afterStep(fn: (dt: number) => void) {
    this.after.push(fn);
    return () => void this.after.splice(this.after.indexOf(fn), 1);
  }
  onHit(fn: (hit: Hit) => void) {
    this.listeners.push(fn);
    return () => void this.listeners.splice(this.listeners.indexOf(fn), 1);
  }

  add(thing: Thing): Thing {
    const t = thing.body.translation();
    const r = thing.body.rotation();
    const tracked: Tracked = Object.assign(thing, {
      p0: new Vector3(t.x, t.y, t.z),
      q0: new Quaternion(r.x, r.y, r.z, r.w),
      p1: new Vector3(t.x, t.y, t.z),
      q1: new Quaternion(r.x, r.y, r.z, r.w),
      still: false,
    });
    this.things.set(thing.body.handle, tracked);
    this.show(tracked, 1);
    return thing;
  }
  /** Takes a thing out of the world. What it looks like stays with whoever made it. */
  remove(thing: Thing) {
    if (!this.things.delete(thing.body.handle)) return;
    this.rapier.removeRigidBody(thing.body);
  }
  thingOf(body: RAPIER.RigidBody | null | undefined): Thing | null {
    return (body && this.things.get(body.handle)) ?? null;
  }
  /** Call after moving a body by hand, so it doesn't glide there. */
  placed(thing: Thing) {
    const t = this.things.get(thing.body.handle);
    if (!t) return;
    this.read(t);
    t.p0.copy(t.p1);
    t.q0.copy(t.q1);
    t.still = false;
    this.show(t, 1);
  }

  private read(t: Tracked) {
    const a = t.body.translation();
    const b = t.body.rotation();
    t.p1.set(a.x, a.y, a.z);
    t.q1.set(b.x, b.y, b.z, b.w);
  }
  private show(t: Tracked, alpha: number) {
    if (!t.object && !t.copy) return;
    p.lerpVectors(t.p0, t.p1, alpha);
    q.slerpQuaternions(t.q0, t.q1, alpha);
    if (t.object) {
      t.object.position.copy(p);
      t.object.quaternion.copy(q);
    } else if (t.copy) {
      t.copy.mesh.setMatrixAt(t.copy.index, m.compose(p, q, one));
      t.copy.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** One beat, 1/120 of a second. */
  step() {
    for (const fn of this.before) fn(this.dt);
    this.rapier.step(this.events);
    this.time += this.dt;
    this.beat++;
    for (const t of this.things.values()) {
      // Asking a sleeping thing if it woke up costs time, and there are hundreds: every third beat will do.
      if (t.still && (this.beat + t.body.handle * 7) % 3 >= 1) continue;
      const asleep = t.body.isSleeping();
      if (asleep && t.still) continue;
      t.p0.copy(t.p1);
      t.q0.copy(t.q1);
      this.read(t);
      t.still = asleep;
    }
    if (this.listeners.length) this.events.drainContactForceEvents((e) => this.tell(e));
    else this.events.clear();
    for (const fn of this.after) fn(this.dt);
  }

  private tell(e: RAPIER.TempContactForceEvent) {
    const a = this.rapier.getCollider(e.collider1())?.parent();
    const b = this.rapier.getCollider(e.collider2())?.parent();
    const force = e.totalForceMagnitude();
    const ma = a?.isDynamic() ? a.mass() : Infinity;
    const mb = b?.isDynamic() ? b.mass() : Infinity;
    const light = mb < ma ? b : a;
    const at = light?.translation();
    const mass = Math.min(ma, mb);
    const hit: Hit = {
      a: this.thingOf(a),
      b: this.thingOf(b),
      force,
      speed: Number.isFinite(mass) ? (force * this.dt) / mass : 0,
      point: new Vector3(at?.x ?? 0, at?.y ?? 0, at?.z ?? 0),
    };
    for (const fn of this.listeners) fn(hit);
  }

  /** Catches up with real time, then puts everything where it belongs on screen. */
  advance(seconds: number) {
    // After a pause, or on a slow machine, time stretches a little instead of piling up.
    this.left = Math.min(this.left + seconds, this.dt * 7);
    while (this.left >= this.dt) {
      this.step();
      this.left -= this.dt;
    }
    this.alpha = this.left / this.dt;
    this.draw();
  }
  draw() {
    for (const t of this.things.values()) if (!t.still || t.body.isSleeping() === false) this.show(t, this.alpha);
  }

  dispose() {
    this.things.clear();
    this.events.free();
    this.rapier.free();
  }
}
