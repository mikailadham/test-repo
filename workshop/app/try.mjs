/**
 * Tries the finished installer the way a person would: installs it, opens every tool, takes a screen
 * picture, closes it and removes it. Only for a throwaway Windows PC, because it installs for real.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32') throw new Error('This tries the real installer, so it needs Windows.');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(path.join(HERE, '..', 'server.mjs'))('playwright-core');
const SETUP = path.join(HERE, 'out', 'Workshop-Setup.exe');
const PICTURES = path.join(HERE, 'out', 'pictures');
const APP = path.join(process.env.LOCALAPPDATA, 'Programs', 'workshop');
const EXE = path.join(APP, 'Workshop.exe');
const DATA = path.join(process.env.LOCALAPPDATA, 'Workshop');
const TOOLS = [
  'taste-test',
  'my-skill',
  'roast',
  'bug-button',
  'reels',
  'ramble',
  'night-shift',
  'skill-pack',
  'bloat',
];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (...parts) => console.log(new Date().toISOString().slice(11, 19), ...parts);
const powershell = (script) =>
  execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim();
async function until(what, check, seconds = 60) {
  for (let i = 0; i < seconds * 4; i++) {
    const got = await check();
    if (got) return got;
    await wait(250);
  }
  throw new Error(`Waited too long: ${what}`);
}
/** Everything that runs from the app's folder, and the bug button's script. */
const left = () =>
  powershell(
    `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${APP}\\*' -or $_.CommandLine -like '*bug-button*helper.ps1*' -or $_.CommandLine -like '*bloat*.ps1*' } | Where-Object { $_.ProcessId -ne $PID } | ForEach-Object { $_.Name }`,
  )
    .split(/\r?\n/)
    .filter(Boolean);

fs.mkdirSync(PICTURES, { recursive: true });
say(`installer: ${Math.round(fs.statSync(SETUP).size / 1024 / 1024)} MB`);
execFileSync(SETUP, ['/S'], { stdio: 'inherit' });
await until('the app to be installed', () => fs.existsSync(EXE));
say('installed');
const desktop = powershell("[Environment]::GetFolderPath('Desktop')");
const menu = path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Workshop.lnk');
await until('the shortcuts', () => fs.existsSync(path.join(desktop, 'Workshop.lnk')) && fs.existsSync(menu), 20);
say('desktop and Start menu shortcuts are there');

const site = http.createServer((_q, r) => {
  r.setHeader('Content-Type', 'text/html; charset=utf-8');
  r.end('<title>Kites</title><h1>Paper kites</h1><p style="color:#ccc">Folded by hand, tested on a hill.</p>');
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));

