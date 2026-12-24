/**
 * The metal. A car is a stiff cabin with a lattice of springy struts around it, shaped like the car. The struts give
 * a little and spring back, but bent past a point they stay bent, so a wall shortens the nose, a pole wraps into it
 * and a long fall flattens the roof. Rapier works all of that out; nothing about a crash is scripted.
 *
 * The car you see hangs on the lattice: every vertex remembers where it sits in it, and the graphics card moves it
 * along (see skin.ts).
 */
import { DataTexture, FloatType, Matrix4, NearestFilter, Quaternion, RGBAFormat, Vector3 } from 'three';
import { groups, RAMP, RAPIER, type World } from '../engine/world';
import { clamp } from '../engine/noise';

/** Nodes across, up and along. */
export const NX = 4;
export const NY = 4;
export const NZ = 11;
export const NODES = NX * NY * NZ;
/** Where the columns stand, from the left side to the right (-1 to 1), and the rows from the floor to the top. */
export const ACROSS = [-1, -0.36, 0.36, 1];
export const UP = [0, 0.34, 0.68, 1];

const id = (i: number, j: number, k: number) => i + NX * (j + NY * k);

/** The outline of a car: at each station along it, the bottom, the top and how wide it is at each row. */
export interface Outline {
  z: number[];
  bottom: number[];
  top: number[];
  /** half[k][j] */
  half: number[][];
}

/** Measures a car's outline from its outside points (x, y, z, x, y, z…). */
export function measure(points: ArrayLike<number>): Outline {
  let front = -Infinity;
  let back = Infinity;
  for (let i = 2; i < points.length; i += 3) {
    front = Math.max(front, points[i]);
    back = Math.min(back, points[i]);
  }
  const step = (front - back) / (NZ - 1);
  const z = Array.from({ length: NZ }, (_, k) => back + k * step);
  const bottom = z.map(() => Infinity);
  const top = z.map(() => -Infinity);
  const near = (at: number, k: number) => Math.abs(at - z[k]) < step * 0.55;
  for (let i = 0; i < points.length; i += 3)
    for (let k = 0; k < NZ; k++)
      if (near(points[i + 2], k)) {
        bottom[k] = Math.min(bottom[k], points[i + 1]);
        top[k] = Math.max(top[k], points[i + 1]);
      }
  // The frame sits a little above the lowest trim, so a ramp doesn't catch it.
  for (let k = 0; k < NZ; k++) bottom[k] = Math.max(bottom[k], 0.17);
  const half = z.map(() => UP.map(() => 0));
  for (let i = 0; i < points.length; i += 3)
    for (let k = 0; k < NZ; k++)
      if (near(points[i + 2], k)) {
        const v = (points[i + 1] - bottom[k]) / Math.max(0.05, top[k] - bottom[k]);
        for (let j = 0; j < NY; j++)
          if (Math.abs(v - UP[j]) < 0.2) half[k][j] = Math.max(half[k][j], Math.abs(points[i]));
      }
  for (let k = 0; k < NZ; k++)
    for (let j = 0; j < NY; j++) if (half[k][j] < 0.3) half[k][j] = Math.max(0.3, half[k][j - 1] ?? 0.6);
  return { z, bottom, top, half };
}

export interface MetalOptions {
  /** Which collision group the car is in (a power of two). It ignores itself. */
  group: number;
  mass: number;
  /** The stiff part people sit in. */
  cabin: { min: [number, number, number]; max: [number, number, number] };
  /** How strong the metal is. 1 is a normal car. */
  strength?: number;
}

/** The struts: straight ones, and crosses in every face so nothing can fold for free. */
const LINKS = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 1, 0],
  [1, -1, 0],
  [0, 1, 1],
  [0, 1, -1],
  [1, 0, 1],
  [1, 0, -1],
];

const v = new Vector3();
const inverse = new Quaternion();
const pose = new Matrix4();

