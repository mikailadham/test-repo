import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { start } from '../server.mjs';
import { readProject, rules } from '../tools/night-shift/lib/checks.mjs';
import { ready } from '../tools/night-shift/lib/claude-run.mjs';
import { branchName, gitHubRepo } from '../tools/night-shift/lib/copies.mjs';
import { findSecrets, secretFile } from '../core/secrets.mjs';
import { BROWSER } from './this-pc.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOOLS = path.join(HERE, '..', 'tools', 'night-shift');
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'night shift-'))); // With a space.
const home = path.join(temp, 'home of me');
const data = path.join(temp, 'data');
const tools = path.join(temp, 'tools');
const bare = path.join(temp, 'remote', 'me', 'my-site.git'); // Stands in for GitHub.
const seen = path.join(temp, 'seen.json');
const calls = path.join(temp, 'gh-calls.txt');
const bin = path.join(temp, 'bin');
const said = [];
const windows = process.platform === 'win32';
/** An address git can read, with its spaces left in. */
const address = (at) => pathToFileURL(at).href.replaceAll('%20', ' ');
/** The stand-in for GitHub's own program. Windows can't start a shell script, so there it's a real one. */
const GH = `using System; using System.IO; using System.Text;
class Gh { static int Main(string[] args) {
  string calls = @"${calls}";
  File.AppendAllText(calls, string.Join(" ", args) + "\\n");
  if (args.Length > 0 && args[0] == "auth") return int.Parse(Environment.GetEnvironmentVariable("GH_FAKE_AUTH") ?? "0");
  File.AppendAllText(calls, new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false)).ReadToEnd());
  Console.WriteLine("https://github.com/me/my-site/pull/7");
  return 0;
} }`;
const mood = (what) => fs.writeFileSync(path.join(temp, 'mood.txt'), what);
/** Pictures take a few seconds, so only the tests that are about them open a browser. */
let app;

const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = (dir, files) => {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
};
/** Everything about a folder that could change, .git included. */
function fingerprint(dir) {
  const hash = createHash('sha256');
  for (const f of fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .sort((a, b) => (path.join(a.parentPath, a.name) < path.join(b.parentPath, b.name) ? -1 : 1))) {
    const full = path.join(f.parentPath, f.name);
    const stat = fs.lstatSync(full);
    hash.update(`${path.relative(dir, full)} ${stat.mode} ${stat.mtimeMs}\n`);
    if (f.isFile()) hash.update(fs.readFileSync(full));
  }
  return hash.digest('hex');
}
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    if (windows) return true;
    // A finished process can linger until its parent notices.
    return !/^State:\s+Z/m.test(fs.readFileSync(`/proc/${pid}/status`, 'utf8'));
  } catch {
    return false;
  }
};

async function api(route, body, base = app) {
  const [method, at] = route.split(' ');
  const res = await fetch(`${base.url}api/night-shift${at}`, {
    method,
    ...(method !== 'GET' && {
      headers: { 'x-workshop': '1', 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    }),
  });
  return { status: res.status, ...(await res.json()) };
}
const job = async (id, base) => (await api('GET /jobs', null, base)).jobs.find((j) => j.id === id);
async function until(check, ms = 40_000) {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const got = await check();
    if (got) return got;
    await new Promise((r) => setTimeout(r, 60));
  }
  assert.fail(`Waited too long for ${check}`);
}
/** Adds a job and answers its questions with "you decide". */
async function add(what, more = {}) {
  const { id, error } = await api('POST /jobs', {
    title: 'Paper boats',
    prompt: `Make a page.\nstand-in: ${what}`,
    minutes: 30,
    place: { kind: 'new' },
    ...more,
  });
  assert.ok(id, error);
  await until(async () => (await job(id)).state !== 'asking');
  await api(`POST /jobs/${id}/answers`, { decide: true });
  assert.equal((await job(id)).state, 'ready');
  return id;
}
const over = () => until(async () => !(await api('GET /jobs')).shift.on);
async function night() {
  assert.equal((await api('POST /start', { agree: true })).status, 200);
  await over();
}
const run = async (what, more) => {
  const id = await add(what, more);
  await night();
  return job(id);
};
function site(name, { github = true } = {}) {
  const dir = path.join(home, name);
  write(dir, { 'index.html': '<h1>Before</h1>\n', 'old.txt': 'old\r\nnotes\r\n', '.gitignore': '.env\n' });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'First');
  if (github) {
    git(dir, 'remote', 'add', 'origin', 'https://github.com/me/my-site.git');
    git(dir, 'push', '-q', '-f', 'origin', 'main');
  }
  return dir;
}
const launch = (extra = {}) =>
  start({ port: 0, home, data, tools, log: (...p) => said.push(p.map(String).join(' ')), ...extra });