const env = { ...process.env, WORKSHOP_CLAUDE: path.join(HERE, '..', 'tests', 'fake-claude.mjs') };
const open = (...args) => spawn(EXE, args, { env, stdio: 'ignore' });
const app = open('--remote-debugging-port=9333');
const ended = new Promise((r) => app.once('exit', r));
const browser = await until('the window', () => chromium.connectOverCDP('http://127.0.0.1:9333').catch(() => null));
const page = await until('the page', () =>
  browser
    .contexts()[0]
    ?.pages()
    .find((p) => p.url().startsWith('http')),
);
page.setDefaultTimeout(45_000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.locator('body.desk-ready, body.as-list').waitFor();
say('open at', page.url(), await page.locator('body').getAttribute('class'));
await wait(3000);
await page.screenshot({ path: path.join(PICTURES, 'desk.png'), timeout: 60_000 });

const api = (method, at, body) =>
  page.evaluate(
    async ([m, u, b]) => {
      const res = await fetch(`/api/${u}`, {
        method: m,
        ...(m !== 'GET' && {
          headers: { 'x-workshop': '1', 'content-type': 'application/json' },
          body: JSON.stringify(b ?? {}),
        }),
      });
      return res.json();
    },
    [method, at, body],
  );

for (const id of TOOLS) {
  await page.evaluate((to) => (location.hash = to), id);
  await page.locator('#panel').waitFor();
  await until(
    `${id} to show something`,
    async () => (await page.locator('#panel-body').innerText()).trim().length > 20,
  );
  say('opens', id);
  await page.keyboard.press('Escape');
  await page.locator('#panel').waitFor({ state: 'hidden' });
}

const shortcut = await until('the shortcut', async () => {
  const s = await api('GET', 'bug-button/state');
  const now = s.shortcut ?? s;
  return !['starting'].includes(now.status) && now;
});
say('shortcut:', shortcut.status, shortcut.name ?? '');
assert.equal(shortcut.status, 'on');
await page.evaluate(() => (location.hash = 'bug-button'));
await api('POST', 'bug-button/snap', { seconds: 1 });
await page.locator('.bug-button-board').waitFor();
await page.screenshot({ path: path.join(PICTURES, 'bug-button.png'), timeout: 60_000 });
say('the screen picture arrives');

await page.evaluate(() => (location.hash = 'roast'));
await page.getByLabel('Link to roast').fill(`http://localhost:${site.address().port}/`);
await page.getByRole('button', { name: 'Roast it' }).click();
await page.locator('.roast-verdict').waitFor({ timeout: 120_000 });
await page.screenshot({ path: path.join(PICTURES, 'roast.png'), timeout: 60_000 });
say('a roast works with the browser on this PC');

await page.evaluate(() => (location.hash = 'bloat'));
await page.getByRole('button', { name: 'Look at my programs' }).click();
await page.getByRole('button', { name: 'Look again' }).waitFor({ timeout: 150_000 });
const programs = (await api('GET', 'bloat/state')).items;
assert.ok(programs.length > 5);
assert.ok(!programs.some((i) => i.name.startsWith('Workshop')), 'it leaves itself out');
await page.screenshot({ path: path.join(PICTURES, 'bloat.png'), timeout: 60_000 });
say(`the bloat finder sees ${programs.length} things on this PC`);

// Playwright takes downloads for itself unless it's told not to.
await (await browser.newBrowserCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'default' });
await page.evaluate(() => (location.hash = 'my-skill'));
await page.getByRole('button', { name: 'Download for the Claude app' }).click();
const saved = path.join(os.homedir(), 'Downloads', 'my-style.zip');
await until('the download', () => fs.existsSync(saved), 20);
say('downloads go to the Downloads folder');

const second = open();
assert.equal(await new Promise((r) => second.once('exit', r)), 0);
say('opening it twice keeps one window');
powershell(
  `Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object Drawing.Bitmap $b.Width, $b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0, 0, 0, 0, $i.Size); $i.Save('${path.join(PICTURES, 'screen.png')}')`,
);
assert.deepEqual(errors, []);

// The same as pressing the X.
powershell(`(Get-Process -Id ${app.pid}).CloseMainWindow() | Out-Null`);
assert.equal(await Promise.race([ended, wait(20_000).then(() => 'still open')]), 0);
await until('everything to stop', () => left().length === 0, 15).catch(() => assert.deepEqual(left(), []));
say('closed, and nothing is left running');
site.close();

// Installing a newer version over one that is still open.
open();
await until('it to open again', () => left().includes('node.exe'));
await wait(4000);
execFileSync(SETUP, ['/S'], { stdio: 'inherit' });
await until('the old one to stop', () => left().length === 0, 30);
assert.ok(fs.existsSync(EXE) && fs.existsSync(path.join(APP, 'resources', 'node.exe')));
say('a new version installs over an open one');

const kept = fs.readdirSync(DATA);
execFileSync(path.join(APP, 'Uninstall Workshop.exe'), ['/S'], { stdio: 'inherit' });
await until('it to be removed', () => !fs.existsSync(EXE));
await until('the shortcut to go', () => !fs.existsSync(path.join(desktop, 'Workshop.lnk')), 20);
assert.deepEqual(fs.readdirSync(DATA), kept);
say(`removed. What was made is still there: ${kept.join(', ')}`);
say(`Windows ${os.release()}`);
process.exit(0);
