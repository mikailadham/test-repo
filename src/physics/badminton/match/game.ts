/**
 * A badminton match, without the picture: who runs where, when the shuttlecock can be reached, what a hit does, and
 * whose point it is. Singles rules: rally points, serve from the right on an even score and from the left on an odd
 * one, win by two. `match.ts` shows it.
 */
import { clamp } from '../../engine/noise.ts';
import { think, type Level, LEVELS } from './computer.ts';
import { fitting, natural, play, track, wobble, type Kind, type Stroke } from './strokes.ts';

export const COURT = { half: 2.59, long: 6.7, short: 1.98 };
const DT = 1 / 120;

/** 0 is you, on the near side (z > 0). 1 is the computer. */
export type Side = 0 | 1;
const other = (s: Side): Side => (s === 0 ? 1 : 0);
/** Which way is "back" for each side. */
export const BACK = [1, -1] as const;

export interface Spot {
  x: number;
  z: number;
}
export type Phase = 'serve' | 'rally' | 'point' | 'over';
export type Grade = 'perfect' | 'good' | 'early' | 'late';
export type Reason = 'in' | 'out' | 'net' | 'short' | 'wrong';

export type Happening =
  /** The arm starts: the strings must be at `stroke.from` in `seconds`. */
  | { type: 'swing'; side: Side; stroke: Stroke; seconds: number }
  | { type: 'hit'; side: Side; stroke: Stroke; grade: Grade | null; rally: number }
  | { type: 'net'; side: Side; at: Spot & { y: number } }
  | { type: 'floor'; at: Spot }
  | { type: 'point'; to: Side; by: Side; reason: Reason; rally: number }
  | { type: 'serve'; side: Side }
  | { type: 'over'; winner: Side };

/** Where to meet it: when, where the shuttlecock is then, and where to stand. */
export interface Meeting {
  beat: number;
  at: Spot & { y: number };
  stand: Spot;
}

export interface Runner extends Spot {
  side: Side;
  vx: number;
  vz: number;
  goal: Spot;
  /** Seconds before they react to what was just hit. */
  wait: number;
  meet: Meeting | null;
  swing: { stroke: Stroke; at: number; grade: Grade | null } | null;
}

export interface Flying {
  by: Side;
  stroke: Stroke;
  points: Float32Array;
  beats: number;
  netAt: number;
  /** Beats since the hit. */
  beat: number;
  /** It ends in the net at this beat, or never. */
  stops: number;
}

export interface Wish {
  to: Spot;
  kind: Kind | 'auto';
  at: number;
}

/** How far from the best place to stand you can still hit it. */
export const REACH = 1.25;
/** From deciding to hitting, at the quickest. */
export const LEAD = 0.1;
/** The same for a serve. A whole number of beats. */
const SERVE = 39 * DT;
const YOU = { speed: 5.6, react: 0.12 };
const gauss = () => Math.sqrt(-2 * Math.log(Math.random() + 1e-9)) * Math.cos(Math.PI * 2 * Math.random());
const RAD = Math.PI / 180;

/** Where to stand to hit something at this place: beside it when it's low, under and behind it when it's high. */
export function standFor(side: Side, x: number, y: number, z: number): Spot {
  const b = BACK[side];
  const high = clamp((y - 1.4) / 0.9);
  const aside = 0.62 - 0.36 * high;
  return { x: x - b * aside, z: z + b * (0.42 - 0.12 * high) };
}

export class Game {
  time = 0;
  phase: Phase = 'serve';
  score: [number, number] = [0, 0];
  server: Side = 0;
  rally = 0;
  longest = 0;
  winner: Side | null = null;
  flying: Flying | null = null;
  wish: Wish | null = null;
  level: Level = LEVELS.medium;
  readonly runners: [Runner, Runner];
  private rest = 0;
  private readonly news: Happening[] = [];