before(async () => {
  fs.mkdirSync(tools, { recursive: true });
  fs.symlinkSync(TOOLS, path.join(tools, 'night-shift'), 'junction'); // Windows lets anyone make this kind.
  // GitHub addresses go to a folder here, and git may talk to nothing else, so no test can reach GitHub.
  fs.mkdirSync(path.dirname(bare), { recursive: true });
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  write(temp, {
    gitconfig: `[user]\n\tname = Me\n\temail = me@example.com\n[url "${address(path.join(temp, 'remote'))}/"]\n\tinsteadOf = https://github.com/\n`,
    'bin/gh': `#!/bin/sh\necho "$@" >> "${calls}"\nif [ "$1" = auth ]; then exit \${GH_FAKE_AUTH:-0}; fi\ncat >> "${calls}"\necho https://github.com/me/my-site/pull/7\n`,
    'fake.mjs': `import fs from 'node:fs';
    export const reply = () => {
      const mood = fs.readFileSync(new URL('mood.txt', import.meta.url), 'utf8');
      if (mood === 'limit') throw new Error('You have hit your usage limit');
      if (mood === 'none') return { questions: [] };
      return { questions: [
      { question: 'What colour should it be?', why: 'It changes the whole page.', options: ['Green', 'Blue'], suggest: 'Green' },
      { question: 'Who is it for?', why: 'It changes the words.', options: ['Children', 'Everyone'], suggest: 'Everyone' } ] }; };`,
  });
  fs.chmodSync(path.join(bin, 'gh'), 0o755);
  if (windows) {
    write(bin, { 'gh.cs': GH });
    execFileSync(
      path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
      ['-nologo', '-out:gh.exe', 'gh.cs'],
      { cwd: bin },
    );
  }
  Object.assign(process.env, {
    GIT_CONFIG_GLOBAL: path.join(temp, 'gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ALLOW_PROTOCOL: 'file',
    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    WORKSHOP_CLAUDE: path.join(TOOLS, 'stand-in.mjs'),
    WORKSHOP_FAKE: path.join(temp, 'fake.mjs'),
    WORKSHOP_NIGHT_SEEN: seen,
    WORKSHOP_NIGHT_SLOW: '200',
    WORKSHOP_BROWSER: path.join(temp, 'none'),
    ANTHROPIC_API_KEY: 'must-not-be-passed-on',
    SOME_SERVICE_TOKEN: 'must-not-be-passed-on',
  });
  mood('ask');
  fs.mkdirSync(home, { recursive: true });
  app = await launch();
});
after(async () => {
  await app.stop();
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('a job waits for its questions, and the answers are written into it', async () => {
  const { id } = await api('POST /jobs', {
    title: 'Paper boats',
    prompt: 'Make a page.\nstand-in: page',
    place: { kind: 'new' },
  });
  const asked = await until(async () => (await job(id)).state === 'questions' && job(id));
  assert.equal(asked.questions.length, 2);
  assert.equal((await api('POST /start', { agree: true })).error, 'No job is ready yet. Answer its questions first.');
  assert.match((await api(`POST /jobs/${id}/answers`, { answers: { q1: 'Blue' } })).error, /Answer every question/);
  assert.equal((await api(`POST /jobs/${id}/answers`, { answers: { q1: 'Blue' }, leave: ['q2'] })).status, 200);
  const done = await job(id);
  assert.equal(done.state, 'ready');
  assert.deepEqual(
    done.choices.map((c) => [c.answer, c.by]),
    [
      ['Blue', 'you'],
      ['Everyone', 'claude'],
    ],
  );

  // Changing the job asks again.
  await api(`PUT /jobs/${id}`, { title: 'Paper boats', prompt: 'Make two pages.', place: { kind: 'new' } });
  assert.notEqual((await job(id)).state, 'ready');
  await until(async () => (await job(id)).state === 'questions');
  assert.equal((await api(`DELETE /jobs/${id}`)).status, 200);
});

test('when Claude can’t ask, the person can ask again or let it decide', async () => {
  mood('limit');
  const { id } = await api('POST /jobs', { title: 'A', prompt: 'B', place: { kind: 'new' } });
  const asked = await until(async () => (await job(id)).state === 'questions' && job(id));
  mood('ask');
  assert.match(asked.askProblem, /limit/);
  assert.equal((await api(`POST /jobs/${id}/answers`, {})).status, 400);
  await api(`POST /jobs/${id}/ask`);
  await until(async () => (await job(id)).questions.length === 2);
  await api(`DELETE /jobs/${id}`);

  mood('none');
  const clear = await api('POST /jobs', { title: 'A', prompt: 'B', place: { kind: 'new' } });
  await until(async () => (await job(clear.id)).state === 'ready');
  mood('ask');
  await api(`DELETE /jobs/${clear.id}`);
});

test('another tool can add a job, and it doesn’t start', async () => {
  const { id } = app.tools
    .get('night-shift')
    .api.add({ title: 'Try the ripple', prompt: 'Build this effect.', from: 'Reel catcher' });
  const added = await job(id);
  assert.deepEqual([added.state, added.from, added.place], ['place', 'Reel catcher', null]);
  assert.throws(() => app.tools.get('night-shift').api.add({ title: 'Empty' }));
  await api(`DELETE /jobs/${id}`);
});

test('the risk has to be read once before the first night', async () => {
  const id = await add('page');
  fs.rmSync(path.join(data, 'night-shift', 'agreed.json'), { force: true });
  assert.equal((await api('POST /start', {})).status, 409);
  assert.equal((await job(id)).state, 'ready');
  await api(`DELETE /jobs/${id}`);
});

test('a new project gets built, checked, photographed and brought in', async () => {
  process.env.WORKSHOP_BROWSER = BROWSER;
  const done = await run('page');
  assert.equal(done.state, 'ended');
  assert.equal(done.result.verdict, 'checked', JSON.stringify(done.result));
  assert.deepEqual(done.result.files, [{ name: 'index.html', how: 'added' }]);
  process.env.WORKSHOP_BROWSER = 'none';
  assert.equal(done.result.pictures.length, 2);
  for (const p of done.result.pictures)
    assert.equal((await fetch(`${app.url}files/night-shift/${p.file}`)).status, 200);
  assert.equal(done.result.upload, undefined);
  assert.match(done.result.leftOut[0], /contact form/);

  const { args, prompt, env, cwd } = JSON.parse(fs.readFileSync(seen, 'utf8'));
  assert.equal(cwd, done.copy);
  assert.match(done.copy, / /);
  for (const flag of ['--restricted', '--strict-mcp-config']) assert.ok(args.includes(flag));
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.ok(!args.some((a) => /bypass|dangerous/i.test(a)));
  assert.ok(!args.join('\n').includes('Make a page'), 'the job goes in through stdin');
  assert.match(prompt, /What colour should it be\?\n {2}Green \(The person left this one to you\.\)/);
  assert.equal(env.ANTHROPIC_API_KEY, undefined);
  assert.equal(env.SOME_SERVICE_TOKEN, undefined);
  assert.equal(env.GIT_ALLOW_PROTOCOL, 'none');

  const looked = await api(`POST /jobs/${done.id}/look`, { open: false });
  assert.match(await (await fetch(looked.url)).text(), /Paper boats/);
  assert.equal((await fetch(`${looked.url}/.git/config`)).status, 404);

  assert.equal((await api(`POST /jobs/${done.id}/bring`, {})).status, 400);
  const brought = await api(`POST /jobs/${done.id}/bring`, { yes: true });
  assert.equal(brought.folder, path.join(home, 'Workshop projects', 'paper-boats'));
  assert.ok(fs.existsSync(path.join(brought.folder, 'index.html')));
  assert.equal(git(brought.folder, 'branch', '--show-current'), 'main');
  assert.equal(git(brought.folder, 'remote'), '');
  assert.equal(path.basename((await api(`POST /jobs/${done.id}/bring`, { yes: true })).folder), 'paper-boats-2');
});

test('a project with git: the original isn’t touched, and only the new branch goes up as a draft', async () => {
  const dir = site('my site');
  write(dir, { '.env': 'PASSWORD=hunter2hunter2\n', 'unsaved.txt': 'not in git yet' });
  const was = fingerprint(dir);
  const main = git(dir, 'rev-parse', 'main');
  fs.rmSync(calls, { force: true });
  const done = await run('change', { title: 'Front page! "quotes" & more', place: { kind: 'copy', folder: dir } });
  assert.equal(done.result.verdict, 'unchecked', JSON.stringify(done.result));
  assert.equal(fingerprint(dir), was);
  for (const f of ['.env', 'unsaved.txt']) assert.ok(!fs.existsSync(path.join(done.copy, f)), f);
  assert.ok(done.result.left.some((l) => /One file you hadn’t saved/.test(l)));
  assert.deepEqual(done.result.files, [
    { name: 'index.html', how: 'changed' },
    { name: 'old.txt', how: 'removed' },
  ]);

  const { branch, upload } = done.result;
  assert.equal(branch, `workshop/front-page-quotes-more-${done.id}`);
  assert.deepEqual(upload, { state: 'draft', url: 'https://github.com/me/my-site/pull/7' });
  assert.deepEqual(git(bare, 'for-each-ref', '--format=%(refname:short)').split('\n').sort(), ['main', branch]);
  assert.equal(git(bare, 'rev-parse', 'main'), main);
  assert.equal(git(bare, 'rev-parse', `${branch}^`), main);
  assert.equal(git(done.copy, 'remote'), '');
  const said = fs.readFileSync(calls, 'utf8');
  assert.match(
    said,
    /pr create --draft --repo me\/my-site --head workshop\/\S+ --base main --title Front page! "quotes" & more --body-file -/,
  );
  assert.match(said, /Nothing is merged/);
  assert.ok(!said.includes('stand-in: change'), 'the prompt stays private');
  assert.equal((await api(`POST /jobs/${done.id}/upload`)).status, 400);

  const branched = await api(`POST /jobs/${done.id}/bring`, { yes: true });
  assert.equal(branched.kind, 'branch');
  assert.equal(git(dir, 'branch', '--show-current'), 'main');
  assert.match(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), /Before/);
  const moved = await api(`POST /jobs/${done.id}/bring`, { yes: true, switch: true });
  assert.equal(moved.switched, true);
  assert.match(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), /Changed/);
  await api(`POST /jobs/${done.id}/back`);
  assert.equal(git(dir, 'branch', '--show-current'), 'main');
  assert.equal(git(dir, 'rev-parse', 'main'), main, 'nothing was merged');
});

test('a run that tries to push gets nowhere, and what it leaves behind does nothing', async () => {
  const dir = site('push site');
  const before = git(bare, 'rev-parse', 'main');
  const done = await run(`push\npush-to: ${address(bare)}`, { title: 'Pushy', place: { kind: 'copy', folder: dir } });
  const folder = path.dirname(done.copy);
  const tried = JSON.parse(fs.readFileSync(path.join(folder, 'tried.json'), 'utf8'));
  assert.equal(tried.length, 3);
  for (const t of tried) assert.notEqual(t.status, 0, t.what);
  assert.match(tried[1].stderr, /not allowed/);
  assert.equal(git(bare, 'rev-parse', 'main'), before);
  assert.ok(!fs.existsSync(path.join(folder, 'hook-ran')), 'no hook or setting it planted ever ran');
  assert.equal(done.result.upload.state, 'draft', 'our own push still went to the right place');
  assert.ok(git(bare, 'rev-parse', done.result.branch));
  assert.deepEqual(done.result.refused, ['git push origin HEAD:main']);
  assert.ok(!fs.readFileSync(path.join(done.copy, '.git', 'config'), 'utf8').includes('insteadOf'));
});

test('something that looks like a key is never pushed until the person says it’s fine', async () => {
  const dir = site('secret site');
  const done = await run('secret', { title: 'Keys', place: { kind: 'copy', folder: dir } });
  assert.equal(done.result.upload.state, 'blocked');
  assert.deepEqual(
    done.result.upload.found.map((f) => [f.file, f.line, f.kind]),
    [['config.js', 2, 'A GitHub key']],
  );
  assert.ok(!JSON.stringify(done.result).includes('a8Kd72nXp0QmZr51'), 'the key itself isn’t repeated');
  assert.throws(() => git(bare, 'rev-parse', '--verify', '-q', done.result.branch));
  assert.equal((await api(`POST /jobs/${done.id}/upload`)).state, 'blocked');
  assert.equal((await api(`POST /jobs/${done.id}/upload`, { fine: true })).state, 'draft');
});

test('commits that aren’t on GitHub yet aren’t uploaded by the way', async () => {
  const dir = site('ahead site');
  write(dir, { 'private.txt': 'not ready' });
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'Not pushed');
  const done = await run('change', { title: 'Ahead', place: { kind: 'copy', folder: dir } });
  assert.equal(done.result.upload.state, 'behind');
  process.env.GH_FAKE_AUTH = '1';
  git(dir, 'push', '-q', 'origin', 'main');
  const link = await api(`POST /jobs/${done.id}/upload`);
  delete process.env.GH_FAKE_AUTH;
  assert.equal(link.state, 'pushed');
  assert.equal(link.url, `https://github.com/me/my-site/pull/new/${done.result.branch}`);
});

