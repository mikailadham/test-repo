/** Your Claude skill: the right rules, nothing of theirs ever lost, and careful with Claude's folder. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { openBrowser } from '../core/browser.mjs';
import { frontMatter } from '../core/skills.mjs';
import { start } from '../server.mjs';
import { allRules, changesIn, clean, readRules, skillText, tasteRules } from '../tools/my-skill/rules.mjs';
import { makeStyle } from '../tools/taste-test/style.mjs';
import { option, TOPICS } from '../tools/taste-test/topics.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
if (fs.existsSync('/opt/pw-browsers/chromium')) process.env.WORKSHOP_BROWSER ??= '/opt/pw-browsers/chromium';
process.env.WORKSHOP_CLAUDE = path.join(HERE, 'fake-claude.mjs');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'workshop skill '));
let app;
let home;
let file;
let count = 0;

async function call(route, body) {
  const [method, where] = route.split(' ');
  const res = await fetch(`${app.url}api/my-skill${where}`, {
    method,
    headers: { 'X-Workshop': '1', 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  return { status: res.status, data: await res.json() };
}
const ok = async (route, body) => {
  const { status, data } = await call(route, body);
  assert.equal(status, 200, `${route}: ${JSON.stringify(data)}`);
  return data;
};
const install = async () => ok('POST /install', { seen: (await ok('GET /state')).installed.seen });
const put = (text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const read = () => fs.readFileSync(file, 'utf8');

/** A taste result like the taste test makes. `answers` is `{ mood: 'dark', temp: 'warm?' }`, with "?" for leaning. */
function result(answers) {
  const values = {};
  const topics = TOPICS.map((t) => {
    const value = answers[t.id]?.replace('?', '') ?? null;
    values[t.id] = value;
    const state = value ? (answers[t.id].endsWith('?') ? 'lean' : 'clear') : 'open';
    return { id: t.id, part: t.part, name: t.name, state, value, words: option(t.id, value)?.words ?? null };
  });
  return { at: 1_700_000_000_000, unclear: false, topics, values, style: makeStyle(values) };
}

