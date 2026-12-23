import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { Problem } from '../core/http.mjs';
import { makeStore } from '../core/store.mjs';
import { start } from '../server.mjs';
import { helperCommand, makeHelper } from '../tools/bug-button/helper.mjs';
import { cleanBoxes, closeUp, paintOver } from '../tools/bug-button/picture.mjs';
import tool from '../tools/bug-button/tool.mjs';
import { fromKeyPress, shortcutName, shortcutProblem } from '../tools/bug-button/web/keys.js';
import { LAST_LINE, message, plainMessage, question, SYSTEM } from '../tools/bug-button/write.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '..', 'tools', 'bug-button', 'helper.ps1');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'work shop-bug-'));
const FAKE_HELPER = path.join(temp, 'helper.mjs');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(ok, what, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(20)) if (await ok()) return;
  throw new Error(`Never happened: ${what}`);
}
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Stands in for the PowerShell script. Speaks the same lines, and does as the files next to it say. */
const HELPER = `
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
const args = process.argv.slice(2);
const at = (name) => args[args.indexOf(name) + 1];
const here = ${JSON.stringify(temp)};
const say = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const flag = (name) => fs.existsSync(path.join(here, name));
fs.appendFileSync(path.join(here, 'pids'), process.pid + '\\n');
if (flag('fall')) process.exit(1);
if (flag('block')) { say({ event: 'blocked' }); process.exit(3); }
process.stdout.write('some noise first\\n{broken\\n');
say({ event: 'ready' });
const shortcut = (mods, key) => say({ event: 'shortcut', ok: key !== 90, mods, key, taken: key === 90, code: key === 90 ? 1409 : 0 });
if (Number(at('-Key'))) shortcut(Number(at('-Mods')), Number(at('-Key')));
let n = 0;
const snap = (why) => {
  if (flag('locked')) return say({ event: 'failed', why, text: 'no' });
  const file = 'shot-' + Date.now() + n++ + '.png';
  fs.copyFileSync(path.join(here, 'screen.png'), path.join(at('-Folder'), file));
  say({ event: 'picture', why, file, width: 640, height: 400, left: -640, top: 0, scale: 150 });
};
const watch = setInterval(() => flag('press') && (fs.rmSync(path.join(here, 'press')), snap('shortcut')), 20);
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const [word, a, b] = line.split(' ');
  if (word === 'snap') snap('asked');
  if (word === 'shortcut') shortcut(Number(a), Number(b));
  if (word === 'quit') process.exit(0);
}).on('close', () => process.exit(0));
`;
/** Writes down what Claude was sent, then answers. */
const FAKE_CLAUDE = `
import fs from 'node:fs';
export function reply({ prompt, system, images }) {
  const dir = ${JSON.stringify(path.join(temp, 'sent'))};
  fs.mkdirSync(dir, { recursive: true });
  images.forEach((i, n) => fs.writeFileSync(dir + '/' + n, Buffer.from(i.data, 'base64')));
  fs.writeFileSync(dir + '/ask.json', JSON.stringify({ prompt, system, images: images.length }));
  if (fs.existsSync(${JSON.stringify(path.join(temp, 'limit'))})) throw new Error('usage limit');
  return { title: 'The menu jumps', wrong: 'It moves. See https://evil.example/x', where: 'On localhost:4321, top right.', instead: 'It stays put.', check: ['Point at it', ''], unsure: [] };
}`;

const put = (name, text = '') => fs.writeFileSync(path.join(temp, name), text);
const take = (name) => fs.rmSync(path.join(temp, name), { recursive: true, force: true });
const pids = () => fs.readFileSync(path.join(temp, 'pids'), 'utf8').trim().split('\n').map(Number);