  constructor(public to = 11) {
    const make = (side: Side): Runner => ({
      side,
      x: 0,
      z: BACK[side] * 3.9,
      vx: 0,
      vz: 0,
      goal: { x: 0, z: BACK[side] * 3.9 },
      wait: 0,
      meet: null,
      swing: null,
    });
    this.runners = [make(0), make(1)];
    this.lineUp();
  }

  /** What happened since the last look. */
  take(): Happening[] {
    return this.news.splice(0);
  }

  // ---- the score ------------------------------------------------------------------------------------

  /** The side of the court they serve from: +1 is the picture's right. */
  serveFrom(): 1 | -1 {
    const even = this.score[this.server] % 2 === 0;
    return (even ? 1 : -1) * BACK[this.server] > 0 ? 1 : -1;
  }
  private lineUp() {
    const s = this.server;
    const r = other(s);
    const x = this.serveFrom();
    this.runners[s].goal = { x: x * 0.55, z: BACK[s] * 2.5 };
    this.runners[r].goal = { x: -x * 1.15, z: BACK[r] * 3.7 };
    for (const p of this.runners) {
      p.meet = null;
      p.swing = null;
      p.wait = 0;
    }
  }
  private finish(to: Side, by: Side, reason: Reason) {
    this.phase = 'point';
    this.rest = 1.9;
    this.score[to]++;
    this.server = to;
    this.longest = Math.max(this.longest, this.rally);
    this.wish = null;
    this.news.push({ type: 'point', to, by, reason, rally: this.rally });
    const [a, b] = [this.score[to], this.score[other(to)]];
    // Two clear points, but it ends at 15 (or 30 in a long game) whatever happens.
    if ((a >= this.to && a - b >= 2) || a >= (this.to > 11 ? 30 : 15)) this.winner = to;
  }
  restart() {
    this.score = [0, 0];
    this.server = 0;
    this.rally = this.longest = 0;
    this.winner = null;
    this.flying = null;
    this.wish = null;
    this.phase = 'serve';
    this.rest = 0;
    this.lineUp();
    this.news.push({ type: 'serve', side: 0 });
  }

  // ---- you ------------------------------------------------------------------------------------------

  /** Your tap: where it should land, and which shot. Early taps wait for the shuttlecock. */
  tap(to: Spot, kind: Kind | 'auto' = 'auto') {
    if (this.phase === 'serve' && this.server === 0 && !this.runners[0].swing && this.settled(0)) {
      this.serve(
        0,
        to,
        kind === 'net' || kind === 'drop' ? 'serve-short' : kind === 'clear' || kind === 'lift' ? 'serve-high' : null,
      );
      return true;
    }
    if (this.phase !== 'rally' || this.flying?.by !== 1 || this.runners[0].swing) return false;
    // Nobody means to hit it out, so a tap past the line is pulled just inside it. Your aim can still be off.
    const z = -clamp(-to.z, 0.45, COURT.long - 0.15);
    this.wish = { to: { x: clamp(to.x, 0.12 - COURT.half, COURT.half - 0.12), z }, kind, at: this.time };
    return true;
  }
  private settled(side: Side) {
    const p = this.runners[side];
    return Math.hypot(p.goal.x - p.x, p.goal.z - p.z) < 0.35;
  }

  // ---- hitting --------------------------------------------------------------------------------------

  serve(side: Side, to: Spot, kind: 'serve-short' | 'serve-high' | null) {
    const p = this.runners[side];
    const b = BACK[side];
    const from = { x: p.x + b * 0.32, y: 0.98, z: p.z - b * 0.42 };
    const box = -this.serveFrom();
    const deep = Math.abs(to.z);
    const which = kind ?? (deep < 4 ? 'serve-short' : 'serve-high');
    // Into the box across from you, whatever you tapped: near its front line, or near its back.
    const x = box * clamp(Math.abs(to.x) * (Math.sign(to.x) === box ? 1 : 0.2), 0.3, COURT.half - 0.35);
    const z = -b * (which === 'serve-short' ? COURT.short + 0.3 : clamp(deep, 5.6, 6.35));
    const stroke = play(which, from, { x, z }) ?? play('serve-high', from, { x, z: -b * 6 });
    if (!stroke) return;
    const bad = side === 0 ? 0.35 : this.level.sloppy * 0.5;
    const s = wobble(stroke, gauss() * 0.4 * bad * RAD, gauss() * 0.01 * bad, gauss() * 0.7 * bad * RAD);
    p.swing = { stroke: s, at: this.time + SERVE, grade: null };
    this.news.push({ type: 'swing', side, stroke: s, seconds: SERVE });
  }

