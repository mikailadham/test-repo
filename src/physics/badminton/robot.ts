/**
 * A badminton player: a robot that runs, jumps, lunges and hits. The game says where it stands and what it hits,
 * and everything else is worked out here, every frame. Everything is reckoned as if the player looks along -Z with
 * the racket on +X; the far player is the same thing turned round at the very end.
 */
import { Bone as Joint, Group, Matrix4, Mesh, Quaternion, Skeleton, SkinnedMesh, Vector3 } from 'three';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { clamp, ease, mix, smooth } from '../engine/noise';
import { BONES, SIZE, bodyMaterial, buildBody, stringBed, type Bone } from './robot-body';
import { SHARE, glide, hermite, limb, reach, shoulderOf, stance, track, type Reach } from './robot-motion';

export type ShotKind = 'smash' | 'clear' | 'drop' | 'drive' | 'lift' | 'net' | 'kill' | 'serve-short' | 'serve-high';
export type Mood = 'rest' | 'serve' | 'rally' | 'won' | 'lost';

const G = 9.81;
const HALF = Math.PI / 2;
/** Hips this high mean the feet have left the floor. */
const TIPTOE = 0.985;
/** And this high, coming down, the feet are back on it. */
const LANDS = 0.9;
/** The hips of the deepest lunge. */
const LOWEST = 0.44;
const LEG = SIZE.thigh + SIZE.shin - 0.004;
const ARM = SIZE.upper + SIZE.fore;

/** What a shot looks like. Angles in radians, times in seconds. */
interface Style {
  /** How far back the racket goes, and how far on after the hit. */
  back: number;
  on: number;
  /** How long the last part of the swing takes, and how much of its speed comes at the very end. */
  whip: number;
  snap: number;
  /** How far the hand draws back and follows, in metres. */
  draw: number;
  push: number;
  /** How much the body turns into it. */
  twist: number;
  follow: number;
  recover: number;
}
const STYLE: Record<ShotKind, Style> = {
  smash: { back: 2.5, on: 2.1, whip: 0.15, snap: 2.3, draw: 0.3, push: 0.4, twist: 1, follow: 0.24, recover: 0.4 },
  clear: { back: 2.4, on: 1.9, whip: 0.16, snap: 2.1, draw: 0.3, push: 0.4, twist: 0.9, follow: 0.26, recover: 0.4 },
  drop: { back: 2.2, on: 0.5, whip: 0.21, snap: 1, draw: 0.28, push: 0.12, twist: 0.6, follow: 0.18, recover: 0.36 },
  drive: { back: 1.25, on: 0.8, whip: 0.12, snap: 2, draw: 0.24, push: 0.24, twist: 0.4, follow: 0.16, recover: 0.3 },
  kill: { back: 0.85, on: 0.5, whip: 0.09, snap: 1.9, draw: 0.14, push: 0.12, twist: 0.2, follow: 0.13, recover: 0.28 },
  lift: {
    back: 1.45,
    on: 1.7,
    whip: 0.16,
    snap: 1.9,
    draw: 0.26,
    push: 0.34,
    twist: 0.35,
    follow: 0.26,
    recover: 0.38,
  },
  net: { back: 0.16, on: 0.2, whip: 0.2, snap: 1, draw: 0.05, push: 0.08, twist: 0.08, follow: 0.24, recover: 0.36 },
  'serve-short': {
    back: 0.35,
    on: 0.35,
    whip: 0.2,
    snap: 1.1,
    draw: 0.1,
    push: 0.14,
    twist: 0.1,
    follow: 0.24,
    recover: 0.4,
  },
  'serve-high': {
    back: 1.8,
    on: 2,
    whip: 0.22,
    snap: 1.8,
    draw: 0.3,
    push: 0.4,
    twist: 0.5,
    follow: 0.32,
    recover: 0.42,
  },
};

/** How a player stands and holds things. Hands are from their own shoulder, turning with the chest. */
interface Pose {
  hips: number;
  lean: number;
  turn: number;
  nod: number;
  wrist: Vector3;
  tip: Vector3;
  /** Where the back of the racket hand faces. */
  face: Vector3;
  free: Vector3;
}
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const pose = (p: Partial<Pose>): Pose => ({
  hips: 0.815,
  lean: 0.36,
  turn: 0,
  nod: 0,
  wrist: v(0.0, -0.17, -0.33),
  tip: v(-0.28, 0.75, -0.6),
  face: v(0.9, 0.25, 0.1),
  free: v(-0.09, -0.17, -0.33),
  ...p,
});
const POSES = {
  rally: pose({}),
  rest: pose({
    hips: 0.917,
    lean: 0.05,
    wrist: v(0.09, -0.47, -0.14),
    tip: v(-0.12, -0.32, -0.94),
    face: v(1, 0, 0),
    free: v(-0.09, -0.51, -0.06),
  }),
  serve: pose({
    hips: 0.89,
    lean: 0.08,
    turn: -0.25,
    wrist: v(0.15, -0.25, 0.03),
    tip: v(-0.3, -0.55, -0.78),
    face: v(0.2, -0.8, 0.5),
    free: v(0.08, -0.22, -0.4),
  }),
  won: pose({
    hips: 0.91,
    lean: -0.05,
    nod: 0.12,
    wrist: v(0.12, -0.44, -0.16),
    tip: v(0.05, -0.1, -0.99),
    face: v(1, 0, 0),
    free: v(0.02, 0.05, -0.3),
  }),
  lost: pose({
    hips: 0.875,
    lean: 0.36,
    nod: -0.55,
    wrist: v(0.05, -0.5, -0.12),
    tip: v(-0.1, -0.72, -0.68),
    face: v(1, 0, 0),
    free: v(-0.05, -0.52, -0.1),
  }),
  high: pose({
    hips: 0.86,
    lean: -0.04,
    turn: -0.8,
    wrist: v(0.26, 0.17, 0.05),
    tip: v(0.0, 0.92, 0.38),
    face: v(0.25, -0.35, 0.9),
    free: v(-0.13, 0.36, -0.3),
  }),
  fore: pose({
    hips: 0.785,
    lean: 0.42,
    turn: -0.3,
    wrist: v(0.2, -0.24, -0.3),
    tip: v(0.55, 0.05, -0.8),
    face: v(0.6, 0.1, 0.8),
    free: v(-0.28, -0.14, -0.2),
  }),
  hind: pose({
    hips: 0.785,
    lean: 0.42,
    turn: 0.45,
    wrist: v(-0.2, -0.2, -0.32),
    tip: v(-0.7, 0.2, -0.6),
    face: v(0.3, 0.1, -0.9),
    free: v(-0.2, -0.3, 0.05),
  }),
} satisfies Record<string, Pose>;
type PoseName = keyof typeof POSES;
const NAMES = Object.keys(POSES) as PoseName[];

/** Where the free hand holds the shuttlecock for a serve: from the middle of the feet, and which way the cork points. */
const HOLD = v(0.08, 1.02, -0.56);
const CORK = v(0.12, -0.9, 0.42).normalize();
/** From the wrist to the pinched feathers, and on to the end of the cork. */
const PINCH = 0.128;
const DANGLE = 0.085;

interface Foot {
  /** The ball of the foot, and how it's turned and tipped (heel up is above 0). */
  at: Vector3;
  was: Vector3;
  yaw: number;
  tip: number;
  /** -1 for the left foot and 1 for the right. */
  s: number;
  down: boolean;
  from: Vector3;
  fromYaw: number;
  fromTip: number;
  to: Vector3;
  toYaw: number;
  t: number;
  long: number;
  lift: number;
  /** When it landed last, or will land. */
  lands: number;
  /** Rides on a jump. */
  jump: boolean;
}
const foot = (s: number): Foot => ({
  at: v(s * 0.22, 0, -0.05),
  was: v(0, 0, 0),
  yaw: 0,
  tip: 0,
  s,
  down: true,
  from: v(0, 0, 0),
  fromYaw: 0,
  fromTip: 0,
  to: v(0, 0, 0),
  toYaw: 0,
  t: 0,
  long: 0.2,
  lift: 0,
  lands: -1,
  jump: false,
});

