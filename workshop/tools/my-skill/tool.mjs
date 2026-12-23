/** Your Claude skill: the person's rules and taste, as one file Claude reads. */
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { frontMatter, skillsFolder } from '../../core/skills.mjs';
import { inside } from '../../core/store.mjs';
import { makeZip } from '../../core/zip.mjs';
import { allRules, changesIn, clean, MARK, NAME, SECTIONS, skillText } from './rules.mjs';

const LONGEST = 600;
const MOST = 80;
const print = (data) => createHash('sha256').update(data).digest('hex').slice(0, 24);
const BACKUP = /^\d{8}-\d{6}-[a-z0-9]{4}\.md$/;

/** Windows can refuse a rename for a moment while something else has the file open, so try again. */
async function swapIn(from, to) {
  for (let i = 0; ; i++) {
    try {
      return fs.renameSync(from, to);
    } catch (err) {
      if (i >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) {
        fs.rmSync(from, { force: true });
        throw err;
      }
      await new Promise((r) => setTimeout(r, 25 * (i + 1)));
    }
  }
}
const about = (file) => {
  try {
    return fs.lstatSync(file);
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
};

export default {
  id: 'my-skill',
  name: 'Your Claude skill',
  blurb: 'What Claude knows about how you like things.',
  phone: [],
  setup(ctx) {
    const { store, Problem } = ctx;
    const folder = path.join(skillsFolder(ctx.home), NAME);
    const file = path.join(folder, 'SKILL.md');
    const backups = path.join(store.dir, 'backups');

    const kept = () => ({ edits: {}, mine: [], ...store.read('rules', {}) });
    const taste = () => store.read('taste', null);
    const rules = () => allRules(kept(), taste());
    const text = () => skillText(rules(), taste());

    /**
     * What is in the folder now:
     *   none    nothing there
     *   same    ours, and up to date
     *   old     ours, and the rules here have changed since
     *   edited  ours, but someone changed the file after Workshop wrote it
     *   other   Workshop didn't make it
     *   link    it leads somewhere else, so we leave it alone
     * `seen` stands for exactly this file, so an install can check it is still the one they agreed to replace.
     */
    function installed() {
      const dir = about(folder);
      const own = about(file);
      if (dir?.isSymbolicLink() || own?.isSymbolicLink() || (dir && !dir.isDirectory()) || (own && !own.isFile()))
        return { state: 'link', seen: null };
      if (!own) return { state: 'none', seen: dir ? 'folder' : 'nothing' };
      const now = fs.readFileSync(file);
      const seen = print(now);
      const last = store.read('installed', null);
      if (last?.print === seen) return { state: seen === print(text()) ? 'same' : 'old', seen, at: last.at };
      const words = now.toString('utf8');
      const made = (frontMatter(words).metadata ?? '').includes(MARK);
      return { state: made ? 'edited' : 'other', seen, words };
    }

    const copies = () => {
      let names;
      try {
        names = fs.readdirSync(backups);
      } catch {
        return [];
      }
      return names
        .filter((n) => BACKUP.test(n))
        .sort()
        .reverse()
        .slice(0, 20)
        .map((id) => ({ id, at: fs.statSync(path.join(backups, id)).mtimeMs }));
    };

    function state() {
      const all = rules();
      const words = text();
      const { words: _words, ...now } = installed();
      const t = taste();
      return {
        sections: SECTIONS,
        rules: all,
        text: words,
        size: words
          .replace(/^---[\s\S]*?---/, '')
          .trim()
          .split(/\s+/).length,
        folder,
        installed: now,
        backups: copies(),
        taste: t && {
          at: t.at,
          clear: t.topics.filter((x) => x.state === 'clear').length,
          lean: t.topics.filter((x) => x.state === 'lean').length,
          unclear: t.unclear,
          style: t.style,
        },
      };
    }

    function save(next) {
      store.write('rules', next);
      ctx.emit('changed', {});
      return state();
    }
    const wording = (value) => {
      const t = clean(value);
      if (!t) throw new Problem('Write the rule first.');
      if (t.length > LONGEST) throw new Problem('That’s too long for one rule. Split it into two or three.');
      return t;
    };
    const section = (value) => {
      if (!SECTIONS.some((s) => s.id === value)) throw new Problem('Choose where the rule goes.');
      return value;
    };
    const findRule = (key) => {
      const r = rules().find((x) => x.key === key);
      if (!r) throw new Problem('That rule isn’t here any more.', 404);
      return r;
    };
    const mineWith = (list, value, where) => {
      if (list.length >= MOST) throw new Problem('That’s a lot of rules. Take one out before you add another.');
      return [...list, { id: `mine-${randomBytes(5).toString('hex')}`, section: where, text: value }];
    };

    /** Writes the file, after putting what was there in Workshop's own folder. */
    async function put(data, seen) {
      const now = installed();
      if (now.state === 'link')
        throw new Problem(
          `${folder} is a shortcut to somewhere else, so Workshop won’t write there. Move it, then try again.`,
          409,
        );
      if (now.seen !== seen)
        throw new Problem('The file in Claude’s folder changed just now. Look again before you replace it.', 409);
      fs.mkdirSync(folder, { recursive: true });
      if (!inside(skillsFolder(ctx.home), file))
        throw new Problem('That folder leads somewhere else, so nothing was written.', 409);
      if (about(file)) {
        fs.mkdirSync(backups, { recursive: true });
        const day = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
        fs.copyFileSync(
          file,
          path.join(backups, `${day}-${randomBytes(2).toString('hex')}.md`),
          fs.constants.COPYFILE_EXCL,
        );
      }
      const temp = path.join(folder, `SKILL.md.${process.pid}.tmp`);
      fs.writeFileSync(temp, data);
      await swapIn(temp, file);
    }

    return {
      routes: {
        'GET /state': () => state(),
        'POST /rules': ({ body }) => {
          const k = kept();
          return save({ ...k, mine: mineWith(k.mine, wording(body?.text), section(body?.section)) });
        },
        /** Rewords a rule, turns it on or off, or puts Workshop's wording back. */
        'POST /rules/:key': ({ params, body }) => {
          const k = kept();
          const r = findRule(params.key);
          if (r.mine) {
            k.mine = k.mine.map((m) =>
              m.id !== r.key
                ? m
                : {
                    ...m,
                    ...(body.text !== undefined && { text: wording(body.text) }),
                    ...(typeof body.on === 'boolean' && { off: !body.on }),
                  },
            );
            return save(k);
          }
          const e = { ...k.edits[r.key] };
          if (body.text !== undefined)
            Object.assign(e, { text: wording(body.text), section: r.section, was: r.auto ?? e.was });
          if (typeof body.on === 'boolean') Object.assign(e, { off: !body.on, was: e.was ?? r.auto });
          if (body.reset) delete e.text;
          if (body.seen) e.was = r.auto; // They read the test's new wording and kept their own.
          if (e.text === r.auto) delete e.text;
          const { [r.key]: _old, ...others } = k.edits;
          k.edits = e.text === undefined && !e.off ? others : { ...others, [r.key]: e };
          return save(k);
        },
        'DELETE /rules/:key': ({ params }) => {
          const k = kept();
          const r = findRule(params.key);
          if (r.mine) return save({ ...k, mine: k.mine.filter((m) => m.id !== r.key) });
          if (r.auto !== null) throw new Problem('Turn this one off instead.');
          const { [r.key]: _old, ...others } = k.edits;
          return save({ ...k, edits: others });
        },
        /** `seen` is what the page showed when they said yes. */
        'POST /install': async ({ body }) => {
          const list = rules().filter((r) => r.on);
          const words = text();
          await put(words, body?.seen);
          store.write('installed', {
            print: print(words),
            at: Date.now(),
            rules: list.map(({ key, section: s, text: t }) => ({ key, section: s, text: t })),
          });
          ctx.emit('changed', {});
          return state();
        },
        /** Brings in what was changed in the installed file, so it isn't lost at the next install. */
        'POST /collect': ({ body }) => {
          const now = installed();
          if (!['edited', 'other'].includes(now.state) || now.seen !== body?.seen)
            throw new Problem('The file changed just now. Look again first.', 409);
          const ours = now.state === 'edited';
          const last = store.read('installed', null);
          const from = ours ? (last?.rules ?? rules().filter((r) => r.on)) : [];
          const { reworded, added, removed } = changesIn(now.words, from);
          const k = kept();
          const all = new Map(rules().map((r) => [r.key, r]));
          for (const { key, text: t } of reworded) {
            const r = all.get(key);
            if (r?.mine) k.mine = k.mine.map((m) => (m.id === key ? { ...m, text: wording(t) } : m));
            else if (r)
              k.edits[key] = { ...k.edits[key], text: wording(t), section: r.section, was: r.auto ?? undefined };
            else added.push({ section: from.find((f) => f.key === key).section, text: t });
          }
          for (const key of removed) {
            const r = all.get(key);
            if (r?.mine) k.mine = k.mine.map((m) => (m.id === key ? { ...m, off: true } : m));
            else if (r) k.edits[key] = { ...k.edits[key], off: true, was: k.edits[key]?.was ?? r.auto };
          }
          const have = new Set([...all.values()].map((r) => r.text));
          let count = reworded.length + removed.length;
          for (const a of added) {
            // Long passages are cut into rule-sized pieces, so nothing is dropped.
            for (const piece of a.text.match(new RegExp(`.{1,${LONGEST}}(?=\\s|$)|.{1,${LONGEST}}`, 'gu')) ?? []) {
              if (have.has(piece.trim())) continue;
              k.mine = mineWith(k.mine, wording(piece), a.section);
              count += 1;
            }
          }
          // The file now counts as read, so installing over it is safe.
          if (ours) store.write('installed', { print: now.seen, at: Date.now(), rules: [...rulesAfter(k)] });
          return { ...save(k), count };
        },
        'POST /restore': async ({ body }) => {
          const id = String(body?.id ?? '');
          const from = BACKUP.test(id) && inside(backups, path.join(backups, id));
          if (!from || !about(from)?.isFile()) throw new Problem('That older version isn’t there any more.', 404);
          await put(fs.readFileSync(from), body.seen);
          ctx.emit('changed', {});
          return state();
        },
        'GET /backups/:id': ({ params }) => {
          const from = BACKUP.test(params.id) && inside(backups, path.join(backups, params.id));
          if (!from || !about(from)?.isFile()) throw new Problem('That older version isn’t there any more.', 404);
          return { text: fs.readFileSync(from, 'utf8') };
        },
        /** The Claude app wants the folder itself at the top of the zip. */
        'GET /zip': () => ({
          name: `${NAME}.zip`,
          data: makeZip([{ name: `${NAME}/SKILL.md`, data: Buffer.from(text()) }]).toString('base64'),
        }),
      },
      api: {
        /** The taste test hands its result over here. Nothing the person wrote changes. */
        setTaste(result) {
          store.write('taste', result);
          ctx.emit('changed', {});
        },
        text,
      },
    };

    function* rulesAfter(k) {
      for (const { key, section: s, text: t, on } of allRules(k, taste())) if (on) yield { key, section: s, text: t };
    }
  },
};
