import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { start } from '../server.mjs';
import { readLicence, readMaker } from '../tools/skill-pack/lib/licence.mjs';
import { findings, readFiles } from '../tools/skill-pack/lib/read.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skill pack-')));
const home = path.join(temp, 'home');
const skills = path.join(home, '.claude', 'skills');
const data = path.join(temp, 'data');
const tools = path.join(temp, 'tools');
const join = (...p) => p.join(''); // So this file doesn't look like it holds real keys.
const KEY = join('ghp', '_a8Kd72nXp0QmZr51LwTeYv93BcUj46HsFg1D');
const MIT = (who) =>
  `MIT License\n\nCopyright (c) 2025 ${who}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software…\n`;
let app;

const skill = (id, files, top = '') => {
  const md = `---\nname: ${id}\ndescription: Makes ${id} things. Use when asked.\n${top}---\n\n# ${id}\n`;
  for (const [name, body] of Object.entries({ 'SKILL.md': md, ...files })) {
    fs.mkdirSync(path.dirname(path.join(skills, id, name)), { recursive: true });
    fs.writeFileSync(path.join(skills, id, name), body);
  }
};
async function api(route, body) {
  const [method, at] = route.split(' ');
  const res = await fetch(`${app.url}api/skill-pack${at}`, {
    method,
    ...(method !== 'GET' && {
      headers: { 'x-workshop': '1', 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    }),
  });
  return { status: res.status, ...(await res.json()) };
}
const html = async (name) => (await api(`GET /pages/${name}`)).html;
/** Unzips the nth zip in a page into a new folder, with a different program than the one that made it. */
function unzip(page, n = 0) {
  const zip = Buffer.from(
    new RegExp(`<script type="text/plain" id="zip-${n}">([^<]*)</script>`).exec(page)[1],
    'base64',
  );
  const dir = fs.mkdtempSync(path.join(temp, 'out-'));
  fs.writeFileSync(path.join(dir, 'a.zip'), zip);
  execFileSync('unzip', ['-q', 'a.zip'], { cwd: dir });
  fs.rmSync(path.join(dir, 'a.zip'));
  return {
    dir,
    names: fs
      .readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => path.relative(dir, path.join(f.parentPath, f.name)))
      .sort(),
  };
}

before(async () => {
  fs.mkdirSync(tools, { recursive: true });
  for (const id of ['skill-pack', 'night-shift'])
    fs.symlinkSync(path.join(HERE, '..', 'tools', id), path.join(tools, id));
  process.env.WORKSHOP_CLAUDE = path.join(HERE, 'fake-claude.mjs');
  process.env.WORKSHOP_BROWSER = '/opt/pw-browsers/chromium';
  fs.mkdirSync(skills, { recursive: true });
  app = await start({ port: 0, home, data, tools, log: () => {} });
});
after(async () => {
  await app.stop();
  fs.rmSync(temp, { recursive: true, force: true });
});

test('it asks who made a skill, then packs it with its files', async () => {
  skill('paper-boats', {
    'extra/fold.md': 'Fold it.',
    '.DS_Store': 'x',
    'node_modules/a/b.js': 'x',
    '.git/config': 'x',
  });
  let one = (await api('GET /skills')).skills.find((s) => s.id === 'paper-boats');
  assert.equal(one.state, 'ask');
  assert.match(
    (await api('POST /pack', { ids: ['paper-boats'] })).error,
    /isn’t ready to send yet\. Who made this one\?/,
  );
  one = await api('POST /skills/paper-boats', { owner: 'me' });
  assert.equal(one.state, 'ready');
  assert.equal(one.blurb, 'Makes paper-boats things.');
  const made = await api('POST /pack', { ids: ['paper-boats'], title: 'My boats', from: 'Me' });
  assert.equal(made.name, 'my-boats.html');
  assert.deepEqual(unzip(await html(made.name)).names, ['paper-boats/SKILL.md', 'paper-boats/extra/fold.md']);
  assert.equal((await fetch(`${app.url}files/skill-pack/${made.picture}`)).status, 200);
});

