/** Rambling to prompt: talk or type, and get a clear build prompt with nothing made up. */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { settled, withLastLine, withoutLastLine, writePrompt } from './write.mjs';

const MOST = 60_000;
const FILE = /^r-([a-f0-9]{12})\.json$/;

export default {
  id: 'ramble',
  name: 'Rambling to prompt',
  blurb: 'Say it however it comes out. Get a clear prompt.',
  phone: [
    'GET /rambles',
    'GET /rambles/:id',
    'POST /rambles',
    'POST /rambles/:id/text',
    'POST /rambles/:id/answers',
    'POST /rambles/:id/write',
    'POST /rambles/:id/stop',
    'POST /rambles/:id/prompt',
    'POST /rambles/:id/undo',
  ],

  setup(ctx) {
    const { Problem, store } = ctx;
    const working = new Map();

    // One file each, so saving while someone talks never touches the others.
    const ids = () => fs.readdirSync(store.dir).flatMap((f) => FILE.exec(f)?.[1] ?? []);
    const get = (id) => {
      const r = /^[a-f0-9]{12}$/.test(id) ? store.read(`r-${id}`, null) : null;
      if (!r) throw new Problem('That one isn’t here any more.', 404);
      return r;
    };
    function save(r, { quiet = false } = {}) {
      store.write(`r-${r.id}`, { ...r, updated: Date.now() });
      if (!quiet) ctx.emit('changed', { id: r.id, rev: r.rev, state: r.state });
      return r;
    }
    const text = (value) => {
      if (typeof value !== 'string') throw new Problem('There were no words in that.');
      if (value.length > MOST) throw new Problem('That’s too long for one prompt. Split it into two.', 413);
      return value.replaceAll('\r\n', '\n');
    };
    function create({ words, from }) {
      return save({
        id: randomBytes(6).toString('hex'),
        at: Date.now(),
        from,
        text: words,
        rev: 1,
        lost: null,
        state: 'idle',
        error: null,
        used: null,
        title: null,
        prompt: null,
        edited: false,
        marks: [],
        changes: [],
        questions: [],
        answered: [],
        before: null,
        sent: null,
      });
    }

    for (const id of ids()) {
      const r = store.read(`r-${id}`, null);
      if (r?.state === 'writing') save({ ...r, state: 'idle', error: 'Workshop closed before this was finished.' });
    }

    async function write(id) {
      const r = get(id);
      if (working.has(id)) return;
      if (!r.text.trim()) throw new Problem('Say something first.');
      const control = new AbortController();
      working.set(id, control);
      const answers = [...r.answered, ...r.questions.filter((q) => q.answer.trim())];
      const words = r.text;
      save({ ...r, state: 'writing', error: null });
      try {
        const current = r.prompt ? settled(r.prompt) : '';
        const ask = { words, answers, current, style: ctx.skill().slice(0, 20_000) };
        const got = await writePrompt(ctx.claude, ask, control.signal);
        if (!fs.existsSync(path.join(store.dir, `r-${id}.json`))) return; // Removed meanwhile.
        const now = get(id); // They may have kept talking.
        if (!got.ok) {
          save({ ...now, state: 'idle', error: got.code === 'stopped' ? null : got.message });
          return;
        }
        const { title, prompt, marks, changes } = got;
        const before = r.prompt && {
          ...{ title: r.title, prompt: r.prompt, marks: r.marks, changes: r.changes, used: r.used, edited: r.edited },
          ...{ questions: r.questions, answered: r.answered },
        };
        const questions = got.questions.map((q) => ({ id: randomBytes(4).toString('hex'), q, answer: '' }));
        const made = {
          title,
          prompt,
          marks,
          changes,
          questions,
          answered: answers,
          before,
          used: words,
          edited: false,
        };
        save({ ...now, ...made, state: 'idle', error: null });
      } catch (err) {
        ctx.log('writing failed', err);
        save({ ...get(id), state: 'idle', error: 'Something went wrong while writing. Try again.' });
      } finally {
        working.delete(id);
      }
    }

    const full = (r) => ({
      ...r,
      /** For night shift, which asks its own questions, so without the last line. */
      job: r.prompt && { title: r.title, prompt: withoutLastLine(r.prompt) },
      before: Boolean(r.before),
      style: Boolean(ctx.skill()),
      can: { nightShift: Boolean(ctx.tool('night-shift')) },
    });

    return {
      routes: {
        'GET /rambles': () =>
          ids()
            .map((id) => store.read(`r-${id}`, null))
            .filter((r) => r && (r.text.trim() || r.prompt || r.lost))
            .sort((a, b) => b.updated - a.updated)
            .map(({ id, at, updated, from, title, prompt, state, text: words, questions, sent }) => ({
              ...{ id, at, updated, from, title, state, sent, ready: Boolean(prompt) },
              start: words.trim().replace(/\s+/g, ' ').slice(0, 140),
              open: questions.length,
            })),
        'GET /rambles/:id': ({ params }) => full(get(params.id)),

        'POST /rambles': ({ body, who }) => {
          const from = body.handed === true ? 'another tool' : who.kind === 'pc' ? 'This PC' : who.name;
          return full(create({ words: text(body.text), from }));
        },
        /**
         * Saves the words as they type. When the same one was changed on another device meanwhile,
         * neither is thrown away: this one is kept as a new page.
         */
        'POST /rambles/:id/text': ({ params, body, who }) => {
          const r = get(params.id);
          const words = text(body.text);
          if (body.rev !== r.rev && words !== r.text && !words.startsWith(r.text)) {
            if (r.text.startsWith(words)) return { id: r.id, rev: r.rev, text: r.text };
            const copy = create({ words, from: who.kind === 'pc' ? 'This PC' : who.name });
            return { id: copy.id, rev: copy.rev, copied: true };
          }
          if (words === r.text) return { id: r.id, rev: r.rev };
          // A slip of the thumb can wipe a long ramble, so keep what a big cut took away.
          const cut = r.text.trim().length > 120 && words.trim().length < r.text.trim().length / 2;
          const next = save({
            ...r,
            text: words,
            rev: r.rev + 1,
            lost: cut ? r.text : words === r.lost ? null : r.lost,
          });
          return { id: r.id, rev: next.rev, lost: Boolean(next.lost) };
        },
        'POST /rambles/:id/answers': ({ params, body }) => {
          const r = get(params.id);
          const given = body.answers && typeof body.answers === 'object' ? body.answers : {};
          const questions = r.questions.map((q) =>
            typeof given[q.id] === 'string' ? { ...q, answer: given[q.id].slice(0, 4000) } : q,
          );
          save({ ...r, questions }, { quiet: true });
          return { ok: true };
        },
        'POST /rambles/:id/write': ({ params }) => {
          const r = get(params.id);
          if (!r.text.trim()) throw new Problem('Say something first.');
          write(r.id);
          return { ok: true };
        },
        'POST /rambles/:id/stop': ({ params }) => {
          working.get(params.id)?.abort();
          return { ok: true };
        },
        'POST /rambles/:id/prompt': ({ params, body }) => {
          const r = get(params.id);
          if (r.state === 'writing') throw new Problem('Claude is changing it right now. Wait a moment.', 409);
          const prompt = withLastLine(text(body.prompt));
          if (prompt === r.prompt) return { prompt };
          const title = /^# (.+)$/m.exec(prompt)?.[1].trim().slice(0, 80) || r.title;
          save({ ...r, prompt, title, edited: true });
          return { prompt };
        },
        'POST /rambles/:id/undo': ({ params }) => {
          const r = get(params.id);
          if (r.state === 'writing') throw new Problem('Claude is changing it right now. Wait a moment.', 409);
          if (!r.before) throw new Problem('There’s nothing to go back to.');
          save({ ...r, ...r.before, before: null });
          return { ok: true };
        },
        'POST /rambles/:id/sent': ({ params }) => {
          save({ ...get(params.id), sent: Date.now() });
          return { ok: true };
        },
        'DELETE /rambles/:id': ({ params }) => {
          const r = get(params.id);
          working.get(r.id)?.abort();
          fs.rmSync(path.join(store.dir, `r-${r.id}.json`), { force: true });
          ctx.emit('changed', { id: r.id, gone: true });
          return { ok: true };
        },
      },
      api: {},
      stop() {
        for (const c of working.values()) c.abort();
      },
    };
  },
};