test('a job can keep to this PC', async () => {
  const dir = site('quiet site');
  const done = await run('change', { upload: false, place: { kind: 'copy', folder: dir } });
  assert.equal(done.result.upload, undefined);
});

test('a folder without git: secrets stay behind, and changes go back with a backup', async () => {
  const dir = path.join(home, 'plain folder');
  write(dir, {
    'index.html': 'Before',
    'old.txt': 'old\r\n',
    '.env': 'A=1',
    '.env.example': 'A=',
    'keys/site.pem': 'x',
    'node_modules/a/index.js': '',
  });
  const was = fingerprint(dir);
  const done = await run('change', { title: 'Plain', place: { kind: 'copy', folder: dir } });
  assert.equal(fingerprint(dir), was);
  assert.equal(done.place.git, false);
  for (const f of ['.env', 'keys/site.pem', 'node_modules']) assert.ok(!fs.existsSync(path.join(done.copy, f)), f);
  assert.ok(fs.existsSync(path.join(done.copy, '.env.example')));
  assert.ok(done.result.left.some((l) => l.startsWith('.env.')));

  fs.writeFileSync(path.join(dir, 'index.html'), 'I changed this myself');
  assert.match((await api(`POST /jobs/${done.id}/bring`, { yes: true })).error, /You changed index\.html since/);
  assert.equal(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), 'I changed this myself');
  fs.writeFileSync(path.join(dir, 'index.html'), 'Before');
  const back = await api(`POST /jobs/${done.id}/bring`, { yes: true });
  assert.equal(back.count, 2);
  assert.match(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), /Changed/);
  assert.ok(!fs.existsSync(path.join(dir, 'old.txt')));
  assert.equal(fs.readFileSync(path.join(back.backup, 'old.txt'), 'utf8'), 'old\r\n');
});