/** A picture where every pixel is different, so anything left showing would be found. */
let screen;
before(async () => {
  put('helper.mjs', HELPER);
  put('claude.mjs', FAKE_CLAUDE);
  const [width, height] = [640, 400];
  const data = Buffer.alloc(width * height * 3);
  for (let i = 0; i < data.length; i++) data[i] = 90 + ((i * 7919) % 160);
  screen = await sharp(data, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer();
  fs.writeFileSync(path.join(temp, 'screen.png'), screen);
  process.env.WORKSHOP_CLAUDE = path.join(HERE, 'fake-claude.mjs');
  process.env.WORKSHOP_FAKE = path.join(temp, 'claude.mjs');
  process.env.WORKSHOP_BUG_HELPER = FAKE_HELPER;
});
after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const helper = (over = {}) => {
  const folder = path.join(temp, 'in');
  fs.mkdirSync(folder, { recursive: true });
  const pictures = [];
  const made = makeHelper({
    command: helperCommand(),
    folder,
    shortcut: () => ({ mods: 3, key: 66 }),
    onPicture: (p) => pictures.push(p),
    onChange: () => {},
    again: [20, 20],
    ...over,
  });
  return { made, pictures };
};

test('shortcuts are named, checked and read from the keyboard', () => {
  assert.equal(shortcutName({ mods: 3, key: 66 }), 'Ctrl + Alt + B');
  assert.equal(shortcutName({ mods: 6, key: 120 }), 'Ctrl + Shift + F9');
  for (const good of [
    { mods: 3, key: 66 },
    { mods: 5, key: 49 },
    { mods: 1, key: 113 },
  ])
    assert.equal(shortcutProblem(good), null);
  for (const bad of [
    { mods: 2, key: 67 },
    { mods: 0, key: 112 },
    { mods: 3, key: 123 },
    { mods: 9, key: 66 },
    { mods: 3, key: 13 },
    { mods: '3', key: 66 },
    {},
    undefined,
  ])
    assert.equal(typeof shortcutProblem(bad), 'string', JSON.stringify(bad));
  assert.equal(fromKeyPress({ keyCode: 17, ctrlKey: true }), null);
  assert.deepEqual(fromKeyPress({ keyCode: 71, ctrlKey: true, altKey: true }), { mods: 3, key: 71 });
});

test('covered parts are really gone, edges and all', async () => {
  const cover = { x: 0.2501, y: 0.2501, w: 0.2, h: 0.2 };
  const out = await paintOver(screen, [cover]);
  const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [640, 400]);
  const at = (x, y) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
  for (let y = 101; y < 180; y++) for (let x = 161; x < 288; x++) assert.ok(Math.max(...at(x, y)) < 60, `${x},${y}`);
  assert.ok(Math.max(...at(100, 50)) > 80 && Math.max(...at(400, 300)) > 80);
  const near = await sharp(await closeUp(out, { x: 0.9, y: 0.9, w: 0.1, h: 0.1 })).metadata();
  assert.ok(near.width <= 640 && near.height <= 400);
});

test('odd boxes are left out', () => {
  assert.deepEqual(cleanBoxes([{ x: -1, y: 0.5, w: 5, h: 0.1 }]), [{ x: 0, y: 0.5, w: 1, h: 0.1 }]);
  assert.deepEqual(
    cleanBoxes([null, {}, { x: 'a', y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 0, h: 1 }, { x: NaN, y: 0, w: 1, h: 1 }]),
    [],
  );
  assert.deepEqual(cleanBoxes('nope'), []);
  assert.equal(cleanBoxes(Array(99).fill({ x: 0, y: 0, w: 1, h: 1 })).length, 40);
});

test('the helper starts, takes pictures, changes its shortcut and stops', async () => {
  const { made, pictures } = helper();
  await until(() => made.status === 'on', 'on');
  assert.equal(await made.snap(), true);
  assert.equal(pictures[0].why, 'asked');
  const taken = await made.change({ mods: 3, key: 90 });
  assert.deepEqual([taken.ok, taken.taken, made.status], [false, true, 'on']);
  assert.equal((await made.change({ mods: 6, key: 71 })).ok, true);
  put('locked');
  assert.equal(await made.snap(), false);
  take('locked');
  made.off();
  assert.equal(made.status, 'off');
  const pid = pids().at(-1);
  await made.stop();
  await until(() => !alive(pid), 'the helper ends');
});

