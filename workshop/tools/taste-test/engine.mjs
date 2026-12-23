/**
 * Picks the next pair and scores the answers. Plain sums, no Claude: the same answers always give
 * the same result.
 *
 * For each topic it keeps the chance that each option is the person's favourite, plus the chance that
 * they have none. It also works out how steady the person is, from topics they were asked about more
 * than once. Someone who picks at random isn't steady, so nothing they picked counts for much.
 */
import { PARTS, topic, TOPICS } from './topics.mjs';

/** Taps in one test: every topic once, then the ones most worth asking about again. */
export const TOTAL = 32;
const EXTRA = { look: 2, move: 0, video: 1, talk: 0 };
const MOST_ASKS = 3;
/** Above this chance that they are picking at random, the result says so. */
const WILD = 0.02;

/** How often someone slips and picks the other one, from hardly ever to a coin toss. */
const SLIPS = [0.02, 0.06, 0.12, 0.2, 0.3, 0.4, 0.5];
const SLIP_ODDS = [0.16, 0.18, 0.16, 0.12, 0.1, 0.12, 0.16];
/** How many of the topics someone has no real opinion on. Also worked out from their answers. */
const BLANKS = [0.08, 0.2, 0.4, 0.6, 0.8, 0.95];
const BLANK_ODDS = [0.22, 0.24, 0.18, 0.12, 0.1, 0.14];

