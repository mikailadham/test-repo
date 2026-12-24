/** Opens Workshop in a real browser: the desk, the laptop, the plain list and a phone. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { openBrowser } from '../core/browser.mjs';
import { DESK } from '../core/tools.mjs';
import { start } from '../server.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
if (fs.existsSync('/opt/pw-browsers/chromium')) process.env.WORKSHOP_BROWSER ??= '/opt/pw-browsers/chromium';
process.env.WORKSHOP_CLAUDE = path.join(HERE, 'fake-claude.mjs');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'workshop pages '));
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const PANEL = `export function mount(el, app) {
  const said = app.h('p', { class: 'said' }, 'waiting');
  app.on('pinged', (d) => (said.textContent = 'pinged by ' + d.by));
  el.append(said, app.h('p', { class: 'raw' }, '<b>not bold</b>'), app.h('textarea', { value: app.data?.prompt ?? '' }),
    app.h('button', { onClick: () => app.api('POST /ping') }, 'Ping'));
  return { destroy() {} };
}`;

let app;
before(async () => {
  for (const { id } of DESK) {
    if (id === 'skill-pack') continue; // One that isn't there, to see how that looks.
    const dir = path.join(temp, 'tools', id);
    write(
      path.join(dir, 'tool.mjs'),
      `export default { id: '${id}', blurb: 'About ${id}.', phone: ['POST /ping'], setup: (ctx) => ({ routes: {
        'POST /ping': ({ who }) => (ctx.emit('pinged', { by: who.kind }), {}) } }) };`,
    );
    write(path.join(dir, 'web', 'panel.js'), PANEL);
    write(path.join(dir, 'web', 'panel.css'), '');
    if (id === 'reels') write(path.join(dir, 'web', 'phone.js'), PANEL);
  }
  write(
    path.join(temp, 'home', '.claude', 'skills', 'gallery-scroll', 'SKILL.md'),
    '---\nname: gallery-scroll\ndescription: Photo galleries.\n---\nHi',
  );
  app = await start({
    port: 0,
    home: path.join(temp, 'home'),
    data: path.join(temp, 'data'),
    tools: path.join(temp, 'tools'),
    lanAddress: () => '127.0.0.1',
  });
});
after(async () => {
  await app?.stop();
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

/** Runs one check with its own browser, and fails if the page logged an error. */
async function look(args, options, work) {
  const browser = await openBrowser({ args });
  try {
    const context = await browser.newContext({
      viewport: { width: 1100, height: 700 },
      reducedMotion: 'reduce',
      ...options,
    });
    context.setDefaultTimeout(15_000);
    const problems = [];
    const open = async (url) => {
      const page = await context.newPage();
      page.on('pageerror', (e) => problems.push(String(e)));
      page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
      await page.goto(url);
      return page;
    };
    await work(open, context);
    assert.deepEqual(problems, []);
  } finally {
    await browser.close();
  }
}
const SOFTWARE_3D = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

test('the desk opens tools, and the laptop turns skills into apps', { timeout: 90_000 }, async () => {
  await look(SOFTWARE_3D, {}, async (open) => {
    const page = await open(app.url);
    await page.locator('body.desk-ready').waitFor({ timeout: 30_000 });
    const tags = page.locator('.tag');
    assert.equal(await tags.count(), DESK.length + 1);
    assert.equal(await tags.filter({ hasText: 'Not ready yet.' }).count(), 1);

    // By keyboard, there and back.
    const ramble = page.getByRole('button', { name: /^Rambling/ });
    await ramble.focus();
    await page.keyboard.press('Enter');
    await page.locator('#panel .said').waitFor();
    assert.equal(await page.locator('#panel .raw').innerText(), '<b>not bold</b>');
    assert.equal(new URL(page.url()).hash, '#ramble');
    await page.keyboard.press('Escape');
    await page.locator('#panel').waitFor({ state: 'hidden' });
    assert.ok(await ramble.evaluate((el) => el === document.activeElement), 'focus goes back to the name tag');

    await page.getByRole('button', { name: /^Laptop/ }).click();
    await page.getByRole('button', { name: 'gallery-scroll' }).click();
    await page.getByLabel(/What do you want/).fill('A page for my car photos');
    await page.getByRole('button', { name: 'Give it to night shift' }).click();
    const box = page.locator('.os-window textarea');
    await page.locator('.os-window .said').waitFor();
    assert.equal(await box.inputValue(), 'Use the gallery-scroll skill.\n\nA page for my car photos');
    await page.goBack();
    await page.getByLabel(/What do you want/).waitFor();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.locator('#laptop').waitFor({ state: 'hidden' });
  });
});

test('without 3D it shows the list instead', { timeout: 60_000 }, async () => {
  await look(['--disable-3d-apis'], {}, async (open, context) => {
    // three.js logs its own errors when there is no 3D, so only the page is checked here.
    const page = await context.newPage();
    await page.goto(`${app.url}#laptop`);
    await page.getByRole('button', { name: 'gallery-scroll' }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.list li').count(), DESK.length + 1);
    await page
      .locator('.list')
      .getByRole('button', { name: /^Set up/ })
      .click();
    await page.getByText('Claude is ready.').waitFor();
    assert.equal(await page.getByText('false', { exact: true }).count(), 0);
  });
});

test('a phone pairs with the code and both screens hear each other', { timeout: 60_000 }, async () => {
  const headers = { 'x-workshop': '1', 'content-type': 'application/json' };
  const res = await fetch(`${app.url}api/_/phones/code`, { method: 'POST', headers, body: '{}' });
  const { url } = await res.json();
  await look([], { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true }, async (open) => {
    const phone = await open(url);
    await phone.locator('.said').waitFor();
    assert.ok(!phone.url().includes(new URL(url).hash), 'the code leaves the address');
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(wide <= 390, `no sideways scrolling, but it is ${wide} wide`);
    await phone.getByRole('button', { name: 'Ping' }).click();
    await phone.getByText('pinged by phone').waitFor();
  });
});
