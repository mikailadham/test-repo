/** Bloat finder: lists what's on the PC, says what it is, and removes only what the person ticked. */
import path from 'node:path';
import { answers, question, SCHEMA, SYSTEM } from './explain.mjs';
import { command, run } from './pc.mjs';
import { sortOut } from './read.mjs';

const LOOK = 150_000;
const MOST = 60;

/** Why something didn't work, in words. */
const WHY = {
  gone: 'It isn’t on this PC any more.',
  fixed: 'Windows doesn’t allow removing this one.',
  declined: 'Windows asked for permission and the answer was no.',
  cancelled: 'You closed its uninstaller, so it’s still here.',
  odd: 'Its uninstaller is unusual, so Workshop won’t start it. Remove it in Windows settings.',
  refused: 'Windows couldn’t remove it. Try it in Windows settings.',
  skipped: 'You stopped waiting for it, and it’s still in Windows’ list.',
  broken: 'Something went wrong. Try it in Windows settings.',
};

export default {
  id: 'bloat',
  name: 'Bloat finder',
  blurb: 'Finds programs you don’t need, and removes the ones you pick.',
  // Nothing here is for phones: removing programs only happens at the PC itself.
  phone: [],
  setup(ctx) {
    const { store, Problem } = ctx;
    /** The last look, with what it takes to remove each thing. Only `view` leaves this file. */
    let look = store.read('look', null);
    let looking = null;
    let explaining = false;
    let job = null;
    let current = null;
    let stopped = false;
    const mine = new Set(store.read('mine', []));
    const told = store.read('claude', {});
    let removed = store.read('removed', []);

    const know = (i) => (i.say === 'unknown' && told[`${i.name}|${i.maker}`]) || null;
    const view = (i) => {
      const claude = know(i);
      return {
        id: i.id,
        kind: i.kind,
        name: i.name,
        maker: i.maker,
        bytes: i.bytes,
        installed: i.installed,
        last: i.last,
        memory: i.memory,
        starts: i.starts.length > 0,
        say: i.say === 'unknown' && claude ? claude.say : i.say,
        what: claude?.what ?? i.what,
        /** Claude's own words, so the screen can say so. Its "stay" is advice: only the catalogue can lock something. */
        claude: Boolean(claude),
        locked: i.say === 'stay',
        mine: mine.has(i.id),
      };
    };
    const state = () => ({
      windows: Boolean(command('scan')),
      looking: Boolean(looking),
      explaining,
      at: look?.at ?? null,
      items: (look?.items ?? []).map(view),
      startup: (look?.startup ?? []).map(({ id, name, of, on, ours, say, what }) => ({
        id,
        name,
        of,
        on,
        ours,
        say,
        what,
      })),
      job,
      removed: removed.map(({ name, kind, at, family }) => ({ name, kind, at, store: Boolean(family) })),
    });
    const tell = () => !stopped && ctx.emit('state', state());
    const keep = () => store.write('look', look);
    const find = (id) => look?.items.find((i) => i.id === id);
    const needWindows = () => {
      if (!command('scan')) throw new Problem('This tool looks at Windows programs, so it only works on a Windows PC.');
    };

    async function lookNow() {
      let found = null;
      let whole = false;
      const sizes = new Map();
      const work = run('scan', {
        timeout: LOOK,
        onSay(said) {
          if (said.event === 'list') {
            found = said;
            look = {
              at: new Date().toISOString(),
              ...sortOut(said, { own: ctx.repo && path.win32.normalize(ctx.repo) }),
            };
            tell();
          }
          if (said.event === 'size') sizes.set(said.family, said.bytes);
          if (said.event === 'done') whole = true;
        },
      });
      looking = work;
      tell();
      const { code, errors } = await work.over;
      looking = null;
      if (found) {
        for (const i of look.items) if (i.family && sizes.has(i.family)) i.bytes = sizes.get(i.family);
        for (const id of [...mine]) if (!find(id)) mine.delete(id);
        keep();
        store.write('mine', [...mine]);
      }
      if (!whole && !stopped) ctx.log('the look ended early', code, errors);
      tell();
      if (!found) throw new Problem('Workshop couldn’t look at your programs. Close it, open it again and retry.');
    }

    /** Does one thing with the second script. Resolves to `done` or the reason it didn't work. */
    async function act(ask, onSay) {
      let end = null;
      const work = run('act', {
        ask: { ...ask, workshop: process.pid },
        onSay(said) {
          if (said.event === 'done') end = 'done';
          else if (said.event === 'no')
            end = Object.hasOwn(WHY, said.why) || said.why === 'admin' ? said.why : 'broken';
          else onSay?.(said.event);
          if (said.text) ctx.log(ask.do, end, said.text);
        },
      });
      current = work;
      const { code, errors } = await work.over;
      if (current === work) current = null;
      if (!end && !work.skipped && !stopped) ctx.log(ask.do, 'ended without an answer', code, errors);
      return end ?? (work.skipped ? 'skipped' : 'broken');
    }

    async function removeAll(items) {
      for (const [n, item] of items.entries()) {
        if (stopped) return;
        const row = job.rows[n];
        const to = (next, why = '') => (Object.assign(row, { state: next, why }), tell());
        to('working');
        const end = await act(item.ask, (event) => {
          // Its uninstaller has its own window and questions, so the next step is theirs.
          if (event === 'started') to('yours');
          if (event === 'closed') to('closing');
        });
        if (end === 'done' || end === 'gone') {
          look.items = look.items.filter((i) => i.id !== item.id);
          look.startup = look.startup.filter((s) => !item.starts.includes(s.id));
          if (end === 'done') {
            const entry = { name: item.name, kind: item.kind, at: new Date().toISOString(), bytes: item.bytes };
            removed = [{ ...entry, family: item.family }, ...removed].slice(0, 100);
            store.write('removed', removed);
          }
          keep();
          to(end);
        } else to('no', WHY[end] ?? WHY.broken);
      }
      job.over = true;
      tell();
    }

    return {
      routes: {
        'GET /state': state,
        'POST /look': async () => {
          needWindows();
          if (job && !job.over) throw new Problem('It’s still removing something. Wait until that’s finished.');
          if (!looking) {
            job = null;
            await lookNow();
          }
          return state();
        },
        'POST /mine': ({ body }) => {
          if (!find(body.id)) throw new Problem('That isn’t in the list any more. Look again.', 404);
          if (body.on === true) mine.add(body.id);
          else mine.delete(body.id);
          store.write('mine', [...mine]);
          tell();
          return state();
        },
        'POST /explain': async () => {
          const ask = (look?.items ?? [])
            .filter((i) => i.say === 'unknown' && !know(i) && !mine.has(i.id))
            .slice(0, MOST);
          if (!ask.length || explaining) return state();
          explaining = true;
          tell();
          try {
            const got = await ctx.claude({ prompt: question(ask), system: SYSTEM, schema: SCHEMA });
            if (!got.ok) throw new Problem(got.message);
            const said = answers(got.data, ask);
            for (const i of ask) if (said.has(i.id)) told[`${i.name}|${i.maker}`] = said.get(i.id);
            store.write('claude', told);
            if (!said.size) throw new Problem('Claude’s answer didn’t make sense. Try again.');
          } finally {
            explaining = false;
            tell();
          }
          return state();
        },
        'POST /remove': ({ body }) => {
          needWindows();
          if (job && !job.over) throw new Problem('It’s already removing something. Wait until that’s finished.');
          if (looking) throw new Problem('It’s still looking. Wait a moment.');
          const ids = Array.isArray(body.ids) ? [...new Set(body.ids)] : [];
          const items = ids.map(find);
          if (!items.length || items.some((i) => !i))
            throw new Problem('The list has changed. Look again, then pick.', 409);
          if (items.some((i) => i.say === 'stay'))
            throw new Problem('Windows or a driver needs one of those, so it stays.', 400);
          // Apps go by themselves in a second. Programs ask questions, so they come after.
          items.sort((a, b) => (a.kind === 'app' ? 0 : 1) - (b.kind === 'app' ? 0 : 1));
          job = {
            over: false,
            rows: items.map((i) => ({ id: i.id, name: i.name, bytes: i.bytes, state: 'waiting', why: '' })),
          };
          removeAll(items).catch((err) => {
            ctx.log('removing stopped', err);
            for (const r of job.rows)
              if (['waiting', 'working', 'yours', 'closing'].includes(r.state))
                Object.assign(r, { state: 'no', why: WHY.broken });
            job.over = true;
            tell();
          });
          return state();
        },
        // Stops waiting, not the uninstaller: ending that halfway could leave a mess.
        'POST /skip': () => {
          if (current) {
            current.skipped = true;
            current.stop();
          }
          return {};
        },
        'POST /startup': async ({ body }) => {
          needWindows();
          const s = look?.startup.find((x) => x.id === body.id);
          if (!s) throw new Problem('That isn’t in the list any more. Look again.', 404);
          if (typeof body.on !== 'boolean') throw new Problem('Say if it should be on or off.');
          if (!s.ours) throw new Problem('This one is for everyone who uses this PC. Change it in Windows settings.');
          if (job && !job.over) throw new Problem('It’s still removing something. Wait until that’s finished.');
          const end = await act({ do: 'startup', place: s.place, id: s.key, on: body.on });
          if (end !== 'done')
            throw new Problem(end === 'gone' ? WHY.gone : 'Windows didn’t change it. Try it in Windows settings.');
          s.on = body.on;
          for (const i of look.items) {
            if (!s.of || i.name !== s.of) continue;
            i.starts = body.on ? [...new Set([...i.starts, s.id])] : i.starts.filter((x) => x !== s.id);
          }
          keep();
          tell();
          return state();
        },
        'POST /page': async ({ body }) => {
          needWindows();
          const back = Number.isInteger(body.back) && removed[body.back]?.family;
          const id = back ? `store:${back}` : ['apps', 'startup'].includes(body.page) ? body.page : null;
          if (!id) throw new Problem('That page isn’t there.', 404);
          const end = await act({ do: 'page', id });
          if (end !== 'done') throw new Problem('Windows didn’t open it. Open Settings yourself and look for Apps.');
          return {};
        },
      },
      stop() {
        stopped = true;
        looking?.stop();
        current?.stop();
      },
    };
  },
};
