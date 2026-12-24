/**
 * The real shots of badminton, each with its own flight and speed.
 *
 * Speeds off the racket: a smash was measured at 288 ± 50 km/h and a drop at 97 ± 18 km/h with good players
 * (Hülsdünker et al. 2021). Nobody has published the others, so they come out of the flight itself: the angle is the
 * shot's own, and the speed is what it takes to get there through the measured drag (Cohen et al. 2015).
 */
import { clamp } from '../../engine/noise.ts';
import { fly, speedFor, tape, type Flight, type Point } from '../shot.ts';

export type Kind = 'smash' | 'clear' | 'drop' | 'drive' | 'lift' | 'net' | 'kill' | 'serve-short' | 'serve-high';

export const NAMES: Record<Kind, string> = {
  smash: 'Smash',
  clear: 'Clear',
  drop: 'Drop shot',
  drive: 'Drive',
  lift: 'Lift',
  net: 'Net shot',
  kill: 'Net kill',
  'serve-short': 'Short serve',
  'serve-high': 'High serve',
};

export interface Stroke {
  kind: Kind;
  from: Point;
  /** Metres a second. */
  velocity: Point;
  speed: number;
  /** Radians up from flat. */
  angle: number;
  flight: Flight;
  lands: { x: number; z: number };
  /** Metres over the tape. Below 0 it catches the net. Infinity if it never gets there. */
  spare: number;
}

const RAD = Math.PI / 180;

/** Flies a hit from `from` towards `to` with this angle and speed. */
export function fire(kind: Kind, from: Point, way: { x: number; z: number }, angle: number, speed: number): Stroke {
  const length = Math.hypot(way.x, way.z) || 1;
  const [ux, uz] = [way.x / length, way.z / length];
  const crosses = from.z * uz < 0;
  const net = crosses ? -from.z / uz : Infinity;
  const flight = fly(from.y, angle, speed, net);
  const flat = speed * Math.cos(angle);
  return {
    kind,
    from,
    velocity: { x: ux * flat, y: speed * Math.sin(angle), z: uz * flat },
    speed,
    angle,
    flight,
    lands: { x: from.x + ux * flight.reach, z: from.z + uz * flight.reach },
    spare:
      crosses && flight.overNet !== Infinity
        ? flight.overNet - tape(from.x + ux * net)
        : crosses
          ? -1 // It came down on its own side.
          : Infinity,
  };
}

/** The flattest hit that still goes over the net with this much room, and lands on the spot. */
function flattest(kind: Kind, from: Point, to: { x: number; z: number }, room: number, lowest: number, most: number) {
  const way = { x: to.x - from.x, z: to.z - from.z };
  const reach = Math.max(0.15, Math.hypot(way.x, way.z));
  const net = (reach * from.z) / (from.z - to.z);
  const works = (degrees: number) => {
    const speed = speedFor(from.y, degrees * RAD, reach, net, most);
    if (speed === null) return null;
    const s = fire(kind, from, way, degrees * RAD, speed);
    return s.spare >= room ? s : null;
  };
  let no = lowest;
  let best: Stroke | null = null;
  for (let a = lowest; a <= 84; a += 4) {
    best = works(a);
    if (best) break;
    no = a;
  }
  if (!best) return null;
  let yes = best.angle / RAD;
  for (let i = 0; i < 6 && yes - no > 0.15; i++) {
    const mid = (yes + no) / 2;
    const s = works(mid);
    if (s) {
      best = s;
      yes = mid;
    } else no = mid;
  }
  return best;
}

/** As hard as asked, as steep as it takes to land there, or a little further on when the net is in the way. */
function hammered(kind: Kind, from: Point, to: { x: number; z: number }, room: number, speed: number) {
  const way = { x: to.x - from.x, z: to.z - from.z };
  const reach = Math.hypot(way.x, way.z);
  let lo = -50 * RAD;
  let hi = 12 * RAD;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    if (fly(from.y, mid, speed).reach < reach) lo = mid;
    else hi = mid;
  }
  let s = fire(kind, from, way, hi, speed);
  if (s.spare < room) {
    let up = 14 * RAD;
    lo = hi;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + up) / 2;
      if (fire(kind, from, way, mid, speed).spare < room) lo = mid;
      else up = mid;
    }
    s = fire(kind, from, way, up, speed);
  }
  return s;
}

