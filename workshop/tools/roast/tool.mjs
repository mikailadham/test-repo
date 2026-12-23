/** Roast my site: photographs a page, measures it, and asks Claude what it thinks of the design. */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { openBrowser } from '../../core/browser.mjs';
import { check, fixPrompt, question, schema, shortlist, SYSTEM } from './judge.mjs';
import { CantLook, look, readAddress } from './look.mjs';
import { measure, number } from './measure.mjs';
import { forClaude } from './pictures.mjs';

const ID = /^[a-z0-9]{6,20}$/;
/** The same page, whatever comes after the ? and however it was typed. */
const samePage = (url) => `${url.host.replace(/^www\./, '')}${url.pathname.replace(/\/$/, '')}`;

export default {
  id: 'roast',
  name: 'Roast my site',
  blurb: 'Paste a link. Get the problems, circled.',
  setup(ctx) {
    const files = path.join(ctx.store.dir, 'files');
    let job = null;

    const list = () => ctx.store.read('roasts', []);
    const load = (id) => {
      const roast = ID.test(id) && list().some((r) => r.id === id) ? ctx.store.read(`roast-${id}`) : null;
      if (!roast) throw new ctx.Problem('That roast isn’t here any more.', 404);
      return roast;
    };
    const save = (roast) => {
      ctx.store.write(`roast-${roast.id}`, roast);
      const { id, url, key, title, at, facts, opinion, views } = roast;
      const row = {
        id,
        url,
        key,
        title,
        at,
        picture: views.desktop.screens[0].file,
        verdict: opinion?.verdict ?? null,
        problems: opinion?.problems.length ?? null,
        facts: Object.fromEntries(facts.map((f) => [f.id, f.count])),
      };
      ctx.store.write(
        'roasts',
        [row, ...list().filter((r) => r.id !== id)].sort((a, b) => b.at - a.at),
      );
    };
    const earlier = (roast) => list().find((r) => r.key === roast.key && r.at < roast.at);

    function step(text, count) {
      if (!job) return;
      job.text = text;
      job.count = count ?? null;
      ctx.emit('step', { id: job.id, url: job.url, text, count: job.count });
    }

    /** Asks Claude and adds what it said. When it can't, the pictures and measurements still stand. */
    async function ask(roast, signal) {
      step('Claude is looking at it. This can take a minute or two');
      const views = structuredClone(roast.views);
      for (const v of Object.values(views))
        for (const s of v.screens) s.picture = fs.readFileSync(path.join(files, s.file));
      const things = shortlist(roast.things);
      const last = earlier(roast);
      const before = last && ctx.store.read(`roast-${last.id}`)?.opinion?.problems;
      const about = { ...roast, views, things, laws: ctx.laws, before: before?.length ? before : null };
      const pictures = await forClaude(views, things);
      const answer = await ctx.claude({
        system: SYSTEM,
        prompt: question({ ...about, pictures, style: ctx.skill() }),
        images: pictures,
        schema: schema(ctx.laws, about.before),
        signal,
      });
      if (!answer.ok) return { ...roast, opinion: null, message: answer.message };
      const opinion = check(answer.data, about);
      if (!opinion.verdict || !(opinion.problems.length + opinion.good.length))
        return {
          ...roast,
          opinion: null,
          message: 'Claude’s answer didn’t match what is on the page, so it was thrown away. Ask again.',
        };
      return { ...roast, opinion, message: null };
    }

    async function roastPage(url, id, signal) {
      const views = await look(url, { openBrowser, signal, onStep: step });
      step('Measuring');
      const things = await number(views);
      const facts = measure(views, things);
      const kept = {};
      for (const v of Object.values(views)) {
        const screens = [];
        for (const [i, s] of v.screens.entries()) {
          const file = `${id}/${v.name}-${i + 1}.jpg`;
          fs.mkdirSync(path.join(files, id), { recursive: true });
          await sharp(s.picture)
            .flatten({ background: '#ffffff' })
            .jpeg({ quality: 84 })
            .toFile(path.join(files, file));
          screens.push({ file, y: Math.round(s.y * v.shrunk) });
        }
        kept[v.name] = {
          name: v.name,
          width: v.width,
          height: v.height,
          pageHeight: v.pageHeight,
          skipped: v.skipped,
          screens,
        };
      }
      const roast = {
        id,
        url: url.href,
        key: samePage(url),
        host: url.host,
        title: views.desktop.facts.title || url.host,
        signIn: views.desktop.facts.signIn,
        at: Date.now(),
        views: kept,
        things,
        facts,
        opinion: null,
        message: null,
      };
      save(roast);
      return roast;
    }

    /** One at a time: a second browser and a second question would only slow both down. */
    function begin(id, url, work) {
      if (job) throw new ctx.Problem('A roast is already going. Wait for it, or stop it.', 409);
      const stop = new AbortController();
      job = { id, url, text: 'Starting', count: null, stop };
      job.done = work(stop.signal)
        .then((roast) => {
          job = null;
          save(roast);
          ctx.emit('done', { id });
        })
        .catch((err) => {
          job = null;
          if (!(err instanceof CantLook)) ctx.log('roast failed', err);
          if (!list().some((r) => r.id === id)) removeFiles(id);
          ctx.emit('failed', {
            id,
            stopped: stop.signal.aborted,
            message: err instanceof CantLook ? err.message : 'That didn’t work. Try again.',
          });
        });
      return { id };
    }
    const removeFiles = (id) => {
      if (ID.test(id)) fs.rmSync(path.join(files, id), { recursive: true, force: true });
    };

    return {
      routes: {
        'GET /state': () => ({
          roasts: list(),
          job: job && { id: job.id, url: job.url, text: job.text, count: job.count },
        }),
        'POST /roasts': ({ body }) => {
          let url;
          try {
            url = readAddress(body?.url);
          } catch (err) {
            throw err instanceof CantLook ? new ctx.Problem(err.message) : err;
          }
          const id = Date.now().toString(36) + randomBytes(3).toString('hex');
          return begin(id, url.href, async (signal) => {
            const roast = await roastPage(url, id, signal);
            const judged = await ask(roast, signal);
            return signal.aborted ? { ...judged, message: 'Stopped before Claude answered.' } : judged;
          });
        },
        'DELETE /job': async () => {
          job?.stop.abort();
          await job?.done;
          return {};
        },
        'GET /roasts/:id': ({ params }) => {
          const roast = load(params.id);
          const used = new Set([
            ...roast.facts.flatMap((f) => f.items.map((i) => i.n)),
            ...[...(roast.opinion?.problems ?? []), ...(roast.opinion?.good ?? [])].flatMap((p) => p.items),
          ]);
          const history = list().filter((r) => r.key === roast.key && r.at <= roast.at);
          return {
            ...roast,
            things: roast.things.filter((t) => used.has(t.n)),
            laws: ctx.laws.map(({ id, name, principle }) => ({ id, name, principle })),
            last: history[1] ?? null,
            history: history.slice(0, 8).reverse(),
          };
        },
        'POST /roasts/:id/ask': ({ params }) => {
          const roast = load(params.id);
          return begin(roast.id, roast.url, (signal) => ask(roast, signal));
        },
        'POST /roasts/:id/prompt': ({ params, body }) => {
          const picks = Array.isArray(body?.picks) ? body.picks : [];
          const made = fixPrompt(load(params.id), picks, ctx.laws);
          if (!made) throw new ctx.Problem('Pick at least one problem first.');
          return made;
        },
        'DELETE /roasts/:id': ({ params }) => {
          const roast = load(params.id);
          ctx.store.write(
            'roasts',
            list().filter((r) => r.id !== roast.id),
          );
          removeFiles(roast.id);
          fs.rmSync(path.join(ctx.store.dir, `roast-${roast.id}.json`), { force: true });
          return {};
        },
      },
      async stop() {
        job?.stop.abort();
        await job?.done;
      },
    };
  },
};