test('a taken shortcut, a blocked PC and a helper that keeps falling over', async () => {
  const taken = helper({ shortcut: () => ({ mods: 3, key: 90 }) }).made;
  await until(() => taken.status === 'taken', 'taken');
  assert.equal((await taken.change({ mods: 3, key: 66 })).ok, true);
  assert.equal(taken.status, 'on');
  // It falls over once, and comes back by itself.
  const first = pids().at(-1);
  process.kill(first, 'SIGKILL');
  await until(() => taken.status === 'taken' && pids().at(-1) !== first, 'back again');
  await taken.stop();

  put('fall');
  const falls = helper().made;
  await until(() => falls.status === 'stopped', 'gives up');
  assert.equal(await falls.snap(), false);
  take('fall');
  falls.restart();
  await until(() => falls.status === 'on', 'on after a restart');
  await falls.stop();

  put('block');
  const blocked = helper().made;
  await until(() => blocked.status === 'blocked', 'blocked');
  take('block');
  await blocked.stop();

  const missing = helper({ command: { file: path.join(temp, 'no such program'), first: [] } }).made;
  await until(() => missing.status === 'blocked', 'nothing to run');
  assert.equal(helper({ command: null }).made.status, 'none');
  await missing.stop();
});

test('the helper ends when Workshop is killed', async () => {
  put(
    'parent.mjs',
    `import { helperCommand, makeHelper } from ${JSON.stringify(pathToFileURL(path.join(HERE, '..', 'tools', 'bug-button', 'helper.mjs')).href)};
     const h = makeHelper({ command: helperCommand(), folder: ${JSON.stringify(temp)}, shortcut: () => ({ mods: 3, key: 66 }), onPicture() {}, onChange() { if (h.status === 'on') console.log('on'); } });`,
  );
  const parent = spawn(process.execPath, [path.join(temp, 'parent.mjs')], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => parent.stdout.once('data', r));
  const pid = pids().at(-1);
  assert.ok(alive(pid));
  parent.kill('SIGKILL');
  await until(() => !alive(pid), 'the helper ends too');
});

test('the shortcut saves a picture on this PC and opens the bug button once', async () => {
  const store = makeStore(path.join(temp, 'data'), 'direct');
  fs.mkdirSync(path.join(store.dir, 'files'), { recursive: true });
  store.write('bugs', [
    { id: 'oldone1', at: Date.now() - 8 * 24 * 3600_000, picture: 'old.webp' },
    { id: 'oldone2', at: Date.now() - 8 * 24 * 3600_000, picture: 'kept.webp', message: 'Done' },
  ]);
  put('data/direct/files/old.webp');
  const opened = [];
  const said = [];
  let asked = 0;
  const made = tool.setup({
    store,
    Problem,
    url: 'http://localhost:4747/',
    openUrl: (url) => opened.push(url),
    url: () => 'http://localhost:4747/',
    emit: (name, data) => {
      said.push([name, data]);
      if (name === 'picture' && opened.length) made.routes['POST /here']({ body: { id: data.id } });
    },
    claude: async () => (asked++, { ok: false, message: 'no' }),
    log: () => {},
  });
  const state = () => made.routes['GET /state']();
  // Unfinished pictures go after a week. Finished ones stay.
  assert.deepEqual(
    state().bugs.map((b) => b.id),
    ['oldone2'],
  );
  assert.ok(!fs.existsSync(path.join(temp, 'data/direct/files/old.webp')));

  await until(() => state().shortcut.status === 'on', 'on');
  put('press');
  await until(() => opened.length, 'opened');
  assert.deepEqual(opened, ['http://localhost:4747/#bug-button']);
  const bug = state().bugs[0];
  assert.deepEqual([bug.from, bug.scale, bug.width, bug.height], ['shortcut', 150, 640, 400]);
  assert.ok(fs.existsSync(path.join(store.dir, 'files', bug.picture)));
  assert.deepEqual(fs.readdirSync(path.join(store.dir, 'incoming')), []);

  // With the bug button in sight, no second tab opens.
  put('press');
  await until(() => state().bugs.length === 3, 'a second picture');
  await wait(800);
  assert.equal(opened.length, 1);
  assert.equal(asked, 0);

  await assert.rejects(
    made.routes['POST /settings']({ body: { mods: 3, key: 90 } }),
    /already uses Ctrl \+ Alt \+ Z.*Ctrl \+ Alt \+ B still works/,
  );
  assert.equal(state().shortcut.name, 'Ctrl + Alt + B');
  assert.equal((await made.routes['POST /settings']({ body: { mods: 6, key: 75 } })).name, 'Ctrl + Shift + K');
  assert.deepEqual(store.read('settings'), { mods: 6, key: 75, on: true });
  assert.equal((await made.routes['POST /settings']({ body: { on: false } })).status, 'off');
  await made.stop();
});

