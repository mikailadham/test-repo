/** Reel catcher: screenshots of effects in, "have it", "close to it" or "new" out. */
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { shrink } from '../../core/images.mjs';
import { inside } from '../../core/store.mjs';
import { remember, wishes } from './catalogue.mjs';
import { line, nameKey, readPictures } from './read.mjs';

const SITE = 'https://test-repo-production-27042116.up.railway.app';
/** More than this in one question and small text gets missed. A long batch is read in parts. */
const AT_ONCE = 6;
const MOST = 40;
/** The Share menu can't say when it has sent the last picture, so wait for a quiet moment. */
const QUIET = { key: 5_000, page: 20_000 };
const KEY_LIFE = 15 * 60_000;

const newId = () => randomBytes(8).toString('hex');

export default {
  id: 'reels',
  name: 'Reel catcher',
  blurb: 'Send a screenshot of a reel and see which effects are new.',
  phone: ['GET /items', 'POST /items', 'POST /batches/:id/done', 'GET /files', 'GET /shortcut'],

  setup(ctx) {
    const { Problem, store } = ctx;
    const files = path.join(store.dir, 'files');
    fs.mkdirSync(files, { recursive: true });
    const effectIds = new Set(ctx.effects.map((e) => e.id));

    const batches = () => store.read('batches', []);
    const known = () => store.read('known', []);
    const settings = () => ({ site: SITE, ...store.read('settings', {}) });
    const changed = (extra = {}) => ctx.emit('changed', extra);

    /** Changes one batch and saves it. Everything between reading and saving happens at once. */
    function edit(id, change) {
      const list = batches();
      const batch = list.find((b) => b.id === id);
      if (!batch) return null;
      change(batch);
      store.write('batches', list);
      return batch;
    }
    const find = (id) => {
      const batch = batches().find((b) => b.id === id);
      if (!batch) throw new Problem('That batch isn’t here any more.', 404);
      return batch;
    };

    // Anything still being read when Workshop closed won't finish by itself.
    const cut = batches().filter((b) => b.state === 'waiting' || b.state === 'reading');
    for (const b of cut)
      edit(b.id, (x) => Object.assign(x, { state: 'failed', error: 'Workshop closed before this was read.' }));

    const timers = new Map();
    const reading = new Map();
    const soon = (id, ms) => {
      clearTimeout(timers.get(id));
      timers.set(id, setTimeout(() => read(id), ms).unref());
    };

    async function read(id) {
      clearTimeout(timers.get(id));
      timers.delete(id);
      if (reading.has(id)) return;
      const control = new AbortController();
      reading.set(id, control);
      const batch = edit(id, (b) => Object.assign(b, { state: 'reading', error: null, found: [] }));
      changed();
      try {
        for (let i = 0; batch && i < batch.pictures.length; i += AT_ONCE) {
          const part = batch.pictures.slice(i, i + AT_ONCE);
          const so = known();
          const got = await readPictures(ctx.claude, {
            images: part.map((p) => ({ data: fs.readFileSync(path.join(files, p.file)), type: 'image/jpeg' })),
            first: i + 1,
            total: batch.pictures.length,
            effects: ctx.effects,
            seen: so.slice(-250),
            before: (batches().find((b) => b.id === id)?.found ?? []).map((f) => {
              const name = so.find((k) => k.id === f.known)?.name;
              return f.number ? `${f.number}. ${name}` : name;
            }),
            signal: control.signal,
          });
          if (!got.ok) {
            edit(id, (b) => Object.assign(b, { state: 'failed', error: got.message }));
            return;
          }
          const all = known();
          const saved = edit(id, (b) => {
            for (const f of got.found) {
              const entry = remember(
                all,
                f,
                b.found.map((x) => x.known),
              );
              const pictures = f.pictures.map((n) => part[n - 1].id);
              const twice = b.found.find((x) => x.known === entry.id);
              if (twice) twice.pictures = [...new Set([...twice.pictures, ...pictures])];
              else {
                // What this reel called it, when that isn't the name it was first seen under.
                const as = nameKey(f.name) === nameKey(entry.name) ? null : f.name;
                b.found.push({ known: entry.id, number: f.number, pictures, as });
              }
            }
          });
          if (!saved) return; // Removed while Claude was reading.
          store.write('known', all);
          changed();
        }
        edit(id, (b) => Object.assign(b, { state: 'ready' }));
      } catch (err) {
        ctx.log('reading failed', err);
        edit(id, (b) => Object.assign(b, { state: 'failed', error: 'Something went wrong while reading. Try again.' }));
      } finally {
        reading.delete(id);
        changed({ done: id });
      }
    }

    /** Which batch a new picture joins. A new one, unless this one is still being sent. */
    function batchFor(who, wanted) {
      const open = batches().filter((b) => b.state === 'waiting' && b.pictures.length < MOST);
      const same = open.find((b) => (who.kind === 'key' ? b.by === who.id : b.id === wanted));
      if (same) return same.id;
      const from = who.kind === 'pc' ? 'This PC' : who.kind === 'key' ? 'the Share menu' : line(who.name, 40);
      const batch = { id: newId(), by: who.id ?? 'pc', from, at: Date.now(), state: 'waiting', error: null };
      store.write('batches', [...batches(), { ...batch, pictures: [], found: [] }]);
      return batch.id;
    }

    async function add({ body, query, who }) {
      if (!Buffer.isBuffer(body) || !body.length) throw new Problem('No picture arrived. Try sending it again.');
      const small = await shrink(body);
      if (!small) throw new Problem('That isn’t a picture Workshop can read. A normal screenshot works best.', 415);
      if (who.kind === 'key') used(who.id);
      const print = createHash('sha256').update(small.data).digest('hex');

      const old = batches().find((b) => b.pictures.some((p) => p.print === print));
      if (old) {
        // Sending it again is a fair way to ask for another try.
        if (old.state === 'failed') soon(old.id, 500);
        return { already: true, batch: old.id, at: old.at };
      }
      const picture = { id: newId(), file: `${print.slice(0, 24)}${small.ext}`, print };
      Object.assign(picture, { width: small.width, height: small.height });
      fs.writeFileSync(path.join(files, picture.file), small.data);
      const batch = batchFor(who, query.batch);
      edit(batch, (b) => b.pictures.push(picture));
      soon(batch, who.kind === 'key' ? QUIET.key : QUIET.page);
      changed();
      return { already: false, batch };
    }

    // The iPhone shortcut. The key itself is only held here, for a few minutes, so it can be copied.
    let pending = null;
    const keys = () => store.read('shortcuts', []);
    const waiting = () => (pending && pending.ends > Date.now() ? pending : (pending = null));
    function used(id) {
      const list = keys();
      const key = list.find((k) => k.id === id);
      if (!key) return;
      key.used = Date.now();
      store.write('shortcuts', list);
      changed({ shortcut: true });
    }

    const knownEntry = (id, change) => {
      const list = known();
      const entry = list.find((k) => k.id === id);
      if (!entry) throw new Problem('That effect isn’t here any more.', 404);
      change(entry);
      store.write('known', list);
      changed();
      return { ok: true };
    };

    return {
      routes: {
        'GET /items': ({ who }) => {
          if (who.kind === 'key') throw new Problem('This key can only send pictures.', 403);
          const list = batches();
          const all = known();
          return {
            batches: list
              .map(({ by: _by, ...b }) => ({ ...b, pictures: b.pictures.map(({ print: _print, ...p }) => p) }))
              .reverse(),
            known: Object.fromEntries(all.map(({ names: _names, ...k }) => [k.id, k])),
            wishes: wishes(all, list)
              .sort((a, b) => b.first - a.first)
              .map((k) => k.id),
            effects: ctx.effects,
            site: settings().site,
            can: { ramble: Boolean(ctx.tool('ramble')), nightShift: Boolean(ctx.tool('night-shift')) },
          };
        },

        'POST /items': async (req) => {
          const got = await add(req);
          if (req.who.kind !== 'key') return got;
          // The shortcut shows this as it is, so it has to read well.
          return { Workshop: got.already ? 'You already sent this one.' : 'Caught. Have a look on your PC.' };
        },

        'POST /batches/:id/done': ({ params, who }) => {
          if (who.kind === 'key') throw new Problem('This key can only send pictures.', 403);
          if (find(params.id).state === 'waiting') read(params.id);
          return { ok: true };
        },
        'POST /batches/:id/again': ({ params }) => {
          if (find(params.id).state !== 'waiting') read(params.id);
          return { ok: true };
        },
        'POST /batches/:id/stop': ({ params }) => {
          reading.get(params.id)?.abort();
          return { ok: true };
        },
        'DELETE /batches/:id': ({ params }) => {
          const batch = find(params.id);
          clearTimeout(timers.get(batch.id));
          reading.get(batch.id)?.abort();
          const rest = batches().filter((b) => b.id !== batch.id);
          store.write('batches', rest);
          // Forget effects only this batch had, unless the person has said something about them.
          const still = new Set(rest.flatMap((b) => b.found.map((f) => f.known)));
          store.write(
            'known',
            known().filter((k) => still.has(k.id) || k.fixed || k.sent || k.skip),
          );
          for (const p of batch.pictures) {
            const file = inside(files, p.file);
            if (file) fs.rmSync(file, { force: true });
          }
          changed();
          return { ok: true };
        },

        'POST /known/:id': ({ params, body }) => {
          const { match, effect = null } = body;
          if (!['have', 'close', 'new'].includes(match)) throw new Problem('Pick have it, close to it or new.');
          if (match !== 'new' && !effectIds.has(effect)) throw new Problem('Pick the effect on your site it matches.');
          return knownEntry(params.id, (k) =>
            Object.assign(k, {
              match,
              effect: match === 'new' ? null : effect,
              why: k.match === match && k.effect === effect ? k.why : '',
              sure: true,
              fixed: true,
            }),
          );
        },
        'POST /known/:id/skip': ({ params, body }) => knownEntry(params.id, (k) => (k.skip = body.skip === true)),
        'POST /sent': ({ body }) => {
          if (!['ramble', 'night-shift'].includes(body.to)) throw new Problem('That can’t be sent there.');
          const ids = new Set(Array.isArray(body.ids) ? body.ids : []);
          const list = known();
          for (const k of list) if (ids.has(k.id)) k.sent = { to: body.to, at: Date.now() };
          store.write('known', list);
          changed();
          return { ok: true };
        },

        'POST /settings': ({ body }) => {
          let url;
          try {
            url = new URL(String(body.site).trim());
          } catch {
            url = null;
          }
          if (!url || !/^https?:$/.test(url.protocol) || url.username)
            throw new Problem('That isn’t a web address. It should start with https://');
          const site = `${url.origin}${url.pathname}`.replace(/\/+$/, '');
          store.write('settings', { ...settings(), site });
          changed();
          return { site };
        },

        'GET /shortcut': ({ who }) => {
          if (who.kind === 'key') throw new Problem('This key can only send pictures.', 403);
          const now = waiting();
          const fresh = now && { key: now.key, url: now.url, ends: now.ends };
          return who.kind === 'pc' ? { keys: keys(), fresh } : { fresh };
        },
        'POST /shortcut': () => {
          const made = ctx.phoneKey('iPhone Share menu');
          if (!made.url) throw new Problem('Turn phones on first, then make the key.');
          pending = { id: made.id, key: made.key, url: `${made.url}/items`, ends: Date.now() + KEY_LIFE };
          store.write('shortcuts', [...keys(), { id: made.id, url: pending.url, at: Date.now(), used: null }]);
          changed({ shortcut: true });
          return { id: made.id };
        },
        'DELETE /shortcut/:id': ({ params }) => {
          ctx.forgetKey(params.id);
          if (pending?.id === params.id) pending = null;
          store.write(
            'shortcuts',
            keys().filter((k) => k.id !== params.id),
          );
          changed({ shortcut: true });
          return { ok: true };
        },
      },
      api: {},
      stop() {
        for (const t of timers.values()) clearTimeout(t);
        for (const c of reading.values()) c.abort();
      },
    };
  },
};
