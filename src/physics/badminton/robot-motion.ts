/** The sums behind a player's movement: bending limbs, smooth paths through poses, and reaching for the shuttlecock. */
import { Quaternion, Vector3 } from 'three';
import { clamp } from '../engine/noise';
import { SIZE } from './robot-body';

const along = new Vector3();
const bend = new Vector3();

/**
 * Bends a limb of two parts so it goes from `a` to `b`, with the joint towards `pole`. Pulls `b` closer if the limb
 * is too short for it, and says how far off that is.
 */
export function limb(a: Vector3, b: Vector3, long1: number, long2: number, pole: Vector3, joint: Vector3) {
  along.subVectors(b, a);
  const want = along.length() || 1e-6;
  along.divideScalar(want);
  // Folded this far, the two halves meet.
  const fold = Math.sqrt(long1 * long1 + long2 * long2 - 2 * long1 * long2 * 0.866);
  const d = clamp(want, fold, long1 + long2 - 0.0008);
  if (d !== want) b.copy(a).addScaledVector(along, d);
  bend.copy(pole).addScaledVector(along, -pole.dot(along));
  if (bend.lengthSq() < 1e-6)
    bend
      .set(along.y, along.z, along.x)
      .addScaledVector(along, -(along.y * along.x + along.z * along.y + along.x * along.z));
  bend.normalize();
  const x = (long1 * long1 - long2 * long2 + d * d) / (2 * d);
  joint
    .copy(a)
    .addScaledVector(along, x)
    .addScaledVector(bend, Math.sqrt(Math.max(0, long1 * long1 - x * x)));
  return Math.abs(want - d);
}

/** A smooth step from 0 to 1 with no jerk at the ends. */
export const glide = (t: number) => {
  const x = clamp(t);
  return x * x * x * (x * (6 * x - 15) + 10);
};

/** Between two values with a speed at each end. */
export function hermite(v0: number, m0: number, v1: number, m1: number, long: number, t: number) {
  const s = clamp(t / long);
  const s2 = s * s;
  const s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * long * m0 + (3 * s2 - 2 * s3) * v1 + (s3 - s2) * long * m1;
}

const slope = (h0: number, d0: number, h1: number, d1: number) =>
  d0 * d1 <= 0 ? 0 : (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1);

/** A path through the five poses of a swing (start, wind-up, contact, follow-through, ready) that never overshoots. */
export function track(at: readonly number[], v: readonly number[], first: number, t: number) {
  const last = at.length - 1;
  if (t >= at[last]) return v[last];
  let i = 0;
  while (i < last - 1 && t >= at[i + 1]) i++;
  const h = (j: number) => at[j + 1] - at[j];
  const d = (j: number) => (v[j + 1] - v[j]) / h(j);
  const m = (j: number) => (j === 0 ? first : j === last ? 0 : slope(h(j - 1), d(j - 1), h(j), d(j)));
  return hermite(v[i], m(i), v[i + 1], m(i + 1), h(i), t - at[i]);
}

const Y = new Vector3(0, 1, 0);
const X = new Vector3(1, 0, 0);
const Z = new Vector3(0, 0, 1);
const turn = new Quaternion();

/** How something stands: turned to its left, leaning forwards, leaning to its left. */
export function stance(out: Quaternion, yaw: number, pitch: number, roll: number) {
  out.setFromAxisAngle(Y, yaw);
  out.multiply(turn.setFromAxisAngle(X, -pitch));
  return out.multiply(turn.setFromAxisAngle(Z, roll));
}

/** The body when it hits: the hips (x, y, z), then how the chest is turned, leaning forwards and leaning left. */
export type Reach = [number, number, number, number, number, number];

const hips = new Quaternion();
const chest = new Quaternion();
const arm = new Vector3();
/** How much of the chest's turn and lean the hips share. */
export const SHARE = { yaw: 0.55, lean: 0.35 };

export function shoulderOf(b: Reach, out: Vector3) {
  stance(hips, b[3] * SHARE.yaw, b[4] * SHARE.lean, b[5] * SHARE.lean);
  stance(chest, b[3], b[4], b[5]);
  out.set(0, SIZE.waist, 0).applyQuaternion(hips);
  arm.set(SIZE.shoulder.x, SIZE.shoulder.y, SIZE.shoulder.z).applyQuaternion(chest);
  out.add(arm);
  out.x += b[0];
  out.y += b[1];
  out.z += b[2];
  return out;
}

const s0 = new Vector3();
const s1 = new Vector3();
const grad = [0, 0, 0, 0, 0, 0];

/**
 * Moves the body as little as it can so the wrist comes within an arm's length. `easy` says how gladly each part
 * moves, and `low` and `high` how far it may go.
 */
export function reach(b: Reach, wrist: Vector3, near: number, far: number, easy: Reach, low: Reach, high: Reach) {
  for (let n = 0; n < 9; n++) {
    const d = shoulderOf(b, s0).distanceTo(wrist);
    const want = clamp(d, near, far);
    if (Math.abs(d - want) < 0.0015) return true;
    let sum = 0;
    for (let i = 0; i < 6; i++) {
      const old = b[i];
      b[i] = old + 1e-3;
      grad[i] = (shoulderOf(b, s1).distanceTo(wrist) - d) / 1e-3;
      b[i] = old;
      // A part at its limit can't help any more.
      const way = (want - d) * grad[i];
      if ((way > 0 && old >= high[i] - 1e-6) || (way < 0 && old <= low[i] + 1e-6)) grad[i] = 0;
      sum += grad[i] * grad[i] * easy[i] * easy[i];
    }
    if (sum < 1e-9) return false;
    for (let i = 0; i < 6; i++) {
      const next = b[i] + ((want - d) * grad[i] * easy[i] * easy[i]) / sum;
      b[i] = clamp(next, Math.min(low[i], b[i]), Math.max(high[i], b[i]));
    }
  }
  return false;
}