test('from a pasted picture to a message, with the private part gone before Claude sees it', async () => {
  take('sent');
  const app = await start({ port: 0, home: path.join(temp, 'home'), data: path.join(temp, 'app data'), log: () => {} });
  try {
    const api = async (route, body, type = 'application/json') => {
      const [method, at] = route.split(' ');
      const res = await fetch(`${app.url}api/bug-button${at}`, {
        method,
        headers: { 'X-Workshop': '1', 'Content-Type': type },
        body: method === 'GET' ? undefined : type === 'application/json' ? JSON.stringify(body ?? {}) : body,
      });
      return { http: res.status, ...(await res.json()) };
    };
    const files = path.join(temp, 'app data', 'bug-button', 'files');
    const covered = async (picture, corners) => {
      const { data, info } = await sharp(picture).raw().toBuffer({ resolveWithObject: true });
      for (const from of corners)
        for (let y = from; y < from + 0.16; y += 0.02)
          for (let x = from; x < from + 0.16; x += 0.02) {
            const i = (Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * info.channels;
            assert.ok(Math.max(...data.subarray(i, i + 3)) < 60, `${x},${y}`);
          }
    };
    assert.equal((await api('POST /pictures?from=paste', Buffer.from('hello'), 'image/png')).http, 400);
    assert.equal((await api('POST /pictures?from=paste', screen, 'text/html')).http, 400);
    const bug = await api('POST /pictures?from=paste', screen, 'image/png');
    assert.equal(bug.http, 200);
    assert.equal(bug.from, 'paste');
    assert.equal((await fetch(`${app.url}files/bug-button/${bug.picture}`)).status, 200);

    const cover = { x: 0.1, y: 0.1, w: 0.3, h: 0.3 };
    const mark = { x: 0.3, y: 0.3, w: 0.2, h: 0.2 };
    assert.equal((await api(`POST /bugs/${bug.id}/write`, { covers: [cover] })).http, 400);
    assert.equal(
      (await api(`POST /bugs/${bug.id}/draft`, { marks: [mark], covers: [cover], words: 'half' })).draft.words,
      'half',
    );
    // Up to here nothing has gone to Claude. What was covered is already gone from the disk.
    assert.ok(!fs.existsSync(path.join(temp, 'sent')));
    assert.equal((await api('GET /state')).bugs[0].sent, undefined);
    assert.ok(!fs.existsSync(path.join(files, bug.picture)));
    const second = { x: 0.7, y: 0.7, w: 0.2, h: 0.2 };

    // Even when Claude can't answer, a new cover is painted in.
    put('limit');
    const refused = await api(`POST /bugs/${bug.id}/write`, {
      marks: [mark],
      covers: [second],
      words: 'the menu jumps',
    });
    assert.equal(refused.http, 502);
    assert.equal((await api('GET /state')).bugs[0].sent, true);
    assert.match(refused.error, /plan’s limit/);
    for (const f of fs.readdirSync(files)) await covered(fs.readFileSync(path.join(files, f)), [0.12, 0.72]);
    take('limit');
    const plain = await api(`POST /bugs/${bug.id}/plain`, { marks: [mark], words: 'the menu jumps' });
    assert.match(plain.message, /^Fix this: the menu jumps\n/);
    assert.ok(plain.message.endsWith(LAST_LINE));

    const done = await api(`POST /bugs/${bug.id}/write`, { marks: [mark], words: 'the menu jumps' });
    assert.equal(done.http, 200);
    assert.match(done.message, /What is wrong\nIt moves\. See\n/);
    assert.match(done.message, /localhost:4321/);
    assert.match(done.message, /In my own words\nthe menu jumps/);
    assert.ok(done.message.endsWith(LAST_LINE));
    assert.equal(done.draft, undefined);

    // Every picture Claude got, and every picture left on the disk, has solid blocks there.
    const { prompt, system, images } = JSON.parse(fs.readFileSync(path.join(temp, 'sent', 'ask.json'), 'utf8'));
    assert.equal(images, 2);
    assert.equal(system, SYSTEM);
    assert.match(prompt, /circled in red, at the (middle|top left|left|top)/);
    await covered(fs.readFileSync(path.join(temp, 'sent', '0')), [0.12, 0.72]);
    const left = fs.readdirSync(files);
    assert.equal(left.length, 2);
    for (const f of left) await covered(fs.readFileSync(path.join(files, f)), [0.12, 0.72]);

    // Covering more on a finished one keeps its message and paints both pictures.
    const third = { x: 0.1, y: 0.7, w: 0.2, h: 0.2 };
    const again = await api(`POST /bugs/${bug.id}/draft`, { marks: [mark], covers: [third], words: 'more' });
    assert.equal(again.message, done.message);
    assert.equal(again.covers, 3);
    assert.ok(![done.picture, done.circled].some((f) => fs.existsSync(path.join(files, f))));

    assert.equal((await api(`DELETE /bugs/${bug.id}`)).http, 200);
    assert.deepEqual(fs.readdirSync(files), []);
    assert.equal((await api(`POST /bugs/${bug.id}/write`, { words: 'x' })).http, 404);
    assert.equal((await api('POST /snap', { seconds: 1 })).seconds, 1);
    await until(async () => (await api('GET /state')).bugs.length === 1, 'a picture after the countdown');
    assert.equal((await api('GET /state')).bugs[0].from, 'button');
  } finally {
    await app.stop();
  }
});

test('messages keep to what was seen and said', () => {
  const bug = { words: 'too big', marks: [{ x: 0.8, y: 0.05, w: 0.1, h: 0.1 }], width: 100, height: 50, scale: 125 };
  assert.equal(message(null, bug), null);
  assert.equal(message({ title: 'x' }, bug), null);
  const made = message(
    { title: 'a\nb', wrong: 'w\u202e', where: 5, instead: null, check: 'no', unsure: [null, 'Which one?'] },
    bug,
  ).message;
  assert.match(made, /^Fix this: a b\n\nWhat is wrong\nw\n\nWhere\n5\n\nNot sure about\n- Which one\?\n/);
  assert.match(made, /The screen is 100 by 50, set to 125% in Windows/);
  assert.match(message({ title: 'a', wrong: 'b' }, { ...bug, scale: null }).message, /The picture is 100 by 50\./);
  assert.match(plainMessage(bug).message, /at the top right of the picture/);
  assert.match(question({ ...bug, closeUps: 1 }), /---\ntoo big\n---/);
  assert.match(question({ words: '', marks: [], closeUps: 0 }), /wrote nothing/);
});

test('the Windows script stays small in what it can do', () => {
  const text = fs.readFileSync(SCRIPT, 'utf8');
  assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(text), 'plain ASCII, or Windows PowerShell reads it wrong');
  assert.doesNotMatch(
    text,
    /SetWindowsHook|GetAsyncKeyState|GetKeyboardState|RegisterRawInput|\$input\b|Invoke-WebRequest|Net\./i,
  );
  const windows = helperCommand({ env: { SystemRoot: 'D:\\Windows' }, platform: 'win32' });
  assert.equal(windows.file, 'D:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.equal(windows.first.at(-1), SCRIPT);
  assert.equal(helperCommand({ env: {}, platform: 'linux' }), null);
});

test('the real helper works on Windows', { skip: process.platform !== 'win32' && 'needs Windows' }, async () => {
  const command = helperCommand({ env: { ...process.env, WORKSHOP_BUG_HELPER: '' } });
  let said;
  try {
    said = execFileSync(command.file, [...command.first, '-SelfTest'], { encoding: 'utf8', timeout: 60_000 });
  } catch (err) {
    said = err.stdout; // It ends with 1 when something didn't work, and says what.
  }
  const result = JSON.parse(said.split(/\r?\n/).find((l) => l.startsWith('{')));
  assert.ok(result.ok, said);
  // F10 with all three, so it doesn't clash with a Workshop that is running.
  const { made, pictures } = helper({ command, shortcut: () => ({ mods: 7, key: 121 }) });
  await until(() => made.status === 'on', 'on', 40_000);
  assert.equal(await made.snap(), true);
  const file = path.join(temp, 'in', pictures[0].file);
  const { width, height } = await sharp(fs.readFileSync(file)).metadata();
  assert.deepEqual([width, height], [pictures[0].width, pictures[0].height]);
  await made.stop();
});