beforeEach(async () => {
  await app?.stop();
  count += 1;
  home = path.join(temp, `home ${count}`);
  file = path.join(home, '.claude', 'skills', 'my-style', 'SKILL.md');
  app = await start({ port: 0, home, data: path.join(temp, `data ${count}`), log() {} });
});
after(async () => {
  await app?.stop();
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const NOTHING = { edits: {}, mine: [] };
const build = (kept, taste) => skillText(allRules(kept, taste), taste);

// ------------------------------------------------------------------ what goes in the file

test('it is useful before the taste test', () => {
  const text = build(NOTHING, null);
  const top = frontMatter(text);
  assert.equal(top.name, 'my-style');
  for (const word of ['website', 'app', 'video edit', 'prompt']) assert.match(top.description, new RegExp(word));
  assert.ok(top.description.length <= 200);
  for (const rule of [
    /replies short/,
    /plain words/,
    /before you build/,
    /slow motion/,
    /audio never drops out/,
    /Never merge/,
  ])
    assert.match(text, rule);
  assert.match(text, /Ask me what you need to put for each prompt and kit\./);
  assert.doesNotMatch(text, /Usually|undefined|null|NaN/);
});

test('clear answers become firm rules with real values, and close ones are softer', () => {
  const taste = result({
    mood: 'dark',
    temp: 'warm',
    accent: 'orange',
    heading: 'elegant',
    corners: 'round',
    speed: 'quick',
    space: 'airy?',
    grade: 'golden?',
  });
  const text = build(NOTHING, taste);
  assert.ok(text.includes(taste.style.colours.bg) && text.includes(taste.style.colours.accent));
  assert.match(text, /- Set headings in Instrument Serif/);
  assert.match(text, /- Round corners a lot: 22px/);
  assert.match(text, /- Make movement quick: 200 to 300ms/);
  assert.match(text, /- Usually leave lots of empty space: 100 to 160px/);
  assert.match(text, /- Usually grade it warm.*#ca7e3a/);
  assert.match(text, /no strong view on these yet.*contrast/);
  assert.doesNotMatch(text, /undefined|null|NaN/);
});

test('every answer has a rule, and the file stays short', () => {
  for (const t of TOPICS)
    for (const o of t.options) {
      const rules = tasteRules(result({ [t.id]: o.id }));
      if (t.id === 'amount' && o.id === 'mid') continue;
      assert.equal(rules.length, 1, `${t.id} ${o.id}`);
      assert.doesNotMatch(rules[0].text, /undefined|null|NaN/);
      assert.match(tasteRules(result({ [t.id]: `${o.id}?` }))[0].text, /Usually/);
    }
  const all = result(Object.fromEntries(TOPICS.map((t) => [t.id, t.options[0].id])));
  assert.ok(build(NOTHING, all).split(/\s+/).length < 650);
});

test('nothing is said about what the test could not settle', () => {
  const text = build(NOTHING, result({}));
  assert.doesNotMatch(text, /#[0-9a-f]{6}|cubic-bezier|\d+px/);
});

test('when the test disagrees with what they told us, only a clear answer wins, and they are told', () => {
  const asks = (answer) => allRules(NOTHING, result({ asks: answer })).find((r) => r.key === 'asks');
  const other = TOPICS.find((t) => t.id === 'asks').options.find((o) => o.id !== 'asks').id;
  const close = asks(`${other}?`);
  assert.match(close.text, /^Ask what I want before you build/);
  assert.match(close.note, /kept what you told me/);
  const clear = asks(other);
  assert.match(clear.text, /first version straight away/);
  assert.match(clear.other, /^Ask what I want before you build/);
  assert.match(clear.note, /went with that/);
  assert.equal(asks('asks').note, undefined);
});

test('rules they never said are marked as suggestions, and any answer replaces them', () => {
  const start = allRules(NOTHING, null);
  assert.deepEqual(
    start.filter((r) => !r.guess).map((r) => r.key),
    ['asks', 'slowmo', 'audio', 'ending'],
  );
  for (const [answer, text] of [
    ['full', /^Explain the reason/],
    ['full?', /^Usually explain the reason/],
    ['short', /^Keep replies to one to three sentences/],
  ]) {
    const now = allRules(NOTHING, result({ length: answer })).find((r) => r.key === 'length');
    assert.match(now.text, text);
    assert.deepEqual([now.from, now.note], ['taste', undefined]);
  }
});

test('a file reads back as the rules that made it', () => {
  const taste = result({ mood: 'dark', temp: 'warm', heading: 'loud', pace: 'fast' });
  const rules = allRules(NOTHING, taste).filter((r) => r.on);
  const text = build(NOTHING, taste);
  assert.deepEqual(
    readRules(text),
    rules.map(({ section, text: t }) => ({ section, text: t })),
  );
  assert.deepEqual(readRules(text.replaceAll('\n', '\r\n')), readRules(text));
  assert.deepEqual(changesIn(text, rules), { reworded: [], added: [], removed: [] });
});

test('typed rules are tidied into one line', () => {
  assert.equal(clean('  - Never\n\n# use\tthis \u2028 one '), 'Never # use this one');
  assert.equal(clean(null), '');
});

// ------------------------------------------------------------------ their own words

test('they can add, reword, turn off and delete rules', async () => {
  let s = await ok('POST /rules', { section: 'video', text: 'Start on the engine sound.' });
  const mine = s.rules.find((r) => r.mine);
  assert.match(s.text, /## Video edits[\s\S]*- Start on the engine sound\./);
  s = await ok(`POST /rules/${mine.key}`, { text: 'Start on the exhaust.' });
  assert.match(s.text, /Start on the exhaust/);
  s = await ok(`POST /rules/${mine.key}`, { on: false });
  assert.doesNotMatch(s.text, /exhaust/);
  s = await ok(`DELETE /rules/${mine.key}`);
  assert.equal(s.rules.filter((r) => r.mine).length, 0);

  s = await ok('POST /rules/slowmo', { text: 'No slow motion, ever.' });
  assert.match(s.text, /No slow motion, ever/);
  s = await ok('POST /rules/slowmo', { reset: true });
  assert.match(s.text, /Never use slow motion/);
  s = await ok('POST /rules/slowmo', { on: false });
  assert.doesNotMatch(s.text, /slow motion/);
  s = await ok('POST /rules/slowmo', { on: true });
  assert.match(s.text, /Never use slow motion/);

  assert.equal((await call('POST /rules', { section: 'nope', text: 'x' })).status, 400);
  assert.equal((await call('POST /rules', { section: 'talk', text: '  ' })).status, 400);
  assert.equal((await call('POST /rules', { section: 'talk', text: 'x'.repeat(700) })).status, 400);
  assert.equal((await call('POST /rules/nothing', { on: true })).status, 404);
  assert.equal((await call('DELETE /rules/slowmo')).status, 400);
});

test('taking the test again never wipes what they wrote', async () => {
  await app.stop();
  const data = path.join(temp, `data ${count}`);
  const hand = (taste) => {
    fs.mkdirSync(path.join(data, 'my-skill'), { recursive: true });
    fs.writeFileSync(path.join(data, 'my-skill', 'taste.json'), JSON.stringify(taste));
  };
  const again = async (taste) => {
    await app.stop();
    hand(taste);
    app = await start({ port: 0, home, data, log() {} });
    return ok('GET /state');
  };
  await again(result({ mood: 'dark', temp: 'warm', heading: 'elegant', corners: 'round', pace: 'fast' }));
  await ok('POST /rules', { section: 'look', text: 'Put the car in the first screen.' });
  await ok('POST /rules/heading', { text: 'Headings in Instrument Serif, always huge.' });
  await ok('POST /rules/corners', { on: false });
  await ok('POST /rules/plain', { text: 'Talk like you would to a friend.' });

  let s = await again(result({ mood: 'light', temp: 'cool', heading: 'loud', corners: 'sharp', pace: 'held' }));
  assert.match(s.text, /Put the car in the first screen/);
  assert.match(s.text, /Headings in Instrument Serif, always huge/);
  assert.match(s.text, /Talk like you would to a friend/);
  assert.doesNotMatch(s.text, /every corner square/);
  assert.match(s.text, /light backgrounds/, 'what they never touched follows the new test');
  // They are told what the new test says, and choose.
  assert.match(s.rules.find((r) => r.key === 'heading').now, /Anton/);
  s = await ok('POST /rules/heading', { seen: true });
  assert.equal(s.rules.find((r) => r.key === 'heading').now, null);
  assert.match(s.text, /always huge/);
  s = await ok('POST /rules/corners', { reset: true, on: true });
  assert.match(s.text, /every corner square/);

  // Even when the new test has no answer at all for it.
  s = await again(result({}));
  assert.match(s.text, /always huge/);
  assert.match(s.text, /Put the car in the first screen/);
});

// ------------------------------------------------------------------ Claude's folder

test('it installs once asked, and says when Claude has an older version', async () => {
  let s = await ok('GET /state');
  assert.equal(s.installed.state, 'none');
  assert.equal(fs.existsSync(path.join(home, '.claude')), false, 'looking must not write anything');
  s = await install();
  assert.equal(s.installed.state, 'same');
  assert.equal(read(), s.text);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['SKILL.md'], 'something was left behind');
  s = await ok('POST /rules', { section: 'talk', text: 'Call it a build, not a project.' });
  assert.equal(s.installed.state, 'old');
  assert.doesNotMatch(read(), /Call it a build/, 'changing a rule must not change the installed file');
  const before = read();
  s = await install();
  assert.match(read(), /Call it a build/);
  assert.equal(s.backups.length, 1);
  assert.equal((await ok(`GET /backups/${s.backups[0].id}`)).text, before);
  s = await ok('POST /restore', { id: s.backups[0].id, seen: s.installed.seen });
  assert.equal(read(), before);
  assert.equal(s.backups.length, 2, 'what was replaced is kept too');
  assert.match(s.text, /Call it a build/, 'the rules here stay');
});

test('a my-style skill from somewhere else is never replaced without them seeing it', async () => {
  const theirs = '---\nname: my-style\ndescription: Mine.\n---\n\n- Always use a grid of 8.\n';
  put(theirs);
  fs.writeFileSync(path.join(path.dirname(file), 'notes.txt'), 'keep me');
  let s = await ok('GET /state');
  assert.equal(s.installed.state, 'other');
  assert.equal((await call('POST /install', {})).status, 409);
  assert.equal((await call('POST /install', { seen: 'nothing' })).status, 409);
  assert.equal(read(), theirs);

  s = await ok('POST /collect', { seen: s.installed.seen });
  assert.equal(s.count, 1);
  assert.match(s.text, /Always use a grid of 8/);
  assert.equal(read(), theirs, 'copying the rules in must not change the file');

  s = await install();
  assert.equal(s.installed.state, 'same');
  assert.equal(fs.readFileSync(path.join(path.dirname(file), 'notes.txt'), 'utf8'), 'keep me');
  assert.equal((await ok(`GET /backups/${s.backups[0].id}`)).text, theirs);
});

test('if the file changes after they said yes, nothing is replaced', async () => {
  const { seen } = (await install()).installed;
  put(`${read()}\n- Added by hand.\n`);
  const { status, data } = await call('POST /install', { seen });
  assert.equal(status, 409);
  assert.match(JSON.stringify(data), /changed/);
  assert.match(read(), /Added by hand/);
});

test('changes made to the installed file can be brought in', async () => {
  await ok('POST /rules', { section: 'look', text: 'Show the number plate blurred.' });
  await install();
  put(
    read()
      .replace('Never use slow motion.', 'Never use slow motion, not even in intros.')
      .replace('- Never merge anything until I tell you to.\n', '')
      .replace('Show the number plate blurred.', 'Show every number plate blurred.')
      .replaceAll('\n', '\r\n') + '\r\n## My own part\r\n\r\nUse British spelling\r\nin everything.\r\n',
  );
  let s = await ok('GET /state');
  assert.equal(s.installed.state, 'edited');
  s = await ok('POST /collect', { seen: s.installed.seen });
  assert.equal(s.count, 4);
  assert.match(s.text, /not even in intros/);
  assert.match(s.text, /Show every number plate blurred/);
  assert.match(s.text, /Use British spelling in everything\./);
  assert.doesNotMatch(s.text, /Never merge/);
  assert.equal(s.rules.find((r) => r.key === 'merge').on, false, 'turned off, so it can come back');
  assert.equal(s.installed.state, 'old');
  await install();
  assert.match(read(), /British spelling/);
});

test('it leaves a folder that leads somewhere else alone', async (t) => {
  const elsewhere = path.join(temp, `elsewhere ${count}`);
  fs.mkdirSync(elsewhere);
  fs.mkdirSync(path.join(home, '.claude', 'skills'), { recursive: true });
  try {
    fs.symlinkSync(elsewhere, path.join(home, '.claude', 'skills', 'my-style'), 'junction');
  } catch {
    return t.skip('this system doesn’t allow links');
  }
  assert.equal((await ok('GET /state')).installed.state, 'link');
  assert.equal((await call('POST /install', { seen: null })).status, 409);
  assert.deepEqual(fs.readdirSync(elsewhere), []);
});

test('older versions can only come from its own folder', async () => {
  for (const id of ['../../taste-test/run.json', '..', 'x.md', '20260101-000000-aaaa.md'])
    assert.equal((await call('POST /restore', { id, seen: 'nothing' })).status, 404);
  assert.equal((await call(`GET /backups/${encodeURIComponent('../rules.json')}`)).status, 404);
});

test('the zip has the folder at the top', async () => {
  const { name, data } = await ok('GET /zip');
  assert.equal(name, 'my-style.zip');
  const zip = Buffer.from(data, 'base64');
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  const [method, size, long, extra] = [
    zip.readUInt16LE(8),
    zip.readUInt32LE(18),
    zip.readUInt16LE(26),
    zip.readUInt16LE(28),
  ];
  assert.equal(zip.toString('utf8', 30, 30 + long), 'my-style/SKILL.md');
  const body = zip.subarray(30 + long + extra, 30 + long + extra + size);
  assert.equal((method ? zlib.inflateRawSync(body) : body).toString('utf8'), (await ok('GET /state')).text);
});

// ------------------------------------------------------------------ on the screen

test('the panel works by keyboard and asks before it installs', async () => {
  const browser = await openBrowser();
  if (!browser) return;
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(`${app.url}#my-skill`);
    await page.locator('[data-key="new:always"]').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.type('Never use <b>bold</b> for shouting.');
    await page.keyboard.press('Enter');
    await page.getByText('Never use <b>bold</b> for shouting.', { exact: true }).first().waitFor();
    await page.locator('.my-skill-top .btn', { hasText: 'Install it' }).click();
    await page.locator('dialog .btn', { hasText: 'Cancel' }).click();
    assert.equal(fs.existsSync(file), false);
    await page.locator('.my-skill-top .btn', { hasText: 'Install it' }).click();
    await page.locator('dialog .btn.primary').click();
    await page.getByText('Claude has this').waitFor();
    assert.match(read(), /<b>bold<\/b>/);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