/** A high shot at its own angle, steeper if it wouldn't clear the net. */
function high(kind: Kind, from: Point, to: { x: number; z: number }, degrees: number, room: number) {
  const way = { x: to.x - from.x, z: to.z - from.z };
  const reach = Math.max(0.3, Math.hypot(way.x, way.z));
  const net = (reach * from.z) / (from.z - to.z);
  let last: Stroke | null = null;
  for (let a = degrees; a <= 80; a += 4) {
    const speed = speedFor(from.y, a * RAD, reach, net, 105);
    if (speed === null) break;
    last = fire(kind, from, way, a * RAD, speed);
    if (last.spare >= room && last.flight.top < 9.5) return last;
  }
  return last && last.spare >= room ? last : null;
}

/** How hard each side can smash, in m/s. 80 is what good players were measured at. */
export const SMASH = 68;

/**
 * Works out a shot. `power` scales the hammered ones. Null when that shot can't be played from there, like a smash
 * from below the net.
 */
export function play(kind: Kind, from: Point, to: { x: number; z: number }, power = 1): Stroke | null {
  switch (kind) {
    case 'smash':
      return from.y > 1.95 ? hammered(kind, from, to, 0.06, SMASH * power) : null;
    case 'kill':
      return from.y > 1.6 ? hammered(kind, from, to, 0.04, 26 * power) : null;
    case 'clear':
      return high(kind, from, to, 30, 0.5);
    case 'lift':
      return high(kind, from, to, 52, 0.35);
    case 'serve-high':
      return high(kind, from, to, 56, 0.5);
    case 'drop':
      return flattest(kind, from, to, 0.1, -16, 45);
    case 'net':
      return flattest(kind, from, to, 0.05, -10, 20);
    case 'drive':
      return flattest(kind, from, to, 0.12, -14, 48);
    case 'serve-short':
      return flattest(kind, from, to, 0.07, 0, 25);
  }
}

/** What you'd naturally play from this height to that spot. */
export function natural(from: Point, to: { x: number; z: number }): Kind {
  const deep = Math.abs(to.z);
  const close = Math.abs(from.z);
  if (close < 2.1 && from.y > 1.62) return deep < 1.3 ? 'net' : 'kill';
  if (from.y > 2.1) return deep < 2.7 ? 'drop' : deep < 5 ? 'smash' : 'clear';
  if (deep < 2.5) return close < 3 ? 'net' : 'drop';
  if (from.y > 1.3) return 'drive';
  return 'lift';
}

/** The nearest shot to the one asked for that can really be played from there. */
export function fitting(want: Kind, from: Point): Kind {
  const close = Math.abs(from.z);
  if (want === 'smash')
    return from.y > 2.05 ? 'smash' : close < 2.1 && from.y > 1.62 ? 'kill' : from.y > 1.2 ? 'drive' : 'lift';
  if (want === 'clear') return from.y > 1.5 ? 'clear' : 'lift';
  if (want === 'drop') return from.y > 1.6 && close > 2 ? 'drop' : 'net';
  if (want === 'drive') return from.y > 0.95 ? 'drive' : 'lift';
  return want;
}

/** The same hit, done a bit badly. */
export function wobble(s: Stroke, angle: number, speed: number, aside: number): Stroke {
  const [c, n] = [Math.cos(aside), Math.sin(aside)];
  const way = { x: s.velocity.x * c - s.velocity.z * n, z: s.velocity.x * n + s.velocity.z * c };
  return fire(s.kind, s.from, way, clamp(s.angle + angle, -1.2, 1.5), Math.max(1, s.speed * (1 + speed)));
}

/** Where the shuttlecock is at every beat of the flight: x, y, z, x, y, z… */
export function track(s: Stroke): { points: Float32Array; beats: number; netAt: number } {
  const list: number[] = [s.from.x, s.from.y, s.from.z];
  const flat = Math.hypot(s.velocity.x, s.velocity.z) || 1;
  const [ux, uz] = [s.velocity.x / flat, s.velocity.z / flat];
  let netAt = -1;
  fly(s.from.y, s.angle, s.speed, Infinity, (x, y) => {
    const z = s.from.z + uz * x;
    if (netAt < 0 && z * s.from.z <= 0) netAt = list.length / 3;
    list.push(s.from.x + ux * x, y, z);
  });
  return { points: Float32Array.from(list), beats: list.length / 3, netAt };
}