test('anything private blocks it until it’s fixed, left out or called fine', async () => {
  skill('leaky', {
    'notes.md': `line one\nWrite to jo.smith@mailbox.co\nCall +44 7911 234567\nIt is in C:\\Users\\Jo Smith\\Desktop\nand /Users/josmith/site\n`,
    'config.json': `{\n  "token": "${KEY}"\n}\n`,
    '.env': 'A=1',
    'guide.pdf': '%PDF-1.4\0',
    'photo.png': Buffer.concat([
      Buffer.from([0x89, 0x50, 0, 0]),
      Buffer.from('Creator /home/josmith/pics by jo.smith@mailbox.co'),
    ]),
  });
  await api('POST /skills/leaky', { owner: 'me' });
  let one = await api('GET /skills/leaky');
  assert.equal(one.state, 'look');
  const at = (f) => [f.file, f.line, f.kind];
  assert.deepEqual(one.findings.map(at), [
    ['.env', null, 'A file for passwords or keys'],
    ['config.json', 2, 'A GitHub key'],
    ['guide.pdf', null, 'A file Workshop can’t look inside'],
    ['notes.md', 2, 'An email address'],
    ['notes.md', 3, 'A phone number'],
    ['notes.md', 4, 'A folder on your PC'],
    ['notes.md', 5, 'A folder on your PC'],
    ['photo.png', null, 'An email address, hidden in the file'],
    ['photo.png', null, 'A folder on your PC, hidden in the file'],
  ]);
  assert.ok(!JSON.stringify(one).includes(KEY), 'keys are only shown in part');
  assert.equal((await api('POST /pack', { ids: ['leaky'] })).status, 409);

  one = await api('POST /skills/leaky', {
    out: { add: ['.env', 'config.json', 'photo.png', 'guide.pdf', 'SKILL.md'] },
  });
  assert.equal(one.files.find((f) => f.name === 'SKILL.md').out, false, 'SKILL.md always goes in');
  const notes = one.findings.filter((f) => f.file === 'notes.md').map((f) => f.key);
  one = await api('POST /skills/leaky', { fine: { add: notes } });
  assert.equal(one.state, 'ready');

  // Something new in the same file asks again.
  fs.appendFileSync(path.join(skills, 'leaky', 'notes.md'), 'Or kim@mailbox.co\n');
  assert.equal((await api('POST /pack', { ids: ['leaky'] })).status, 409);
  fs.writeFileSync(path.join(skills, 'leaky', 'notes.md'), 'All clean now.\n');
  const made = await api('POST /pack', { ids: ['leaky'] });
  assert.equal(made.status, 200, made.error);
  const page = await html(made.name);
  assert.deepEqual(unzip(page).names, ['leaky/SKILL.md', 'leaky/notes.md']);
  assert.ok(!page.includes(KEY));
});

test('other people’s skills only go in when their licence allows it, with the credit', async () => {
  skill('shared', { LICENSE: MIT('Robin Vale <robin@valeworks.co>'), 'a.md': 'a', 'b.md': 'b' });
  skill(
    'closed',
    { 'LICENSE.txt': '© 2025 Some Studio. All rights reserved. You may not copy or distribute these materials.' },
    'license: Proprietary. LICENSE.txt has complete terms\n',
  );
  skill('nameless', {});
  skill('named', {}, 'license: MIT\nauthor: Ash Reed\n');
  const list = Object.fromEntries((await api('GET /skills')).skills.map((s) => [s.id, s]));
  assert.deepEqual([list.shared.state, list.shared.credit, list.shared.licence], ['ready', 'Robin Vale', 'MIT']);
  assert.equal(list.closed.state, 'no');
  assert.equal((await api('POST /skills/closed', { owner: 'me' })).status, 400);
  assert.equal((await api('POST /pack', { ids: ['closed'] })).status, 409);
  assert.equal((await api('POST /skills/nameless', { owner: 'other' })).state, 'no');
  assert.equal(
    (await api('POST /skills/nameless', { owner: 'other', credit: 'Kai' })).state,
    'no',
    'a name isn’t a licence',
  );

  const one = await api('POST /skills/shared', { out: { add: ['b.md', 'LICENSE'] } });
  assert.deepEqual(
    one.files.filter((f) => f.out).map((f) => f.name),
    ['b.md'],
    'the licence always goes in',
  );
  const page = await html((await api('POST /pack', { ids: ['shared', 'named'], title: 'Two' })).name);
  const { dir, names } = unzip(page);
  assert.deepEqual(names, ['shared/CREDITS.txt', 'shared/LICENSE', 'shared/SKILL.md', 'shared/a.md']);
  assert.match(
    fs.readFileSync(path.join(dir, 'shared', 'CREDITS.txt'), 'utf8'),
    /made by Robin Vale\.\r\nLicence: MIT, in LICENSE\.[\s\S]*Left out of this copy: b\.md/,
  );
  assert.match(page, /Made by Robin Vale, MIT licence/);
  assert.match(page, /Made by Ash Reed, MIT licence/);
});

