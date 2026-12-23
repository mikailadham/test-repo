/** Bug button: a picture of the screen, a circle, a few words, and a clear message that asks for the fix. */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { shrink } from '../../core/images.mjs';
import { helperCommand, makeHelper } from './helper.mjs';
import { cleanBoxes, closeUp, drawCircles, paintOver } from './picture.mjs';
import { DEFAULT_SHORTCUT, shortcutName, shortcutProblem } from './web/keys.js';
import { message, plainMessage, question, SCHEMA, SYSTEM } from './write.mjs';

/** Pictures nobody finished hold whatever was on the screen, so they don't stay for ever. */
const KEEP_UNFINISHED = 7 * 24 * 60 * 60_000;

export default {
  id: 'bug-button',
  name: 'Bug button',
  blurb: 'Circle what is broken. Get the message that fixes it.',
  setup(ctx) {
    const files = path.join(ctx.store.dir, 'files');
    const incoming = path.join(ctx.store.dir, 'incoming');
    // Anything left here is from a run that was cut short.
    fs.rmSync(incoming, { recursive: true, force: true });
    fs.mkdirSync(incoming, { recursive: true });

    const settings = () => ({ on: true, ...DEFAULT_SHORTCUT, ...ctx.store.read('settings', {}) });
    const list = () => ctx.store.read('bugs', []);
    const put = (bug) => {
      ctx.store.write(
        'bugs',
        [bug, ...list().filter((b) => b.id !== bug.id)].sort((a, b) => b.at - a.at),
      );
      return bug;
    };
    const find = (id) => {
      const bug = list().find((b) => b.id === id);
      if (!bug) throw new ctx.Problem('That picture isn’t here any more.', 404);
      return bug;
    };
    const drop = (name) => name && fs.rmSync(path.join(files, name), { force: true });
    const forget = (bug) => {
      drop(bug.picture);
      drop(bug.circled);
      ctx.store.write(
        'bugs',
        list().filter((b) => b.id !== bug.id),
      );
    };
    for (const b of list()) if (!b.message && Date.now() - b.at > KEEP_UNFINISHED) forget(b);

    let write = Promise.resolve();
    async function take(buffer, { from, scale = null }) {
      const picture = await shrink(buffer, { max: 3840, format: 'webp', quality: 94 });
      if (!picture) throw new ctx.Problem('That isn’t a picture this can read. Try a PNG or a JPG.');
      const id = Date.now().toString(36) + randomBytes(3).toString('hex');
      const name = `${id}-${randomBytes(4).toString('hex')}${picture.ext}`;
      fs.writeFileSync(path.join(files, name), picture.data);
      const bug = {
        id,
        at: Date.now(),
        from,
        scale,
        picture: name,
        width: picture.width,
        height: picture.height,
        marks: [],
        covers: 0,
        words: '',
      };
      return put(bug);
    }

    /* The Windows part */
    let seen = null;
    async function arrived({ file, why, scale }) {
      if (!/^shot-\d+\.png$/.test(file)) return;
      const at = path.join(incoming, file);
      try {
        const bug = await take(fs.readFileSync(at), {
          from: why === 'asked' ? 'button' : 'shortcut',
          scale: Number.isFinite(scale) ? scale : null,
        });
        ctx.emit('picture', { id: bug.id });
        if (why === 'asked') return;
        // If the bug button is already in sight, it says so and no new tab is needed.
        await new Promise((r) => setTimeout(r, 600));
        if (seen !== bug.id) ctx.openUrl(`${ctx.url()}#bug-button`);
      } catch (err) {
        ctx.log('picture lost', err);
        ctx.emit('missed', { message: 'The picture didn’t come through. Try again.' });
      } finally {
        fs.rmSync(at, { force: true });
      }
    }
    const status = () => {
      const { on, mods, key } = settings();
      const name = shortcutName({ mods, key });
      const says = {
        none: 'The shortcut only works on Windows. You can still paste or drop in a picture.',
        blocked: 'This PC doesn’t let the shortcut run. You can still paste or drop in a picture.',
        stopped: 'The shortcut keeps stopping, so it was left off.',
        taken: `Another program already uses ${name}. Pick a different one.`,
        starting: 'Getting the shortcut ready.',
        off: 'The shortcut is off.',
        on: 'Works anywhere in Windows while Workshop is open.',
      };
      return { status: helper.status, on, mods, key, name, message: says[helper.status] };
    };
    const helper = makeHelper({
      command: helperCommand(),
      folder: incoming,
      shortcut: () => (settings().on ? settings() : null),
      onPicture: (p) => (write = write.then(() => arrived(p))),
      onChange: () => setImmediate(() => ctx.emit('shortcut', status())),
      log: ctx.log,
    });

    let countdown = null;
    const cancel = () => {
      clearTimeout(countdown);
      countdown = null;
    };

    /* Writing the message */
    const asking = new Map();
    const drawn = (body) => ({
      covers: cleanBoxes(body?.covers),
      marks: cleanBoxes(body?.marks, 12),
      words: String(body?.words ?? '')
        .trim()
        .slice(0, 4000),
    });
    /** One change to the pictures at a time, so nothing reads a file that is being replaced. */
    let turn = Promise.resolve();
    const inTurn = (fn) => {
      const mine = turn.then(fn);
      turn = mine.catch(() => {});
      return mine;
    };
    const keep = (bug, data, end = '') => {
      const name = `${bug.id}-${randomBytes(4).toString('hex')}${end}.webp`;
      fs.writeFileSync(path.join(files, name), data);
      return name;
    };
    /** Paints the covers into every picture kept of this one, then deletes the pictures from before. */
    async function cover(bug, covers) {
      if (!covers.length) return bug;
      const painted = (name) => paintOver(fs.readFileSync(path.join(files, name)), covers);
      const next = { ...bug, covers: bug.covers + covers.length };
      next.picture = keep(bug, await painted(bug.picture));
      if (bug.circled) next.circled = keep(bug, await painted(bug.circled), '-circled');
      put(next);
      drop(bug.picture);
      drop(bug.circled);
      return next;
    }
    /** Takes what was drawn and typed. Covered parts are painted over before anything else happens. */
    async function finish(id, body) {
      const { covers, marks, words } = drawn(body);
      const { draft: _draft, ...bug } = find(id);
      if (!marks.length && !words) throw new ctx.Problem('Circle the problem or type a few words first.');
      const next = { ...(await cover(bug, covers)), marks, words };
      const data = fs.readFileSync(path.join(files, next.picture));
      const circled = marks.length ? await drawCircles(data, marks) : data;
      const before = next.circled;
      next.circled = keep(next, circled, '-circled');
      put(next);
      drop(before);
      return { bug: next, data, circled };
    }

    async function ask({ bug: finished, data, circled }, signal) {
      const close = await Promise.all(finished.marks.slice(0, 3).map((m) => closeUp(data, m)));
      const images = await Promise.all([circled, ...close].map((d) => shrink(d)));
      find(finished.id);
      // From here on the screen can't say that this picture is only on this PC.
      const bug = put({ ...finished, sent: true });
      const answer = await ctx.claude({
        system: SYSTEM,
        prompt: question({ words: bug.words, marks: bug.marks, closeUps: close.length }),
        images,
        schema: SCHEMA,
        signal,
      });
      if (!answer.ok) throw new ctx.Problem(answer.message, 502);
      const made = message(answer.data, bug);
      if (!made) throw new ctx.Problem('Claude’s answer was no use this time. Try again.', 502);
      find(bug.id); // It may have been thrown away in the meantime.
      return put({ ...bug, ...made, by: 'claude' });
    }

    return {
      routes: {
        'GET /state': () => ({ shortcut: status(), bugs: list(), counting: Boolean(countdown) }),
        'POST /here': ({ body }) => {
          seen = body?.id ?? null;
          return {};
        },
        'POST /pictures': async ({ body, type, query }) => {
          if (!Buffer.isBuffer(body) || !body.length) throw new ctx.Problem('No picture arrived. Try again.');
          if (type && !type.startsWith('image/') && type !== 'application/octet-stream')
            throw new ctx.Problem('That isn’t a picture.');
          return take(body, { from: ['paste', 'drop', 'screen'].includes(query.from) ? query.from : 'file' });
        },
        'POST /snap': ({ body }) => {
          if (['none', 'blocked', 'stopped'].includes(helper.status)) throw new ctx.Problem(status().message, 409);
          cancel();
          const seconds = Math.min(10, Math.max(1, Math.round(Number(body?.seconds)) || 4));
          countdown = setTimeout(async () => {
            countdown = null;
            if (!(await helper.snap()))
              ctx.emit('missed', { message: 'Windows wouldn’t give a picture of the screen. Try again.' });
          }, seconds * 1000);
          return { seconds };
        },
        'DELETE /snap': () => (cancel(), {}),
        'POST /settings': async ({ body }) => {
          const now = settings();
          if (body?.on === false) {
            helper.off();
            ctx.store.write('settings', { ...now, on: false });
            return status();
          }
          const next = { mods: body?.mods ?? now.mods, key: body?.key ?? now.key };
          const problem = shortcutProblem(next);
          if (problem) throw new ctx.Problem(problem);
          const save = () => ctx.store.write('settings', { ...next, on: true });
          if (helper.status === 'stopped') {
            save();
            helper.restart();
            return status();
          }
          if (['none', 'blocked'].includes(helper.status)) throw new ctx.Problem(status().message, 409);
          const same = next.mods === now.mods && next.key === now.key;
          if (same && helper.status === 'on') return status();
          const got = await helper.change(next);
          if (got.ok) {
            save();
            return status();
          }
          const kept = helper.status === 'on' ? ` ${shortcutName(now)} still works.` : '';
          throw new ctx.Problem(
            got.taken
              ? `Another program already uses ${shortcutName(next)}. Try a different one.${kept}`
              : `Windows didn’t accept ${shortcutName(next)}. Try a different one.${kept}`,
            409,
          );
        },
        'POST /bugs/:id/write': async ({ params, body }) => {
          if (asking.has(params.id)) throw new ctx.Problem('Claude is already writing this one.', 409);
          const stop = new AbortController();
          asking.set(params.id, stop);
          try {
            return await ask(await inTurn(() => finish(params.id, body)), stop.signal);
          } finally {
            asking.delete(params.id);
          }
        },
        // For later. What they covered is painted over now, not when they come back.
        'POST /bugs/:id/draft': ({ params, body }) =>
          inTurn(async () => {
            const bug = find(params.id);
            if (asking.has(bug.id)) return bug;
            const { covers, marks, words } = drawn(body);
            return put({ ...(await cover(bug, covers)), draft: { marks, words } });
          }),
        'DELETE /bugs/:id/write': ({ params }) => (asking.get(params.id)?.abort(), {}),
        // For when Claude can't be asked: the person's own words, set out the same way.
        'POST /bugs/:id/plain': async ({ params, body }) => {
          if (!String(body?.words ?? '').trim()) throw new ctx.Problem('Type a few words about what is wrong first.');
          const { bug } = await inTurn(() => finish(params.id, body));
          return put({ ...bug, ...plainMessage(bug), by: 'words' });
        },
        'DELETE /bugs/:id': ({ params }) => {
          asking.get(params.id)?.abort();
          return inTurn(() => (forget(find(params.id)), {}));
        },
      },
      async stop() {
        cancel();
        for (const a of asking.values()) a.abort();
        await helper.stop();
        await Promise.all([write, turn]);
      },
    };
  },
};