interface Swing {
  kind: ShotKind;
  style: Style;
  /** Seconds since it started, and when it meets the shuttlecock. */
  t: number;
  hit: number;
  at: [number, number, number, number, number];
  /** The same for the body, which starts moving to a low one sooner. */
  bodyAt: [number, number, number, number, number];
  contact: Vector3;
  out: Vector3;
  over: boolean;
  backhand: boolean;
  serve: boolean;
  /** The racket when it hits. */
  tip: Vector3;
  turn: Quaternion;
  wrist: Vector3;
  /** How much of a full wind-up there's time for. */
  full: number;
  /** The angles the racket goes through. */
  back: number;
  on: number;
  fast: number;
  whip: number;
  /** What everything did when the swing began. */
  start: { body: Reach; hips: number; speed: Reach; hand: Vector3; racket: Quaternion; free: Vector3; elbow: Vector3 };
  /** The body when it hits. */
  body: Reach;
  /** 0 to 1: how low and far it is, so how much of a lunge. */
  lunge: number;
  jump: boolean;
  took: boolean;
  /** Where the hand was from the shoulder when it hit, once that's over. */
  after: Vector3 | null;
}

/** A jump: when it leaves the floor, when it's at its best, and how high the hips are then. */
interface Jump {
  t: number;
  up: number;
  from: number;
  top: number;
  down: number;
}

const q0 = new Quaternion();
const q1 = new Quaternion();
const qx = new Quaternion();
const m0 = new Matrix4();
const a0 = new Vector3();
const a1 = new Vector3();
const a2 = new Vector3();
const a3 = new Vector3();
const pole = new Vector3();
const ax = new Vector3();
const az = new Vector3();
const UP = v(0, 1, 0);
const RIGHT = v(1, 0, 0);
const ONE = v(1, 1, 1);
const near = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** A turn from where the tip points and where the back of the hand faces. */
function grip(out: Quaternion, tip: Vector3, face: Vector3) {
  az.copy(face)
    .addScaledVector(tip, -face.dot(tip) / tip.lengthSq())
    .normalize();
  a3.copy(tip).normalize();
  ax.crossVectors(a3, az);
  return out.setFromRotationMatrix(m0.makeBasis(ax, a3, az));
}

export class Robot {
  readonly group = new Group();
  private readonly flip: number;
  private readonly calm = prefersReducedMotion() ? 0.35 : 1;
  private readonly look = bodyMaterial();
  private readonly bed = stringBed();
  private readonly body: SkinnedMesh;
  private readonly sheet: Mesh;
  private readonly joints: Record<Bone, Joint>;

  private clock = 0;
  private started = false;
  /** Where the game wants it, and where it is. */
  private readonly want = v(0, 0, 0);
  private readonly wantSpeed = v(0, 0, 0);
  private readonly mid = v(0, 0, 0);
  private readonly speed = v(0, 0, 0);
  private readonly push = v(0, 0, 0);
  private readonly before = v(0, 0, 0);
  private readonly eyes = v(0, 1.6, -5);
  private seen = false;
  private feeling: Mood = 'rest';
  private feelingFor = 0;
  private readonly weight = Object.fromEntries(NAMES.map((n) => [n, n === 'rest' ? 1 : 0])) as Record<PoseName, number>;
  private ready: 'high' | 'fore' | 'hind' | null = null;
  private readyFor = 0;
  /** The shot it's getting into place for, and the seconds until then. */
  private coming: Swing | null = null;
  private left = 9;
  private sure = false;
  /** How far it has sunk into that, and what it was, so it can come back up gently. */
  private sink = 0;
  private aimed: Swing | null = null;
  private readonly flight = v(0, 0, 0);
  private readonly saw = v(0, 1.6, -5);
  private readonly now = pose({});

  /** Hips (from the middle), chest turn and leans, and how fast those change. */
  private readonly frame: Reach = [0, 0.9, 0, 0, 0, 0];
  private readonly rate: Reach = [0, 0, 0, 0, 0, 0];
  private readonly last: Reach = [0, 0.9, 0, 0, 0, 0];
  private hipTurn = 0;
  private walkTurn = 0;
  private headYaw = 0;
  private headPitch = 0;
  private dip = 0;
  private dipSpeed = 0;
  private bounce = 0;
  private readonly feet = [foot(-1), foot(1)];
  private swinging: Swing | null = null;
  private jump: Jump | null = null;

  private readonly hipsAt = v(0, 0.9, 0);
  private readonly hipsQ = new Quaternion();
  private readonly chestAt = v(0, 0, 0);
  private readonly chestQ = new Quaternion();
  private readonly shoulder = v(0, 0, 0);
  private readonly hand = v(0, 0, 0); // racket wrist, from the shoulder
  private readonly free = v(0, 0, 0); // free wrist, from its shoulder
  private readonly elbow = v(0.5, -0.8, 0.2);
  private readonly racketQ = new Quaternion();
  private readonly middle = v(0, 0, 0);
  private readonly pinch = v(0, 1, -0.5);
  private holds = 0;
  /** For checks: how bent the joints are, and how far the arm fell short. */
  readonly gauge = { short: 0, kneeL: 0, kneeR: 0, elbowL: 0, elbowR: 0 };

  constructor(o: { accent: number; side: 1 | -1; tier: number }) {
    this.flip = o.side;
    const bones = BONES.map((name) => {
      const b = new Joint();
      b.name = name;
      return b;
    });
    this.joints = Object.fromEntries(bones.map((b) => [b.name, b])) as Record<Bone, Joint>;
    this.body = new SkinnedMesh(buildBody(o.accent, o.tier), this.look.material);
    this.body.bind(
      new Skeleton(
        bones,
        bones.map(() => new Matrix4()),
      ),
      new Matrix4(),
    );
    this.body.castShadow = true;
    this.body.receiveShadow = o.tier > 0;
    // Its bounds are worked out for the pose it was made in, and it's nearly always in view.
    this.body.frustumCulled = false;
    this.sheet = new Mesh(this.bed.geometry, this.bed.material);
    this.sheet.matrixAutoUpdate = false;
    this.sheet.frustumCulled = false;
    this.group.add(this.body, this.sheet);
    this.mid.set(0, 0, 3);
    this.want.copy(this.mid);
  }

  /** Every frame: where the middle of the feet is meant to be, and how fast it's going there. */
  move(x: number, z: number, vx: number, vz: number) {
    this.want.set(x * this.flip, 0, z * this.flip);
    this.wantSpeed.set(vx * this.flip, 0, vz * this.flip);
    if (!this.started || this.want.distanceTo(this.mid) > 2.5) this.place();
  }

  /** Puts it straight where it should be, both feet on the floor. */
  private place() {
    this.started = true;
    this.mid.copy(this.want);
    this.before.copy(this.wantSpeed);
    this.speed.copy(this.wantSpeed);
    for (const f of this.feet) {
      this.home(f, 0, f.at);
      f.down = true;
      f.jump = false;
      f.yaw = this.toes(f);
      f.lands = this.clock;
    }
  }

  watch(at: Vector3) {
    this.eyes.set(at.x * this.flip, at.y, at.z * this.flip);
    this.seen = true;
  }

  mood(m: Mood) {
    if (m === this.feeling) return;
    this.feeling = m;
    this.feelingFor = 0;
    if (m !== 'rally') this.ready = null;
  }

  /** The little split step, just before the other side hits. */
  hop() {
    if (this.jump || (this.swinging && this.swinging.t < this.swinging.hit) || this.speed.length() > 2.4) return;
    const high = 0.055 * mix(0.6, 1, this.calm);
    const up = Math.sqrt((2 * high) / G);
    this.leave({ t: 0, up, from: this.frame[1], top: this.frame[1] + high, down: up }, 0.05);
  }

  /**
   * Lift the racket early: a shot is coming about there. Call it every frame until the swing, and the lunge starts in
   * time too. How many `seconds` there are left is worked out from the shuttlecock it watches, unless you say. If it's
   * `sure` to be hit, it also takes off for a high one in time. Otherwise it waits for the swing.
   */
  prepare(contact: Vector3, seconds?: number, sure = false) {
    if (this.swinging && this.swinging.t < this.swinging.hit) return;
    const c = a0.set(contact.x * this.flip, contact.y, contact.z * this.flip);
    this.ready = c.y > 1.85 ? 'high' : c.x - this.mid.x < 0.15 ? 'hind' : 'fore';
    this.readyFor = 0;
    this.sure = sure;
    this.left = seconds ?? this.guess(c);
    if (this.left > 0.5) {
      this.coming = null;
      return;
    }
    const old = this.coming;
    if (old && old.contact.distanceToSquared(c) < 4e-4) {
      old.hit = old.t + this.left;
      return;
    }
    // A likely shot from there, to know how low and how far to go.
    const way = c.y > 1.8 ? v(0, 0, -1) : c.y > 1.2 ? v(0, 0.1, -1) : v(0, 0.75, -0.66);
    this.coming = this.plot(c.y > 1.8 ? 'clear' : c.y > 1.2 ? 'drive' : 'lift', c.clone(), way.normalize(), this.left);
    if (old) {
      this.coming.t = old.t;
      this.coming.hit = old.t + this.left;
    }
  }