export class Metal {
  /** Where each node is on an undamaged car. */
  readonly rest = new Float32Array(NODES * 3);
  /** How far each node has moved (x, y, z), and how hurt the metal around it is (0 to 1). */
  readonly bent = new Float32Array(NODES * 4);
  readonly bentMap: DataTexture;
  readonly restMap: DataTexture;
  readonly soft: RAPIER.SoftBody;
  /** All bending so far, and how much of it is new since the last look. In metres of strut. */
  total = 0;
  fresh = 0;
  /** True once anything has moved for good. */
  hurt = false;
  private readonly restLength: Float32Array;
  private readonly links: Uint32Array;

  constructor(
    private readonly world: World,
    readonly chassis: RAPIER.RigidBody,
    readonly outline: Outline,
    { group, mass, cabin, strength = 1 }: MetalOptions,
  ) {
    const { z, bottom, top, half } = outline;
    for (let k = 0; k < NZ; k++)
      for (let j = 0; j < NY; j++)
        for (let i = 0; i < NX; i++) {
          const n = id(i, j, k) * 3;
          this.rest[n] = ACROSS[i] * half[k][j];
          this.rest[n + 1] = bottom[k] + (top[k] - bottom[k]) * UP[j];
          this.rest[n + 2] = z[k];
        }
    this.bentMap = map(this.bent);
    const rest4 = new Float32Array(NODES * 4);
    for (let n = 0; n < NODES; n++) rest4.set(this.rest.subarray(n * 3, n * 3 + 3), n * 4);
    this.restMap = map(rest4);

    const links: number[] = [];
    const softness: RAPIER.SpringCoefficients[] = [];
    for (let k = 0; k < NZ; k++)
      for (let j = 0; j < NY; j++)
        for (let i = 0; i < NX; i++)
          for (const [a, b, c] of LINKS) {
            const [I, J, K] = [i + a, j + b, k + c];
            if (I >= NX || J < 0 || J >= NY || K < 0 || K >= NZ) continue;
            links.push(id(i, j, k), id(I, J, K));
            // The cabin is built stiff, and the ends are built to give: that's what saves people in a crash.
            const at = (z[k] + z[K]) / 2;
            const inside = at > cabin.min[2] && at < cabin.max[2] ? 1 : 0;
            const roof = inside && j + b > 1 ? 0.62 : 1;
            const hz = (inside ? 42 * roof : 30) * Math.sqrt(strength);
            softness.push({ naturalFrequency: hz, dampingRatio: 1 });
          }
    this.links = new Uint32Array(links);

    const at = chassis.translation();
    const turn = chassis.rotation();
    pose.compose(v.set(at.x, at.y, at.z), new Quaternion(turn.x, turn.y, turn.z, turn.w), new Vector3(1, 1, 1));
    const placed = new Float32Array(NODES * 3);
    for (let n = 0; n < NODES; n++)
      v.fromArray(this.rest, n * 3)
        .applyMatrix4(pose)
        .toArray(placed, n * 3);

    const metal = RAPIER.SoftBodyMaterial.uniform(25, 1);
    metal.edgePlasticYield = 0.035;
    metal.edgePlasticCreep = 90;
    metal.edgePlasticMax = 0.72;
    const desc = new RAPIER.SoftBodyDesc(placed)
      .setMass(mass)
      .setMaterial(metal)
      .setEdges(this.links)
      .setEdgeSoftness(this.links, softness)
      .setSurface(surface())
      .setParticleRadius(0.02)
      .setAdditionalPgsIterations(3)
      .setSurfaceCollider(
        RAPIER.ColliderDesc.ball(0.1)
          .setFriction(0.45)
          .setRestitution(0)
          .setCollisionGroups(groups(group, 0xffff & ~group & ~RAMP))
          .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
          .setContactForceEventThreshold(1500),
      );
    this.soft = world.rapier.createSoftBody(desc);
    const vel = chassis.linvel();
    for (let n = 0; n < NODES; n++) {
      this.soft.setParticleVelocity(n, vel);
      const [x, y, zz] = this.rest.subarray(n * 3, n * 3 + 3);
      const low = y < cabin.min[1] + (cabin.max[1] - cabin.min[1]) * 0.42;
      if (low && Math.abs(x) < 2 && zz > cabin.min[2] - 0.15 && zz < cabin.max[2] + 0.1)
        this.soft.attachParticle(n, chassis);
    }
    this.restLength = new Float32Array(this.links.length / 2);
    for (let e = 0; e < this.restLength.length; e++) {
      const a = this.links[e * 2] * 3;
      const b = this.links[e * 2 + 1] * 3;
      this.restLength[e] = Math.hypot(
        this.rest[a] - this.rest[b],
        this.rest[a + 1] - this.rest[b + 1],
        this.rest[a + 2] - this.rest[b + 2],
      );
    }
  }