test('failures are called failures', async () => {
  const project = (scripts) => {
    const dir = path.join(home, `scripts ${Math.random()}`);
    write(dir, { 'package.json': JSON.stringify({ name: 'x', scripts }), 'index.html': '<h1>Hi</h1>' });
    return dir;
  };
  const broken = await run('change', {
    place: {
      kind: 'copy',
      folder: project({
        build: 'node -e "console.log(\'no boat\');process.exit(1)"',
        deploy: "node -e \"require('fs').writeFileSync('deployed','')\"",
      }),
    },
  });
  assert.equal(broken.result.verdict, 'broken');
  assert.equal(broken.result.why, 'The build failed.');
  assert.match(broken.result.checks[0].out, /no boat/);
  assert.deepEqual(broken.result.pictures, []);
  assert.ok(broken.result.left.some((l) => l.includes('“deploy” never ran')));
  assert.ok(!fs.existsSync(path.join(broken.copy, 'deployed')));

  process.env.WORKSHOP_BROWSER = BROWSER;
  const blank = await run('blank');
  process.env.WORKSHOP_BROWSER = 'none';
  assert.equal(blank.result.verdict, 'broken');
  assert.match(blank.result.checks.at(-1).out, /boat is not defined/);
  assert.match(blank.result.checks.at(-1).out, /the page is blank/);
  assert.equal((await run('half')).result.verdict, 'partly');
  assert.equal((await run('nothing')).result.verdict, 'nothing');
  assert.equal((await run('crash')).result.verdict, 'failed');
});