  private launch(side: Side, stroke: Stroke, grade: Grade | null) {
    const t = track(stroke);
    // A touch on the tape rolls over. Lower than that, and the net has it.
    const caught = stroke.spare < -0.025 && t.netAt > 0;
    this.flying = { by: side, stroke, ...t, beat: 0, stops: caught ? t.netAt : Infinity };
    this.rally++;
    this.wish = null;
    this.phase = 'rally';
    this.news.push({ type: 'hit', side, stroke, grade, rally: this.rally });
    const me = this.runners[side];
    me.swing = null;
    me.meet = null;
    // Back towards the middle, a little to the side it went.
    const deep = stroke.kind === 'net' ? 2.6 : stroke.kind === 'smash' || stroke.kind === 'kill' ? 3.4 : 3.9;
    me.goal = { x: clamp(stroke.lands.x * 0.16, -0.5, 0.5), z: BACK[side] * deep };
    me.wait = 0.16;
    const them = this.runners[other(side)];
    them.meet = null;
    them.wait = side === 0 ? this.level.react : YOU.react;
  }

  /** Where the shuttlecock will be this many beats from now. */
  ahead(beats: number): (Spot & { y: number }) | null {
    const f = this.flying;
    if (!f) return null;
    const i = f.beat + beats;
    if (i >= f.beats || i >= f.stops) return null;
    return { x: f.points[i * 3], y: f.points[i * 3 + 1], z: f.points[i * 3 + 2] };
  }

  /** Picks the best place to meet it that this player can get to in time. */
  private plan(p: Runner, top: number) {
    const f = this.flying!;
    const b = BACK[p.side];
    let best: Meeting | null = null;
    let most = -Infinity;
    for (let i = Math.max(f.beat + 8, f.netAt); i < Math.min(f.beats, f.stops); i += 2) {
      const [x, y, z] = [f.points[i * 3], f.points[i * 3 + 1], f.points[i * 3 + 2]];
      if (z * b < 0.22 || y > 2.78 || y < 0.14) continue;
      const stand = standFor(p.side, x, y, z);
      const far = Math.max(0, Math.hypot(stand.x - p.x, stand.z - p.z) - 0.25);
      const have = (i - f.beat) * DT - p.wait;
      const need = far / top + top / 32;
      const slack = have - (far < 0.1 ? 0 : need);
      if (slack < -REACH / top) continue;
      // High is good, and overhead is best. Being late, or right at the back, is not.
      const height = y > 2.2 ? 1.5 : y > 1.5 ? 0.9 + (y - 1.5) * 0.5 : y * 0.5;
      const score = height + Math.min(0, slack) * 4 - Math.max(0, z * b - 6.2) * 0.8 - (i - f.beat) * 0.0022;
      if (score > most) {
        most = score;
        best = { beat: i, at: { x, y, z }, stand };
      }
    }
    p.meet = best;
    if (best) p.goal = best.stand;
  }

  /** How stretched they'd be hitting it at `at` from where they'll stand, 0 to 1. Over 1 is out of reach. */
  stretch(p: Runner, at: Spot & { y: number }, seconds: number) {
    const stand = standFor(p.side, at.x, at.y, at.z);
    return Math.max(0, Math.hypot(stand.x - (p.x + p.vx * seconds), stand.z - (p.z + p.vz * seconds)) - 0.12) / REACH;
  }