  /** How long until the shuttlecock gets there: it slows down by a fifth with every metre. */
  private guess(c: Vector3) {
    const far = this.eyes.distanceTo(c);
    if (this.flight.lengthSq() < 1) return 9;
    if (far < 0.12) return 0.02;
    const closing = a1.subVectors(c, this.eyes).dot(this.flight) / far;
    if (closing < 1) return 9;
    return Math.max(0.02, (Math.exp(0.212 * far) - 1) / (0.212 * closing));
  }

  swing(kind: ShotKind, contact: Vector3, out: Vector3, seconds: number) {
    this.swinging = this.plot(
      kind,
      v(contact.x * this.flip, contact.y, contact.z * this.flip),
      v(out.x * this.flip, out.y, out.z * this.flip).normalize(),
      Math.max(seconds, 0.02),
    );
    if (this.jump) {
      // Already on the way up for it: carry on. A split step, or a jump for nothing, makes way for the shot.
      const j = this.jump;
      if (this.swinging.jump && j.top - j.from > 0.09 && j.t < j.up) this.swinging.took = true;
      else this.jump = null;
    }
    this.ready = this.coming = null;
  }

  /** Works out a whole swing: the grip, the timing and the body at the hit. */
  private plot(kind: ShotKind, c: Vector3, way: Vector3, hit: number): Swing {
    const style = STYLE[kind];
    const serve = kind === 'serve-short' || kind === 'serve-high';
    const ahead = this.ahead(hit, a0);
    const dx = c.x - ahead.x;
    const dz = c.z - ahead.z;
    const over = !serve && c.y > (kind === 'smash' || kind === 'clear' || kind === 'drop' ? 1.6 : 1.8);
    const backhand = !serve && !over && dx < 0.2;
    const low = 1 - smooth(0.45, 1.25, c.y);
    const far = Math.hypot(dx, dz);
    const whip = Math.min(style.whip, hit * 0.72);
    const full = clamp((hit - whip) / 0.16, 0.12, 1) * mix(0.55, 1, clamp(hit / 0.24));
    const swing: Swing = {
      kind,
      style,
      t: 0,
      hit,
      at: [0, Math.max(0.006, hit - whip), hit, hit + style.follow, hit + style.follow + style.recover],
      bodyAt: [0, 0, 0, 0, 0],
      contact: c,
      out: way,
      over,
      backhand,
      serve,
      tip: v(0, 1, 0),
      turn: new Quaternion(),
      wrist: v(0, 0, 0),
      full,
      // Low down there's less room behind the shot before the racket meets the floor.
      back: style.back * full * (backhand ? 0.75 : 1) * (over ? 1 : mix(0.5, 1, smooth(0.2, 1, c.y))),
      on: style.on,
      fast: 0,
      whip,
      start: {
        body: [...this.frame],
        hips: this.hipTurn,
        speed: [...this.rate],
        hand: this.hand.clone().applyQuaternion(q0.copy(this.chestQ).invert()),
        racket: this.racketQ.clone(),
        free: this.free.clone().applyQuaternion(q0),
        elbow: this.elbow.clone(),
      },
      body: [0, 0.88, 0, 0, 0, 0],
      lunge: over || serve ? 0 : clamp(Math.max(low * 0.85, smooth(0.7, 1.35, far))),
      jump: false,
      took: false,
      after: null,
    };
    swing.bodyAt = [...swing.at];
    if (!over) swing.bodyAt[1] = Math.max(swing.at[1], hit * 0.55);
    swing.fast = (style.snap * swing.back) / whip;
    this.choose(swing, ahead);
    this.solve(swing, ahead);
    swing.jump = swing.body[1] > TIPTOE;
    return swing;
  }

  /** Where the middle will be after `t`: it's usually slowing down by then. */
  private ahead(t: number, out: Vector3) {
    return out.copy(this.want).addScaledVector(this.wantSpeed, t * 0.6);
  }

  /** The body as it would like to be when it hits. */
  private easyBody(s: Swing, from: Vector3, out: Reach) {
    const dx = s.contact.x - from.x;
    const dz = s.contact.z - from.z;
    if (s.serve) {
      out[0] = 0;
      out[1] = 0.88;
      out[2] = 0;
      out[3] = -0.05;
      out[4] = 0.1;
      out[5] = 0;
    } else if (s.over) {
      out[0] = clamp(dx, -0.35, 0.35) * 0.3;
      out[1] = 0.915;
      out[2] = clamp(dz + 0.25, -0.3, 0.3) * 0.4;
      out[3] = 0.12 + clamp(-dx, 0, 0.5) * 0.3;
      out[4] = clamp(0.1 - dz * 0.15, -0.15, 0.3);
      out[5] = 0.14 + clamp(0.15 - dx, -0.3, 0.7) * 0.4;
    } else {
      const face = clamp(near(Math.atan2(-dx, -dz)), -1.5, 1.7);
      out[0] = dx * 0.28 * s.lunge;
      out[1] = mix(0.85, 0.63, 1 - smooth(0.2, 1.15, s.contact.y));
      out[2] = dz * 0.28 * s.lunge;
      out[3] = s.backhand ? clamp(face * 0.7 + 0.25, 0.1, 1.45) : clamp(face * 0.45, -0.85, 0.2);
      out[4] = mix(0.26, 0.72, 1 - smooth(0.2, 1.2, s.contact.y));
      out[5] = 0;
    }
  }

