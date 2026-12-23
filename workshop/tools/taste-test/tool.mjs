/** Taste test: two designs at a time, about 30 taps, and an honest answer at the end. */
import { randomBytes } from 'node:crypto';
import { chance, nextPair, partAt, score, soFar, TOTAL } from './engine.mjs';
import { makeStyle, workshopTheme } from './style.mjs';
import { TALK } from './talk.mjs';
import { option, PARTS, topic, TOPICS } from './topics.mjs';

const PICKS = ['a', 'b', 'neither', 'cant'];

/** Things nobody has chosen yet get a different look each time, the same on both sides, so the pairs
 *  don't all start from one plain template. */
function dress(values, seed, n) {
  const out = { ...values };
  for (const id of ['mood', 'temp', 'heading', 'accent']) {
    const { options } = topic(id);
    out[id] ??= options[Math.floor(chance(seed, 'dress', n, id) * options.length)].id;
  }
  return out;
}

/** Everything a page needs to draw a pair. */
export function show(seed, given) {
  const pair = nextPair(seed, given);
  if (!pair) return null;
  const t = topic(pair.topic);
  const base = dress(soFar(given), seed, pair.n);
  const side = (value) => makeStyle({ ...base, [t.id]: value });
  const talk = TALK[pair.scene];
  return {
    ...pair,
    part: PARTS.find((p) => p.id === pair.part),
    kind: t.part,
    name: t.name,
    hint: t.hint,
    sound: Boolean(t.sound),
    left: side(pair.a),
    right: side(pair.b),
    talk: talk && { ask: talk.ask, left: talk[pair.a], right: talk[pair.b] },
  };
}

/** How the answer came about, in a few words. */
function why({ state, value, won }, given, steady) {
  if (state === 'open') {
    if (!given.some((g) => g.pick === 'a' || g.pick === 'b')) return 'You couldn’t pick';
    return steady ? 'You went both ways' : 'Your answers changed too much to say';
  }
  const seen = given.filter((g) => g.a === value || g.b === value).length;
  if (won < seen) return `You picked it ${won === 1 ? 'once' : `${won} times`} out of ${seen}`;
  return ['', 'You saw it once and picked it', 'You picked it both times'][seen] ?? `You picked it all ${seen} times`;
}

/** One reply written the way they like, for the sample page. */
function sampleTalk(topics) {
  const [best] = ['length', 'asks', 'tone']
    .map((id) => ({ id, ...topics[id] }))
    .filter((t) => t.value)
    .sort((a, b) => (b.state === 'clear') - (a.state === 'clear'));
  const talk = TALK[{ length: 'stutter', asks: 'meet', tone: 'menu' }[best?.id ?? 'length']];
  return { ask: talk.ask, reply: talk[best?.value ?? 'short'] };
}

/** The finished result: what is clear, what is close, and a style made from it. */
export function finish(given, at) {
  const found = score(given);
  const values = Object.fromEntries(TOPICS.map((t) => [t.id, found.topics[t.id].value]));
  return {
    at,
    unclear: found.unclear,
    steady: found.steady,
    twice: found.twice,
    same: found.same,
    values,
    style: makeStyle(values),
    talk: sampleTalk(found.topics),
    topics: TOPICS.map((t) => {
      const f = found.topics[t.id];
      return {
        id: t.id,
        part: t.part,
        name: t.name,
        state: f.state,
        value: f.value,
        words: option(t.id, f.value)?.words ?? null,
        over: f.over.map((id) => option(t.id, id).words),
        asked: f.asked,
        won: f.won,
        why: why(
          f,
          given.filter((g) => g.topic === t.id),
          found.steady,
        ),
      };
    }),
  };
}

const SIZES = PARTS.map((p) => ({
  ...p,
  size: Array.from({ length: TOTAL }, (_, n) => partAt(n).id).filter((id) => id === p.id).length,
}));

const LOOKS = [
  { scene: 'poster', mood: 'dark', temp: 'cool', heading: 'loud', accent: 'orange', layout: 'offset' },
  { scene: 'photo', mood: 'light', temp: 'cool', heading: 'elegant', accent: 'blue', size: 'big', corners: 'sharp' },
  { scene: 'app', mood: 'light', temp: 'warm', heading: 'chunky', accent: 'pink', corners: 'round', surface: 'lift' },
];