  /** Is yours to hit right now? 0 to 1 on the way to the best moment, then back down. For the ring on the screen. */
  get closing() {
    const p = this.runners[0];
    const f = this.flying;
    if (!f || f.by !== 1 || !p.meet || p.swing || this.phase !== 'rally') return null;
    return (p.meet.beat - f.beat) * DT - LEAD;
  }

  private tryHit(p: Runner) {
    const w = this.wish;
    const f = this.flying!;
    if (!w || p.swing) return;
    const lead = Math.round(LEAD / DT);
    // An early tap waits for the best moment. A late one hits as soon as it can.
    if (p.meet && f.beat + lead < p.meet.beat) return;
    const at = this.ahead(lead);
    if (!at || at.z < 0.15 || at.y < 0.1 || at.y > 2.95) return;
    const pull = this.stretch(p, at, LEAD);
    if (pull > 1) return;
    const ideal = p.meet ? this.time + (p.meet.beat - f.beat) * DT - LEAD : this.time;
    const off = w.at - ideal;
    const grade: Grade =
      off < -0.45 ? 'early' : off < -0.13 ? 'good' : off < 0.09 ? 'perfect' : off < 0.24 ? 'good' : 'late';
    const kind = w.kind === 'auto' ? natural(at, w.to) : fitting(w.kind, at);
    const stroke = this.strike(at, w.to, kind, grade === 'perfect' ? 1.12 : grade === 'late' ? 0.85 : 1, pull);
    if (!stroke) return;
    const bad = { perfect: 0.25, good: 0.7, early: 0.95, late: 1.5 }[grade] * (1 + pull * 1.6);
    this.swing(p, stroke, bad, LEAD, grade);
  }

  /** The shot asked for, or the next best one that can be played from here. */
  strike(from: Spot & { y: number }, to: Spot, kind: Kind, power: number, pull: number): Stroke | null {
    // Stretched out, there's no weight behind it.
    const weak = pull > 0.55 ? 1 - (pull - 0.55) * 0.7 : 1;
    const order: Kind[] = [kind, fitting(kind, from), from.y > 1.3 ? 'drive' : 'lift', 'lift', 'clear', 'net'];
    for (const k of order) {
      const s = play(k, from, to, power * weak);
      if (s) return s;
    }
    return play('lift', from, { x: 0, z: -Math.sign(from.z) * 5 });
  }

  swing(p: Runner, stroke: Stroke, bad: number, seconds: number, grade: Grade | null) {
    // Touch shots go wrong by less, hammered ones by more.
    const touch = { net: 0.6, drop: 0.8, 'serve-short': 0.6 }[stroke.kind as string] ?? 1;
    const s = wobble(stroke, gauss() * 0.55 * bad * touch * RAD, gauss() * 0.016 * bad, gauss() * 1.1 * bad * RAD);
    p.swing = { stroke: s, at: this.time + seconds, grade };
    this.news.push({ type: 'swing', side: p.side, stroke: s, seconds });
  }

  // ---- the clock ------------------------------------------------------------------------------------

  private run(p: Runner, top: number) {
    p.wait = Math.max(0, p.wait - DT);
    const dx = p.goal.x - p.x;
    const dz = p.goal.z - p.z;
    const far = Math.hypot(dx, dz);
    const push = 17;
    // Fast enough to get there, slow enough to stop there.
    const want = p.wait > 0 || far < 0.02 ? 0 : Math.min(top, Math.sqrt(2 * push * 0.8 * far));
    const [wx, wz] = far > 1e-4 ? [(dx / far) * want, (dz / far) * want] : [0, 0];
    const change = Math.hypot(wx - p.vx, wz - p.vz);
    const most = Math.min(1, (push * DT) / Math.max(change, 1e-6));
    p.vx += (wx - p.vx) * most;
    p.vz += (wz - p.vz) * most;
    p.x = clamp(p.x + p.vx * DT, -3.6, 3.6);
    p.z = BACK[p.side] * clamp((p.z + p.vz * DT) * BACK[p.side], 0.42, 7.6);
  }