  /** Picks which way the racket points when it hits: across the way out, and comfortable for the arm. */
  private choose(s: Swing, from: Vector3) {
    const dx = s.contact.x - from.x;
    const low = 1 - smooth(0.5, 1.25, s.contact.y);
    const like = a1;
    if (s.serve) like.set(-0.15, -0.5, -0.8);
    else if (s.over) like.set(clamp(dx * 0.6, -0.7, 0.4) + 0.08, 1, -0.05);
    else {
      const wide = s.backhand ? clamp((0.2 - dx) / 0.9) : clamp((dx - 0.1) / 0.9);
      like.set((s.backhand ? -1 : 1) * mix(0.45, 0.95, wide), mix(0.3, -0.6, low), -mix(0.75, 0.2, wide));
    }
    like.normalize();
    this.easyBody(s, from, s.body);
    const shoulder = shoulderOf(s.body, a2).add(from);
    const e1 = v(0, 1, 0).addScaledVector(s.out, -s.out.y);
    if (e1.lengthSq() < 1e-3) e1.set(0, 0, -1).addScaledVector(s.out, s.out.z);
    e1.normalize();
    const e2 = new Vector3().crossVectors(s.out, e1);
    const tip = new Vector3();
    const wrist = new Vector3();
    let best = Infinity;
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      tip.copy(e1).multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
      wrist.copy(s.contact).addScaledVector(tip, -SIZE.racket);
      const d = wrist.distanceTo(shoulder);
      a3.subVectors(wrist, shoulder).divideScalar(d || 1);
      let bad = 1.8 * (1 - tip.dot(like)) + 2.2 * Math.max(0, d - 0.5) + 3 * Math.max(0, 0.27 - d);
      bad += 1.2 * Math.max(0, -tip.dot(a3) + 0.1);
      const inX = Math.abs(wrist.x - from.x - s.body[0]) / 0.25;
      const inZ = Math.abs(wrist.z - from.z - s.body[2]) / 0.21;
      if (wrist.y < 1.75) bad += 2 * Math.max(0, 1 - Math.max(inX, inZ));
      bad += 6 * Math.max(0, 0.09 - wrist.y);
      if (bad < best) {
        best = bad;
        s.tip.copy(tip);
        s.wrist.copy(wrist);
      }
    }
    // The palm goes with a forehand, and the back of the hand with a backhand.
    grip(
      s.turn,
      s.tip,
      a3
        .copy(s.out)
        .multiplyScalar(s.backhand ? 1 : -1)
        .clone(),
    );
  }

  private static readonly EASY = {
    over: [0.2, 0.42, 0.22, 0.25, 0.22, 0.4] as Reach,
    low: [0.42, 0.26, 0.42, 0.5, 0.42, 0.34] as Reach,
  };

  /** Works out the body when it hits, from where the middle of the feet will be. */
  private solve(s: Swing, from: Vector3) {
    this.easyBody(s, from, s.body);
    const b = s.body;
    a1.subVectors(s.wrist, from);
    const long = s.over ? 0.535 : 0.515;
    if (s.over) {
      if (s.kind === 'smash' && s.contact.y > 2.25 && s.hit > 0.2) b[1] = Math.max(b[1], 1.1);
      reach(
        b,
        a1,
        0.3,
        long,
        Robot.EASY.over,
        [-0.45, 0.66, -0.45, -0.5, -0.35, -0.2],
        [0.45, 1.75, 0.45, 0.8, 0.55, 0.62],
      );
    } else {
      reach(
        b,
        a1,
        0.26,
        long,
        Robot.EASY.low,
        [-1.05, LOWEST + 0.03, -1.05, -1.3, -0.1, -0.55],
        [1.05, 0.95, 1.05, 1.9, 1.08, 0.55],
      );
    }
    // Whatever is left has to come from the feet.
    const shoulder = shoulderOf(b, a2);
    const d = shoulder.distanceTo(a1);
    const most = ARM - 0.006;
    if (d > most) {
      a3.subVectors(a1, shoulder).multiplyScalar((d - most) / d);
      b[0] += a3.x;
      b[1] += a3.y;
      b[2] += a3.z;
      if (b[1] < LOWEST) {
        // Hips don't go through the floor. Go further out instead.
        b[1] = LOWEST;
        a3.subVectors(a1, shoulderOf(b, a2));
        const wide = Math.hypot(a3.x, a3.z);
        const can = Math.sqrt(Math.max(0, most * most - a3.y * a3.y));
        if (wide > can) {
          b[0] += (a3.x * (wide - can)) / wide;
          b[2] += (a3.z * (wide - can)) / wide;
        }
      }
    }
  }

  private leave(j: Jump, wider: number) {
    this.jump = j;
    for (const f of this.feet) {
      this.step(f, j.up - j.t + j.down + (f.s > 0 ? 0.0 : -0.012));
      f.jump = true;
      f.lift = 0.02;
      f.to.x += f.s * wider;
    }
  }

  private step(f: Foot, long: number) {
    f.down = false;
    f.jump = false;
    f.from.copy(f.at);
    f.fromYaw = f.yaw;
    f.fromTip = f.tip;
    f.t = 0;
    f.long = Math.max(0.07, long);
    f.lands = this.clock + f.long;
    f.toYaw = this.toes(f);
    this.home(f, f.long, f.to);
    const far = Math.hypot(f.to.x - f.at.x, f.to.z - f.at.z);
    f.lift = (mix(0.035, 0.1, clamp(far / 0.7)) + 0.09 * smooth(2, 5.5, this.speed.length())) * mix(0.3, 1, this.tall);
  }

  private toes(f: Foot) {
    const s = this.plan;
    if (s && this.lunging(s)) {
      const way = near(Math.atan2(-(s.contact.x - this.mid.x), -(s.contact.z - this.mid.z)));
      return f.s > 0 ? clamp(way, -1.7, 1.7) * 0.9 : this.hipTurn + 0.35;
    }
    return this.hipTurn - f.s * 0.2;
  }

  /** The shot the feet are busy with: this one, or the next. */
  private get plan() {
    const s = this.swinging;
    return s && (s.t < s.hit + 0.13 || !this.coming) ? s : this.coming;
  }

  /** Will it take off for this before the swing starts? */
  private leaping(s: Swing) {
    return this.sure && s.over && s.body[1] > TIPTOE && s.body[1] < 1.4 && Math.hypot(s.body[0], s.body[2]) < 0.5;
  }

  private lunging(s: Swing) {
    return s.lunge > 0.25 && s.t > s.hit - 0.42 && s.t < s.hit + 0.13;
  }

  /** Where the ball of a foot belongs after `t` seconds. */
  private home(f: Foot, t: number, out: Vector3) {
    const s = this.plan;
    const fast = this.speed.length();
    const moving = smooth(0.5, 3, fast);
    if (s && (this.lunging(s) || (s.over && s.t < s.hit + 0.05))) {
      // Where it all is when the foot lands, or at the hit if that's sooner.
      const left = Math.max(0, s.hit - s.t);
      const then = Math.min(t, left);
      const w = clamp((s.t + then) / (s.hit * 0.9));
      this.ahead(then, out);
      const bx = s.body[0] * w;
      const bz = s.body[2] * w;
      if (s.over) {
        const c = Math.cos(this.hipTurn);
        const n = Math.sin(this.hipTurn);
        const x = f.s * 0.17;
        const z = f.s * 0.1 - 0.05;
        out.x += bx * 0.9 + x * c + z * n;
        out.z += bz * 0.9 - x * n + z * c;
        return out;
      }
      const dx = s.contact.x - out.x;
      const dz = s.contact.z - out.z;
      const far = Math.hypot(dx, dz) || 1;
      if (f.s > 0) {
        // The racket leg goes out under the shot, knee over the ankle.
        const go = mix(0.16, 0.5, s.lunge) * w;
        out.x += bx + (dx / far) * go + 0.07 * (-dz / far);
        out.z += bz + (dz / far) * go + 0.07 * (dx / far);
      } else {
        const go = mix(0.2, 0.56, s.lunge) * mix(0.5, 1, w);
        out.x += bx - (dx / far) * go - 0.08 * (-dz / far);
        out.z += bz - (dz / far) * go - 0.08 * (dx / far);
        // Stay where you are if that's near enough.
        const off = Math.hypot(f.at.x - out.x, f.at.z - out.z);
        const slack = 0.24;
        if (f.down && off > 0) {
          const k = Math.min(1, slack / off);
          out.x += (f.at.x - out.x) * k;
          out.z += (f.at.z - out.z) * k;
        }
      }
      return out;
    }
    const wide = mix(
      mix(0.265, 0.17, this.weight.rest + this.weight.won + this.weight.lost + this.weight.serve),
      0.13,
      moving,
    );
    const c = Math.cos(this.hipTurn);
    const n = Math.sin(this.hipTurn);
    const x = f.s * wide;
    const z = -0.053 - f.s * mix(0.06, 0, moving) + (this.weight.serve > 0.5 ? f.s * 0.12 : 0);
    out.copy(this.mid).addScaledVector(this.speed, t);
    out.x += x * c + z * n;
    out.z += -x * n + z * c;
    if (t > 0 && fast > 0.2) out.addScaledVector(this.speed, this.lead(fast) / fast);
    return out;
  }

  /** How far a foot falls behind before it lifts, and how far ahead it lands. */
  private lag(fast: number) {
    return mix(0.1, 0.43, smooth(0.2, 5.5, fast));
  }
  private lead(fast: number) {
    return mix(0.02, 0.38, smooth(0.2, 5.5, fast));
  }

  private walk(dt: number) {
    const fast = this.speed.length();
    const s = this.plan;
    const soon = s ? s.hit - s.t : Infinity;
    for (const f of this.feet) {
      if (f.down) continue;
      f.t += dt;
      f.was.copy(f.at);
      const j = this.jump;
      if (f.jump && j) {
        const air = j.up + Math.sqrt((2 * Math.max(0.01, j.top - LANDS)) / G) - j.t;
        f.long = Math.max(f.t + 0.001, f.t + air + (f.s > 0 ? 0 : -0.012));
      }
      const k = clamp(f.t / f.long);
      // The landing place follows the plan, less and less.
      if (k < 0.86) {
        this.home(f, f.jump ? (f.long - f.t) * 0.9 : f.long - f.t, a0);
        const grab = 1 - 2 ** (-dt / mix(0.02, 0.08, k));
        f.to.x += (a0.x - f.to.x) * grab;
        f.to.z += (a0.z - f.to.z) * grab;
        f.toYaw = near(f.toYaw + near(this.toes(f) - f.toYaw) * grab);
      }
      const g = f.jump ? mix(k, glide(k), 0.5) : mix(glide(k), k * k * (3 - 2 * k), 0.6);
      f.at.x = mix(f.from.x, f.to.x, g);
      f.at.z = mix(f.from.z, f.to.z, g);
      // Legs go round each other, not through each other: in front, if it's a close call.
      const other = this.feet[f.s < 0 ? 1 : 0];
      const ox = f.at.x - other.at.x - Math.sin(this.hipTurn) * 0.05;
      const oz = f.at.z - other.at.z - Math.cos(this.hipTurn) * 0.05;
      const apart = Math.hypot(ox, oz) || 1;
      const room = Math.max(0, 0.17 - apart) * Math.sin(Math.PI * k);
      f.at.x += (ox / apart) * room;
      f.at.z += (oz / apart) * room;
      // No foot is quicker than this.
      const go = Math.hypot(f.at.x - f.was.x, f.at.z - f.was.z);
      const most = (fast + (s ? 13 : 9)) * dt;
      if (go > most) {
        f.at.x = mix(f.was.x, f.at.x, most / go);
        f.at.z = mix(f.was.z, f.at.z, most / go);
      }
      const arch = 4 * k * (1 - k);
      f.at.y = f.lift * (arch + 0.35 * arch * (1 - 2 * k) * smooth(1.5, 5, fast));
      if (f.jump && this.jump)
        f.at.y +=
          Math.max(0, this.rise(this.jump) - this.jump.from) * (0.92 + 0.08 * (1 - arch)) * Math.min(1, arch * 3);
      f.yaw = f.fromYaw + near(f.toYaw - f.fromYaw) * glide(k);
      const kick = mix(0.2, 0.95, this.tall) * smooth(1.5, 5, fast) * Math.sin(Math.PI * Math.min(1, k * 1.35)) ** 1.5;
      const point = f.jump
        ? 0.6 * Math.sin(Math.PI * k) * clamp(((this.jump?.top ?? 0) - (this.jump?.from ?? 0)) / 0.2)
        : 0;
      const heel = s && this.lunging(s) && f.s > 0 ? -0.32 * Math.sin(Math.PI * clamp((k - 0.35) / 0.65)) : 0;
      f.tip = f.fromTip * (1 - glide(k * 2)) + kick + point + heel;
      if (k >= 1) {
        f.down = true;
        f.jump = false;
        f.at.y = 0;
        f.lands = this.clock;
        this.dipSpeed += 0.22 * smooth(1, 5, fast) * this.calm;
      }
    }
    if (this.jump) return;
    // Who has to go next?
    let next: Foot | null = null;
    let most = 0;
    for (const f of this.feet) {
      if (!f.down) continue;
      this.home(f, 0, a0);
      const ex = a0.x - f.at.x;
      const ez = a0.z - f.at.z;
      const off = Math.hypot(ex, ez);
      const plan = s && soon > -0.05 && (this.lunging(s) || s.over);
      const behind = fast > 0.35 && !plan ? (ex * this.speed.x + ez * this.speed.z) / fast : off;
      const room = plan ? 0.09 : fast > 0.35 ? this.lag(fast) : 0.075;
      const twisted = Math.abs(near(this.toes(f) - f.yaw)) > 0.6 ? 0.5 : 0;
      const need = Math.max(behind / room, off / (this.lag(fast) + 0.2)) + twisted;
      const other = this.feet[f.s < 0 ? 1 : 0];
      const alone = !other.down;
      // At a run both feet are off the floor for a moment. Otherwise one waits for the other, unless it's stretched.
      if (alone && !(fast > 2 && other.t / other.long > 0.45) && need < 2.2 && !(plan && f.s > 0 && soon < 0.3))
        continue;
      if (this.clock - f.lands < 0.05 && need < 2) continue;
      // Too late to move a foot before the hit: stand still for it.
      if (plan && soon < 0.07) continue;
      if (need > 1 && need > most) {
        most = need;
        next = f;
      }
    }
    if (!next) return;
    const other = this.feet[next.s < 0 ? 1 : 0];
    const swingTime = mix(0.24, 0.27, smooth(1, 6, fast));
    const half = ((this.lag(fast) + this.lead(fast)) / Math.max(fast, 0.8) + swingTime) / 2;
    let long = fast > 0.8 ? clamp(other.lands + half - this.clock, 0.17, 0.33) : 0.23;
    if (s && soon > 0 && (this.lunging(s) || s.over)) {
      // Land just in time to hit.
      long = next.s > 0 ? clamp(soon * 0.94, 0.08, 0.36) : clamp(soon * 0.6, 0.08, 0.24);
    }
    this.step(next, long);
  }

  /** How high the hips are in a jump. */
  private rise(j: Jump) {
    if (j.t < j.up) return hermite(j.from, (2 * (j.top - j.from)) / j.up, j.top, 0, j.up, j.t);
    const t = j.t - j.up;
    return j.top - 0.5 * G * t * t;
  }

  update(step: number) {
    let left = Math.min(step, 2);
    if (left > 1e-4) {
      a0.subVectors(this.eyes, this.saw).divideScalar(left);
      if (a0.lengthSq() < 1e4) this.flight.lerp(a0, 0.5);
      this.saw.copy(this.eyes);
    }
    // Long frames are cut up, so a slow machine sees the same steps.
    while (left > 1e-7) {
      const dt = Math.min(left, 1 / 50);
      left -= dt;
      this.advance(dt);
    }
    this.write();
  }

  private advance(dt: number) {
    this.clock += dt;
    this.feelingFor += dt;
    this.readyFor += dt;
    if (this.readyFor > 1.4) this.ready = null;
    if (this.coming) {
      this.coming.t += dt;
      this.left -= dt;
      if (this.readyFor > 0.12) this.coming = null;
    }
    this.tall = smooth(0.58, 0.8, this.frame[1]);

    // The middle of the body follows the game closely, but never with a jerk.
    this.mid.addScaledVector(this.wantSpeed, dt);
    this.mid.x = ease(this.mid.x, this.want.x, 0.03, dt);
    this.mid.z = ease(this.mid.z, this.want.z, 0.03, dt);
    this.speed.x = ease(this.speed.x, this.wantSpeed.x, 0.035, dt);
    this.speed.z = ease(this.speed.z, this.wantSpeed.z, 0.035, dt);
    a0.subVectors(this.speed, this.before).divideScalar(dt);
    this.before.copy(this.speed);
    this.push.x = ease(this.push.x, clamp(a0.x, -14, 14), 0.05, dt);
    this.push.z = ease(this.push.z, clamp(a0.z, -14, 14), 0.05, dt);
    const fast = this.speed.length();

    const s = this.swinging;
    if (s) {
      s.t += dt;
      if (s.t >= s.at[4]) this.swinging = null;
    }

    // Stand like this now.
    const busy = this.swinging !== null;
    const goal: PoseName = this.ready && this.feeling === 'rally' ? this.ready : this.feeling;
    let sum = 0;
    for (const n of NAMES) {
      this.weight[n] = ease(
        this.weight[n],
        n === goal ? 1 : 0,
        goal === 'high' || goal === 'fore' || goal === 'hind' ? 0.055 : 0.09,
        dt,
      );
      sum += this.weight[n];
    }
    const p = this.now;
    p.hips = p.lean = p.turn = p.nod = 0;
    for (const x of [p.wrist, p.tip, p.face, p.free]) x.set(0, 0, 0);
    for (const n of NAMES) {
      const w = this.weight[n] / sum;
      if (w < 1e-4) continue;
      const o = POSES[n];
      p.hips += o.hips * w;
      p.lean += o.lean * w;
      p.turn += o.turn * w;
      p.nod += o.nod * w;
      p.wrist.addScaledVector(o.wrist, w);
      p.tip.addScaledVector(o.tip, w);
      p.face.addScaledVector(o.face, w);
      p.free.addScaledVector(o.free, w);
    }

    // Turn a bit towards where you run. Backwards, the racket side goes first.
    const side = this.speed.x;
    const back = this.speed.z;
    const wantTurn =
      fast > 0.4 ? clamp(-side * 0.13 * (back > 0.5 ? 0.5 : 1), -0.75, 0.75) - 0.85 * smooth(1.2, 4, back) : 0;
    this.walkTurn = ease(this.walkTurn, wantTurn, 0.09, dt);

    this.carry(dt, busy, fast);
    this.walk(dt);
    this.stand(dt);
    this.arms(dt);
  }

  /** The hips and chest. */
  private carry(dt: number, busy: boolean, fast: number) {
    const p = this.now;
    const s = busy ? this.swinging : null;
    // Bouncing on the toes while waiting, and with every step while running.
    const waiting =
      (this.weight.rally + this.weight.fore + this.weight.hind) * (1 - smooth(0.3, 1.5, fast)) * (s ? 0 : 1);
    this.bounce = ease(this.bounce, waiting, 0.12, dt);
    const since = this.clock - Math.max(...this.feet.map((f) => (f.down ? f.lands : -1)));
    const run = smooth(1.5, 5, fast) * 0.02 * Math.sin(clamp(since / 0.24) * Math.PI * 2 - 1.9) * this.calm;
    this.dipSpeed += (-this.dip * 260 - this.dipSpeed * 24) * dt;
    this.dip += this.dipSpeed * dt;

    const rest: Reach = [
      0,
      p.hips - 0.035 * smooth(1, 5.5, fast) + run + this.bounce * 0.013 * this.calm * Math.sin(this.clock * 11.5),
      0.02,
      p.turn + this.walkTurn * 0.55 - this.stride * 0.16,
      p.lean + clamp(-this.push.z * 0.018 - this.speed.z * 0.04, -0.3, 0.4),
      clamp(-this.push.x * 0.016 - this.speed.x * 0.012, -0.24, 0.24),
    ];
    let restHips = this.walkTurn + p.turn * 0.55;
    if (this.coming) this.aimed = this.coming;
    this.sink = ease(this.sink, this.coming ? 0.75 * smooth(0.45, 0.1, this.left) : 0, 0.045, dt);
    const next = this.aimed;
    if (next && this.sink > 0.004) {
      // Sink and reach towards the next shot before the swing itself, or the last tenth of a second would be a jerk.
      // Once it's off, it only has to come back up from where it was.
      if (next === this.coming) {
        this.solve(next, this.ahead(Math.max(0, this.left), a0));
        next.body[0] = clamp(next.body[0], -0.8, 0.8);
        next.body[2] = clamp(next.body[2], -0.8, 0.8);
      }
      const w = this.sink;
      for (let i = 0; i < (next.over ? 3 : 6); i++)
        rest[i] = mix(rest[i], i === 1 ? (this.leaping(next) ? 0.8 : Math.min(next.body[1], 0.955)) : next.body[i], w);
      if (!next.over) restHips = mix(restHips, next.body[3] * SHARE.yaw, w);
    }
    const b = this.frame;
    if (s) {
      // Near the hit, reckon with where the middle really is, not where it was going to be.
      // After it the body only has to come back, however far away the spot is by then.
      if (!s.after) {
        this.ahead(Math.max(0, s.hit - s.t), a0).lerp(this.mid, smooth(s.hit - 0.14, s.hit - 0.005, s.t));
        this.solve(s, a0);
      }
      const w = s.style.twist;
      const wind: Reach = [...s.body];
      const on: Reach = [...s.body];
      const f = s.full;
      if (s.over) {
        wind[1] = Math.min(s.body[1], 0.86) - (s.jump ? 0.07 : 0.02);
        wind[2] = s.body[2] + 0.06;
        wind[3] = mix(s.body[3], -1.12 * mix(0.75, 1, w), f);
        wind[4] = mix(s.body[4], -0.14, f);
        wind[5] = mix(s.body[5], -0.08, f);
        on[1] = 0.85;
        on[2] = s.body[2] - 0.1 * w;
        on[0] *= 0.7;
        on[3] = s.body[3] + 0.55 * w;
        on[4] = s.body[4] + 0.4 * w;
        on[5] *= 0.55;
      } else {
        const sign = s.backhand ? 1 : -1;
        wind[3] += sign * 0.55 * w * f;
        wind[4] += 0.05;
        wind[1] += 0.03;
        wind[0] *= 0.55;
        wind[2] *= 0.55;
        on[3] -= sign * 0.45 * w;
        on[4] -= s.kind === 'lift' || s.serve ? 0.1 : 0;
        on[1] += 0.02;
      }
      const all = [0, 0, 0, 0, 0];
      for (let i = 0; i < 6; i++) {
        all[0] = s.start.body[i];
        all[1] = wind[i];
        all[2] = s.body[i];
        all[3] = on[i];
        all[4] = rest[i];
        b[i] = track(s.bodyAt, all, clamp(s.start.speed[i], -6, 6), s.t);
      }
      const turnAt = (chest: number, k: number) => chest * k;
      this.hipTurn = track(
        s.bodyAt,
        [s.start.hips, turnAt(wind[3], 0.62), turnAt(s.body[3], SHARE.yaw), turnAt(on[3], 0.5), restHips],
        0,
        s.t,
      );
      // Take off in time to be at the top for the hit.
      if (s.jump && !s.took) {
        const up = Math.min(Math.sqrt((2 * Math.max(0.05, s.body[1] - 0.9)) / G), s.hit * 0.75);
        if (s.t >= s.hit - up) {
          s.took = true;
          const rest1 = Math.max(0.05, s.body[1] - 0.86);
          this.leave({ t: s.t - (s.hit - up), up, from: b[1], top: s.body[1], down: Math.sqrt((2 * rest1) / G) }, 0.03);
        }
      }
    } else {
      for (let i = 0; i < 6; i++) b[i] = ease(b[i], rest[i], 0.05, dt);
      this.hipTurn = ease(this.hipTurn, restHips, 0.05, dt);
      if (next && next === this.coming && !this.jump && this.leaping(next)) {
        const up = Math.sqrt((2 * Math.max(0.05, next.body[1] - 0.88)) / G);
        const down = Math.sqrt((2 * Math.max(0.05, next.body[1] - 0.86)) / G);
        if (this.left <= up && this.left > 0.05)
          this.leave({ t: 0, up: this.left, from: b[1], top: next.body[1], down }, 0.03);
      }
    }
    if (this.jump) {
      const j = this.jump;
      if (s && s.took && s.t < s.hit) {
        j.top = s.body[1];
        j.t = j.up - (s.hit - s.t);
      } else j.t += dt;
      const plan = b[1];
      b[1] = this.rise(j);
      if (j.t >= j.up && b[1] <= LANDS) {
        // Landing: the knees take it.
        this.dipSpeed += Math.min(2.4, G * (j.t - j.up)) * 0.75;
        this.jump = null;
        this.landed = 1;
        this.above = b[1] - plan;
      }
    } else if (this.landed > 0) {
      this.landed = Math.max(0, this.landed - dt / 0.16);
      b[1] += this.above * glide(this.landed);
    }
    for (let i = 0; i < 6; i++) {
      this.rate[i] = (b[i] - this.last[i]) / dt;
      this.last[i] = b[i];
    }
  }
  private landed = 0;
  private above = 0;
  /** 0 in a deep lunge, 1 standing: from low down, feet skim the floor. */
  private tall = 1;
  /** How far the legs are apart in a run: 1 with the right one in front. */
  private stride = 0;

  /** Puts the hips where the legs can hold them, then bends the legs. */
  private stand(dt: number) {
    const b = this.frame;
    this.hipsAt.set(this.mid.x + b[0], b[1] - Math.max(-0.02, this.dip), this.mid.z + b[2]);
    stance(this.hipsQ, this.hipTurn, b[4] * SHARE.lean, b[5] * SHARE.lean);
    const s = this.swinging;
    // At the hit the hips must be just where the reach needs them.
    const free = s ? smooth(0, 0.08, Math.abs(s.t - s.hit)) : 1;
    if (!this.jump) {
      for (const f of this.feet) {
        if (!f.down) continue;
        // Heels come up when the leg is stretched, and while bouncing.
        const least =
          this.bounce * 0.1 * (1 + Math.sin(this.clock * 11.5)) * this.calm + (s && f.s < 0 ? 0.12 * s.lunge : 0);
        let tip = least;
        for (let i = 0; i < 14 && this.gap(f, tip) > LEG; i++) tip += 0.085;
        f.tip = tip > f.tip ? ease(f.tip, tip, 0.012, dt) : ease(f.tip, tip, 0.05, dt);
        if (tip > f.tip && this.gap(f, f.tip) > LEG) f.tip = tip;
        const over = this.gap(f, f.tip) - LEG;
        if (over > 0) this.hipsAt.y -= Math.min(0.12, over * 1.25, Math.max(0, this.hipsAt.y - 0.42)) * free;
      }
    }
    // A leg that's still too short has to let go of the floor, and trails along until it can stand again.
    for (const f of this.feet) {
      const over = this.gap(f, f.tip) - LEG;
      if (over <= 0) continue;
      if (f.down) this.step(f, 0.16);
      for (let i = 0; i < 6; i++) {
        const more = this.gap(f, f.tip) - LEG;
        if (more <= 0) break;
        const far = Math.hypot(a2.x - a1.x, a2.z - a1.z) || 1;
        const gx = ((a2.x - a1.x) / far) * more * 1.4;
        const gz = ((a2.z - a1.z) / far) * more * 1.4;
        f.at.x += gx;
        f.at.z += gz;
        if (f.t > f.long * 0.5) {
          f.to.x += gx;
          f.to.z += gz;
        }
        if (far < 0.05) f.at.y += more * 1.1;
      }
    }
    // And it stays low: a leg behind never swings up level with the hips.
    for (const f of this.feet) {
      if (f.down || this.jump) continue;
      this.gap(f, f.tip);
      const far = Math.hypot(a2.x - a1.x, a2.z - a1.z);
      const most = Math.max(0.12, (a2.y - a1.y) * 1.75);
      if (far <= most) continue;
      const drop = Math.min(f.at.y, (far - most) / 1.75);
      f.at.y -= drop;
      const pull = Math.max(0, far - most - drop * 1.75) / far;
      f.at.x += (a2.x - a1.x) * pull;
      f.at.z += (a2.z - a1.z) * pull;
    }
    stance(this.chestQ, b[3], b[4], b[5]);
    this.chestAt.set(0, SIZE.waist, 0).applyQuaternion(this.hipsQ).add(this.hipsAt);
    this.shoulder
      .set(SIZE.shoulder.x, SIZE.shoulder.y - 0.02 * this.weight.lost, SIZE.shoulder.z)
      .applyQuaternion(this.chestQ)
      .add(this.chestAt);
  }

  /** From the hip to the ankle, if the foot is tipped this far. */
  private gap(f: Foot, tip: number) {
    this.ankle(f, tip, a1);
    a2.set(f.s * SIZE.hip, 0, 0)
      .applyQuaternion(this.hipsQ)
      .add(this.hipsAt);
    return a1.distanceTo(a2);
  }

  private ankle(f: Foot, tip: number, out: Vector3) {
    const c = Math.cos(tip);
    const n = Math.sin(tip);
    const up = SIZE.ankleUp * c + SIZE.ankleBack * n;
    const back = SIZE.ankleBack * c - SIZE.ankleUp * n;
    // The toes or the heel would go through the floor.
    const under = tip > 0 ? Math.max(0, 0.087 * n - 0.01) : 0.19 * -n;
    out.set(f.at.x + Math.sin(f.yaw) * back, f.at.y + up + under, f.at.z + Math.cos(f.yaw) * back);
    return out;
  }

  /** Both hands, the racket and the head. */
  private arms(dt: number) {
    const p = this.now;
    const s = this.swinging;
    const wristRest = a0.copy(p.wrist);
    // While running, the arms swing against the legs.
    const c = Math.cos(this.hipTurn);
    const n = Math.sin(this.hipTurn);
    const [l, r] = this.feet;
    const stride = this.stride;
    this.stride =
      clamp(((l.at.x - r.at.x) * n + (l.at.z - r.at.z) * c) * 1.2, -1, 1) * smooth(1.2, 5, this.speed.length());
    wristRest.z += stride * 0.1;
    const freeRest = a1.copy(p.free);
    freeRest.z -= stride * 0.27;
    freeRest.y -= Math.abs(stride) * 0.04;
    if (this.weight.won > 0.01) {
      // A small fist pump, twice.
      const beat =
        clamp(this.feelingFor / 0.9) < 1 ? Math.sin(this.feelingFor * 14) * Math.exp(-this.feelingFor * 1.6) : 0;
      freeRest.y += beat * 0.2 * this.weight.won;
      freeRest.z += beat * 0.03 * this.weight.won;
    }
    grip(q1, p.tip, p.face);
    q1.premultiply(this.chestQ);
    const poleRest = a2.set(0.55, -0.75, 0.3).applyQuaternion(this.chestQ);

    if (!s) {
      const k = 1 - 2 ** (-dt / 0.03);
      wristRest.applyQuaternion(this.chestQ);
      this.hand.lerp(wristRest, k);
      this.racketQ.slerp(q1, k);
      this.elbow.lerp(poleRest, k);
      freeRest.applyQuaternion(this.chestQ);
      this.free.lerp(freeRest, k);
    } else {
      const f = s.full;
      const before = s.t < s.hit;
      const hit = v(0, 0, 0).subVectors(s.wrist, this.shoulder);
      if (s.after) hit.copy(s.after);
      else if (s.t > s.hit) s.after = hit.clone();
      const wind = v(0, 0, 0);
      const on = v(0, 0, 0);
      const elbow = v(0, 0, 0);
      if (s.over) {
        wind.set(0.29, 0.13, 0.12).applyQuaternion(this.chestQ);
        wind.lerpVectors(hit, wind, f);
        if (s.kind === 'drop' || s.kind === 'kill')
          on.copy(hit)
            .addScaledVector(s.out, s.style.push)
            .add(v(-0.03, -0.1, 0));
        else on.set(-0.27, -0.27, -0.3).applyQuaternion(this.chestQ);
        elbow.set(0.95, before ? -0.05 : -0.35, before ? 0.1 : -0.25).applyQuaternion(this.chestQ);
      } else {
        wind.copy(hit).addScaledVector(s.out, -s.style.draw * f);
        // Round the outside of the body, not through it.
        a3.set((s.backhand ? -0.04 : 0.13) * f, s.kind === 'lift' || s.serve ? -0.04 : 0, s.backhand ? -0.06 * f : 0);
        wind.add(a3.applyQuaternion(this.chestQ));
        on.copy(hit).addScaledVector(s.out, s.style.push);
        if (s.kind === 'lift' || s.kind === 'serve-high') on.add(v(s.backhand ? 0.16 : -0.18, 0.16, -0.12));
        elbow
          .set(s.backhand ? 0.75 : 0.5, s.backhand ? 0.05 : -0.7, s.backhand ? -0.35 : 0.5)
          .applyQuaternion(this.chestQ);
      }
      for (const x of [wind, on]) x.setLength(clamp(x.length(), 0.24, 0.535));
      const first = v(0, 0, 0).copy(s.start.hand).applyQuaternion(this.chestQ);
      const rest = wristRest.applyQuaternion(this.chestQ);
      for (const i of ['x', 'y', 'z'] as const)
        this.hand[i] = track(s.at, [first[i], wind[i], hit[i], on[i], rest[i]], 0, s.t);

      // The racket turns about one line through the hit, slowly at first and fastest at the shuttlecock.
      const t = s.t - s.hit;
      const stop = (2.6 * s.on) / s.fast;
      let a: number;
      if (t < -s.whip) a = -s.back;
      else if (t < 0) a = hermite(-s.back, 0, 0, s.fast, s.whip, t + s.whip);
      else a = t < stop ? hermite(0, s.fast, s.on, 0, stop, t) : s.on;
      const sign = s.backhand ? 1 : -1;
      q0.copy(s.turn).multiply(qx.setFromAxisAngle(RIGHT, a * sign));
      // The forearm rolls over through an overhead shot.
      const roll = s.over ? clamp(t / 0.12, -1, 1) * 0.7 * s.style.twist * f : 0;
      if (roll) q0.multiply(qx.setFromAxisAngle(UP, roll));
      const come = glide(s.t / Math.max(0.01, s.hit - s.whip * 0.45));
      this.racketQ.copy(s.start.racket).slerp(q0, come);
      const leave = glide((s.t - s.at[3] + 0.06) / (s.style.recover * 0.85));
      if (leave > 0) this.racketQ.slerp(q1, leave);

      this.elbow.copy(s.start.elbow).lerp(elbow, glide(s.t / Math.max(0.02, s.hit * 0.7)));
      this.elbow.lerp(poleRest, leave);

      // The free arm points up at a high one, then tucks in. For a low one it stretches out behind.
      const freeFirst = v(0, 0, 0).copy(s.start.free);
      const far = s.lunge;
      const fw = s.over ? v(-0.14, 0.37, -0.32) : v(mix(-0.2, -0.3, far), -0.12, mix(-0.28, 0.0, far));
      const fh = s.over
        ? v(-0.08, -0.12, -0.24)
        : v(mix(-0.2, -0.36, far), mix(-0.2, 0.06, far), mix(-0.25, 0.33, far));
      const fo = s.over ? v(-0.24, -0.3, 0.12) : fh.clone().multiplyScalar(0.96);
      fw.lerpVectors(freeFirst, fw, f);
      for (const i of ['x', 'y', 'z'] as const)
        this.free[i] = track(s.at, [freeFirst[i], fw[i], fh[i], fo[i], freeRest[i]], 0, s.t);
      this.free.applyQuaternion(this.chestQ);
    }

    const loose = s ? smooth(0, 0.06, Math.abs(s.t - s.hit)) : 1;
    this.clear(this.hand, this.shoulder, loose);
    this.clear(this.free, null, 1);

    // The racket: from the wrist to the middle of the strings.
    a3.copy(this.shoulder).add(this.hand);
    this.elbowR.copy(this.elbow);
    this.gauge.short = limb(this.shoulder, a3, SIZE.upper, SIZE.fore, this.elbow, this.elbowR);
    // An elbow in the ribs turns outwards.
    a0.copy(this.elbowR).sub(this.chestAt).applyQuaternion(q0.copy(this.chestQ).invert());
    const deep =
      (1 - Math.min(1, Math.hypot(a0.x / 0.24, a0.z / 0.18))) *
      smooth(-0.2, -0.05, a0.y) *
      (1 - smooth(0.36, 0.44, a0.y));
    if (deep > 0) {
      this.elbow.normalize().add(a1.set(4 * deep, 0, (a0.z < 0 ? -3 : 3) * deep).applyQuaternion(this.chestQ));
      limb(this.shoulder, a3, SIZE.upper, SIZE.fore, this.elbow, this.elbowR);
    }
    this.wristR.copy(a3);
    this.middle.set(0, SIZE.racket, 0).applyQuaternion(this.racketQ).add(a3);

    // The free hand holds the shuttlecock out for a serve, and takes it to where it's hit.
    const holding = this.feeling === 'serve' || (s?.serve && s.t < s.hit + 0.02);
    this.holds = ease(this.holds, holding && !(s?.serve && s.t > s.hit + 0.02) ? 1 : 0, 0.07, dt);
    this.shoulderL
      .set(-SIZE.shoulder.x, SIZE.shoulder.y - 0.02 * this.weight.lost, SIZE.shoulder.z)
      .applyQuaternion(this.chestQ)
      .add(this.chestAt);
    this.wristL.copy(this.shoulderL).add(this.free);
    this.handL
      .copy(this.free)
      .normalize()
      .lerp(a0.set(0, -1, -0.4).applyQuaternion(this.chestQ), 0.25)
      .normalize();
    if (this.holds > 1e-3) {
      const cork = v(0, 0, 0).copy(HOLD).add(this.mid);
      cork.y += this.frame[1] - 0.89;
      if (s?.serve) cork.lerp(s.contact, glide(s.t / (s.hit * 0.9)));
      const way = v(0.45, -0.35, -0.82).normalize();
      const wrist = cork.addScaledVector(CORK, -DANGLE).addScaledVector(way, -PINCH);
      this.wristL.lerp(wrist, glide(this.holds));
      this.handL.lerp(way, glide(this.holds)).normalize();
    }
    pole.set(-0.7, -0.65, 0.25).applyQuaternion(this.chestQ);
    limb(this.shoulderL, this.wristL, SIZE.upper, SIZE.fore, pole, this.elbowL);
    this.pinch.copy(this.wristL).addScaledVector(this.handL, PINCH).addScaledVector(CORK, DANGLE);

    // The head follows the shuttlecock.
    a0.set(0, SIZE.neck + 0.2, 0)
      .applyQuaternion(this.chestQ)
      .add(this.chestAt);
    let yaw = this.frame[3];
    let pitch = 0;
    if (this.seen) {
      a1.subVectors(this.eyes, a0);
      yaw = Math.atan2(-a1.x, -a1.z);
      pitch = Math.atan2(a1.y, Math.hypot(a1.x, a1.z));
    }
    const calmly = this.weight.lost + this.weight.won * 0.5;
    yaw = mix(yaw, this.frame[3], clamp(calmly));
    pitch = mix(pitch, 0, clamp(calmly)) + p.nod;
    yaw = this.frame[3] + clamp(near(yaw - this.frame[3]), -1.25, 1.25);
    this.headYaw += near(yaw - this.headYaw) * (1 - 2 ** (-dt / 0.05));
    this.headPitch = ease(this.headPitch, clamp(pitch, -0.75, 0.85), 0.05, dt);
  }

  /** Pushes a hand out of the chest if it's in there. */
  private clear(hand: Vector3, shoulder: Vector3 | null, k: number) {
    q0.copy(this.chestQ).invert();
    a3.copy(hand).applyQuaternion(q0);
    const sx = shoulder ? SIZE.shoulder.x : -SIZE.shoulder.x;
    const x = a3.x + sx;
    const y = a3.y + SIZE.shoulder.y;
    const e = Math.hypot(x / 0.255, a3.z / 0.21);
    const high = smooth(-0.22, -0.08, y) * (1 - smooth(0.4, 0.5, y));
    if (e >= 1 || !high) return;
    const out = mix(1, 1 / Math.max(e, 0.25), high * k);
    a3.x = x * out - sx;
    a3.z *= out;
    hand.copy(a3).applyQuaternion(this.chestQ);
  }
  private readonly elbowR = v(0, 0, 0);
  private readonly wristR = v(0, 0, 0);
  private readonly shoulderL = v(0, 0, 0);
  private readonly elbowL = v(0, 0, 0);
  private readonly wristL = v(0, 0, 0);
  private readonly handL = v(0, -1, 0);

  /** Puts a bone somewhere, turning the far player round. */
  private put(name: Bone, at: Vector3, q: Quaternion) {
    const m = this.joints[name].matrixWorld.compose(at, q, ONE);
    if (this.flip < 0) {
      const e = m.elements;
      for (const i of [0, 4, 8, 12, 2, 6, 10, 14]) e[i] = -e[i];
    }
  }

  /** A part of a limb hangs from `from` towards `to`, with its front along `front`. */
  private hang(name: Bone, from: Vector3, to: Vector3, front: Vector3) {
    a3.subVectors(from, to).normalize();
    az.copy(front).multiplyScalar(-1).addScaledVector(a3, front.dot(a3));
    if (az.lengthSq() < 1e-5) az.set(0, 0, 1).addScaledVector(a3, -a3.z);
    az.normalize();
    ax.crossVectors(a3, az);
    this.put(name, from, q0.setFromRotationMatrix(m0.makeBasis(ax, a3, az)));
  }

  private write() {
    const b = this.frame;
    this.put('hips', this.hipsAt, this.hipsQ);
    q1.copy(this.hipsQ).slerp(this.chestQ, 0.5);
    this.put('waist', this.chestAt, q1);
    this.put('chest', this.chestAt, this.chestQ);
    const neck = a0.set(0, SIZE.neck, 0.004).applyQuaternion(this.chestQ).add(this.chestAt);
    const headQ = stance(new Quaternion(), this.headYaw, -this.headPitch, b[5] * 0.25);
    q1.copy(this.chestQ).slerp(headQ, 0.45);
    this.put('neck', neck, q1);
    a1.set(0, 0.055, 0).applyQuaternion(q1).add(neck);
    this.put('head', a1, headQ);

    for (const f of this.feet) {
      const L = f.s < 0;
      const hip = v(f.s * SIZE.hip, 0, 0)
        .applyQuaternion(this.hipsQ)
        .add(this.hipsAt);
      const ankle = this.ankle(f, f.tip, v(0, 0, 0));
      // Knees go over the toes, and a little out.
      const yaw = f.yaw + near(this.hipTurn - f.yaw) * 0.35 - f.s * 0.12;
      pole.set(-Math.sin(yaw), 0.15, -Math.cos(yaw));
      const knee = v(0, 0, 0);
      limb(hip, ankle, SIZE.thigh, SIZE.shin, pole, knee);
      const bent = HALF * 2 - knee.clone().sub(hip).angleTo(a0.copy(knee).sub(ankle));
      this.gauge[L ? 'kneeL' : 'kneeR'] = Math.PI - bent;
      this.hang(L ? 'thighL' : 'thighR', hip, knee, pole);
      this.hang(L ? 'shinL' : 'shinR', knee, ankle, pole);
      this.put(L ? 'footL' : 'footR', ankle, stance(q1, f.yaw, f.tip, 0));
    }

    pole.copy(this.elbow).negate();
    this.hang('upperR', this.shoulder, this.elbowR, pole);
    this.hang('foreR', this.elbowR, this.wristR, pole);
    this.put('racket', this.middle, this.racketQ);
    pole.set(0.7, 0.65, -0.25).applyQuaternion(this.chestQ);
    this.hang('upperL', this.shoulderL, this.elbowL, pole);
    this.hang('foreL', this.elbowL, this.wristL, pole);
    a1.copy(this.wristL).add(this.handL);
    this.hang('handL', this.wristL, a1, pole);
    this.gauge.elbowR = a0.copy(this.elbowR).sub(this.shoulder).angleTo(a1.copy(this.wristR).sub(this.elbowR));
    this.gauge.elbowL = a0.copy(this.elbowL).sub(this.shoulderL).angleTo(a1.copy(this.wristL).sub(this.elbowL));

    this.sheet.matrix.copy(this.joints.racket.matrixWorld);
    this.sheet.matrixWorldNeedsUpdate = true;
  }

  /** The middle of the strings, in the world. */
  strings(out: Vector3) {
    return out.set(this.middle.x * this.flip, this.middle.y, this.middle.z * this.flip);
  }

  /** The end of the cork the free hand holds for a serve, in the world. */
  holding(out: Vector3) {
    return out.set(this.pinch.x * this.flip, this.pinch.y, this.pinch.z * this.flip);
  }

  dispose() {
    this.group.removeFromParent();
    this.body.geometry.dispose();
    this.body.skeleton.dispose();
    this.look.material.dispose();
    this.bed.dispose();
  }
}