test('licences and makers are read from what’s there', () => {
  const file = (name, text) => ({ name, text });
  const licence = (text, info = {}) => readLicence(text === null ? [] : [file('LICENSE', text)], info).ok;
  assert.equal(
    licence('Apache License\n   Version 2.0, January 2004\nYou may not use this file except in compliance'),
    true,
  );
  assert.equal(
    licence(
      'Redistribution and use in source and binary forms, with or without\nmodification, are permitted. All rights reserved.',
    ),
    true,
  );
  assert.equal(licence('All rights reserved.'), false);
  assert.equal(licence('Ask me nicely'), null);
  assert.equal(licence(`${MIT('A')}\n"Commons Clause" License Condition`), null);
  assert.equal(licence('All rights reserved.', { license: 'MIT' }), false);
  assert.equal(licence(MIT('A'), { license: 'GPL-3.0' }), null);
  assert.equal(licence(null, { license: 'MIT' }), true);
  assert.equal(licence(null, {}), null);
  assert.equal(readMaker([file('LICENSE', MIT('[fullname]'))], {}).name, null);
  assert.deepEqual(readMaker([], {}, { origin: 'https://github.com/robin/boats.git' }), {
    name: 'robin',
    source: 'https://github.com/robin/boats',
  });
  assert.equal(readMaker([], { homepage: 'javascript:alert(1)' }).source, null);
  assert.equal(readMaker([], { metadata: 'author: Kim Doe version: "1.0"' }).name, 'Kim Doe');
});

test('links, junk and very big files are skipped', { skip: process.platform === 'win32' }, () => {
  const dir = path.join(temp, 'linked');
  fs.mkdirSync(path.join(dir, 'deep'), { recursive: true });
  fs.writeFileSync(path.join(temp, 'outside.txt'), 'private');
  fs.writeFileSync(path.join(dir, 'SKILL.md'), 'x');
  fs.writeFileSync(path.join(dir, 'big.bin'), Buffer.alloc(6 * 1024 * 1024));
  fs.symlinkSync(path.join(temp, 'outside.txt'), path.join(dir, 'link.txt'));
  fs.symlinkSync(temp, path.join(dir, 'deep', 'up'));
  const got = readFiles(dir);
  assert.deepEqual(
    got.files.map((f) => f.name),
    ['SKILL.md'],
  );
  assert.deepEqual(got.skipped, [
    { name: 'big.bin', why: 'Bigger than 5 MB' },
    { name: 'deep/up', why: 'A link to somewhere else' },
    { name: 'link.txt', why: 'A link to somewhere else' },
  ]);
});

test('ordinary text isn’t called private', () => {
  const see = (text, name = 'a.md') => findings([{ name, data: Buffer.from(text), text }]).map((f) => f.kind);
  for (const fine of [
    'you@example.com',
    'npm i three@0.187.0',
    'logo@2x.png',
    'git@github.com:a/b.git',
    '2026-12-23 10:28',
    'C:\\Users\\you\\.claude',
    '~/.claude/skills',
    '/home/user/site',
    '%USERPROFILE%\\x',
    '1234567890',
    'v10.20.3040',
    '#ff5c39',
    'viewBox="0 0 150 120"',
    '0.12 0.345 0.6789',
    '555-0142',
    '@media (min-width: 48rem)',
  ])
    assert.deepEqual(see(fine), [], fine);
  assert.deepEqual(see('(415) 867-5309'), ['A phone number']);
  assert.deepEqual(see('kim@mailbox.co and kim@mailbox.co'), ['An email address']);
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('kim@mailbox.co', 'utf16le')]);
  fs.mkdirSync(path.join(temp, 'wide'), { recursive: true });
  fs.writeFileSync(path.join(temp, 'wide', 'a.txt'), utf16);
  assert.equal(findings(readFiles(path.join(temp, 'wide')).files)[0].kind, 'An email address');
});

