/**
 * Night shift: a list of jobs Claude does by itself, one at a time, each in its own copy.
 *
 * This is the only tool that lets Claude change files. The rules that keep that safe are in
 * `lib/checks.mjs` (what it may run), `lib/programs.mjs` (what it can reach) and `lib/copies.mjs`
 * (where it works, and how the work leaves).
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { startKeeper } from './lib/awake.mjs';
import { getPackages, readProject, rules, runChecks, serve, takePictures } from './lib/checks.mjs';
import { jobPrompt, QUESTIONS, questionsPrompt, ready, STOPS_ALL, work } from './lib/claude-run.mjs';
import {
  addedText,
  alreadyThere,
  bringIn,
  changedFiles,
  clearAway,
  commit,
  CopyProblem,
  git,
  lookAt,
  makeCopy,
  push,
  listFiles,
  resetSettings,
  setBranch,
} from './lib/copies.mjs';
import { browse, findProjects } from './lib/places.mjs';
import { lockedEnv, run, which } from './lib/programs.mjs';
import { findSecrets, secretFile } from '../../core/secrets.mjs';

const text = (v, max) => (typeof v === 'string' ? v.replace(/\0/g, '').trim().slice(0, max) : '');
const list = (v, max = 8) =>
  Array.isArray(v)
    ? v
        .map((x) => text(x, 600))
        .filter(Boolean)
        .slice(0, max)
    : [];
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export default {
  id: 'night-shift',
  name: 'Night shift',
  blurb: 'Leave jobs for Claude, look in the morning.',
  phone: ['GET /jobs', 'GET /files'],

  setup(ctx) {
    const { Problem, store } = ctx;
    const data = path.dirname(store.dir);
    const copies = path.join(store.dir, 'copies');
    const empty = path.join(store.dir, 'empty');
    const logs = path.join(store.dir, 'logs');
    fs.mkdirSync(logs, { recursive: true });
    const copyOf = (id) => path.join(copies, id, 'project');

    let jobs = store.read('jobs', []);
    let shift = store.read('shift', { on: false });
    /** The job being worked on now: `{ id, off, now }`. */
    let active = null;
    let keeper = null;
    let night = null;
    let closing = false;
    const closed = new AbortController();
    const views = new Map();

    // Anything that was going on when Workshop closed didn't finish.
    for (const job of jobs) {
      if (job.state === 'running')
        end(job, { verdict: 'interrupted', why: 'Workshop was closed while this was running.' });
      if (job.state === 'asking')
        Object.assign(job, {
          state: 'questions',
          askProblem: 'Workshop was closed before Claude could ask. Ask again, or let Claude decide.',
        });
    }
    if (shift.on)
      shift = { ...shift, on: false, ended: Date.now(), why: 'Workshop was closed before the night shift was over.' };
    save();

    function save() {
      store.write('jobs', jobs);
      store.write('shift', shift);
    }
    let waiting = null;
    /** Tells open pages to look again. They're told that something changed, not what. */
    function tell(now) {
      if (now) {
        save();
        ctx.emit('changed', {});
      } else waiting ??= setTimeout(() => ((waiting = null), ctx.emit('changed', {})), 400);
    }
    let working = false;
    /** Tells the desk when to go dark. It stays dark from one job to the next, until nothing is running. */
    function setWorking(on) {
      if (working === on) return;
      working = on;
      ctx.emit('working', { on });
    }
    function find(id, ...states) {
      const job = jobs.find((j) => j.id === id);
      if (!job) throw new Problem('That job isn’t there any more.', 404);
      if (states.length && !states.includes(job.state))
        throw new Problem('That can’t be done with this job right now.', 409);
      return job;
    }
    const forPerson = (err, fallback) => (err instanceof CopyProblem ? err.message : (ctx.log(err), fallback));
    function end(job, result) {
      job.state = 'ended';
      job.ended = Date.now();
      job.seen = false;
      delete job.step;
      job.result = { ...job.result, ...result };
    }

    // ---- Adding a job ----

    async function placeFor(input) {
      if (!input) return null;
      if (input.kind === 'new') return { kind: 'new' };
      if (input.kind !== 'copy') throw new Problem('Choose where the job happens.');
      try {
        return { kind: 'copy', ...(await lookAt(input.folder, { home: ctx.home, data })) };
      } catch (err) {
        throw new Problem(forPerson(err, 'That folder couldn’t be opened. Choose another one.'));
      }
    }

    async function describe(place) {
      if (place.kind === 'new') return 'A new, empty project.';
      const { pkg, scripts, packages } = readProject(place.folder);
      let readme = '';
      try {
        readme = fs.readFileSync(path.join(place.folder, 'README.md'), 'utf8').slice(0, 2000);
      } catch {
        // Plenty of projects have none.
      }
      return [
        `A copy of the project “${place.name}”.`,
        pkg &&
          `Uses: ${packages.slice(0, 40).join(', ') || 'no packages'}. Commands: ${Object.keys(scripts).join(', ') || 'none'}.`,
        `Files:\n${(await listFiles(place)).join('\n')}`,
        readme && `README:\n${readme}`,
      ]
        .filter(Boolean)
        .join('\n\n');
    }

    async function ask(job) {
      Object.assign(job, { state: 'asking', questions: [], choices: [], askProblem: null });
      const turn = (job.turn = randomBytes(4).toString('hex'));
      tell(true);
      let got;
      try {
        got = await ctx.claude({
          prompt: questionsPrompt(job, await describe(job.place), ctx.skill()),
          schema: QUESTIONS,
          signal: closed.signal,
        });
      } catch (err) {
        ctx.log(err);
        got = { ok: false, message: 'Claude couldn’t ask its questions.' };
      }
      // The job may have been changed or taken away while Claude was thinking.
      if (closing || job.turn !== turn || job.state !== 'asking' || !jobs.includes(job)) return;
      if (!got.ok) Object.assign(job, { state: 'questions', askProblem: got.message });
      else {
        job.questions = (Array.isArray(got.data?.questions) ? got.data.questions : []).slice(0, 4).flatMap((q, i) => {
          const options = [...new Set(list(q.options, 4))];
          const question = text(q.question, 300);
          const suggest = text(q.suggest, 600);
          return question
            ? [
                {
                  id: `q${i + 1}`,
                  question,
                  why: text(q.why, 300),
                  options,
                  suggest: options.includes(suggest) ? suggest : (options[0] ?? null),
                },
              ]
            : [];
        });
        job.state = job.questions.length ? 'questions' : 'ready';
      }
      tell(true);
    }

    function read(body) {
      const title = text(body?.title, 80);
      const prompt = text(body?.prompt, 20_000);
      if (!title) throw new Problem('Give the job a short name.');
      if (!prompt) throw new Problem('Say what you want done.');
      return { title, prompt };
    }
    const minutes = (v) => ([30, 60, 120, 240].includes(v) ? v : 60);

    async function put(job, body) {
      const next = { ...read(body), minutes: minutes(body.minutes), upload: body.upload !== false };
      next.place = await placeFor(body.place);
      Object.assign(job, next);
      if (!jobs.includes(job)) jobs.push(job);
      if (job.place) ask(job);
      else Object.assign(job, { state: 'place', questions: [], choices: [] });
      tell(true);
      return { id: job.id };
    }
    const fresh = (from) => ({ id: randomBytes(4).toString('hex'), added: Date.now(), from: text(from, 60) || null });

    // ---- The night ----

    /** Does one job from start to end. Returns why the night can't go on, or null when it can. */
    async function doJob(job) {
      const off = new AbortController();
      active = { id: job.id, off, now: 'Getting ready' };
      Object.assign(job, { state: 'running', started: Date.now(), result: { left: [] } });
      const { signal } = off;
      const folder = path.join(copies, job.id);
      const logFile = path.join(logs, `${job.id}.txt`);
      fs.writeFileSync(logFile, '');
      const log = (line) => fs.appendFileSync(logFile, `${new Date().toLocaleTimeString()}  ${line}\n`);
      const step = (now) => {
        active.now = now;
        log(now);
        tell();
      };
      tell(true);
      const deadline = Date.now() + job.minutes * 60_000;
      const left = [];
      let made = null;
      let claude = null;
      try {
        const program = await ready(ctx.home, empty);
        if (!program.ok) {
          // It never began, so it keeps its place on the list.
          Object.assign(job, { state: 'ready', started: null, result: null });
          shift.jobs = shift.jobs.filter((id) => id !== job.id);
          return program.message;
        }
        setWorking(true);
        step('Making the copy');
        // Look again: the project may have moved or changed since the job was added.
        if (job.place.kind === 'copy')
          job.place = { kind: 'copy', ...(await lookAt(job.place.folder, { home: ctx.home, data })) };
        made = await makeCopy(job, { folder, signal });
        const { copy, branch, base } = made;
        job.result = { ...job.result, branch, base };
        job.config = made.config;
        save();
        if (job.place.unsaved)
          left.push(
            `${job.place.unsaved === 1 ? 'One file' : `${job.place.unsaved} files`} you hadn’t saved in git yet. The copy starts from your last commit.`,
          );
        if (job.place.submodules) left.push('Projects inside this project (git submodules). They weren’t copied.');
        for (const f of made.left.slice(0, 12)) left.push(`${f.name}. ${f.why}`);

        const locked = { env: lockedEnv(empty), signal, keeper, onStart: ({ pid }) => keeper.hold(pid) };
        step('Getting its packages');
        const got = await getPackages(copy, { ...locked, timeout: Math.max(1000, deadline - Date.now()) });
        if (got && !got.ok && !got.ended) {
          log(got.out);
          left.push('The project’s packages couldn’t all be downloaded, so parts of it may not have run.');
        }
        const project = readProject(copy);
        const limits = rules(project);
        const held = project.held.map((s) => `“${s}”`);
        if (held.length)
          left.push(
            `${held.join(', ')} never ran, because ${held.length === 1 ? 'it sends' : 'they send'} things out.`,
          );

        if (!signal.aborted) {
          step('Claude is starting');
          claude = await work(program, {
            copy,
            rules: limits,
            empty,
            signal,
            keeper,
            log,
            tell: step,
            prompt: jobPrompt(job, {
              rules: limits,
              project,
              style: ctx.skill(),
              about: made.left.length
                ? 'Some files were left out of this copy because they hold passwords or are very big.'
                : null,
            }),
            timeout: Math.max(1000, deadline - Date.now()),
            onStart: ({ pid }) => keeper.hold(pid),
          });
        } else claude = { ok: false, code: 'stopped', message: 'You stopped it.', report: null, refused: [] };
        if (closing) return null;

        // From here on it's Workshop's own code, working on what was left behind.
        step('Saving the work');
        resetSettings(copy, made.config);
        const id = await commit(copy, {
          branch,
          parent: base,
          message: `${job.title}\n\nMade by night shift in Workshop.\n`,
        });
        const files = id ? await changedFiles(copy, base, id) : [];
        const now = readProject(copy);
        const report = claude.report ?? {};
        Object.assign(job.result, {
          commit: id,
          files: files.slice(0, 200),
          fileCount: files.length,
          packages: now.packages.filter((p) => !project.packages.includes(p)),
          done: list(report.done),
          leftOut: list(report.left_out),
          howToSee: text(report.how_to_see, 400),
          refused: claude.refused.slice(0, 8),
          left,
          checks: [],
          pictures: [],
        });
        if (!claude.ok) {
          end(job, {
            verdict: claude.code,
            why: claude.message,
            resets: claude.resets ?? null,
            detail: claude.detail ?? null,
          });
          if (claude.code === 'stopped') return claude.message;
          if (!STOPS_ALL.has(claude.code)) return null;
          return `${claude.message}${claude.resets ? ` It resets at ${clock(claude.resets)}.` : ''}`;
        }
        if (!id) {
          end(job, { verdict: 'nothing', why: 'Claude finished without changing any files.' });
          return null;
        }

        // Claude may have added packages, and its own install skipped their scripts. Keep it that way.
        step('Checking the work');
        if (job.result.packages.length || (!project.packages.length && now.packages.length))
          await getPackages(copy, locked, { scripts: false });
        const checks = await runChecks(copy, locked, step);
        const buildFailed = checks.some((c) => c.command.endsWith(' build') && c.ok === false);
        if (!signal.aborted && !buildFailed) {
          step('Taking pictures');
          const shown = await look(copy, { signal });
          if (shown) {
            const pages = [...new Set(list(report.pages, 3).filter((p) => /^\/(?!\/)/.test(p)))];
            let seen;
            try {
              seen = await takePictures(shown.url, {
                pages: pages.length ? pages : ['/'],
                signal,
                save: async ({ data: bytes, ext }) => {
                  const name = `${job.id}-${randomBytes(3).toString('hex')}${ext}`;
                  await fs.promises.writeFile(path.join(store.dir, 'files', name), bytes);
                  return name;
                },
              });
            } finally {
              await shown.stop();
            }
            job.result.pictures = seen.pictures;
            if (seen.check) checks.push(seen.check);
            job.result.canLook = true;
          } else left.push('Pictures. This project doesn’t open as a page in a browser.');
        } else if (buildFailed) left.push('Pictures, because the build failed.');
        job.result.checks = checks;
        if (closing) return null;
        if (signal.aborted) {
          end(job, { verdict: 'stopped', why: 'You stopped it before the checks were done.' });
          return 'You stopped it.';
        }
        const ran = checks.filter((c) => c.ok !== null);
        const failed = ran.filter((c) => !c.ok);
        const verdict = failed.length
          ? 'broken'
          : claude.report?.finished !== true
            ? 'partly'
            : ran.length
              ? 'checked'
              : 'unchecked';
        const why = {
          broken: `${failed.map((c) => c.name).join(' and ')} failed.`,
          partly: claude.report
            ? 'Claude says some of it is missing. See what was left out.'
            : 'Claude didn’t say what it did, so look before you use it.',
          checked: null,
          unchecked: 'There was nothing here that could check it. Look before you use it.',
        }[verdict];
        Object.assign(job.result, { verdict, why });
        if (job.upload && job.place.github) {
          step('Uploading a draft');
          job.result.upload = await upload(job, { copy, signal });
        }
        if (closing) return null;
        end(job, { verdict, why });
        return null;
      } catch (err) {
        if (closing) return null;
        const stopped = signal.aborted;
        if (!stopped) ctx.log(err, err.detail ?? '');
        if (err.detail) log(err.detail);
        end(job, {
          left,
          verdict: stopped ? 'stopped' : 'failed',
          why: stopped
            ? 'You stopped it.'
            : forPerson(err, 'Something went wrong in Workshop itself. The log says more.'),
        });
        return stopped ? 'You stopped it.' : null;
      } finally {
        if (!closing) {
          active = null;
          tell(true);
        }
      }
    }

    async function runNight() {
      let why = 'Every job on the list has run.';
      for (;;) {
        const job = jobs.find((j) => j.state === 'ready');
        if (closing) return;
        if (!job) break;
        shift.jobs.push(job.id);
        const halt = await doJob(job);
        if (closing) return;
        if (halt) {
          const left = jobs.filter((j) => j.state === 'ready').length;
          why = `${halt}${left ? ` ${left === 1 ? 'One job is' : `${left} jobs are`} still waiting.` : ''}`;
          break;
        }
      }
      setWorking(false);
      keeper?.stop();
      keeper = null;
      night = null;
      shift = { ...shift, on: false, ended: Date.now(), why };
      tell(true);
    }

    // ---- GitHub ----

    async function gh(args, options) {
      const file = which('gh');
      if (!file) return { code: -1, out: '', err: 'not installed' };
      return run(file, args, {
        timeout: 60_000,
        plain: true,
        ...options,
        env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' },
      });
    }

    /** Everything that would leave this PC, checked for keys. */
    async function secretsIn(job, copy, words) {
      const { base, commit: id } = job.result;
      const found = [];
      for (const { name, how } of await changedFiles(copy, base, id))
        if (how !== 'removed' && secretFile(name))
          found.push({ file: name, line: null, kind: 'A file for passwords or keys' });
      for (const [file, lines] of await addedText(copy, base, id)) {
        const hits = findSecrets(lines.map((l) => l.text).join('\n'), { name: file });
        for (const h of hits) found.push({ file, line: lines[h.line - 1]?.line ?? null, kind: h.kind, hint: h.hint });
      }
      for (const h of findSecrets(words))
        found.push({ file: 'the words Claude wrote for the draft', line: null, kind: h.kind, hint: h.hint });
      return found.slice(0, 20);
    }

    function draftText(job) {
      const { verdict, why, done, leftOut, checks } = job.result;
      const plain = (s) => s.replace(/[\r\n]+/g, ' ').replace(/([\\`*_[\]<>#@|~])/g, '\\$1');
      const part = (name, items) => items.length && `### ${name}\n\n${items.map((i) => `- ${plain(i)}`).join('\n')}`;
      const says = {
        checked: 'Built, and its checks passed.',
        broken: `**Built, but not working yet.** ${plain(why ?? 'A check failed.')}`,
        partly: '**Only partly built.**',
        unchecked: '**Built, but nothing could check it.**',
      }[verdict];
      return [
        'Made overnight by night shift in Workshop. It’s a draft to look at. Nothing is merged.',
        says,
        part('What was done, in Claude’s words', done),
        part('What was left out, in Claude’s words', leftOut),
        part(
          'Checks',
          checks.map((c) => `${c.name}: ${c.ok === null ? 'didn’t run' : c.ok ? 'passed' : 'failed'}`),
        ),
      ]
        .filter(Boolean)
        .join('\n\n');
    }

    /** Pushes the new branch and opens a draft. The run is over by now, and Claude has no part in this. */
    async function upload(job, { copy, signal, fine = false }) {
      const { branch, base } = job.result;
      const repo = job.place.github;
      try {
        const title = `${{ broken: 'Not working yet: ', partly: 'Partly done: ' }[job.result.verdict] ?? ''}${job.title}`;
        const body = draftText(job);
        const found = fine ? [] : await secretsIn(job, copy, `${title}\n${body}`);
        if (found.length)
          return {
            state: 'blocked',
            found,
            why: 'It wasn’t uploaded, because something in it looks like a password or key.',
          };
        const address = job.place.ssh ? `git@github.com:${repo}.git` : `https://github.com/${repo}.git`;
        const there = await alreadyThere(copy, address, base, signal);
        if (!there.length)
          return {
            state: 'behind',
            why: 'It wasn’t uploaded, because your project has commits that aren’t on GitHub yet, and they would have gone up too. Push your project first, then upload this.',
          };
        await push(copy, { address, branch, commit: job.result.commit, signal });
        const link = `https://github.com/${repo}/pull/new/${branch}`;
        const onto = there.includes(job.place.branch) ? job.place.branch : null;
        if ((await gh(['auth', 'status', '--hostname', 'github.com'])).code !== 0)
          return {
            state: 'pushed',
            url: link,
            why: 'The branch is on GitHub. GitHub’s own app (gh) isn’t signed in on this PC, so open the draft yourself with this link.',
          };
        const made = await gh(
          [
            'pr',
            'create',
            '--draft',
            '--repo',
            repo,
            '--head',
            branch,
            ...(onto ? ['--base', onto] : []),
            '--title',
            title,
            '--body-file',
            '-',
          ],
          { input: body, signal },
        );
        const url = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/.exec(made.out)?.[0];
        if (made.code === 0 && url) return { state: 'draft', url };
        ctx.log('gh', made.err.trim().slice(0, 500));
        return {
          state: 'pushed',
          url: link,
          why: 'The branch is on GitHub, but the draft couldn’t be opened. Open it yourself with this link.',
        };
      } catch (err) {
        if (err.detail) ctx.log('upload', err.detail);
        return {
          state: 'failed',
          why: `It wasn’t uploaded. ${forPerson(err, 'Something went wrong on the way.')} The work is safe in its copy.`,
        };
      }
    }

    // ---- Looking at the work ----

    const look = (copy, options) => serve(copy, { env: lockedEnv(empty), keeper: null, ...options });

    async function openView(job) {
      await views.get(job.id)?.stop();
      const shown = await look(copyOf(job.id), {});
      if (!shown) throw new Problem('This one doesn’t open in a browser. Open its folder instead.');
      views.set(job.id, shown);
      return shown;
    }

    /** The copy, with its git settings and its branch put back in case something has touched them since. */
    async function cleanCopy(job) {
      const copy = needCopy(job);
      try {
        resetSettings(copy, job.config);
        await setBranch(copy, job.result.branch, job.result.commit);
      } catch (err) {
        throw new Problem(forPerson(err, 'This job’s copy couldn’t be read.'));
      }
      return copy;
    }
    const needCopy = (job) => {
      if (!fs.existsSync(path.join(copyOf(job.id), '.git'))) throw new Problem('This job’s copy isn’t there any more.');
      return copyOf(job.id);
    };

    /** What a page is sent. A phone gets the story, not folders or logs. */
    function view(job, phone) {
      const { config: _config, turn: _turn, ...rest } = job;
      const now = active?.id === job.id ? active.now : null;
      if (!phone)
        return { ...rest, now, copy: job.state === 'ended' && fs.existsSync(copyOf(job.id)) ? copyOf(job.id) : null };
      const r = job.result;
      return {
        id: job.id,
        title: job.title,
        state: job.state,
        started: job.started,
        ended: job.ended,
        minutes: job.minutes,
        now: now && 'Working',
        place: job.place && { kind: job.place.kind, name: job.place.name },
        questions: job.questions?.length ?? 0,
        result: r && {
          verdict: r.verdict,
          why: r.why,
          done: r.done,
          leftOut: r.leftOut,
          pictures: r.pictures,
          checks: r.checks?.map(({ name, ok }) => ({ name, ok })),
          upload: r.upload && { state: r.upload.state, url: r.upload.url, why: r.upload.why },
        },
      };
    }

    return {
      api: {
        /** Puts a job on the list. It waits there until the person says where, and answers its questions. */
        add({ title, prompt, from } = {}) {
          const words = text(prompt, 20_000);
          if (!words) throw new Problem('That job had nothing in it.');
          const job = {
            ...fresh(from),
            title: text(title, 80) || words.split(/[.\n]/)[0].slice(0, 60),
            prompt: words,
            minutes: 60,
            upload: true,
            place: null,
            state: 'place',
            questions: [],
            choices: [],
          };
          jobs.push(job);
          tell(true);
          return { id: job.id };
        },
        /** True while a job is running. */
        working: () => working,
      },

      routes: {
        'GET /jobs': ({ who }) => {
          const phone = who.kind !== 'pc';
          return {
            jobs: jobs.map((j) => view(j, phone)),
            shift: {
              on: shift.on,
              started: shift.started,
              ended: shift.ended,
              why: shift.why,
              jobs: shift.jobs ?? [],
              awake: shift.on ? Boolean(shift.awake) : null,
            },
            agreed: Boolean(store.read('agreed')),
            windows: process.platform === 'win32',
          };
        },
        'POST /jobs': ({ body }) => put(fresh(), body),
        'PUT /jobs/:id': ({ params, body }) => put(find(params.id, 'place', 'questions', 'ready'), body),
        'DELETE /jobs/:id': async ({ params }) => {
          const job = find(params.id);
          if (job.state === 'running') throw new Problem('Stop the job first.', 409);
          await views.get(job.id)?.stop();
          views.delete(job.id);
          try {
            await clearAway(path.join(copies, job.id));
          } catch (err) {
            ctx.log(err);
            throw new Problem('Something still has this job’s copy open. Close it, then try again.', 409);
          }
          for (const p of job.result?.pictures ?? []) fs.rmSync(path.join(store.dir, 'files', p.file), { force: true });
          fs.rmSync(path.join(logs, `${job.id}.txt`), { force: true });
          jobs = jobs.filter((j) => j !== job);
          tell(true);
          return { ok: true };
        },
        'POST /jobs/:id/ask': ({ params }) => {
          ask(find(params.id, 'questions'));
          return { ok: true };
        },
        'POST /jobs/:id/answers': ({ params, body }) => {
          const job = find(params.id, 'questions');
          const all = body?.decide === true;
          const choices = job.questions.map((q) => {
            const answer = text(body?.answers?.[q.id], 1000);
            if (answer) return { question: q.question, answer, by: 'you' };
            if (all || (Array.isArray(body?.leave) && body.leave.includes(q.id)))
              return { question: q.question, answer: q.suggest ?? 'Whatever fits best.', by: 'claude' };
            throw new Problem('Answer every question, or pick “You decide”.');
          });
          if (!job.questions.length) {
            if (!all) throw new Problem('Ask again, or let Claude decide.');
            choices.push({
              question: 'Anything that isn’t clear',
              answer: 'Pick the simplest sensible thing, and say what you picked.',
              by: 'claude',
            });
          }
          Object.assign(job, { choices, askProblem: null, state: 'ready' });
          tell(true);
          return { ok: true };
        },
        'POST /jobs/:id/again': ({ params }) => {
          const old = find(params.id, 'ended');
          const { title, prompt, minutes: limit, upload: up, place, questions, choices, from } = old;
          const job = {
            ...fresh(from),
            title,
            prompt,
            minutes: limit,
            upload: up,
            place,
            questions,
            choices,
            state: 'ready',
          };
          jobs.push(job);
          tell(true);
          return { id: job.id };
        },
        'GET /projects': () => ({ projects: findProjects(ctx.home) }),
        'GET /folders': ({ query }) => browse(query.at, ctx.home),
        'POST /place': ({ body }) => placeFor(body),
        'GET /ready': async () => {
          const got = await ready(ctx.home, empty);
          const bin = which('git');
          return {
            ok: got.ok && Boolean(bin),
            message: got.ok
              ? bin
                ? null
                : 'Git isn’t installed on this PC. Get it from git-scm.com, then start again.'
              : got.message,
          };
        },
        'POST /start': ({ body }) => {
          if (body?.agree === true && !store.read('agreed')) store.write('agreed', { at: new Date().toISOString() });
          if (!store.read('agreed')) throw new Problem('Read what night shift can and can’t keep safe first.', 409);
          if (night) throw new Problem('The night shift is already on.', 409);
          if (!jobs.some((j) => j.state === 'ready'))
            throw new Problem('No job is ready yet. Answer its questions first.', 409);
          shift = { on: true, started: Date.now(), ended: null, why: null, jobs: [], awake: false };
          keeper = startKeeper({ log: ctx.log, onAwake: (on) => ((shift.awake = on), tell(true)) });
          night = runNight().catch((err) => {
            ctx.log(err);
            keeper?.stop();
            [keeper, night, active] = [null, null, null];
            setWorking(false);
            shift = { ...shift, on: false, ended: Date.now(), why: 'The night shift broke down. Its log says more.' };
            tell(true);
          });
          tell(true);
          return { ok: true };
        },
        'POST /stop': async () => {
          if (!night) return { ok: true };
          if (active) active.now = 'Stopping';
          active?.off.abort();
          tell();
          await night;
          return { ok: true };
        },
        'POST /seen': () => {
          for (const j of jobs) if (j.state === 'ended') j.seen = true;
          tell(true);
          return { ok: true };
        },
        'GET /jobs/:id/log': ({ params }) => {
          find(params.id);
          try {
            return { log: fs.readFileSync(path.join(logs, `${params.id}.txt`), 'utf8').slice(-60_000) };
          } catch {
            return { log: '' };
          }
        },
        'POST /jobs/:id/look': async ({ params, body }) => {
          const job = find(params.id, 'ended');
          needCopy(job);
          const { url } = await openView(job);
          if (body?.open !== false) ctx.openUrl(url);
          return { url };
        },
        'POST /jobs/:id/folder': ({ params }) => {
          const copy = needCopy(find(params.id, 'ended'));
          const file =
            process.platform === 'win32'
              ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe')
              : process.platform === 'darwin'
                ? 'open'
                : 'xdg-open';
          spawn(file, [copy], { stdio: 'ignore', detached: true })
            .on('error', () => {})
            .unref();
          return { folder: copy };
        },
        'POST /jobs/:id/upload': async ({ params, body }) => {
          const job = find(params.id, 'ended');
          if (!job.place.github || !job.result.commit) throw new Problem('There’s nothing to upload for this job.');
          if (['draft', 'pushed'].includes(job.result.upload?.state))
            throw new Problem('This one is on GitHub already.');
          const copy = await cleanCopy(job);
          job.result.upload = await upload(job, { copy, fine: body?.fine === true });
          tell(true);
          return job.result.upload;
        },
        'POST /jobs/:id/bring': async ({ params, body }) => {
          const job = find(params.id, 'ended');
          if (!job.result.commit) throw new Problem('This job made nothing to bring in.');
          if (body?.yes !== true) throw new Problem('Say yes first.');
          const copy = await cleanCopy(job);
          try {
            const into = path.join(ctx.home, 'Workshop projects');
            job.result.brought = {
              ...(await bringIn(job, {
                copy,
                into,
                switchTo: body.switch === true,
                backup: path.join(store.dir, 'backups', `${job.id}-${Date.now()}`),
              })),
              at: Date.now(),
            };
          } catch (err) {
            if (err.detail) ctx.log(err.detail);
            throw new Problem(forPerson(err, 'It couldn’t be brought in. Your project wasn’t changed.'));
          }
          tell(true);
          return job.result.brought;
        },
        'POST /jobs/:id/back': async ({ params }) => {
          const job = find(params.id, 'ended');
          const b = job.result.brought;
          if (!b?.switched || !b.from) throw new Problem('Your project wasn’t switched.');
          const moved = await git(b.folder, ['switch', '--quiet', b.from]);
          if (moved.code !== 0)
            throw new Problem('It couldn’t be switched back. Save or undo your changes in the project first.');
          Object.assign(b, { switched: false });
          tell(true);
          return b;
        },
      },

      async stop() {
        closing = true;
        closed.abort();
        clearTimeout(waiting);
        const job = active && jobs.find((j) => j.id === active.id);
        active?.off.abort();
        await Promise.all([night, ...[...views.values()].map((v) => v.stop())]);
        keeper?.stop();
        setWorking(false);
        if (job?.state === 'running')
          end(job, { verdict: 'interrupted', why: 'Workshop was closed while this was running.' });
        if (shift.on)
          shift = {
            ...shift,
            on: false,
            ended: Date.now(),
            why: 'Workshop was closed before the night shift was over.',
          };
        save();
      },
    };
  },
};
