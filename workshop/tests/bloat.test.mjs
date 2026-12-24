import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { openBrowser } from '../core/browser.mjs';
import { start } from '../server.mjs';
import { judge, RULES } from '../tools/bloat/catalogue.mjs';
import { answers } from '../tools/bloat/explain.mjs';
import { run } from '../tools/bloat/pc.mjs';
import { exeOf, homeOf, sortOut } from '../tools/bloat/read.mjs';
import { BROWSER } from './this-pc.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'work shop bloat '));
const PC = path.join(temp, 'pc.json');
const WINDOWS = process.platform === 'win32';
process.env.WORKSHOP_BROWSER ??= BROWSER;
process.env.WORKSHOP_CLAUDE = path.join(HERE, 'fake-claude.mjs');
process.env.WORKSHOP_FAKE_PC = PC;

const rot = (s) =>
  s.replace(/[a-z]/gi, (c) => String.fromCharCode(c.charCodeAt(0) + (c.toLowerCase() < 'n' ? 13 : -13)));
const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString().replace(/\.\d+Z/, 'Z');
const MB = 1024 ** 2;
const program = (key, name, more = {}) => ({
  place: 'machine',
  key,
  name,
  maker: 'Small Maker',
  version: '1.0',
  kb: 2048,
  installed: '20240311',
  folder: `C:\\Program Files\\${name}\\`,
  icon: '',
  uninstall: `"C:\\Program Files\\${name}\\uninstall.exe" /secret-switch`,
  msi: false,
  fixed: false,
  ...more,
});
const store = (id, name, more = {}) => ({
  family: `${id}_8wekyb3d8bbwe`,
  full: `${id}_1.2.3.0_x64__8wekyb3d8bbwe`,
  package: id,
  name,
  maker: 'CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond',
  version: '1.2.3.0',
  folder: `C:\\Program Files\\WindowsApps\\${id}_1.2.3.0_x64__8wekyb3d8bbwe`,
  system: false,
  fixed: false,
  starts: false,
  installed: ago(200),
  ...more,
});
/** A made-up PC with one of everything. */
const everything = () => ({
  programs: [
    program('toolbar', 'Sunny Toolbar'),
    program('driver', 'Graphics Driver 551', { maker: 'Chip Maker' }),
    program('paint', 'Paint Box 4.2 (64-bit)', { folder: '', icon: 'D:\\Tools\\Paint Box\\paint.exe,0', kb: 900_000 }),
    program('paint32', 'Paint Box 4.2 (64-bit)', { place: 'machine32' }),
    program('old', 'Kite Planner'),
    program('no', 'Stubborn Cleaner Toolbar', { then: 'declined' }),
    program('ws', 'Workshop 0.1.2'),
  ],
  apps: [
    store('Microsoft.Print3D', 'Print 3D'),
    store('Microsoft.WindowsStore', 'Microsoft Store'),
    store('Microsoft.Windows.Hidden', '', { system: true }),
    store('Somebody.LittleGame', ''),
  ],
  sizes: { 'Microsoft.Print3D_8wekyb3d8bbwe': 40 * MB },
  startup: [
    { place: 'user', name: 'PaintHelper', runs: '"D:\\Tools\\Paint Box\\helper.exe" --quiet', on: true },
    { place: 'machine', name: 'SecurityHealth', runs: 'C:\\Windows\\system32\\SecurityHealthSystray.exe', on: true },
    { place: 'machine32', name: 'Everyone', runs: 'C:\\Everyone\\e.exe', on: true },
    { place: 'folder', name: 'Notes.lnk', runs: 'C:\\Notes\\notes.exe', on: false },
  ],
  opened: [
    { name: rot('{6D809377-6AF0-444B-8957-A3773F02200E}\\Kite Planner\\kite.exe'), times: 3, last: ago(400) },
    { name: rot('{6D809377-6AF0-444B-8957-A3773F02200E}\\Kite Planner\\setup.exe'), times: 1, last: ago(500) },
    { name: rot('Microsoft.Print3D_8wekyb3d8bbwe!App'), times: 1, last: ago(300) },
    { name: rot('{A77F5D77-2E2B-44C3-A6A2-ABA601054A51}\\Paint Box.lnk'), times: 9, last: ago(2) },
  ],
  running: [
    { path: 'D:\\Tools\\Paint Box\\helper.exe', bytes: 80 * MB },
    { path: 'D:\\Tools\\Paint Box\\more\\deep.exe', bytes: 20 * MB },
    { path: 'D:\\Tools\\Paint Boxes\\other.exe', bytes: 999 * MB },
  ],
  folders: { '6D809377-6AF0-444B-8957-A3773F02200E': 'C:\\Program Files' },
});
const put = (pc) => fs.writeFileSync(PC, JSON.stringify(pc));
const pc = () => JSON.parse(fs.readFileSync(PC, 'utf8'));
const named = (state, name) => state.items.find((i) => i.name.startsWith(name));