export default {
  id: 'taste-test',
  name: 'Taste test',
  blurb: 'Tap the one you like. It works out your style.',
  phone: ['GET /state', 'GET /looks', 'POST /start', 'POST /answer', 'POST /undo', 'POST /keep', 'POST /use'],
  setup(ctx) {
    const { store, Problem } = ctx;
    const run = () => store.read('run', null);
    const old = () => store.read('before', null);
    const save = (value) => {
      store.write('run', value);
      ctx.emit('changed', { n: value?.answers.length ?? null, run: value?.seed ?? null });
      return state();
    };

    function state() {
      const r = run();
      const extra = { total: TOTAL, parts: SIZES, keep: Boolean(old()), themed: store.read('look', {}).run ?? null };
      if (!r) return { stage: 'start', ...extra };
      const last = topic(r.answers.at(-1)?.topic)?.name ?? null;
      if (r.doneAt) {
        return {
          stage: 'done',
          run: r.seed,
          n: TOTAL,
          last,
          sent: r.sent === true,
          result: finish(r.answers, r.doneAt),
          ...extra,
        };
      }
      return { stage: 'going', run: r.seed, n: r.answers.length, last, round: show(r.seed, r.answers), ...extra };
    }

    /** Hands the result to Your Claude skill. It only changes the draft there, never the installed file. */
    function send(r) {
      const skill = ctx.tool('my-skill');
      if (!skill?.setTaste) return false;
      skill.setTaste(finish(r.answers, r.doneAt));
      return true;
    }

    return {
      routes: {
        'GET /state': () => state(),
        /** Three finished designs for the first screen. */
        'GET /looks': () => LOOKS.map(({ scene, ...values }) => ({ scene, style: makeStyle(values) })),
        'POST /start': () => {
          const r = run();
          if (r?.doneAt) store.write('before', r);
          return save({ seed: randomBytes(6).toString('hex'), answers: [], startedAt: Date.now() });
        },
        'POST /answer': ({ body }) => {
          const r = run();
          if (!r || r.doneAt) return state();
          if (!PICKS.includes(body?.pick)) throw new Problem('Pick one of the two, or say you can’t.');
          // A double tap, or a tap on a page that has fallen behind, changes nothing.
          if (body.run !== r.seed || body.n !== r.answers.length) return state();
          const { topic: id, a, b, scene } = nextPair(r.seed, r.answers);
          r.answers.push({ topic: id, a, b, scene, pick: body.pick });
          if (r.answers.length >= TOTAL) {
            r.doneAt = Date.now();
            // A result that says nothing shouldn't replace one that did.
            r.sent = !finish(r.answers, r.doneAt).unclear && send(r);
          }
          return save(r);
        },
        'POST /undo': ({ body }) => {
          const r = run();
          if (!r?.answers.length || body?.run !== r.seed || body.n !== r.answers.length) return state();
          r.answers.pop();
          delete r.doneAt;
          delete r.sent;
          return save(r);
        },
        /** Leaves a new test and goes back to the last finished one. */
        'POST /keep': () => {
          const before = old();
          if (!before) return state();
          const now = run();
          store.write('before', now?.doneAt ? now : null);
          if (before.sent) send(before);
          return save(before);
        },
        /** For a result that was too close to hand over by itself. */
        'POST /use': () => {
          const r = run();
          if (!r?.doneAt) throw new Problem('Finish the test first.');
          if (!send(r)) throw new Problem('Your Claude skill isn’t running. Restart Workshop and try again.');
          r.sent = true;
          return save(r);
        },
        'POST /look': ({ body }) => {
          const look = store.read('look', {});
          if (body?.on) {
            const r = run();
            if (!r?.doneAt) throw new Problem('Finish the test first.');
            // Keep how it looked before the first change, so there is always a way back to it.
            const before = look.run ? look.before : ctx.theme();
            ctx.setTheme(workshopTheme(finish(r.answers, r.doneAt).values));
            store.write('look', { run: r.seed, before });
          } else if (look.run) {
            ctx.setTheme(look.before ?? {});
            store.write('look', {});
          }
          ctx.emit('changed', {});
          return state();
        },
      },
      api: {
        /** The last finished result, or null. */
        result: () => {
          const r = run()?.doneAt ? run() : old();
          return r?.doneAt ? finish(r.answers, r.doneAt) : null;
        },
      },
    };
  },
};
