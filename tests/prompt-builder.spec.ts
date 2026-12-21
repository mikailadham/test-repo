import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { test, expect, type Page } from '@playwright/test';
import { rolldown } from 'rolldown';
import { kitBase, kitItems, kitTextFiles } from '../src/data/kit';
import { FINAL_LINE, SKILL_ZIP_PATH } from '../src/components/prompt-builder/prompt';
import { watchErrors } from './helpers';

/**
 * The prompt builder at /build: pick effects, get a prompt for Claude and a zip kit with the effects'
 * code (as it is in the repo), their sounds and the design-laws skill.
 */

const ROOT = process.cwd();

/** Every file in a zip, unpacked. */
function unzip(buf: Buffer): Map<string, Buffer> {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(end, 'end of central directory').toBeGreaterThan(0);
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const files = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(at)).toBe(0x02014b50);
    const method = buf.readUInt16LE(at + 10);
    const crc = buf.readUInt32LE(at + 16);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString('utf8');
    expect(buf.readUInt32LE(local), `${name}: local header`).toBe(0x04034b50);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    expect([0, 8], `${name}: stored or deflated`).toContain(method);
    const data = method === 8 ? zlib.inflateRawSync(raw) : raw;
    expect(zlib.crc32(data), `${name}: checksum`).toBe(crc);
    files.set(name, data);
    at += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

async function open(page: Page, hash = '') {
  await page.goto(`/build${hash}`);
  await expect(page.locator('.pb[data-ready]')).toBeAttached();
}

const pick = (page: Page, id: string) => page.locator(`.pb-item input[value="${id}"]`).check();

test('/build lists every effect in its set, with nothing picked yet', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await expect(page.locator('.pb-group')).toHaveCount(5);
  await expect(page.locator('.pb-item')).toHaveCount(kitItems().length);
  await expect(page.locator('.pb-item')).toHaveCount(59);
  await expect(page.locator('.pb-empty')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy prompt' })).toBeDisabled();
  await expect(page.locator('.pb-bar')).toHaveCount(0);
  await page.getByLabel('Find', { exact: true }).fill('glitch');
  await expect(page.locator('.pb-item')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('picking effects writes the prompt and a link that brings the choices back', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await open(page);
  await pick(page, 'count-up');
  await pick(page, 'light-sweep');
  await page.getByLabel('What the site or page is for').fill('A page for a cycling club.');
  const prompt = page.locator('.pb-prompt');
  await expect(prompt).toContainText('Count-up');
  await expect(prompt).toContainText('Light sweep');
  await expect(prompt).toContainText("What it's for: A page for a cycling club.");
  await expect(prompt).toContainText('`lab-kit/src/components/count-up/`');
  await expect(prompt).toContainText(SKILL_ZIP_PATH);
  // Every prompt ends by asking the person what to put in.
  expect((await prompt.innerText()).trim().endsWith(FINAL_LINE)).toBe(true);
  await expect(page.locator('.pb-item[data-picked]')).toHaveCount(2);
  if (isMobile) await expect(page.locator('.pb-bar')).toBeVisible();
  else await expect(page.locator('.pb-bar')).toBeHidden();

  const hash = await page.evaluate(() => location.hash);
  expect(hash).toContain('e=count-up%2Clight-sweep');
  await page.goto('/');
  await open(page, hash);
  await expect(page.locator('.pb-item[data-picked]')).toHaveCount(2);
  await expect(page.getByLabel('What the site or page is for')).toHaveValue('A page for a cycling club.');
  expect(errors).toEqual([]);
});

test('the prompt follows the choices', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same logic on both; checked on desktop');
  await open(page);
  await pick(page, 'parallax');
  const prompt = page.locator('.pb-prompt');
  await expect(prompt).toContainText('# Build a site with effects from my components lab');

  await page.getByLabel('A project I already have').check();
  await page.getByLabel('What it’s built with (if you know)').fill('Next.js');
  await expect(prompt).toContainText('# Add effects from my components lab to this project');
  await expect(prompt).toContainText('Next.js');

  await page.getByRole('button', { name: 'Law of proximity' }).click();
  await expect(prompt).toContainText('Lean hardest on: Law of proximity.');
  await page.getByLabel(/Follow the design-laws skill/).uncheck();
  await expect(prompt).not.toContainText(SKILL_ZIP_PATH);

  await page.getByLabel('The Claude app, with the kit attached').check();
  await expect(prompt).toContainText("I've attached `lab-kit.zip`");
  expect((await prompt.innerText()).trim().endsWith(FINAL_LINE)).toBe(true);
});

test('copy prompt copies the prompt as shown', async ({ page, context, browserName, isMobile }) => {
  test.skip(isMobile || browserName !== 'chromium', 'clipboard checked in desktop Chromium');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  await pick(page, 'burst');
  await page.locator('.pb-out').getByRole('button', { name: 'Copy prompt' }).click();
  await expect(page.locator('.pb-status')).toHaveText('Prompt copied.');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.trim()).toBe((await page.locator('.pb-prompt').innerText()).trim());
  expect(copied.trim().endsWith(FINAL_LINE)).toBe(true);
});

