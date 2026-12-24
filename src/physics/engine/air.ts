/** What air does to light things. Everything is in metres, kilograms and seconds. */
import { Vector3 } from 'three';

export const AIR = 1.204; // kg per cubic metre, at 20 °C
export const G = 9.81;

const v = new Vector3();
const n = new Vector3();
const side = new Vector3();

/** Drag on something round: always straight against the way it moves through the air. */
export function drag(out: Vector3, velocity: Vector3, area: number, cd: number, density = AIR) {
  const speed = velocity.length();
  return out.copy(velocity).multiplyScalar(-0.5 * density * cd * area * speed);
}

/** The speed at which drag holds something up: it stops getting faster. */
export const fallSpeed = (mass: number, area: number, cd: number, density = AIR) =>
  density > 0 ? Math.sqrt((2 * mass * G) / (density * cd * area)) : Infinity;

/**
 * Air on a thin, flat piece of something, like a slice of a feather. Face on it catches a lot of air, edge on
 * hardly any, and in between it's pushed sideways, which is what makes a feather swing.
 *
 * @param facing which way the flat side looks (length 1)
 */
export function plate(out: Vector3, velocity: Vector3, facing: Vector3, area: number, density = AIR) {
  const speed = velocity.length();
  if (speed < 1e-5 || density <= 0) return out.set(0, 0, 0);
  v.copy(velocity).divideScalar(speed);
  n.copy(facing);
  const into = v.dot(n);
  if (into < 0) n.negate();
  const sin = Math.abs(into); // of the angle between the plate and the wind
  const cos = Math.sqrt(Math.max(0, 1 - sin * sin));
  const push = 0.5 * density * area * speed * speed;
  // Across the wind: attached at small angles, stalled at big ones.
  const lift = 1.9 * sin * cos * (1 + 1.1 * Math.exp(-(((sin - 0.2) / 0.16) ** 2)));
  const cd = 0.035 + 1.85 * sin * sin;
  side.copy(n).addScaledVector(v, -sin);
  if (side.lengthSq() > 1e-10) side.normalize();
  return out
    .copy(v)
    .multiplyScalar(-cd * push)
    .addScaledVector(side, -lift * push);
}