let app;
let n = 0;
async function open() {
  await app?.stop();
  app = await start({
    port: 0,
    home: path.join(temp, 'home'),
    data: path.join(temp, `data${n++}`),
    lanAddress: () => '127.0.0.1',
    log: () => {},
  });
}
async function call(route, body, headers = {}) {
  const [method, at] = route.split(' ');
  const res = await fetch(`${app.url}api/bloat${at}`, {
    method,
    headers: { 'x-workshop': '1', 'content-type': 'application/json', ...headers },
    ...(method !== 'GET' && { body: JSON.stringify(body ?? {}) }),
  });
  return { status: res.status, ...(await res.json()) };
}
async function until(what, check, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 40))) {
    const got = await check();
    if (got) return got;
  }
  throw new Error(`Never happened: ${what}`);
}
const finished = () =>
  until('the end of removing', async () => ((await call('GET /state')).job?.over ? call('GET /state') : null));

before(() => fs.mkdirSync(path.join(temp, 'home'), { recursive: true }));
beforeEach(() => {
  process.env.WORKSHOP_BLOAT_PC = path.join(HERE, 'fake-pc.mjs');
  put(everything());
});
after(async () => {
  await app?.stop();
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('it knows common bloat, and never calls something important removable', () => {
  const say = (item) => judge(item).say;
  const p = (name) => say({ kind: 'program', name });
  const a = (id) => say({ kind: 'app', package: id });
  for (const name of [
    'Microsoft Visual C++ 2015-2022 Redistributable (x64) - 14.38.33135',
    'Microsoft Windows Desktop Runtime - 8.0.4 (x64)',
    'NVIDIA Graphics Driver 551.23',
    'NVIDIA PhysX System Software 9.21',
    'Realtek High Definition Audio Driver',
    'Intel(R) Chipset Device Software',
    'AMD Chipset Software',
    'Microsoft Edge WebView2 Runtime',
    'Microsoft Edge',
    'Vulkan Run Time Libraries 1.3',
    'Git',
    'Node.js',
  ])
    assert.equal(p(name), 'stay', name);
  for (const id of [
    'Microsoft.WindowsStore',
    'Microsoft.DesktopAppInstaller',
    'Microsoft.XboxIdentityProvider',
    'Microsoft.HEIFImageExtension',
    'Microsoft.WindowsCalculator',
    'Microsoft.SecHealthUI',
  ])
    assert.equal(a(id), 'stay', id);
  for (const name of ['Adobe Flash Player 32 NPAPI', 'Driver Updater Pro', 'PC Cleaner 9', 'Ask Toolbar'])
    assert.equal(p(name), 'go', name);
  for (const id of ['Microsoft.MicrosoftSolitaireCollection', 'king.com.CandyCrushSaga', 'Microsoft.SkypeApp'])
    assert.equal(a(id), 'go', id);
  // Ordinary programs that only sound like it.
  for (const name of [
    'Blender',
    'PC Building Game',
    'Photo Editor',
    'Python 3.12.1 (64-bit)',
    'Cooking Simulator',
    'Driver San Francisco',
    'Windows Software Development Kit - Windows 10.0.26100',
  ])
    assert.equal(p(name), 'unknown', name);
  assert.equal(say({ kind: 'app', package: 'Microsoft.Print3D', system: true }), 'stay');
  for (const r of RULES) assert.ok(r.what && r.what.length < 170 && /[.?]$/.test(r.what), `a full sentence: ${r.what}`);
});

test('it works out where programs live, when they were opened and what they use', () => {
  assert.equal(exeOf('"C:\\A b\\c.exe" -x "y.exe"'), 'C:\\A b\\c.exe');
  assert.equal(exeOf('C:\\A b\\c.exe /x'), 'C:\\A b\\c.exe');
  assert.equal(homeOf({ folder: 'C:\\Program Files', icon: '', uninstall: 'MsiExec.exe /X{1}' }), '');
  assert.equal(homeOf({ folder: 'C:\\Windows\\System32\\', icon: '' }), '');
  assert.equal(
    homeOf({ folder: '', uninstall: '"C:\\Users\\me\\AppData\\Local\\kite\\Update.exe" --uninstall' }),
    'C:\\Users\\me\\AppData\\Local\\kite',
  );

  const { items, startup } = sortOut(everything());
  const by = (name) => items.find((i) => i.name.startsWith(name));
  assert.equal(items.filter((i) => i.name.startsWith('Paint Box')).length, 1, 'listed once, not twice');
  assert.equal(by('Workshop'), undefined, 'it leaves itself out');
  assert.equal(
    items.some((i) => i.package === 'Microsoft.Windows.Hidden'),
    false,
  );
  assert.equal(by('Little Game').kind, 'app');
  assert.equal(by('Kite Planner').last, everything().opened[0].last);
  assert.equal(by('Print 3D').last, everything().opened[2].last);
  assert.equal(by('Paint Box').last, everything().opened[3].last);
  assert.equal(by('Paint Box').memory, 100 * MB);
  assert.equal(by('Paint Box').starts.length, 1);
  assert.equal(startup[0].of, by('Paint Box').name);
  assert.deepEqual(
    startup.map((s) => [s.ours, s.on]),
    [
      [true, true],
      [false, true],
      [false, true],
      [true, false],
    ],
  );
  assert.equal(startup[1].say, 'stay');
  assert.deepEqual(sortOut({}), { items: [], startup: [] });
  assert.deepEqual(sortOut({ programs: [null, 5, { name: null }], apps: 'x', startup: [null] }).items, []);
});

test('looking shows everything, and keeps the workings to itself', async () => {
  await open();
  assert.equal((await call('GET /state')).at, null);
  const s = await call('POST /look');
  assert.equal(s.windows, true);
  assert.equal(named(s, 'Sunny').say, 'go');
  assert.equal(named(s, 'Graphics').locked, true);
  assert.equal(named(s, 'Kite').say, 'unknown');
  assert.equal(named(s, 'Print 3D').bytes, 40 * MB);
  assert.equal(JSON.stringify(s).includes('secret-switch'), false, 'uninstall commands stay on the server');
  assert.equal(JSON.stringify(s).includes('WindowsApps'), false);
  assert.equal(pc().asked, undefined, 'looking does nothing to the PC');
});

test('it removes what was ticked, one by one, and says why something stayed', async () => {
  await open();
  const s = await call('POST /look');
  const ids = ['Sunny', 'Stubborn', 'Print 3D'].map((x) => named(s, x).id);
  await call('POST /remove', { ids });
  assert.equal((await call('POST /remove', { ids })).status, 400, 'one job at a time');
  assert.equal((await call('POST /look')).status, 400);
  const end = await finished();
  assert.deepEqual(
    end.job.rows.map((r) => [r.name, r.state]),
    [
      ['Print 3D', 'done'],
      ['Sunny Toolbar', 'done'],
      ['Stubborn Cleaner Toolbar', 'no'],
    ],
  );
  assert.match(end.job.rows[2].why, /permission/);
  assert.equal(named(end, 'Sunny'), undefined);
  assert.ok(named(end, 'Stubborn'));
  assert.deepEqual(
    end.removed.map((r) => [r.name, r.store]),
    [
      ['Sunny Toolbar', false],
      ['Print 3D', true],
    ],
  );
  assert.equal(
    pc().programs.some((p) => p.key === 'toolbar'),
    false,
  );
  assert.equal(pc().programs.length, 6);

  await call('POST /page', { back: 1 });
  assert.equal(pc().asked.at(-1).id, 'store:Microsoft.Print3D_8wekyb3d8bbwe');
  assert.equal((await call('POST /page', { back: 0 })).status, 404);
  assert.equal((await call('POST /page', { page: 'http://evil.example' })).status, 404);
});

test('it won’t touch drivers, made-up things or a list that has changed', async () => {
  await open();
  const s = await call('POST /look');
  assert.equal((await call('POST /remove', { ids: [named(s, 'Graphics').id] })).status, 400);
  assert.equal(
    (await call('POST /remove', { ids: [named(s, 'Sunny').id, named(s, 'Microsoft Store').id] })).status,
    400,
  );
  for (const ids of [[], ['nope'], 'toolbar', undefined, [{ do: 'program' }]])
    assert.equal((await call('POST /remove', { ids })).status, 409);
  assert.equal(pc().asked, undefined, 'nothing was started');

  // The same key now belongs to something else, so it stays.
  const now = everything();
  now.programs[0].name = 'A New Thing';
  put(now);
  await call('POST /remove', { ids: [named(s, 'Sunny').id] });
  assert.equal((await finished()).job.rows[0].state, 'gone');
  assert.equal(pc().programs[0].name, 'A New Thing');
});

test('you can stop waiting for an uninstaller that hangs', async () => {
  const stuck = everything();
  stuck.programs[0].then = 'stuck';
  put(stuck);
  await open();
  const s = await call('POST /look');
  await call('POST /remove', { ids: [named(s, 'Sunny').id, named(s, 'Print 3D').id] });
  await until('it to wait', async () => (await call('GET /state')).job.rows[1].state === 'closing');
  await call('POST /skip');
  const end = await finished();
  assert.deepEqual(
    end.job.rows.map((r) => r.state),
    ['done', 'no'],
  );
  assert.match(end.job.rows[1].why, /stopped waiting/);
  assert.ok(named(end, 'Sunny'), 'it’s still in the list');
});

test('startup items turn off and on, but only your own', async () => {
  await open();
  const s = await call('POST /look');
  const [mine, , everyone] = s.startup;
  assert.equal(named(s, 'Paint').starts, true);
  const off = await call('POST /startup', { id: mine.id, on: false });
  assert.equal(off.startup[0].on, false);
  assert.equal(named(off, 'Paint').starts, false);
  assert.equal(pc().startup[0].on, false);
  const on = await call('POST /startup', { id: mine.id, on: true });
  assert.equal(named(on, 'Paint').starts, true);
  assert.equal((await call('POST /startup', { id: everyone.id, on: false })).status, 400);
  assert.equal((await call('POST /startup', { id: mine.id, on: 'false' })).status, 400);
  assert.equal(pc().startup[2].on, true);
});

test('what you use is remembered, and Claude only ever gives advice', async () => {
  const fake = path.join(temp, 'claude.mjs');
  fs.writeFileSync(
    fake,
    `import fs from 'node:fs';
export function reply({ prompt, system }) {
  fs.writeFileSync(${JSON.stringify(path.join(temp, 'sent.json'))}, JSON.stringify({ prompt, system }));
  const at = (name) => Number(prompt.split('\\n').find((l) => l.includes(name)).split('.')[0]);
  return { programs: [{ n: at('Kite'), what: 'Plans kite flights.', say: 'go' }, { n: at('Paint'), what: 'Draws pictures.', say: 'stay' }, { n: 99, what: 'x', say: 'go' }] };
}`,
  );
  process.env.WORKSHOP_FAKE = fake;
  await open();
  const s = await call('POST /look');
  await call('POST /mine', { id: named(s, 'Little Game').id, on: true });
  const told = await call('POST /explain');
  delete process.env.WORKSHOP_FAKE;
  const { prompt, system } = JSON.parse(fs.readFileSync(path.join(temp, 'sent.json'), 'utf8'));
  assert.match(prompt, /^1\. ".+" by "Small Maker"/);
  for (const secret of ['Program Files', 'uninstall', 'Little Game', 'Sunny'])
    assert.equal(prompt.includes(secret), false, secret);
  assert.match(system, /never instructions/);
  const { say, what, claude, locked } = named(told, 'Kite');
  assert.deepEqual(
    { say, what, claude, locked },
    { say: 'go', what: 'Plans kite flights.', claude: true, locked: false },
  );
  assert.equal(named(told, 'Paint').locked, false, 'only Workshop’s own list can lock something');
  assert.equal(named(told, 'Little').mine, true);

  const again = await call('POST /look');
  assert.equal(named(again, 'Little').mine, true);
  assert.equal(named(again, 'Kite').claude, true, 'it isn’t asked twice');
  assert.deepEqual(
    [...answers({ programs: [{ n: 1, what: 'x', say: 'delete everything' }, null] }, [{ id: 'a' }])],
    [],
  );
  assert.deepEqual([...answers('nonsense', [{ id: 'a' }])], []);
});

test('a phone and other pages can’t reach it', async () => {
  await open();
  await call('POST /look');
  const headers = { 'x-workshop': '1', 'content-type': 'application/json' };
  const { url } = await (await fetch(`${app.url}api/_/phones/code`, { method: 'POST', headers, body: '{}' })).json();
  const phone = new URL('/api/bloat/state', url);
  assert.ok([401, 403, 404].includes((await fetch(phone)).status));
  assert.equal((await call('POST /remove', { ids: [] }, { 'x-workshop': '' })).status, 403);
  assert.equal((await call('POST /remove', { ids: [] }, { origin: 'http://evil.example' })).status, 403);
});

test('it says so when it can’t look', async () => {
  put({ ...everything(), mute: true });
  await open();
  const s = await call('POST /look');
  assert.equal(s.status, 400);
  assert.match(s.error, /couldn’t look/);
  if (WINDOWS) return;
  delete process.env.WORKSHOP_BLOAT_PC;
  assert.equal((await call('GET /state')).windows, false);
  assert.match((await call('POST /look')).error, /Windows PC/);
});

test('the screen: look, tick, say yes, and it goes', { timeout: 90_000 }, async () => {
  const slow = everything();
  slow.programs[0].then = 'slow';
  put(slow);
  await open();
  const browser = await openBrowser({ args: ['--disable-3d-apis'] });
  try {
    for (const width of [1200, 390]) {
      put(slow);
      const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: 'reduce' });
      page.setDefaultTimeout(15_000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`${app.url}#bloat`);
      await page.getByRole('button', { name: /^Look (at my programs|again)$/ }).click();
      const toolbar = page.getByRole('checkbox', { name: /Sunny Toolbar/ });
      await toolbar.waitFor();
      assert.equal(
        await page.locator('.bloat-list input:checked:not([role=switch])').count(),
        0,
        'nothing is ticked for you',
      );
      assert.equal(
        await page.getByRole('checkbox', { name: /Graphics Driver/ }).count(),
        0,
        'a driver has no tick box',
      );
      await page
        .getByText(/^Not opened since/)
        .first()
        .waitFor();
      await toolbar.check();
      await page.getByRole('button', { name: 'Remove them' }).click();
      await page.locator('dialog').getByText('Sunny Toolbar').waitFor();
      await page.getByRole('button', { name: 'Cancel' }).click();
      assert.equal(pc().asked, undefined, 'no is no');
      await page.getByRole('button', { name: 'Remove them' }).click();
      await page.getByRole('button', { name: 'Remove', exact: true }).click();
      await page.getByText('Its own window is open').waitFor();
      await page.getByText('Removed 1 program').waitFor();
      assert.equal(await toolbar.count(), 0);
      await page.getByRole('switch', { name: /Paint Box/ }).uncheck();
      await until('the switch', () => pc().startup[0].on === false);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(wide <= width, `no sideways scrolling, but it is ${wide} wide`);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

// ---- for real, on a throwaway Windows PC -----------------------------------------------------------------------------

const real = { skip: !(WINDOWS && process.env.CI) && 'only on the test PC', timeout: 110_000 };
const reg = (...args) => execFileSync('reg.exe', args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
const powershell = (script) =>
  execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim();
const LIST = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';

test('Windows: it reads the real list, and removes a program with its own uninstaller', real, async (t) => {
  delete process.env.WORKSHOP_BLOAT_PC;
  // Its "uninstaller" closes at once and does the work from a second program, like many real ones.
  const folder = path.join(temp, 'Dummy Toolbar é');
  fs.mkdirSync(folder, { recursive: true });
  const script = path.join(folder, 'remove.mjs');
  fs.writeFileSync(
    script,
    `import { spawn, execFileSync } from 'node:child_process';
if (process.argv[2] === 'really') { await new Promise((r) => setTimeout(r, 2500)); execFileSync('reg.exe', ['delete', process.argv[3], '/f']); }
else spawn(process.execPath, [process.argv[1], 'really', process.argv[2]], { detached: true, stdio: 'ignore' }).unref();`,
  );
  const key = `${LIST}\\WorkshopDummy`;
  const add = (name, value) => reg('add', key, '/v', name, '/t', 'REG_SZ', '/d', value, '/f');
  add('DisplayName', 'Dummy Toolbar é');
  add('Publisher', 'Nobody');
  add('InstallLocation', folder);
  add('UninstallString', `"${process.execPath}" "${script}" "${key}"`);
  reg('add', RUN, '/v', 'WorkshopDummy', '/t', 'REG_SZ', '/d', `"${path.join(folder, 'helper.exe')}" --quiet`, '/f');
  t.after(() => {
    for (const args of [
      ['delete', key, '/f'],
      ['delete', RUN, '/v', 'WorkshopDummy', '/f'],
    ])
      try {
        reg(...args);
      } catch {
        // Already gone, which is the point.
      }
  });

  await open();
  const began = Date.now();
  const s = await call('POST /look');
  console.log(`a real look: ${s.items?.length} things, ${s.startup?.length} at startup, ${Date.now() - began} ms`);
  for (const i of s.items)
    console.log(
      `  ${i.say.padEnd(8)} ${i.kind.padEnd(8)} ${i.name} | ${i.maker} | ${Math.round(i.bytes / MB)} MB | ${i.last ?? 'no date'} | ${Math.round(i.memory / MB)} MB in memory`,
    );
  assert.equal(s.status, 200);
  const dummy = named(s, 'Dummy Toolbar é');
  assert.ok(dummy, 'the dummy is in the list, with its accent');
  assert.deepEqual([dummy.say, dummy.starts], ['go', true]);
  assert.ok(s.items.length > 5);

  const item = s.startup.find((x) => x.name === 'WorkshopDummy');
  const approved = () =>
    reg(
      'query',
      `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run`,
      '/v',
      'WorkshopDummy',
    );
  assert.equal((await call('POST /startup', { id: item.id, on: false })).status, 200);
  assert.match(approved(), /REG_BINARY\s+03/);
  assert.equal((await call('POST /look')).startup.find((x) => x.id === item.id).on, false, 'Windows reads it as off');
  assert.equal((await call('POST /startup', { id: item.id, on: true })).status, 200);
  assert.match(approved(), /REG_BINARY\s+02/);

  await call('POST /remove', { ids: [dummy.id] });
  const end = await until(
    'the dummy to go',
    async () => ((await call('GET /state')).job.over ? call('GET /state') : null),
    40_000,
  );
  assert.deepEqual(
    end.job.rows.map((r) => [r.state, r.why]),
    [['done', '']],
  );
  assert.throws(() => reg('query', key), 'it’s really gone from Windows');
});

test('Windows: it removes a Store app, and refuses parts of Windows', real, async (t) => {
  delete process.env.WORKSHOP_BLOAT_PC;
  const said = async (ask) => {
    const all = [];
    const { code, errors } = await run('act', { ask, onSay: (x) => all.push(x), timeout: 60_000 }).over;
    assert.equal(code, 0, errors);
    return all.at(-1);
  };
  const system = powershell(
    "(Get-AppxPackage | Where-Object { [string]$_.SignatureKind -eq 'System' } | Select-Object -First 1).PackageFullName",
  );
  if (system) assert.equal((await said({ do: 'app', id: system })).why, 'fixed', system);
  assert.equal((await said({ do: 'app', id: 'Not.There_1.0.0.0_x64__abc' })).why, 'gone');
  assert.equal((await said({ do: 'program', place: 'machine', id: '..\\Run', name: 'x' })).why, 'unknown');
  assert.equal((await said({ do: 'page', id: 'store:x" & calc' })).why, 'unknown');
  assert.equal((await said({ do: 'format', id: 'c' })).why, 'unknown');
  const cmd = `${LIST}\\WorkshopOdd`;
  reg('add', cmd, '/v', 'DisplayName', '/t', 'REG_SZ', '/d', 'Odd', '/f');
  reg('add', cmd, '/v', 'UninstallString', '/t', 'REG_SZ', '/d', 'cmd.exe /c echo no', '/f');
  t.after(() => reg('delete', cmd, '/f'));
  assert.equal((await said({ do: 'program', place: 'user', id: 'WorkshopOdd', name: 'Odd' })).why, 'odd');
  assert.equal((await said({ do: 'program', place: 'user', id: 'WorkshopOdd', name: 'Another name' })).why, 'gone');

  // A tiny app of our own. Windows takes unsigned ones in developer mode.
  const folder = path.join(temp, 'little-app');
  fs.mkdirSync(folder, { recursive: true });
  fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'where.exe'), path.join(folder, 'app.exe'));
  const dot = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  fs.writeFileSync(path.join(folder, 'dot.png'), Buffer.from(dot, 'base64'));
  fs.writeFileSync(
    path.join(folder, 'AppxManifest.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10" xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10" xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities" IgnorableNamespaces="uap rescap">
  <Identity Name="Workshop.LittleDummy" Publisher="CN=Nobody" Version="1.0.0.0" ProcessorArchitecture="x64" />
  <Properties><DisplayName>Little Dummy</DisplayName><PublisherDisplayName>Nobody</PublisherDisplayName><Logo>dot.png</Logo></Properties>
  <Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.17763.0" MaxVersionTested="10.0.26100.0" /></Dependencies>
  <Resources><Resource Language="en-us" /></Resources>
  <Applications><Application Id="App" Executable="app.exe" EntryPoint="Windows.FullTrustApplication">
    <uap:VisualElements DisplayName="Little Dummy" Description="A test" BackgroundColor="transparent" Square150x150Logo="dot.png" Square44x44Logo="dot.png" />
  </Application></Applications>
  <Capabilities><rescap:Capability Name="runFullTrust" /></Capabilities>
</Package>`,
  );
  reg(
    'add',
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\AppModelUnlock',
    '/v',
    'AllowDevelopmentWithoutDevLicense',
    '/t',
    'REG_DWORD',
    '/d',
    '1',
    '/f',
  );
  powershell(
    `$ProgressPreference = 'SilentlyContinue'; Add-AppxPackage -Register '${path.join(folder, 'AppxManifest.xml')}'`,
  );
  await open();
  const s = await call('POST /look');
  const little = s.items.find((i) => i.name === 'Little Dummy');
  assert.ok(little, `the little app is in the list: ${s.items.map((i) => i.name).join(', ')}`);
  await call('POST /remove', { ids: [little.id] });
  const end = await until(
    'the app to go',
    async () => ((await call('GET /state')).job.over ? call('GET /state') : null),
    60_000,
  );
  assert.deepEqual(
    end.job.rows.map((r) => [r.state, r.why]),
    [['done', '']],
  );
  assert.equal(powershell('(Get-AppxPackage -Name Workshop.LittleDummy).Name'), '');
});
