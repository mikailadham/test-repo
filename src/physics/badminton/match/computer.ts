/** The computer you play against. It sees what you see, moves no faster than its level allows, and makes mistakes. */
import { clamp } from '../../engine/noise.ts';
import { BACK, COURT, LEAD, type Flying, type Game, type Runner, type Spot } from './game.ts';
import { natural, type Kind } from './strokes.ts';

export interface Level {
  name: string;
  /** Metres a second, flat out. A good club player manages about 5. */
  speed: number;
  /** Seconds before it reacts to your hit. */
  react: number;
  /** How far off its shots go: 1 is about 20 cm. */
  sloppy: number;
  /** How hard it smashes, next to a normal smash. */
  power: number;
  /** How often it picks the best shot, and not just a shot. */
  wit: number;
  /** How often it smashes when it could. */
  attack: number;
  deepServe: number;
}

export const LEVELS: Record<'easy' | 'medium' | 'hard', Level> = {
  easy: { name: 'Easy', speed: 3.3, react: 0.4, sloppy: 1.8, power: 0.5, wit: 0.05, attack: 0.12, deepServe: 0.8 },
  medium: { name: 'Medium', speed: 4, react: 0.31, sloppy: 1.4, power: 0.72, wit: 0.4, attack: 0.36, deepServe: 0.5 },
  hard: { name: 'Hard', speed: 5.1, react: 0.2, sloppy: 0.86, power: 0.95, wit: 0.86, attack: 0.68, deepServe: 0.35 },
};

const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];

/** Runs every beat while the shuttlecock is on its way to the computer. Swings when it's time. */
export function think(game: Game, p: Runner, f: Flying) {
  const { level } = game;
  const lead = Math.round(LEAD / (1 / 120));
  if (!p.meet || f.beat + lead < p.meet.beat) return;
  // Leave it if it's clearly going out. It judges that about as well as it hits.
  if (game.goingOut(f) > 0.1 + level.sloppy * 0.12 * Math.abs(Math.sin(f.stroke.speed * 97))) return;
  const at = game.ahead(lead);
  if (!at) return;
  const pull = game.stretch(p, at, LEAD);
  if (pull > 1) return;
  const { to, kind } = choose(game, at, pull);
  const stroke = game.strike(at, to, kind, level.power, pull);
  // Long rallies tire it out, so they do end.
  const tired = 1 + Math.max(0, game.rally - 16) * 0.05;
  if (stroke) game.swing(p, stroke, level.sloppy * tired * (1 + pull * 1.3), LEAD, null);
}

/** Where to, and with what. */
function choose(game: Game, at: Spot & { y: number }, pull: number): { to: Spot; kind: Kind } {
  const { level } = game;
  const you = game.runners[0];
  const b = -BACK[1]; // towards your side
  const safe = 0.35 + level.sloppy * 0.16;
  const wide = COURT.half - safe;
  const deep = COURT.long - safe - 0.1;
  const list: { to: Spot; kind: Kind }[] = [];
  const add = (x: number, z: number, kind?: Kind) => {
    const to = { x, z: b * z };
    list.push({ to, kind: kind ?? natural(at, to) });
  };
  for (const x of [-wide, 0, wide]) {
    add(x, deep);
    add(x, at.y > 1.6 ? 1.9 + safe * 0.4 : 1.1 + safe * 0.5);
  }
  const high = at.y > 2.1;
  if (high && Math.random() < level.attack) for (const x of [-wide, wide, you.x * 0.8]) add(x, 4.2, 'smash');
  if (Math.abs(at.z) < 2 && at.y > 1.65) for (const x of [-wide * 0.8, wide * 0.8]) add(x, 3.2, 'kill');
  if (!high && at.y > 1.3) for (const x of [-wide, wide]) add(x, 4.9, 'drive');
  // In trouble, buy time: high and deep.
  if (pull > 0.7)
    return { to: { x: (Math.random() - 0.5) * 1.6, z: b * deep }, kind: natural(at, { x: 0, z: b * deep }) };
  if (Math.random() > level.wit) {
    // Easy ones to return, mostly near the middle.
    const to = pick(list);
    return { ...to, to: { x: to.to.x * (0.45 + 0.4 * level.wit), z: to.to.z } };
  }
  // Away from you, and against the way you're running.
  const [yx, yz] = [you.x + you.vx * 0.25, you.z + you.vz * 0.25];
  let best = list[0];
  let most = -Infinity;
  for (const o of list) {
    const quick = o.kind === 'smash' || o.kind === 'kill' ? 1.5 : o.kind === 'drive' ? 0.7 : 0;
    const score = Math.hypot(o.to.x - yx, (o.to.z - yz) * 0.8) + quick + Math.random() * 1.6;
    if (score > most) [most, best] = [score, o];
  }
  return { to: { x: clamp(best.to.x, -wide, wide), z: best.to.z }, kind: best.kind };
}