test('the kit zip holds the prompt, the code as in the repo, the sounds and the skill', async ({
  page,
  request,
  isMobile,
}) => {
  test.skip(isMobile, 'one download is enough; the bar button is the same function');
  const errors = watchErrors(page);
  await open(page);
  const ids = ['burst', 'glitch', 'halftone'];
  for (const id of ids) await pick(page, id);
  const shown = (await page.locator('.pb-prompt').innerText()).trim();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download kit (.zip)' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('lab-kit.zip');
  const files = unzip(fs.readFileSync(await download.path()));
  await expect(page.locator('.pb-status')).toContainText('Downloaded lab-kit.zip');

  // The prompt, as on the page.
  const prompt = files.get('PROMPT.md')!.toString('utf8').trim();
  expect(prompt).toBe(shown);
  expect(prompt.endsWith(FINAL_LINE)).toBe(true);
  expect(files.has('lab-kit/README.md')).toBe(true);

  // Every effect's code, its helpers and the base files, byte for byte as in the repo.
  const items = kitItems().filter((i) => ids.includes(i.id));
  const want = new Set([...items.flatMap((i) => i.code.map((f) => f.path)), ...kitBase().code.map((f) => f.path)]);
  want.delete('src/layouts/Base.astro');
  for (const p of want) {
    const got = files.get(`lab-kit/${p}`);
    expect(got, p).toBeDefined();
    expect(got!.equals(fs.readFileSync(path.join(ROOT, p))), p).toBe(true);
  }
  expect(files.has('lab-kit/examples/Base.astro')).toBe(true);
  for (const i of items) expect(files.has(`lab-kit/examples/${i.id}.astro`), i.id).toBe(Boolean(i.example));

  // Assets and sounds, with a credit for each sound.
  for (const f of items.flatMap((i) => i.assets)) {
    expect(files.get(`lab-kit/${f.path}`)!.equals(fs.readFileSync(path.join(ROOT, f.path))), f.path).toBe(true);
  }
  const sounds = [...new Set(items.flatMap((i) => i.sounds))];
  expect(sounds.length).toBeGreaterThan(5);
  const credits = files.get('lab-kit/public/sound/CREDITS.md')!.toString('utf8');
  for (const s of sounds) {
    const p = `public/sound/lib/${s}.mp3`;
    expect(files.get(`lab-kit/${p}`)!.equals(fs.readFileSync(path.join(ROOT, p))), p).toBe(true);
    expect(credits, s).toContain(`${s}.mp3`);
  }
  expect(files.has('lab-kit/public/sound/kit.js')).toBe(true);

  // The skill, where Claude Code finds it.
  const skill = await (await request.get('/laws/SKILL.md')).text();
  expect(files.get(SKILL_ZIP_PATH)!.toString('utf8')).toBe(skill);
  expect(errors).toEqual([]);
});

test('every kit file is served as text', async ({ request, isMobile }) => {
  test.skip(isMobile, 'server check');
  for (const p of kitTextFiles()) {
    const res = await request.get(`/kit/files/${p}.txt`);
    expect(res.status(), p).toBe(200);
    expect((await res.body()).equals(fs.readFileSync(path.join(ROOT, p))), p).toBe(true);
  }
});

test('every kit builds on its own: nothing it imports is left out', async ({ isMobile }) => {
  test.skip(isMobile, 'node check');
  const base = kitBase();
  for (const item of kitItems()) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-'));
    try {
      for (const f of [...item.code, ...base.code]) {
        fs.mkdirSync(path.dirname(path.join(dir, f.path)), { recursive: true });
        fs.copyFileSync(path.join(ROOT, f.path), path.join(dir, f.path));
      }
      const input = item.code
        .map((f) => f.path)
        .filter((p) => p.startsWith(`${item.folder}/`) && /\.tsx?$/.test(p))
        .map((p) => path.join(dir, p));
      expect(input.length, item.id).toBeGreaterThan(0);
      // npm packages stay outside; CSS and Astro files only need to exist.
      const bundle = await rolldown({
        input,
        cwd: dir,
        external: (id) => !id.startsWith('.') && !path.isAbsolute(id),
        logLevel: 'silent',
        plugins: [
          {
            name: 'stub',
            load: (id) => (/\.(css|astro)$/.test(id) ? { code: 'export default {}', moduleType: 'js' } : null),
          },
        ],
      });
      await bundle.generate({ format: 'esm' });
      await bundle.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});