/** A number from 0 to 1 that depends only on what it is given. */
export function chance(...parts) {
  let h = 2166136261;
  for (const c of parts.join('|')) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const apart = (a, b) => Math.hypot(...a.at.map((v, i) => v - b.at[i]));
const sum = (list) => list.reduce((a, b) => a + b, 0);
const find = (t, id) => t.options.find((o) => o.id === id);

/** The chance of each answer to a pair, if `best` is the favourite. Null means there isn't one. */
function answers(best, a, b, slip) {
  if (!best) return { cant: 0.2, neither: 0.1, a: 0.35, b: 0.35 };
  const wild = slip * 2; // 1 is someone answering without looking.
  const near = Math.min(apart(best, a), apart(best, b));
  const cant = 0.05 + 0.1 * wild;
  const neither = (near > 0.75 ? 0.24 : 0.04) * (1 - wild) + 0.1 * wild;
  const lean = 1 / (1 + Math.exp(-6 * (apart(best, b) - apart(best, a))));
  const first = slip + (1 - 2 * slip) * lean;
  const rest = 1 - cant - neither;
  return { cant, neither, a: rest * first, b: rest * (1 - first) };
}

const bests = (t) => [...t.options, null];
const kept = new Map();
/** The same few hundred sums come up again and again, so keep them. */
function chances(t, a, b, slip) {
  const key = `${t.id}|${a}|${b}|${slip}`;
  if (!kept.has(key))
    kept.set(
      key,
      bests(t).map((best) => answers(best, find(t, a), find(t, b), slip)),
    );
  return kept.get(key);
}

/**
 * @param {{ topic: string, a: string, b: string, pick: 'a' | 'b' | 'neither' | 'cant' }[]} given
 * @returns {{ wild: number, topics: Record<string, { odds: number[], none: number }> }}
 */
export function weigh(given) {
  const fits = TOPICS.map((t) => {
    const mine = given.filter((g) => g.topic === t.id && find(t, g.a) && find(t, g.b));
    return SLIPS.map((slip) => {
      const rows = mine.map((g) => chances(t, g.a, g.b, slip).map((c) => c[g.pick] ?? 1));
      return bests(t).map((_, i) => rows.reduce((p, row) => p * row[i], 1));
    });
  });
  const cells = SLIPS.flatMap((_, s) =>
    BLANKS.map((blank, b) => ({ s, blank, log: Math.log(SLIP_ODDS[s] * BLANK_ODDS[b]) })),
  );
  for (const cell of cells) {
    cell.rows = fits.map((fit) => {
      const row = fit[cell.s];
      const each = (1 - cell.blank) / (row.length - 1);
      const joint = row.map((v, i) => v * (i === row.length - 1 ? cell.blank : each));
      const all = sum(joint);
      cell.log += Math.log(all);
      return joint.map((v) => v / all);
    });
  }
  const top = Math.max(...cells.map((c) => c.log));
  const all = sum(cells.map((c) => Math.exp(c.log - top)));
  for (const c of cells) c.odds = Math.exp(c.log - top) / all;
  const topics = {};
  TOPICS.forEach((t, k) => {
    const odds = bests(t).map((_, i) => sum(cells.map((c) => c.odds * c.rows[k][i])));
    topics[t.id] = { odds: odds.slice(0, -1), none: odds.at(-1) };
  });
  // Slipping almost every time, or having no opinion on almost anything, both look like chance.
  const wild = sum(cells.filter((c) => SLIPS[c.s] >= 0.4 || c.blank >= 0.8).map((c) => c.odds));
  return { wild, topics };
}

/** Which side is which is random, so someone who nearly always taps the same side isn't looking. */
function oneSided(given) {
  const sides = given.filter((g) => g.pick === 'a' || g.pick === 'b');
  const left = sides.filter((g) => g.pick === 'a').length;
  return sides.length >= 16 && Math.max(left, sides.length - left) / sides.length > 0.88;
}

/** How often they gave the same answer when the same two came back in another place. */
export function repeats(given) {
  let twice = 0;
  let same = 0;
  given.forEach((g, i) => {
    if (g.pick !== 'a' && g.pick !== 'b') return;
    const before = given
      .slice(0, i)
      .findLast(
        (o) =>
          o.topic === g.topic &&
          (o.pick === 'a' || o.pick === 'b') &&
          [o.a, o.b].sort().join() === [g.a, g.b].sort().join(),
      );
    if (!before) return;
    twice += 1;
    if (before[before.pick] === g[g.pick]) same += 1;
  });
  return { twice, same };
}

/**
 * What the answers say about each topic, and never more than they support:
 *   clear  picked at least twice, in different places, and hardly ever against
 *   lean   picked, but only once, or not every time
 *   open   too close to call
 * When someone keeps changing their mind, everything drops a step and `unclear` is true.
 */
export function score(given) {
  const { wild, topics } = weigh(given);
  const steady = wild < WILD && !oneSided(given);
  const found = {};
  for (const t of TOPICS) {
    const { odds } = topics[t.id];
    const mine = given.filter((g) => g.topic === t.id);
    const best = odds.indexOf(Math.max(...odds));
    const { id } = t.options[best];
    const picked = (g) => g[g.pick]; // Undefined for "neither" and "can't tell".
    const won = mine.filter((g) => picked(g) === id).length;
    const lost = mine.filter((g) => picked(g) && picked(g) !== id && (g.a === id || g.b === id)).length;
    // Beating the one that won before counts for more than how often that one was picked.
    const beat = new Set(mine.filter((g) => picked(g) === id).map((g) => (g.a === id ? g.b : g.a)));
    const others = mine.filter((g) => picked(g) && picked(g) !== id && !beat.has(picked(g))).length;
    const p = odds[best];
    let state = 'open';
    if (won > lost && won >= others && p >= 0.5) state = 'lean';
    if (won - lost >= 2 && p >= 0.7) state = 'clear';
    if (!steady) state = state === 'clear' ? 'lean' : 'open';
    found[t.id] = {
      state,
      value: state === 'open' ? null : id,
      sure: Number(p.toFixed(3)),
      asked: mine.length,
      won,
      // What it was picked over, so the summary can say so.
      over: [...beat],
    };
  }
  const settled = Object.values(found).filter((f) => f.state !== 'open').length;
  return { topics: found, steady, unclear: !steady || settled < TOPICS.length / 4, ...repeats(given) };
}

/** The style so far, for the parts of a pair that aren't being asked about. Open topics sit in the middle. */
export function soFar(given) {
  const { topics } = weigh(given);
  const values = {};
  for (const t of TOPICS) {
    const mine = given.filter((g) => g.topic === t.id && (g.pick === 'a' || g.pick === 'b'));
    const { odds } = topics[t.id];
    values[t.id] = mine.length ? t.options[odds.indexOf(Math.max(...odds))].id : null;
  }
  return values;
}

/** How much a pair is expected to tell us, in bits. */
function worth(t, odds, none, a, b) {
  const beliefs = [...odds, none];
  const table = chances(t, a.id, b.id, 0.08);
  const bits = (ps) => -sum(ps.map((p) => (p > 0 ? p * Math.log2(p) : 0)));
  const keys = ['a', 'b', 'neither', 'cant'];
  const mixed = keys.map((k) => sum(table.map((row, i) => row[k] * beliefs[i])));
  return bits(mixed) - sum(table.map((row, i) => beliefs[i] * bits(keys.map((k) => row[k]))));
}

function bestPair(seed, given, t, view) {
  const { odds, none } = view.topics[t.id];
  const mine = given.filter((g) => g.topic === t.id);
  const liked = mine.some((g) => g.pick === 'a' || g.pick === 'b') ? odds.indexOf(Math.max(...odds)) : -1;
  let top = null;
  for (let i = 0; i < t.options.length; i++)
    for (let j = i + 1; j < t.options.length; j++) {
      if (liked >= 0 && i !== liked && j !== liked) continue; // The winner stays on.
      const [a, b] = [t.options[i], t.options[j]];
      const again = t.options.length > 2 && mine.some((g) => [g.a, g.b].includes(a.id) && [g.a, g.b].includes(b.id));
      const value = worth(t, odds, none, a, b) * (again ? 0.5 : 1) + 1e-4 * chance(seed, t.id, a.id, b.id);
      if (!top || value > top.value) top = { a: a.id, b: b.id, value };
    }
  return top;
}

/** Topics with more to learn come first: ones they were unsure of, then ones that matter most. */
function again(seed, given, view, from) {
  const last = given.at(-1)?.topic;
  const ranked = from
    .map((t) => {
      const mine = given.filter((g) => g.topic === t.id);
      const picks = mine.filter((g) => g.pick === 'a' || g.pick === 'b').length;
      const unsure = mine.length > 0 && picks < mine.length;
      const tired = mine.length >= MOST_ASKS || mine.length - picks >= 2 || t.id === last;
      const { value } = bestPair(seed, given, t, view);
      return { t, tired, value: value * t.weight * (unsure ? 3 : 1) * (mine.length > 1 ? 0.3 : 1) };
    })
    .sort((x, y) => x.tired - y.tired || y.value - x.value);
  return ranked[0].t;
}

function pickScene(seed, given, t) {
  const n = given.length;
  const mine = given.filter((g) => g.topic === t.id).map((g) => g.scene);
  const order = t.scenes.map((scene, i) => {
    const at = given.map((g) => g.scene).lastIndexOf(scene);
    const uses = given.filter((g) => g.scene === scene).length;
    return {
      scene,
      cost:
        mine.filter((s) => s === scene).length * 100 +
        (at === n - 1 && n > 0 ? 40 : 0) +
        uses * 6 +
        i * 2 +
        chance(seed, 'scene', t.id, scene) * 3,
    };
  });
  return order.sort((a, b) => a.cost - b.cost)[0].scene;
}

/** The part of the test each tap belongs to. */
export function partAt(n) {
  let end = 0;
  for (const p of PARTS) {
    const size = p.id === 'check' ? Infinity : TOPICS.filter((t) => t.part === p.id).length + EXTRA[p.id];
    if (n < end + size) return { ...p, first: end };
    end += size;
  }
}

/**
 * The next pair to show, or null when the test is done. It depends only on the seed and the answers,
 * so undo brings back exactly the pair they saw before.
 */
export function nextPair(seed, given) {
  const n = given.length;
  if (n >= TOTAL) return null;
  const view = weigh(given);
  const part = partAt(n);
  const asked = new Set(given.map((g) => g.topic));
  let t;
  if (part.id === 'check') t = again(seed, given, view, TOPICS);
  else {
    const here = TOPICS.filter((x) => x.part === part.id);
    const fresh = here.filter((x) => !asked.has(x.id));
    // Mix the second looks in with the new questions, once there is something to build on.
    const spare = EXTRA[part.id] - (n - part.first - (here.length - fresh.length));
    const wide = here.filter((x) => x.options.length > 2 && asked.has(x.id));
    const turn = spare > 0 && wide.length > 0 && (n - part.first) % 3 === 2 && n - part.first > 3;
    t = fresh.length && !turn ? fresh[0] : again(seed, given, view, turn ? wide : here);
  }
  const { a, b } = bestPair(seed, given, t, view);
  const swap = chance(seed, 'side', n) < 0.5;
  return {
    n,
    total: TOTAL,
    part: part.id,
    topic: t.id,
    scene: pickScene(seed, given, t),
    a: swap ? b : a,
    b: swap ? a : b,
    seen: asked.has(t.id),
  };
}