  /** Reads the lattice back from Rapier, seen from the car. */
  read() {
    const p = this.soft.particlePositions();
    const at = this.chassis.translation();
    const turn = this.chassis.rotation();
    inverse.set(-turn.x, -turn.y, -turn.z, turn.w);
    const now = this.bent;
    for (let n = 0; n < NODES; n++) {
      v.set(p[n * 3] - at.x, p[n * 3 + 1] - at.y, p[n * 3 + 2] - at.z).applyQuaternion(inverse);
      now[n * 4] = v.x - this.rest[n * 3];
      now[n * 4 + 1] = v.y - this.rest[n * 3 + 1];
      now[n * 4 + 2] = v.z - this.rest[n * 3 + 2];
    }
    // How bent each strut is, and from that how hurt the metal around each node is.
    const sum = damage;
    const count = counts;
    sum.fill(0);
    count.fill(0);
    let total = 0;
    for (let e = 0; e < this.restLength.length; e++) {
      const a = this.links[e * 2];
      const b = this.links[e * 2 + 1];
      const dx = this.rest[a * 3] + now[a * 4] - this.rest[b * 3] - now[b * 4];
      const dy = this.rest[a * 3 + 1] + now[a * 4 + 1] - this.rest[b * 3 + 1] - now[b * 4 + 1];
      const dz = this.rest[a * 3 + 2] + now[a * 4 + 2] - this.rest[b * 3 + 2] - now[b * 4 + 2];
      const off = Math.abs(Math.sqrt(dx * dx + dy * dy + dz * dz) - this.restLength[e]);
      const strain = Math.max(0, off / this.restLength[e] - 0.03);
      total += strain * this.restLength[e];
      sum[a] += strain;
      sum[b] += strain;
      count[a]++;
      count[b]++;
    }
    for (let n = 0; n < NODES; n++) {
      const d = clamp((sum[n] / count[n]) * 5);
      now[n * 4 + 3] = Math.max(now[n * 4 + 3], d); // Metal doesn't heal.
    }
    this.fresh += Math.max(0, total - this.total);
    this.total = Math.max(this.total, total);
    if (total > 0.05) this.hurt = true;
    this.bentMap.needsUpdate = true;
  }

  /** Where a point on the undamaged car has gone. Returns how hurt it is there. */
  move(point: Vector3, out: Vector3): number {
    locate(this.outline, point.x, point.y, point.z, cell);
    let dx = 0;
    let dy = 0;
    let dz = 0;
    let hurt = 0;
    const [u, w, t] = cell;
    const i = Math.min(NX - 2, Math.max(0, Math.floor(u)));
    const j = Math.min(NY - 2, Math.max(0, Math.floor(w)));
    const k = Math.min(NZ - 2, Math.max(0, Math.floor(t)));
    const [fu, fw, ft] = [u - i, w - j, t - k];
    for (let c = 0; c < 8; c++) {
      const [a, b, d] = [c & 1, (c >> 1) & 1, c >> 2];
      const g = (a ? fu : 1 - fu) * (b ? fw : 1 - fw) * (d ? ft : 1 - ft);
      const n = id(i + a, j + b, k + d) * 4;
      dx += this.bent[n] * g;
      dy += this.bent[n + 1] * g;
      dz += this.bent[n + 2] * g;
      hurt += this.bent[n + 3] * g;
    }
    out.set(point.x + dx, point.y + dy, point.z + dz);
    return hurt;
  }