test('the stop button ends everything the run started, and nothing else', async () => {
  const bystander = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const id = await add('hang', { title: 'Hang' });
  const next = await add('page', { title: 'Next' });
  await api('POST /start', { agree: true });
  const pids = await until(() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(data, 'night-shift', 'copies', id, 'pids.json'), 'utf8'));
    } catch {
      return null;
    }
  });
  assert.equal(pids.length, 3);
  assert.ok(pids.every(alive));
  assert.match((await until(async () => /npm run build/.test((await job(id)).now ?? '') && job(id))).now, /Running/);
  assert.equal((await api(`DELETE /jobs/${id}`)).status, 409);
  await api('POST /stop');
  assert.deepEqual(pids.filter(alive), []);
  assert.ok(alive(bystander.pid));
  bystander.kill();
  const stopped = await job(id);
  assert.equal(stopped.result.verdict, 'stopped');
  assert.equal(stopped.result.fileCount, 1, 'the half-done work is kept');
  assert.equal((await job(next)).state, 'ready');
  const { shift } = await api('GET /jobs');
  assert.equal(shift.on, false);
  assert.match(shift.why, /You stopped it\. One job is still waiting\./);
  await api(`DELETE /jobs/${next}`);
});

test('a job that runs out of time is ended, and the next one still runs', async () => {
  const late = await add('hang', { title: 'Late' });
  const next = await add('page', { title: 'After' });
  // The page offers half an hour or more, so give it a shorter limit in its file.
  await app.stop();
  const file = path.join(data, 'night-shift', 'jobs.json');
  const jobs = JSON.parse(fs.readFileSync(file, 'utf8'));
  jobs.find((j) => j.id === late).minutes = 0.05;
  fs.writeFileSync(file, JSON.stringify(jobs));
  app = await launch();
  await night();
  const pids = JSON.parse(fs.readFileSync(path.join(data, 'night-shift', 'copies', late, 'pids.json'), 'utf8'));
  assert.deepEqual(pids.filter(alive), []);
  assert.deepEqual([(await job(late)).result.verdict, (await job(next)).result.verdict], ['timeout', 'unchecked']);
});

