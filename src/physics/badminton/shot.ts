/**
 * Works out how to hit the shuttlecock so it comes down on the spot you tapped. A shuttlecock slows down so much
 * in the air that no simple formula fits, so this flies it many times in the head and closes in on the answer.
 */
import { AIR, G } from '../engine/air.ts';
import { clamp, mix } from '../engine/noise.ts';

export const SHUTTLE = {
  mass: 0.0052,
  /** Across the open end of the feathers. */
  area: Math.PI * 0.033 ** 2,
  /** Makes it fall at 6.8 m/s at most, like a real feather one. */
  cd: 0.5363,
  /** From the balance point to the tip of the cork. */
  tip: 0.021,
};
/** Drag per metre: how much of its speed it loses. */
export const SLOWING = (0.5 * AIR * SHUTTLE.cd * SHUTTLE.area) / SHUTTLE.mass;

export const NET = { middle: 1.524, posts: 1.55, half: 3.05 };
/** Room to spare over the tape. */
const SPARE = 0.11;
export const FASTEST = 95; // m/s, a very good smash
/** Only to reach the far corners of the hall. The fastest ever measured was faster still. */
const AT_MOST = 140;
/** Keeps the highest lifts under the lamps. */
const CEILING = 8.8;

/** The beat of the real world, and the smaller beats Rapier divides it into. Flying in the head must match it. */
const DT = 1 / 120;
const PARTS = 4;

export interface Point {
  x: number;
  y: number;
  z: number;
}
export interface Flight {
  /** How far away it lands. */
  reach: number;
  time: number;
  /** The highest point, and how far along it is. */
  top: number;
  topAt: number;
  /** Its height when it has gone `net` metres. */
  overNet: number;
}
export interface Shot {
  from: Point;
  velocity: Point;
  speed: number;
  /** Upwards from flat, in degrees. */
  angle: number;
  flight: Flight;
  /** Where it should land. Not quite the tap when the net makes that impossible. */
  lands: Point;
}

/** Flies it once. `net` is how far away the net is, or Infinity. */
export function fly(
  height: number,
  angle: number,
  speed: number,
  net = Infinity,
  beats?: (x: number, y: number) => void,
) {
  let x = 0;
  let y = height;
  let vx = speed * Math.cos(angle);
  let vy = speed * Math.sin(angle);
  const out: Flight = { reach: 0, time: 0, top: y, topAt: 0, overNet: Infinity };
  const h = DT / PARTS;
  for (let i = 0; i < 1400; i++) {
    const v = Math.hypot(vx, vy);
    const ax = -SLOWING * v * vx;
    const ay = -SLOWING * v * vy - G;
    const x0 = x;
    const y0 = y;
    for (let k = 0; k < PARTS; k++) {
      vx += ax * h;
      vy += ay * h;
      x += vx * h;
      y += vy * h;
    }
    if (x0 < net && x >= net) out.overNet = y0 + ((y - y0) * (net - x0)) / (x - x0);
    if (y > out.top) {
      out.top = y;
      out.topAt = x;
    }
    beats?.(x, y);
    // It lands on the tip of its cork, which points the way it's going.
    const s = Math.hypot(vx, vy) || 1;
    const low = y + (vy / s) * SHUTTLE.tip;
    if (low <= 0 && vy < 0) {
      const lowBefore = y0 + (vy / s) * SHUTTLE.tip;
      const part = clamp(lowBefore / Math.max(1e-9, lowBefore - low));
      out.reach = x0 + (x - x0) * part + (vx / s) * SHUTTLE.tip;
      out.time = (i + part) * DT;
      return out;
    }
  }
  out.reach = x;
  out.time = 1400 * DT;
  return out;
}

