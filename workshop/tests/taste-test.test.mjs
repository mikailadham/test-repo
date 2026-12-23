/** The taste test: does it find out what someone really likes, and say so when it can't? */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { openBrowser } from '../core/browser.mjs';
import { cleanTheme, contrast } from '../core/theme.mjs';
import { start } from '../server.mjs';
import { chance, nextPair, score, TOTAL } from '../tools/taste-test/engine.mjs';
import { makeStyle, workshopTheme } from '../tools/taste-test/style.mjs';
import { TALK } from '../tools/taste-test/talk.mjs';
import { show } from '../tools/taste-test/tool.mjs';
import { PARTS, topic, TOPICS } from '../tools/taste-test/topics.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
if (fs.existsSync('/opt/pw-browsers/chromium')) process.env.WORKSHOP_BROWSER ??= '/opt/pw-browsers/chromium';
process.env.WORKSHOP_CLAUDE = path.join(HERE, 'fake-claude.mjs');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'workshop taste '));
let app;
let at = 0;
/** A clean copy of Workshop for one test. */
async function fresh() {
  await app?.stop();
  at += 1;
  app = await start({
    port: 0,
    home: path.join(temp, `home ${at}`),
    data: path.join(temp, `data ${at}`),
    lanAddress: () => '127.0.0.1',
    log() {},
  });
  return app;
}
async function call(route, body, { base = app.url, key } = {}) {
  const [method, where] = route.split(' ');
  const headers = { 'X-Workshop': '1', 'Content-Type': 'application/json' };
  if (key) Object.assign(headers, key);
  const res = await fetch(`${base}api/${where}`, {
    method,
    headers,
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}
const taste = async (route, body) => (await call(route.replace(' /', ' taste-test/'), body)).data;

before(fresh);
after(async () => {
  await app?.stop();
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

// ------------------------------------------------------------------ people who don't exist

const apart = (a, b) => Math.hypot(...a.at.map((v, i) => v - b.at[i]));
/** Takes the whole test. `person` is given a pair and says what they tap. */
function take(seed, person) {
  const given = [];
  for (let r; (r = nextPair(seed, given));)
    given.push({ topic: r.topic, a: r.a, b: r.b, scene: r.scene, pick: person(r) });
  return given;
}
/** Someone who likes one thing in each topic, and always taps whichever is closer to it. */
function fixed(likes) {
  return (r) => {
    const t = topic(r.topic);
    const at = (id) => t.options.find((o) => o.id === id);
    const best = at(likes[t.id]);
    return apart(best, at(r.a)) <= apart(best, at(r.b)) ? 'a' : 'b';
  };
}
const likesOf = (n) =>
  Object.fromEntries(TOPICS.map((t) => [t.id, t.options[Math.floor(chance('person', n, t.id) * t.options.length)].id]));

test('someone with fixed tastes gets those tastes back', () => {
  let clear = 0;
  let wrong = 0;
  const people = 60;
  for (let n = 0; n < people; n++) {
    const likes = likesOf(n);
    const { topics, unclear, twice, same } = score(take(`seed-${n}`, fixed(likes)));
    assert.equal(unclear, false, `person ${n} was called unclear`);
    assert.equal(same, twice, 'they never changed their mind');
    for (const [id, f] of Object.entries(topics)) {
      if (f.state === 'clear') {
        clear += 1;
        assert.equal(f.value, likes[id], `${id} came out clear but wrong for person ${n}`);
      } else if (f.value && f.value !== likes[id]) wrong += 1;
    }
  }
  assert.ok(clear / people >= 7, `only ${clear / people} clear answers each`);
  assert.ok(wrong / people < 0.3, `${wrong / people} wrong guesses each`);
});

test('someone who taps at random is told it is unclear', () => {
  const people = 60;
  const flagged = (name, picks) => {
    let count = 0;
    for (let n = 0; n < people; n++) {
      let k = 0;
      const { unclear, topics } = score(
        take(`${name}-${n}`, () => picks[Math.floor(chance(name, n, k++) * picks.length)]),
      );
      if (unclear) {
        count += 1;
        assert.ok(!Object.values(topics).some((f) => f.state === 'clear' && !f.won), 'nothing is clear without a tap');
      }
    }
    return count / people;
  };
  assert.equal(flagged('any', ['a', 'b', 'neither', 'cant']), 1);
  // A coin sometimes looks steady by luck, since only a few pairs come back. Most of the time it doesn't.
  assert.ok(flagged('coin', ['a', 'b']) >= 0.8);
});

test('always tapping the same side says nothing', () => {
  for (const side of ['a', 'b'])
    for (let n = 0; n < 10; n++) {
      const { unclear, topics } = score(take(`${side}${n}`, () => side));
      assert.equal(unclear, true);
      assert.ok(!Object.values(topics).some((f) => f.state === 'clear'));
    }
});

test('no answers and no opinions give no preferences', () => {
  for (const pick of ['neither', 'cant']) {
    const { unclear, topics } = score(take('x', () => pick));
    assert.equal(unclear, true);
    assert.ok(Object.values(topics).every((f) => f.value === null));
  }
  assert.ok(Object.values(score([]).topics).every((f) => f.state === 'open'));
});

test('the same answers always give the same result', () => {
  const given = take('again', fixed(likesOf(3)));
  assert.deepEqual(score(given), score(structuredClone(given)));
  assert.deepEqual(given, take('again', fixed(likesOf(3))));
});

// ------------------------------------------------------------------ the pairs

test('every part is covered, sides are random and one thing changes', () => {
  let left = 0;
  let pairs = 0;
  for (let n = 0; n < 12; n++) {
    const given = [];
    const seen = new Set();
    for (let r; (r = show(`pair-${n}`, given));) {
      const t = topic(r.topic);
      seen.add(t.id);
      assert.notEqual(r.a, r.b);
      const [one, two] = [t.options.findIndex((o) => o.id === r.a), t.options.findIndex((o) => o.id === r.b)];
      pairs += 1;
      if (one < two) left += 1;
      // The two styles are the same but for what this pair is about.
      const parts =
        {
          mood: ['colours'],
          temp: ['colours'],
          contrast: ['colours'],
          accent: ['colours'],
          surface: ['colours', 'surface'],
          heading: ['heading'],
          size: ['size'],
          corners: ['radius'],
          space: ['space'],
          layout: ['layout'],
          speed: ['ms'],
          bounce: ['ease', 'bounce'],
          amount: ['amount'],
          pace: ['pace'],
          grade: ['grade'],
          captions: ['captions'],
          music: ['music'],
        }[t.id] ?? [];
      const differ = Object.keys(r.left).filter((k) => JSON.stringify(r.left[k]) !== JSON.stringify(r.right[k]));
      assert.ok(
        differ.every((k) => parts.includes(k)),
        `${t.id} also changed ${differ}`,
      );
      if (t.part === 'talk') assert.notDeepEqual(r.talk.left, r.talk.right);
      else assert.ok(differ.length > 0, `${t.id} looks the same on both sides`);
      given.push({ topic: r.topic, a: r.a, b: r.b, scene: r.scene, pick: fixed(likesOf(n))(r) });
    }
    assert.equal(given.length, TOTAL);
    assert.equal(seen.size, TOPICS.length);
  }
  assert.ok(Math.abs(left / pairs - 0.5) < 0.1, `one side came first ${left} of ${pairs} times`);
});

test('things they were unsure of come back somewhere else', () => {
  for (let n = 0; n < 10; n++) {
    const unsure = ['temp', 'pace'];
    const given = take(`unsure-${n}`, (r) => (unsure.includes(r.topic) ? 'cant' : fixed(likesOf(n))(r)));
    for (const id of unsure) {
      const scenes = given.filter((g) => g.topic === id).map((g) => g.scene);
      assert.ok(scenes.length >= 2, `${id} never came back`);
      assert.equal(new Set(scenes).size, scenes.length, `${id} came back in the same place`);
    }
    const { topics } = score(given);
    for (const id of unsure) assert.equal(topics[id].value, null);
  }
});

test('later pairs are built on earlier answers', () => {
  const given = take('build', (r) => (r.topic === 'mood' ? (r.a === 'light' ? 'a' : 'b') : fixed(likesOf(1))(r)));
  const n = given.findIndex((g) => g.topic === 'mood') + 1;
  for (let i = n; i < 12; i++) {
    const r = show('build', given.slice(0, i));
    if (r.topic !== 'mood') assert.equal(r.left.colours.scheme, 'light');
  }
});

test('every talk pair has both replies, about the same request', () => {
  for (const t of TOPICS.filter((x) => x.part === 'talk'))
    for (const scene of t.scenes)
      for (const o of t.options) assert.ok(TALK[scene].ask && TALK[scene][o.id]?.length, `${scene} ${o.id}`);
  assert.doesNotMatch(JSON.stringify(TALK), /[$£€]|\bprice|\bcost|\bcheap|\bmoney/i);
});

test('every set of colours can be read, and Workshop accepts it', () => {
  const all = (id) => [...topic(id).options.map((o) => o.id), null];
  for (const mood of all('mood'))
    for (const temp of all('temp'))
      for (const strong of all('contrast'))
        for (const accent of all('accent'))
          for (const surface of all('surface')) {
            const values = { mood, temp, contrast: strong, accent, surface };
            const { colours: c } = makeStyle(values);
            const name = JSON.stringify(values);
            for (const under of [c.bg, c.raised]) {
              assert.ok(contrast(c.fg, under) >= 7, `text, ${name}`);
              assert.ok(contrast(c.muted, under) >= 4.5, `quiet text, ${name}`);
              assert.ok(contrast(c.accent, under) >= 4.5, `accent, ${name}`);
            }
            assert.ok(contrast(c.onAccent, c.accent) >= 4.5, `button text, ${name}`);
            assert.equal(cleanTheme(workshopTheme(values)).bg, c.bg.toLowerCase(), `turned down, ${name}`);
          }
});

// ------------------------------------------------------------------ the running tool

async function finish(likes) {
  let s = await taste('GET /state');
  if (s.stage !== 'going') s = await taste('POST /start');
  while (s.stage === 'going') s = await taste('POST /answer', { run: s.run, n: s.n, pick: fixed(likes)(s.round) });
  return s;
}

test('it saves every tap, ignores double taps, and undo brings the same pair back', async () => {
  await fresh();
  assert.equal((await taste('GET /state')).stage, 'start');
  let s = await taste('POST /start');
  assert.equal(s.n, 0);
  assert.equal(
    s.parts.reduce((n, p) => n + p.size, 0),
    TOTAL,
  );
  assert.deepEqual(
    s.parts.map((p) => p.id),
    PARTS.map((p) => p.id),
  );
  const { run } = s;
  const first = s.round;
  s = await taste('POST /answer', { run, n: 0, pick: 'a' });
  assert.equal(s.n, 1);
  assert.equal(s.last, first.name);
  assert.equal((await taste('POST /answer', { run, n: 0, pick: 'b' })).n, 1, 'a double tap counted twice');
  assert.equal((await taste('POST /answer', { run: 'old', n: 1, pick: 'b' })).n, 1, 'a page from another test counted');
  assert.equal((await call('POST taste-test/answer', { run, n: 1, pick: 'both' })).status, 400);
  const saved = JSON.parse(fs.readFileSync(path.join(temp, `data ${at}`, 'taste-test', 'run.json'), 'utf8'));
  assert.equal(saved.answers[0].pick, 'a');
  s = await taste('POST /undo', { run, n: 1 });
  assert.deepEqual(s.round, first);
  assert.equal((await taste('POST /undo', { run, n: 0 })).n, 0);
});

test('a finished test goes to the Claude skill, can dress Workshop, and can be put back', async () => {
  await fresh();
  const likes = { ...likesOf(5), mood: 'light', temp: 'cool', accent: 'blue' };
  const plain = (await call('GET _/theme')).data;
  const s = await finish(likes);
  assert.equal(s.stage, 'done');
  assert.equal(s.result.unclear, false);
  assert.equal(s.sent, true);
  assert.equal(s.result.values.mood, 'light');
  for (const t of s.result.topics) {
    assert.ok(t.why, t.id);
    if (t.state === 'clear') assert.equal(t.value, likes[t.id]);
    if (t.state === 'open') assert.equal(t.words, null);
  }
  const skill = (await call('GET my-skill/state')).data;
  assert.match(skill.text, /light backgrounds/);
  assert.equal(skill.installed.state, 'none', 'finishing the test must not install anything');

  assert.equal((await taste('POST /look', { on: true })).themed, s.run);
  const theme = (await call('GET _/theme')).data;
  assert.equal(theme.scheme, 'light');
  assert.equal(theme.bg, s.result.style.colours.bg);
  assert.equal((await taste('POST /look', { on: false })).themed, null);
  assert.deepEqual((await call('GET _/theme')).data, plain);
});

test('a random result is not handed over unless they ask', async () => {
  await fresh();
  let s = await taste('POST /start');
  const picks = ['a', 'b', 'neither', 'cant'];
  while (s.stage === 'going')
    s = await taste('POST /answer', { run: s.run, n: s.n, pick: picks[Math.floor(chance('r', s.n) * 4)] });
  assert.equal(s.result.unclear, true);
  assert.equal(s.sent, false);
  assert.equal((await call('GET my-skill/state')).data.taste, null);
  assert.equal((await taste('POST /use')).sent, true);
  assert.equal((await call('GET my-skill/state')).data.taste.unclear, true);
});

test('leaving a second test brings the first result back', async () => {
  await fresh();
  const first = await finish(likesOf(8));
  let s = await taste('POST /start');
  assert.equal(s.keep, true);
  s = await taste('POST /answer', { run: s.run, n: 0, pick: 'a' });
  s = await taste('POST /keep');
  assert.equal(s.stage, 'done');
  assert.deepEqual(s.result, first.result);
});

test('a phone can take the test but not restyle Workshop', async () => {
  await fresh();
  const { url } = (await call('POST _/phones/code')).data;
  const browser = await openBrowser();
  if (!browser) return;
  try {
    const page = await (
      await browser.newContext({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true })
    ).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(url);
    await page.waitForSelector('#tabs button, nav button');
    await page.goto(`${new URL('/', page.url()).href}#taste-test`);
    await page.reload();
    await page.locator('.taste-test-start .btn').tap();
    await page.waitForFunction(() => document.querySelectorAll('.taste-test-on').length === 2);
    const boxes = await page
      .locator('.taste-test-frame')
      .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
    assert.ok(boxes[1].top > boxes[0].bottom, 'the two are not stacked');
    assert.ok(boxes[1].bottom < 664, 'both don’t fit on the screen');
    await page.locator('.taste-test-pick').first().tap();
    await page.waitForFunction(() => document.body.innerText.toLowerCase().includes('2 of 32'));
    assert.equal((await taste('GET /state')).n, 1);
    const status = await page.evaluate(() =>
      fetch('/api/taste-test/look', {
        method: 'POST',
        headers: { 'X-Workshop': '1', 'Content-Type': 'application/json' },
        body: '{"on":true}',
      }).then((r) => r.status),
    );
    assert.equal(status, 403);
    assert.deepEqual(
      errors.filter((e) => !/403/.test(e)),
      [],
    );
  } finally {
    await browser.close();
  }
});

test('on a PC the arrow keys pick, and it all draws without errors', async () => {
  await fresh();
  const browser = await openBrowser();
  if (!browser) return;
  try {
    const page = await (
      await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
    ).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(`${app.url}#taste-test`);
    await page.locator('.taste-test-start .btn').click();
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
    const shows = (n) =>
      page.waitForFunction(
        (text) =>
          document.querySelector('.taste-test-round .label')?.textContent.includes(text) &&
          document.querySelectorAll('.taste-test-frame > *').length === 2 &&
          document.querySelectorAll('.taste-test-on').length === 2,
        `, ${n + 1} of`,
      );
    for (let n = 0; n < 24; n++) {
      await shows(n);
      await page.keyboard.press(keys[n % 4]);
    }
    await shows(24);
    await page.keyboard.press('Backspace');
    await shows(23);
    const saved = JSON.parse(fs.readFileSync(path.join(temp, `data ${at}`, 'taste-test', 'run.json'), 'utf8'));
    assert.deepEqual(
      saved.answers.slice(0, 4).map((a) => a.pick),
      ['a', 'b', 'neither', 'cant'],
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