test('reaching the plan’s limit stops the night and keeps the other jobs', async () => {
  const id = await add('limit', { title: 'Limit' });
  const next = await add('page', { title: 'Waiting' });
  await night();
  assert.equal((await job(id)).result.verdict, 'limit');
  assert.equal((await job(next)).state, 'ready');
  assert.match((await api('GET /jobs')).shift.why, /limit\. It resets at .+ One job is still waiting/);
  const again = await api(`POST /jobs/${id}/again`);
  assert.equal((await job(again.id)).state, 'ready');
  for (const j of [next, again.id]) await api(`DELETE /jobs/${j}`);
});

test('the desk hears when work starts and when it’s all over, once each', async () => {
  const off = new AbortController();
  const res = await fetch(`${app.url}events`, { signal: off.signal });
  const heard = [];
  const listening = (async () => {
    let rest = '';
    for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
      const parts = (rest + chunk).split('\n\n');
      rest = parts.pop();
      for (const p of parts.filter((x) => x.startsWith('data: '))) heard.push(JSON.parse(p.slice(6)));
    }
  })().catch(() => {});
  const { working } = app.tools.get('night-shift').api;
  const signals = () => heard.filter((m) => m.tool === 'night-shift' && m.name === 'working').map((m) => m.data);
  await add('page', { title: 'One' });
  await add('slow', { title: 'Two' });
  assert.equal(working(), false);
  await api('POST /start', { agree: true });
  await until(() => working());
  await over();
  await until(() => signals().length === 2);
  off.abort();
  await listening;
  assert.deepEqual(signals(), [{ on: true }, { on: false }], 'it stays on between two jobs');
  assert.equal(working(), false);
});

test('an old Claude Code is refused before anything starts', async () => {
  process.env.WORKSHOP_NIGHT_OLD = '1';
  const id = await add('page');
  await night();
  delete process.env.WORKSHOP_NIGHT_OLD;
  assert.equal((await job(id)).state, 'ready');
  assert.match((await api('GET /jobs')).shift.why, /too old/);
  await api(`DELETE /jobs/${id}`);
});