/** The speed that lands it `reach` metres away at this angle, or null if even the hardest hit falls short. */
export function speedFor(height: number, angle: number, reach: number, net: number, most = FASTEST) {
  if (fly(height, angle, most, net).reach < reach) return null;
  let lo = 0.05;
  let hi = most;
  for (let i = 0; i < 34; i++) {
    const mid = (lo + hi) / 2;
    if (fly(height, angle, mid, net).reach < reach) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

const RAD = Math.PI / 180;
/** How high the shuttlecock waits: low for a soft lift, stretched out overhead for a smash. */
export const contactHeight = (strength: number) => mix(1.12, 2.68, clamp(strength) ** 0.85);

/** The tape sags a little in the middle. */
export const tape = (x: number) => mix(NET.middle, NET.posts, Math.min(1, Math.abs(x) / NET.half) ** 2);

/**
 * @param strength 0 is a high, slow lift. 1 is the flattest, fastest hit that still gets there over the net.
 */
export function solve(from: Point, to: { x: number; z: number }, strength: number): Shot {
  const s = clamp(strength);
  let target = { x: to.x, z: to.z };
  let best: { angle: number; speed: number; flight: Flight } | null = null;
  for (let tries = 0; tries < 40 && !best; tries++) {
    const dx = target.x - from.x;
    const dz = target.z - from.z;
    const reach = Math.max(0.12, Math.hypot(dx, dz));
    const crosses = from.z > 0 !== target.z > 0;
    const net = crosses ? (reach * from.z) / (from.z - target.z) : Infinity;
    const clear = crosses ? tape(from.x + (dx * net) / reach) + SPARE : 0;
    let most = FASTEST;
    const at = (degrees: number) => {
      const speed = speedFor(from.y, degrees * RAD, reach, net, most);
      if (speed === null) return null;
      const flight = fly(from.y, degrees * RAD, speed, net);
      if (crosses && flight.overNet < clear) return null;
      return { angle: degrees * RAD, speed, flight };
    };
    // Soft: the steepest lift that needs hardly more speed than the gentlest way there, and stays under the lamps.
    const steep = reach < 1.6 ? mix(84, 68, clamp((reach - 0.2) / 1.4)) : 68;
    const lifts: { a: number; shot: NonNullable<ReturnType<typeof at>> }[] = [];
    for (most of [FASTEST, AT_MOST]) {
      for (let a = crosses ? 88 : steep; a >= 20; a -= a > 68 ? 2 : 3) {
        const shot = at(a);
        if (shot && shot.flight.top < CEILING) lifts.push({ a, shot });
      }
      if (lifts.length) break;
    }
    if (!lifts.length) {
      // Too close behind the net to drop onto, or further than anyone can hit: the nearest spot that works.
      const near = crosses && Math.abs(target.z) < 1.2;
      target = near
        ? { x: target.x, z: target.z + Math.sign(target.z || -1) * 0.04 }
        : { x: mix(target.x, from.x, 0.03), z: mix(target.z, from.z, 0.03) };
      continue;
    }
    const gentlest = Math.min(...lifts.map((l) => l.shot.speed));
    const { a: softest, shot: soft } =
      lifts.find((l) => l.a <= steep && l.shot.speed <= gentlest * 1.25) ??
      lifts.reduce((x, y) => (y.shot.speed < x.shot.speed ? y : x));
    // The flattest angle that still gets there. It works at `softest`, so close in from below.
    let no = -86;
    let yes = softest;
    for (let a = softest - 4; a > -86; a -= 4) {
      if (!at(a)) {
        no = a;
        break;
      }
      yes = a;
    }
    for (let i = 0; i < 9; i++) {
      const mid = (no + yes) / 2;
      if (at(mid)) yes = mid;
      else no = mid;
    }
    // Between the two, any angle works. If one just misses, step back towards soft.
    let wanted = mix(softest, yes, s ** 0.8);
    best = at(wanted);
    while (!best && wanted < softest) best = at((wanted = Math.min(softest, wanted + 0.5)));
    best ??= soft;
  }
  if (!best) best = { angle: 1.2, speed: 8, flight: fly(from.y, 1.2, 8) };
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  const far = Math.hypot(dx, dz) || 1;
  const flat = best.speed * Math.cos(best.angle);
  return {
    from,
    velocity: { x: (dx / far) * flat, y: best.speed * Math.sin(best.angle), z: (dz / far) * flat },
    speed: best.speed,
    angle: best.angle / RAD,
    flight: best.flight,
    lands: { x: from.x + (dx / far) * best.flight.reach, y: 0, z: from.z + (dz / far) * best.flight.reach },
  };
}