test('a nasty skill can’t run anything, and the downloads work offline from a file', async () => {
  const nasty =
    '</pre></script><script>window.pwned=1</script><img src=x onerror="window.pwned=1"><a href="javascript:window.pwned=1">x</a>';
  fs.mkdirSync(path.join(skills, 'nasty'), { recursive: true });
  fs.writeFileSync(
    path.join(skills, 'nasty', 'SKILL.md'),
    `---\nname: Nasty ${nasty}\ndescription: "${nasty.replaceAll('"', "'")}"\n---\n${nasty}\n</script>`,
  );
  await api('POST /skills/nasty', { owner: 'me', blurb: nasty });
  await api('POST /skills/paper-boats', { owner: 'me' });
  fs.writeFileSync(
    path.join(data, '_base', 'theme.json'),
    JSON.stringify({ bg: '#fff;}</style><script>window.pwned=1</script>', radius: 3 }),
  );
  const made = await api('POST /pack', {
    ids: ['nasty', 'paper-boats'],
    title: `Hi ${nasty}`.slice(0, 80),
    from: nasty,
    note: nasty,
  });
  assert.equal(made.status, 200, made.error);
  const page = await html(made.name);
  assert.equal(page.match(/<script/g).length, 3, 'two zips and our own');
  assert.match(page, /--r:3px/, 'it looks like their Workshop');
  const file = path.join(temp, 'to send.html');
  fs.writeFileSync(file, page);

  const { chromium } = createRequire(import.meta.url)('playwright-core');
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  try {
    const context = await browser.newContext({
      offline: true,
      acceptDownloads: true,
      viewport: { width: 390, height: 844 },
    });
    const tab = await context.newPage();
    const asked = [];
    const wrong = [];
    tab.on('request', (r) => !/^(file|data|blob):/.test(r.url()) && asked.push(r.url()));
    tab.on('pageerror', (e) => wrong.push(e.message));
    await tab.goto(pathToFileURL(file).href);
    assert.equal(await tab.evaluate(() => window.pwned), undefined);
    assert.equal(await tab.locator('img, main script, a[href^="javascript"]').count(), 0);
    // Even a script that got in some other way is refused.
    await tab.evaluate(() => {
      const s = document.createElement('script');
      s.textContent = 'window.pwned = 1';
      document.body.append(s);
    });
    assert.equal(await tab.evaluate(() => window.pwned), undefined);
    assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'fits a phone');
    const [download] = await Promise.all([
      tab.waitForEvent('download'),
      tab.getByRole('button', { name: 'Download Paper boats' }).click(),
    ]);
    assert.equal(download.suggestedFilename(), 'paper-boats.zip');
    await download.saveAs(path.join(temp, 'got', 'p.zip'));
    execFileSync('unzip', ['-q', 'p.zip'], { cwd: path.join(temp, 'got') });
    assert.equal(
      fs.readFileSync(path.join(temp, 'got', 'paper-boats', 'SKILL.md'), 'utf8'),
      fs.readFileSync(path.join(skills, 'paper-boats', 'SKILL.md'), 'utf8'),
    );
    assert.deepEqual([asked, wrong], [[], []]);
  } finally {
    await browser.close();
  }
});

test('the finished page opens at its own address and only that', async () => {
  const { url } = await api('POST /pages/my-boats.html/open', { open: false });
  assert.match(await (await fetch(url)).text(), /<title>My boats/);
  assert.equal((await fetch(new URL('/other', url))).status, 404);
  assert.equal((await api('GET /pages/..%2Flast.json')).status, 404);
});

test('Claude can write the short descriptions', async () => {
  fs.writeFileSync(
    path.join(temp, 'words.mjs'),
    `export const reply = () => ({ skills: [{ id: 'paper-boats', text: 'Folds a boat for you.' }, { id: 'not-asked', text: 'x' }] });`,
  );
  await app.stop();
  process.env.WORKSHOP_FAKE = path.join(temp, 'words.mjs');
  app = await start({ port: 0, home, data, tools, log: () => {} });
  await api('POST /blurbs', { ids: ['paper-boats'] });
  delete process.env.WORKSHOP_FAKE;
  assert.equal((await api('GET /skills/paper-boats')).blurb, 'Folds a boat for you.');
});