  /** A copy of the bending as it is now, for a part that has come off. */
  freeze(): DataTexture {
    const t = map(this.bent.slice());
    t.needsUpdate = true;
    return t;
  }

  dispose() {
    this.world.rapier.removeSoftBody(this.soft);
    this.bentMap.dispose();
    this.restMap.dispose();
  }
}

const damage = new Float32Array(NODES);
const counts = new Float32Array(NODES);
const cell: [number, number, number] = [0, 0, 0];

function map(data: Float32Array) {
  const t = new DataTexture(data, NX * NY, NZ, RGBAFormat, FloatType);
  t.minFilter = t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
}

/** Turns a place on the undamaged car into a place in the lattice: across, up, along, in cells. */
export function locate(o: Outline, x: number, y: number, z: number, out: [number, number, number]) {
  const t = ((z - o.z[0]) / (o.z[NZ - 1] - o.z[0])) * (NZ - 1);
  const k = Math.min(NZ - 2, Math.max(0, Math.floor(t)));
  const ft = clamp(t - k, -0.6, 1.6);
  const lerp = (a: number, b: number) => a + (b - a) * clamp(ft);
  const bottom = lerp(o.bottom[k], o.bottom[k + 1]);
  const top = lerp(o.top[k], o.top[k + 1]);
  const v01 = (y - bottom) / Math.max(0.05, top - bottom);
  let j = 0;
  while (j < NY - 2 && v01 > UP[j + 1]) j++;
  const fv = clamp((v01 - UP[j]) / (UP[j + 1] - UP[j]), -0.5, 1.5);
  const row = (n: number) => lerp(o.half[k][n], o.half[k + 1][n]);
  const half = row(j) + (row(j + 1) - row(j)) * clamp(fv);
  const h = x / half;
  let i = 0;
  while (i < NX - 2 && h > ACROSS[i + 1]) i++;
  out[0] = i + clamp((h - ACROSS[i]) / (ACROSS[i + 1] - ACROSS[i]), -0.6, 1.6);
  out[1] = j + fv;
  out[2] = k + ft;
}

/** The outside of the lattice, as triangles looking out. */
function surface(): Uint32Array {
  const s: number[] = [];
  const quad = (a: number, b: number, c: number, d: number) => s.push(a, b, c, a, c, d);
  const [X, Y, Z] = [NX - 1, NY - 1, NZ - 1];
  for (let k = 0; k < Z; k++) {
    for (let j = 0; j < Y; j++) {
      quad(id(0, j, k), id(0, j, k + 1), id(0, j + 1, k + 1), id(0, j + 1, k));
      quad(id(X, j, k), id(X, j + 1, k), id(X, j + 1, k + 1), id(X, j, k + 1));
    }
    for (let i = 0; i < X; i++) {
      quad(id(i, 0, k), id(i + 1, 0, k), id(i + 1, 0, k + 1), id(i, 0, k + 1));
      quad(id(i, Y, k), id(i, Y, k + 1), id(i + 1, Y, k + 1), id(i + 1, Y, k));
    }
  }
  for (let j = 0; j < Y; j++)
    for (let i = 0; i < X; i++) {
      quad(id(i, j, 0), id(i, j + 1, 0), id(i + 1, j + 1, 0), id(i + 1, j, 0));
      quad(id(i, j, Z), id(i + 1, j, Z), id(i + 1, j + 1, Z), id(i, j + 1, Z));
    }
  return new Uint32Array(s);
}