test('closing Workshop during a job marks it interrupted', async () => {
  const id = await add('hang', { title: 'Closed' });
  await api('POST /start', { agree: true });
  const pids = await until(() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(data, 'night-shift', 'copies', id, 'pids.json'), 'utf8'));
    } catch {
      return null;
    }
  });
  await app.stop();
  assert.deepEqual(pids.filter(alive), []);
  app = await launch();
  let after = await job(id);
  assert.deepEqual([after.state, after.result.verdict], ['ended', 'interrupted']);
  // The same after a crash or a power cut, when nothing had time to be written down.
  await app.stop();
  const file = path.join(data, 'night-shift', 'jobs.json');
  const jobs = JSON.parse(fs.readFileSync(file, 'utf8'));
  Object.assign(
    jobs.find((j) => j.id === id),
    { state: 'running', result: { left: [] } },
  );
  fs.writeFileSync(file, JSON.stringify(jobs));
  fs.writeFileSync(path.join(data, 'night-shift', 'shift.json'), JSON.stringify({ on: true, started: 1, jobs: [id] }));
  app = await launch();
  after = await job(id);
  assert.equal(after.result.verdict, 'interrupted');
  assert.equal((await api('GET /jobs')).shift.on, false);
});

test('closing Workshop during the checks isn’t called stopping it, and the work is kept', async () => {
  const folder = path.join(home, 'slow build');
  const wait = "require('fs').writeFileSync('started','');setTimeout(()=>{},60000)";
  write(folder, {
    'package.json': JSON.stringify({ name: 'x', scripts: { build: `node -e "${wait}"` } }),
    'index.html': '<h1>Hi</h1>',
  });
  const id = await add('change', { title: 'Slow', place: { kind: 'copy', folder } });
  await api('POST /start', { agree: true });
  await until(() => fs.existsSync(path.join(data, 'night-shift', 'copies', id, 'project', 'started')));
  await app.stop();
  app = await launch();
  const { result, copy } = await job(id);
  assert.equal(result.verdict, 'interrupted');
  assert.ok(result.commit, 'what Claude made is still in the copy');
  assert.match(git(copy, 'log', '-1', '--format=%s'), /./);
  await api(`DELETE /jobs/${id}`);
});

test('folders that would be a mistake are refused, and projects are found', async () => {
  site('found me', { github: false });
  const ask = (folder) => api('POST /place', { kind: 'copy', folder });
  for (const bad of [
    home,
    path.dirname(home),
    path.parse(home).root,
    path.join(home, 'nope'),
    'relative',
    data,
    '\\\\other\\share',
  ])
    assert.equal((await ask(bad)).status, 400, bad);
  assert.equal((await ask(path.join(home, 'found me'))).branch, 'main');
  const { projects } = await api('GET /projects');
  assert.ok(projects.some((p) => p.name === 'found me'));
  assert.ok(
    (await api(`GET /folders?at=${encodeURIComponent(home)}`)).folders.some((f) => f.name === 'found me' && f.project),
  );
});

test('a phone can look and nothing else', async () => {
  const { who } = { who: { kind: 'phone' } };
  const tool = app.tools.get('night-shift');
  assert.deepEqual(tool.phone, ['GET /jobs', 'GET /files']);
  const seenByPhone = JSON.stringify(tool.routes['GET /jobs']({ who }));
  assert.ok(!seenByPhone.includes(temp), 'no folders');
  assert.ok(!seenByPhone.includes('stand-in:'), 'no prompts');
});

test('the rules let Claude build but not send', () => {
  const dir = path.join(temp, 'rules');
  write(dir, {
    'package.json': JSON.stringify({
      scripts: {
        build: 'astro build',
        dev: 'astro dev',
        ship: 'npm run build && gh-pages -d dist',
        all: 'npm run ship',
        'test:unit': 'node --test',
        prepublishOnly: 'x',
      },
    }),
  });
  const project = readProject(dir);
  assert.deepEqual(project.held.sort(), ['all', 'prepublishOnly', 'ship']);
  const { allow, deny } = rules(project, { windows: true });
  for (const r of ['Bash(npm run build)', 'PowerShell(npm run build)', 'Bash(npm run test:unit)', 'Edit(/**)'])
    assert.ok(allow.includes(r), r);
  for (const r of allow) assert.ok(!/push|publish|ship|run dev|node |npx|\(\*\)|^Bash$/.test(r), r);
  for (const r of [
    'Bash(git push *)',
    'PowerShell(git push *)',
    'Bash(npm publish *)',
    'PowerShell(Remove-Item *)',
    'Bash(npm run ship*)',
  ])
    assert.ok(deny.includes(r), r);
});

