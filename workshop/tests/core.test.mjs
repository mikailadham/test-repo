import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { labJson } from '../../scripts/workshop-lab.mjs';
import { findClaude, findCopies, makeClaude, signInLine } from '../core/claude.mjs';
import { homeAddresses, makePairing } from '../core/pairing.mjs';
import { frontMatter, listSkills } from '../core/skills.mjs';
import { inside, makeStore } from '../core/store.mjs';
import { cleanTheme, contrast, DEFAULT } from '../core/theme.mjs';
import { openBrowser } from '../core/browser.mjs';
import { shrink } from '../core/images.mjs';
import { makeZip } from '../core/zip.mjs';
import { DESK } from '../core/tools.mjs';
import { start } from '../server.mjs';
import { BROWSER, openZip } from './this-pc.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKE = path.join(HERE, 'fake-claude.mjs');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'work shop-')); // With a space, as on many PCs.
const quiet = () => {};
let app;

/** A request with any headers we like, which fetch won't allow. */
function call(port, method, url, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path: url, headers: { host: `localhost:${port}`, ...headers } },
      (res) => {
        let text = '';
        res.on('data', (d) => (text += d));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}
const ours = { 'x-workshop': '1', 'content-type': 'application/json' };

before(async () => {
  process.env.WORKSHOP_CLAUDE = FAKE;
  const tools = path.join(temp, 'tools');
  const tool = (id, code) => {
    fs.mkdirSync(path.join(tools, id, 'web'), { recursive: true });
    fs.writeFileSync(path.join(tools, id, 'tool.mjs'), code);
  };
  tool(
    'reels',
    `export default { id: 'reels', blurb: 'Test', phone: ['POST /items', 'GET /files'], setup: (ctx) => ({ routes: {
      'POST /items': ({ body, type, who }) => ({ size: body.length ?? null, type, who: who.kind }),
      'GET /secret': () => ({ secret: true }),
      'GET /items/:id': ({ params }) => params,
      'GET /key': () => ctx.phoneKey('iPhone'),
      'GET /known': () => { throw new ctx.Problem('Read this', 418); },
      'GET /unknown': () => { throw new Error('private detail'); },
      'POST /ask': async () => ctx.claude({ prompt: 'hi', schema: { type: 'object', properties: { a: { type: 'string' } } } }),
    } }) };`,
  );
  fs.writeFileSync(path.join(tools, 'reels', 'web', 'phone.js'), 'export {}');
  tool('roast', `throw new Error('broken on purpose')`);
  app = await start({
    port: 0,
    home: path.join(temp, 'home'),
    data: path.join(temp, 'data'),
    tools,
    lanAddress: () => '127.0.0.1',
    log: quiet,
  });
});
after(async () => {
  await app.stop();
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('other websites and other addresses are turned away', async () => {
  const get = (headers) => call(app.port, 'GET', '/api/_/state', { headers });
  assert.equal((await get({})).status, 200);
  assert.equal((await get({ host: 'evil.example' })).status, 403);
  assert.equal((await get({ 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors' })).status, 403);
  const post = (headers) => call(app.port, 'POST', '/api/_/phones', { headers, body: '{"on":false}' });
  assert.equal((await post(ours)).status, 200);
  assert.equal((await post({ 'content-type': 'application/json' })).status, 403);
  assert.equal((await post({ ...ours, origin: 'http://evil.example' })).status, 403);
  assert.equal((await get({})).headers['access-control-allow-origin'], undefined);
});

test('files outside a folder can’t be reached', async () => {
  fs.writeFileSync(path.join(temp, 'data', 'reels', 'secret.json'), '{}');
  fs.writeFileSync(path.join(temp, 'data', 'reels', 'files', 'a.png'), 'png');
  fs.writeFileSync(path.join(temp, 'data', 'reels', 'files', 'a.html'), '<script>');
  assert.equal((await call(app.port, 'GET', '/files/reels/a.png')).status, 200);
  for (const url of ['/files/reels/..%2fsecret.json', '/files/reels/a.html', '/web/..%2fserver.mjs', '/web/%'])
    assert.ok((await call(app.port, 'GET', url)).status >= 400, url);
  const own = await call(app.port, 'GET', '/tools/reels/web/phone.js');
  assert.deepEqual([own.status, own.text], [200, 'export {}']);
  for (const url of ['/tools/reels/tool.mjs', '/tools/reels/web/..%2ftool.mjs'])
    assert.equal((await call(app.port, 'GET', url)).status, 404, url);
  assert.equal(inside(temp, '../x'), null);
  assert.equal(inside(temp, 'data/new.json'), path.join(temp, 'data', 'new.json'));
});

test('a phone needs a code that works once, and only reaches what its tools allow', async () => {
  const made = JSON.parse((await call(app.port, 'POST', '/api/_/phones/code', { headers: ours, body: '{}' })).text);
  const url = new URL(made.url);
  const lan = Number(url.port);
  const ask = (method, at, headers = {}, body) =>
    call(lan, method, at, { headers: { host: url.host, ...(method === 'GET' ? {} : ours), ...headers }, body });

  assert.equal((await ask('GET', '/api/_/state')).status, 401);
  assert.equal((await ask('GET', '/web/index.js')).status, 401);
  assert.equal((await ask('POST', '/api/_/join', {}, '{"code":"wrong"}')).status, 403);
  const code = url.hash.slice(1);
  const joined = await ask('POST', '/api/_/join', {}, JSON.stringify({ code, name: 'My phone' }));
  assert.equal(joined.status, 200);
  const set = joined.headers['set-cookie'][0];
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Strict/);
  assert.equal((await ask('POST', '/api/_/join', {}, JSON.stringify({ code }))).status, 403);

  const cookie = set.split(';')[0];
  assert.equal(JSON.parse((await ask('GET', '/api/_/me', { cookie })).text).name, 'My phone');
  assert.equal((await ask('GET', '/api/_/state', { cookie })).status, 403);
  assert.equal((await ask('GET', '/api/reels/secret', { cookie })).status, 403);
  const sent = await ask('POST', '/api/reels/items', { cookie, 'content-type': 'image/png' }, 'abc');
  assert.deepEqual(JSON.parse(sent.text), { size: 3, type: 'image/png', who: 'phone' });

  // A one-tool key, as the iPhone shortcut uses.
  const { key } = JSON.parse((await call(app.port, 'GET', '/api/reels/key')).text);
  const bearer = { authorization: `Bearer ${key}`, 'content-type': 'image/png' };
  assert.equal(JSON.parse((await ask('POST', '/api/reels/items', bearer, 'abc')).text).who, 'key');
  assert.equal((await ask('GET', '/api/_/me', bearer)).status, 403);
  assert.equal((await ask('GET', '/', { cookie: `workshop=${key}` })).status < 500, true);
  assert.equal((await ask('GET', '/api/_/me', { cookie: `workshop=${key}` })).status, 401);

  // The saved file never holds a usable key.
  const saved = fs.readFileSync(path.join(temp, 'data', '_base', 'devices.json'), 'utf8');
  assert.ok(!saved.includes(key) && !saved.includes(cookie.split('=')[1]));

  const phone = JSON.parse(saved).find((d) => d.kind === 'phone');
  await call(app.port, 'DELETE', `/api/_/phones/${phone.id}`, { headers: ours });
  assert.equal((await ask('GET', '/api/_/me', { cookie })).status, 401);
  await call(app.port, 'POST', '/api/_/phones', { headers: ours, body: '{"on":false}' });
  await assert.rejects(ask('GET', '/'));
});

test('codes run out and guessing is slowed down', () => {
  let now = 1_000_000;
  const pairing = makePairing(makeStore(path.join(temp, 'data'), 'pair-test'), () => now);
  const first = pairing.newCode().value;
  now += 5 * 60_000 + 1;
  assert.equal(pairing.join(first), null);
  const second = pairing.newCode().value;
  now += 61_000;
  for (let i = 0; i < 10; i++) assert.equal(pairing.join('guess'), null);
  assert.equal(pairing.join(second), null);
  now += 61_000;
  assert.ok(pairing.join(second));
});

test('the home network address skips virtual ones', () => {
  const ip = (address) => [{ address, family: 'IPv4', internal: false }];
  const found = homeAddresses({
    'vEthernet (WSL)': ip('172.20.0.1'),
    Ethernet: ip('10.0.0.4'),
    'Wi-Fi': ip('192.168.1.7'),
    Public: ip('8.8.8.8'),
  });
  assert.deepEqual(found, ['192.168.1.7', '10.0.0.4']);
});

test('routes, errors and broken tools behave', async () => {
  const get = (at) => call(app.port, 'GET', at);
  assert.deepEqual(JSON.parse((await get('/api/reels/items/42')).text), { id: '42' });
  const known = await get('/api/reels/known');
  assert.deepEqual([known.status, JSON.parse(known.text).error], [418, 'Read this']);
  const unknown = await get('/api/reels/unknown');
  assert.equal(unknown.status, 500);
  assert.ok(!unknown.text.includes('private detail'));
  const { tools } = JSON.parse((await get('/api/_/state')).text);
  assert.equal(tools.length, DESK.length);
  assert.equal(tools.find((t) => t.id === 'reels').ready, true);
  assert.equal(tools.find((t) => t.id === 'roast').broken, true);
  assert.equal(tools.find((t) => t.id === 'ramble').ready, false);
});

test('Claude answers in the shape asked for, and failures say what to do', async () => {
  const asked = await call(app.port, 'POST', '/api/reels/ask', { headers: ours, body: '{}' });
  assert.deepEqual(JSON.parse(asked.text), { ok: true, data: { a: 'Sample' } });

  const claude = makeClaude({ home: temp, folder: path.join(temp, 'claude'), log: quiet });
  assert.equal((await claude.ask({ prompt: 'hi' })).text, 'Sample answer.');
  assert.equal((await claude.status()).signedIn, true);
  for (const state of ['signed-out', 'limit']) {
    process.env.WORKSHOP_FAKE_STATE = state;
    const other = makeClaude({ home: temp, folder: path.join(temp, 'claude'), log: quiet });
    assert.equal((await other.ask({ prompt: 'hi' })).code, state);
    delete process.env.WORKSHOP_FAKE_STATE;
  }
  const stop = new AbortController();
  stop.abort();
  assert.equal((await claude.ask({ prompt: 'hi', signal: stop.signal })).code, 'stopped');
  assert.equal((await claude.ask({ prompt: 'hi', timeout: 1 })).code, 'timeout');
});

test('Claude Code is found where Windows installers put it', () => {
  const home = path.join(temp, 'winhome');
  const look = (env = {}) => findCopies({ env, home, platform: 'win32' }).map((c) => c.first[0] ?? c.file);
  assert.deepEqual(look(), []);
  const put = (...at) => {
    const file = path.join(...at);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '');
    return file;
  };
  const APPDATA = path.join(temp, 'appdata');
  const npm = put(APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  put(APPDATA, 'npm', 'claude.cmd');
  assert.deepEqual(look({ APPDATA }), [npm]);
  const native = put(home, '.local', 'bin', 'claude.exe');
  const other = put(temp, 'other tools', 'claude.exe');
  const app = put(temp, 'Microsoft', 'WindowsApps', 'Claude.exe');
  put(temp, 'Microsoft', 'WindowsApps', 'claude.exe');
  const PATH = [path.dirname(app), path.dirname(other), path.dirname(native), path.dirname(other)].join(';');
  assert.deepEqual(look({ APPDATA, PATH }), [other, native, npm], 'each once, and never the Claude app');
  assert.deepEqual(look({ APPDATA, PATH, WORKSHOP_CLAUDE: native }), [native]);
});

/** A Claude Code from npm that says it's this version, and writes down what it was asked. */
function oldCopy(name, version) {
  const dir = path.join(temp, name);
  const file = path.join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js');
  const say = (v) =>
    fs.writeFileSync(
      file,
      `const args = process.argv.slice(2);
      require('fs').appendFileSync(${JSON.stringify(path.join(dir, 'asked.txt'))}, args.join(' ') + '\\n');
      if (args[0] === '--version') console.log(${JSON.stringify(`${v} (Claude Code)`)});`,
    );
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(path.join(path.dirname(file), 'package.json'), '{}');
  fs.writeFileSync(path.join(dir, 'claude.cmd'), '');
  say(version);
  return { dir, file, say, asked: () => fs.readFileSync(path.join(dir, 'asked.txt'), 'utf8').trim().split('\n') };
}

test('with two copies of Claude Code, the newest is used and not the first', async () => {
  const [first, second, silent] = [
    oldCopy('first', '2.1.34'),
    oldCopy('second', '2.1.357'),
    oldCopy('silent', 'What?'),
  ];
  const where = {
    home: path.join(temp, 'nobody'),
    platform: 'win32',
    env: { PATH: [silent.dir, first.dir, second.dir].join(';') },
  };
  const found = await findClaude(where);
  assert.deepEqual([found.first, found.version], [[second.file], '2.1.357']);
  await findClaude(where);
  assert.deepEqual(first.asked(), ['--version'], 'asked once');

  first.say('2.10.0'); // Updated. 10 is more than 1, though it sorts before it as text.
  assert.deepEqual((await findClaude(where)).first, [first.file]);
  const picked = await findClaude({ ...where, env: { ...where.env, WORKSHOP_CLAUDE: second.file } });
  assert.deepEqual(picked.first, [second.file]);
  assert.equal(await findClaude({ ...where, env: {} }), null);
});

test('a Claude Code that is too old is told apart from one that isn’t signed in', async () => {
  const was = process.env.WORKSHOP_CLAUDE;
  const old = oldCopy('too old', '2.1.40');
  const status = () => makeClaude({ home: temp, folder: path.join(temp, 'claude'), log: quiet }).status();
  try {
    process.env.WORKSHOP_CLAUDE = old.file;
    const got = await status();
    assert.deepEqual([got.state, got.signedIn, got.version], ['old', false, '2.1.40']);
    assert.match(got.message, /too old.*2\.1\.41/);
    assert.match(got.install, /install\.ps1/);
    assert.deepEqual(old.asked(), ['--version'], 'it would take “auth status” as a question for Claude');

    old.say('2.1.41');
    assert.equal((await status()).state, 'ready');
    assert.equal(old.asked().at(-1), 'auth status');

    process.env.WORKSHOP_CLAUDE = FAKE;
    process.env.WORKSHOP_FAKE_STATE = 'signed-out';
    const out = await status();
    assert.equal(out.state, 'signed-out');
    assert.ok(out.signIn.includes(FAKE) && out.signIn.endsWith(' auth login'));

    process.env.WORKSHOP_CLAUDE = path.join(temp, 'not there');
    const none = await status();
    assert.deepEqual([none.state, none.installed], ['missing', false]);
    assert.match(none.signIn, /\.local\\bin\\claude\.exe" auth login$/);
  } finally {
    process.env.WORKSHOP_CLAUDE = was;
    delete process.env.WORKSHOP_FAKE_STATE;
  }
  assert.equal(
    signInLine({ file: "C:\\Users\\O'Neil $x\\claude.exe", first: [] }, 'win32'),
    "& 'C:\\Users\\O\'\'Neil $x\\claude.exe' auth login",
  );
});

test('the store survives a damaged file and refuses odd names', () => {
  const store = makeStore(path.join(temp, 'data'), 'store-test');
  assert.deepEqual(store.read('x', []), []);
  store.write('x', [1]);
  assert.deepEqual(store.read('x', []), [1]);
  fs.writeFileSync(path.join(store.dir, 'x.json'), '[1,');
  assert.deepEqual(store.read('x', []), []);
  assert.ok(fs.readdirSync(store.dir).some((f) => f.includes('broken')));
  assert.throws(() => store.write('../x', 1));
});

test('skills are read from the home folder', () => {
  const dir = path.join(temp, 'home', '.claude', 'skills', 'one');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'SKILL.md'),
    '---\r\nname: "One"\r\ndescription: >\r\n  First line\r\n  second line\r\n---\r\n# Hi',
  );
  assert.deepEqual(
    listSkills(path.join(temp, 'home')).map(({ id, name, description }) => ({ id, name, description })),
    [{ id: 'one', name: 'One', description: 'First line second line' }],
  );
  assert.deepEqual(frontMatter('no front matter'), {});
  assert.deepEqual(listSkills(path.join(temp, 'nobody')), []);
});

test('a theme that can’t be read is turned down', () => {
  assert.deepEqual(cleanTheme({}), DEFAULT);
  assert.equal(cleanTheme({ ...DEFAULT, fg: '#111111' }).fg, DEFAULT.fg);
  assert.equal(cleanTheme({ ...DEFAULT, accent: '#7dd3fc', radius: 900 }).accent, '#7dd3fc');
  assert.equal(cleanTheme({ radius: 900 }).radius, 28);
  assert.equal(cleanTheme({ body: 'constructor' }).body, DEFAULT.body);
  assert.ok(contrast(DEFAULT.muted, DEFAULT.raised) >= 4.5);
});

test('phones stay off after a restart, unless the person asked to keep them on', async () => {
  const options = {
    port: 0,
    home: temp,
    data: path.join(temp, 'keep'),
    tools: path.join(temp, 'none'),
    lanAddress: () => '127.0.0.1',
    log() {},
  };
  const headers = { 'x-workshop': '1', 'content-type': 'application/json' };
  const post = async (app, body) =>
    (await fetch(`${app.url}api/_/phones`, { method: 'POST', headers, body: JSON.stringify(body) })).json();
  const on = async (app) => (await (await fetch(`${app.url}api/_/phones`)).json()).on;
  let one = await start(options);
  assert.equal((await post(one, { on: true })).on, true);
  await one.stop();
  one = await start(options);
  assert.equal(await on(one), false);
  const kept = await post(one, { keep: true });
  assert.deepEqual([kept.on, kept.keep], [false, true], 'ticking the box changes nothing until the next start');
  await one.stop();
  one = await start(options);
  assert.equal(await on(one), true);
  await one.stop();
});

test('closing the window stops it properly, and what they made is outside the repo', async (t) => {
  const mine = fs.mkdtempSync(path.join(temp, 'person-'));
  const env = { ...process.env, WORKSHOP_HOME: mine };
  delete env.WORKSHOP_DATA;
  const port = String(20000 + Math.floor(Math.random() * 20000));
  const child = spawn(process.execPath, [path.join(HERE, '..', 'server.mjs'), '--no-open', '--port', port], { env });
  const ended = once(child, 'exit');
  try {
    let said = '';
    for await (const chunk of child.stdout) if (/is open at/.test((said += chunk))) break;
    assert.match(said, /is open at/);
    const { folder } = await (await fetch(`http://localhost:${port}/api/_/folder`)).json();
    assert.equal(
      folder,
      path.join(mine, ...(process.platform === 'win32' ? ['AppData', 'Local', 'Workshop'] : ['.workshop'])),
    );
    assert.ok(fs.existsSync(folder));
    // On Windows one program can't send this to another. The console window can.
    if (process.platform === 'win32') return t.diagnostic('Closing it was not tried here');
    child.kill('SIGHUP');
    assert.deepEqual(await ended, [0, null]);
  } finally {
    child.kill('SIGKILL');
  }
});

test('a copy that can’t have the port starts none of the tools', async () => {
  const folder = path.join(temp, 'second');
  const sign = path.join(temp, 'second-started');
  fs.mkdirSync(path.join(folder, 'bug-button'), { recursive: true });
  fs.writeFileSync(
    path.join(folder, 'bug-button', 'tool.mjs'),
    `import fs from 'node:fs';
    export default { id: 'bug-button', name: 'x', blurb: 'x', setup() { fs.appendFileSync(${JSON.stringify(sign)}, 'x'); return {}; } };`,
  );
  const options = { home: temp, data: path.join(temp, 'second-data'), tools: folder, log() {} };
  const first = await start({ port: 0, ...options });
  try {
    await assert.rejects(start({ ...options, port: first.port }), { code: 'EADDRINUSE' });
    assert.equal(fs.readFileSync(sign, 'utf8'), 'x');
  } finally {
    await first.stop();
  }
});

test('a tool knows where the desk is, whatever the port', async () => {
  const folder = path.join(temp, 'where');
  fs.mkdirSync(path.join(folder, 'bug-button'), { recursive: true });
  fs.writeFileSync(
    path.join(folder, 'bug-button', 'tool.mjs'),
    `export default { id: 'bug-button', name: 'x', blurb: 'x', setup: (ctx) => ({ routes: { 'GET /where': () => ({ at: ctx.url() }) } }) };`,
  );
  const one = await start({ port: 0, home: temp, data: path.join(temp, 'where-data'), tools: folder, log() {} });
  try {
    assert.equal((await (await fetch(`${one.url}api/bug-button/where`)).json()).at, one.url);
  } finally {
    await one.stop();
  }
});

test('zips open and hold what went in', () => {
  const file = path.join(temp, 'a.zip');
  const text = 'hello '.repeat(500);
  fs.writeFileSync(
    file,
    makeZip([
      { name: 'my-style/SKILL.md', data: text },
      { name: 'my-style/é.bin', data: Buffer.from([0, 1, 2]) },
    ]),
  );
  const out = path.join(temp, 'unzipped');
  openZip(file, out);
  assert.equal(fs.readFileSync(path.join(out, 'my-style', 'SKILL.md'), 'utf8'), text);
  assert.deepEqual([...fs.readFileSync(path.join(out, 'my-style', 'é.bin'))], [0, 1, 2]);
  assert.throws(() => makeZip([{ name: '../x', data: '' }]));
});

test('pictures are shrunk, and other files are turned down', async () => {
  const big = await shrink(
    fs.readFileSync(path.join(HERE, '../../public/skills/factory/02-palm-oil-mill/with/thumb.jpg')),
    { max: 200 },
  );
  assert.ok(Math.max(big.width, big.height) === 200 && big.type === 'image/jpeg');
  assert.equal(await shrink(Buffer.from('<svg onload=alert(1)>')), null);
});

test('a hidden browser opens, or says it can’t', async () => {
  process.env.WORKSHOP_BROWSER = path.join(temp, 'nothing');
  assert.equal(await openBrowser(), null);
  process.env.WORKSHOP_BROWSER = BROWSER;
  const browser = await openBrowser();
  delete process.env.WORKSHOP_BROWSER;
  assert.ok(browser);
  await browser.close();
});

test('lab.json matches the lab', async () => {
  const saved = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'lab.json'), 'utf8'));
  assert.deepEqual(saved, await labJson());
  assert.equal(saved.effects.length, 59);
  assert.equal(saved.laws.length, 20);
});