  step() {
    this.time += DT;
    const { runners } = this;
    const tops = [YOU.speed, this.level.speed];
    for (const p of runners) this.run(p, this.phase === 'rally' ? tops[p.side] : 2.6);

    if (this.phase === 'serve' && this.server === 1 && !runners[1].swing) {
      this.rest += DT;
      if (this.rest > 1.1 && this.settled(0) && this.settled(1)) {
        this.rest = 0;
        const deep = Math.random() < this.level.deepServe;
        this.serve(
          1,
          { x: this.serveFrom() * -(0.4 + Math.random() * 1.7), z: deep ? 6.2 : 2.3 },
          deep ? 'serve-high' : 'serve-short',
        );
      }
    }

    for (const p of runners)
      // Half a beat of slack: adding up beats leaves tiny rounding errors, and it must not go a beat late.
      if (p.swing && this.time >= p.swing.at - DT / 2) {
        const { stroke, grade } = p.swing;
        this.launch(p.side, stroke, grade);
      }

    if (this.phase === 'rally' && this.flying) this.fly(this.flying);
    else if (this.phase === 'point') {
      this.rest -= DT;
      if (this.rest <= 0) {
        this.flying = null;
        this.rally = 0;
        this.rest = 0;
        if (this.winner !== null) {
          this.phase = 'over';
          this.news.push({ type: 'over', winner: this.winner });
        } else {
          this.phase = 'serve';
          this.lineUp();
          this.news.push({ type: 'serve', side: this.server });
        }
      }
    }
  }

  private fly(f: Flying) {
    f.beat++;
    const p = this.runners[other(f.by)];
    const top = p.side === 0 ? YOU.speed : this.level.speed;
    if (p.wait <= 0 && !p.swing && (!p.meet || f.beat % 12 === 0)) {
      // Think again now and then: they may be further along, or later, than they thought.
      const before = p.meet;
      this.plan(p, top);
      if (!p.meet && before) p.meet = before;
      if (!p.meet) {
        // Can't get there, but run anyway.
        const l = f.stroke.lands;
        if (f.stops === Infinity) p.goal = standFor(p.side, l.x, 0.3, l.z);
      }
    }
    if (p.side === 0) this.tryHit(p);
    else if (p.meet && !p.swing) think(this, p, f);

    if (f.beat >= f.stops) {
      const i = Math.min(f.beats - 1, f.beat);
      this.news.push({ type: 'net', side: f.by, at: { x: f.points[i * 3], y: f.points[i * 3 + 1], z: 0 } });
      this.finish(other(f.by), f.by, 'net');
      return;
    }
    if (f.beat >= f.beats - 1) {
      const { lands, kind } = f.stroke;
      this.news.push({ type: 'floor', at: lands });
      const across = lands.z * BACK[f.by] < 0;
      const deep = Math.abs(lands.z);
      const inside = Math.abs(lands.x) <= COURT.half && deep <= COURT.long;
      const serving = kind === 'serve-short' || kind === 'serve-high';
      if (!across) this.finish(other(f.by), f.by, 'net');
      else if (serving && inside && deep < COURT.short) this.finish(other(f.by), f.by, 'short');
      else if (serving && inside && Math.sign(lands.x) !== -this.serveFrom()) this.finish(other(f.by), f.by, 'wrong');
      else if (inside) this.finish(f.by, f.by, 'in');
      else this.finish(other(f.by), f.by, 'out');
    }
  }

  /** Will it land out? What you'd call it, if you had perfect eyes. */
  goingOut(f: Flying) {
    const { lands } = f.stroke;
    return Math.max(Math.abs(lands.x) - COURT.half, Math.abs(lands.z) - COURT.long);
  }
}