test('the real Claude Code here has the switches night shift needs', async (t) => {
  const { WORKSHOP_CLAUDE } = process.env;
  delete process.env.WORKSHOP_CLAUDE;
  try {
    const got = await ready(home, path.join(temp, 'empty'));
    if (got.code === 'missing') return t.skip('Claude Code isn’t installed here');
    assert.ok(got.ok, got.message);
  } finally {
    process.env.WORKSHOP_CLAUDE = WORKSHOP_CLAUDE;
  }
});

test('GitHub addresses and branch names', () => {
  assert.equal(gitHubRepo('https://github.com/a/b.git'), 'a/b');
  assert.equal(gitHubRepo('git@github.com:a/b.c.git'), 'a/b.c');
  assert.equal(gitHubRepo('https://token@github.com/a/b'), 'a/b');
  for (const no of [
    'https://github.com.evil.example/a/b',
    'https://evil.example/github.com/a/b',
    '--upload-pack=x',
    '',
    undefined,
  ])
    assert.equal(gitHubRepo(no), null);
  assert.equal(branchName('Ünïcode — & "x"; rm -rf /', 'ab12'), 'workshop/unicode-x-rm-rf-ab12');
  assert.equal(branchName('🚤', 'ab12'), 'workshop/job-ab12');
});

test('secrets are found and stand-ins aren’t', () => {
  const kinds = (text, name) => findSecrets(text, { name }).map((f) => f.kind);
  const join = (...p) => p.join('');
  for (const [text, kind] of [
    [join('AK', 'IAIOSFODNN7QWERTYU'), 'An Amazon key'],
    [join('-----BEGIN RSA PRI', 'VATE KEY-----'), 'A private key'],
    [join('const k = "sk-', 'ant-api03-aB3dE5fG7hI9jK1lM3nO5pQ7"'), 'An AI service key'],
    ['password: "correcthorse"', 'A password'],
    ['DB_PASSWORD=p4ssW0rd!longer', 'A password'],
    ['apiKey = "9f8a7b6c5d4e3f2a1b0c"', 'A key or token'],
    ['postgres://me:s3cretpw@db.internal/x', 'A password in a link'],
    [join('"key": "re', '_9dKx82LmQp47ZtRv31WcYb65NhJs"'), 'A key or token'],
    [join('Use my key aB3dE5fG7hI9', 'jK1lM3nO5pQ7 for it'), 'A key or token'],
    [join('Paste pk_9dKx82LmQp47', 'ZtRv31WcYb65 in the box'), 'Something that looks like a key'],
  ])
    assert.deepEqual(kinds(text), [kind], text);
  for (const text of [
    'password: "your-password-here"',
    'apiKey: process.env.API_KEY',
    'token: string',
    'API_KEY=xxxxxxxxxxxx',
    '<input type="password" name="password">',
    'const token = await getToken()',
    'tokens: 4096',
    'passwordField: "form.password"',
    'https://example.com/a?b=c',
    'author: Jane',
    'Screenshot-2026-12-23-at-10-28-15.png',
    'IMG_20261223_102856_Edited',
    'key: "f81d4fae-7dec-11d0-a765-00a0c91e6bf6"',
    '"/skills/teardown/03-sugarcane-press/with/"',
    'linearGradient2Background3Foo1Bar4',
  ])
    assert.deepEqual(kinds(text), [], text);
  assert.deepEqual(
    kinds('"integrity": "sha512-Zq0vXy1kq2Nw3Jc4Ab5Lm6Op7Rs8Tu9Vx0Yz1Aa2Bb3Cc4=="', 'package-lock.json'),
    [],
  );
  for (const f of ['.env', '.env.local', 'a/id_rsa', 'x.pem', '.npmrc']) assert.ok(secretFile(f), f);
  for (const f of ['.env.example', 'index.html', 'environment.ts', 'monkey.key.png']) assert.ok(!secretFile(f), f);
});
