import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { laws } from '../src/data/laws';
import { builtPages, watchErrors } from './helpers';

/**
 * Sound: every recording is credited under an open licence, every page with sound starts silent and loads nothing
 * until its speaker button is tapped, and tapping it really starts audio.
 */

const pub = path.join(process.cwd(), 'public');
const lib = path.join(pub, 'sound', 'lib');
const creditsDir = path.join(pub, 'sound', 'credits');

interface Credit {
  file: string;
  what: string;
  author: string;
  source: string;
  license: string;
  licenseUrl: string;
  changes: string;
  usedIn: string[];
  bytes: number;
}

const licences = ['CC0 1.0', 'CC BY 3.0', 'CC BY 4.0', 'OGA-BY 3.0', 'OGA-BY 4.0', 'CC BY-SA 3.0', 'CC BY-SA 4.0'];
const madeInCode = 'Own work (made in code)';
// Names that must never appear in a sound's description on the site.
const brands =
  /\b(ferrari|mercedes|red ?bull|mclaren|williams|aston martin|alpine|haas|sauber|audi|honda|yamaha|suzuki|kawasaki|ducati|harley|bmw|porsche|toyota|nissan|proton|perodua|singer|otis|schindler|kone|grab|uber|gojek|apple|iphone|samsung|google|android|nestl[eé]|milo|starbucks|minecraft)\b/i;

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

const credits: Credit[] = fs.existsSync(creditsDir)
  ? fs
      .readdirSync(creditsDir)
      .filter((f) => f.endsWith('.json'))
      .flatMap((f) => JSON.parse(fs.readFileSync(path.join(creditsDir, f), 'utf8')) as Credit[])
  : [];
const files = walk(lib).map((p) => path.relative(lib, p).split(path.sep).join('/'));

test.describe('sound files and credits', () => {
  test.skip(({ isMobile }) => isMobile, 'file checks run once');

  test('every file in /sound/lib is credited, and every credit has its file', () => {
    const credited = new Set(credits.map((c) => c.file));
    expect(
      files.filter((f) => !credited.has(f)),
      'files without a credit',
    ).toEqual([]);
    expect(
      credits.filter((c) => !files.includes(c.file)).map((c) => c.file),
      'credits without a file',
    ).toEqual([]);
    expect(credits.length, 'one credit per file').toBe(credited.size);
  });

  test('every sound is under an open licence, credited properly, small and brand-free', () => {
    let total = 0;
    for (const c of credits) {
      const where = `${c.file}`;
      expect(c.file, where).toMatch(/^[a-z0-9-]+\/[a-z0-9._-]+\.mp3$/);
      expect([...licences, madeInCode], `${where} licence`).toContain(c.license);
      expect(c.what.trim().length, `${where} needs a description`).toBeGreaterThan(3);
      expect(brands.test(c.what), `${where} description names a brand: ${c.what}`).toBe(false);
      if (c.license !== madeInCode) {
        expect(c.source, `${where} source`).toMatch(/^https:\/\/opengameart\.org\/content\//);
        expect(c.licenseUrl, `${where} licence link`).toMatch(/^https:\/\//);
        if (c.license !== 'CC0 1.0') expect(c.author.trim().length, `${where} needs its author`).toBeGreaterThan(0);
      }
      const bytes = fs.statSync(path.join(lib, c.file)).size;
      expect(bytes, `${where} size in its credit`).toBe(c.bytes);
      expect(bytes, `${where} is over 1 MB`).toBeLessThan(1024 * 1024);
      expect(c.usedIn.length, `${where} is used somewhere`).toBeGreaterThan(0);
      total += bytes;
    }
    expect(total, 'all sounds together').toBeLessThan(40 * 1024 * 1024);
  });

  test('every page that names a sound file has that file', () => {
    for (const p of walk(path.join(pub, 'skills')).filter((f) => f.endsWith('demo.json'))) {
      const d = JSON.parse(fs.readFileSync(p, 'utf8')) as { kind: string; sound?: { note: string; files?: string[] } };
      if (!d.sound) continue;
      expect(d.sound.note.length, `${p} sound note`).toBeGreaterThan(10);
      for (const f of d.sound.files ?? []) expect(files, `${p} names ${f}`).toContain(`${f}.mp3`);
    }
  });
});

test('the sound credits page lists every sound', async ({ page }) => {
  await page.goto('/sounds');
  await expect(page.locator('h1')).toHaveText('Sound credits');
  for (const c of credits) await expect(page.locator('.file', { hasText: c.file }).first()).toBeAttached();
});

/** Load a page, check it's silent, tap the speaker, check sound starts and every requested sound loads. */
async function tapAndCheck(page: Page, url: string, waitForButton = 10_000) {
  const errors = watchErrors(page);
  const libRequests: string[] = [];
  const failed: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/sound/lib/')) libRequests.push(r.url());
  });
  page.on('response', (r) => {
    if (r.url().includes('/sound/') && r.status() >= 400) failed.push(`${r.status()} ${r.url()}`);
  });
  await page.goto(url);
  const button = page.locator('button.lab-sound-btn:not([hidden])').first();
  // The speaker shows once something with sound has mounted. Where that starts below the fold,
  // scroll down to it, as a visitor would.
  for (let i = 0; i < 6 && !(await button.isVisible()); i++) {
    await page.waitForTimeout(i === 0 ? 1500 : 600);
    if (await button.isVisible()) break;
    await page.evaluate(() => window.scrollBy(0, 600));
  }
  await expect(button).toBeVisible({ timeout: waitForButton });
  await page.waitForTimeout(600);
  expect(libRequests, 'nothing loads before the tap').toEqual([]);
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const s = (window as unknown as { LabSound?: { on: boolean; context?: AudioContext } }).LabSound;
        return s?.on ? s.context?.state : 'off';
      }),
    )
    .toBe('running');
  await page.waitForTimeout(1200);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  expect(failed, 'every sound file loads').toEqual([]);
  expect(errors).toEqual([]);
}

// Live before/after demos with sound: both sides.
const soundDemos = walk(path.join(pub, 'skills'))
  .filter((f) => f.endsWith('demo.json'))
  .map((f) => ({ dir: path.dirname(f), data: JSON.parse(fs.readFileSync(f, 'utf8')) }))
  .filter((d) => d.data.kind === 'html' && d.data.sound);

for (const { dir, data } of soundDemos) {
  const base = '/' + path.relative(pub, dir).split(path.sep).join('/');
  for (const key of ['without', 'with'] as const) {
    test(`${base} ${key}: silent until the speaker is tapped`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'checked on desktop');
      test.setTimeout(60_000);
      await tapAndCheck(page, `${base}/${data[key].file}`);
    });
  }
}

test('the Sound button under a live demo switches the page inside the frame', async ({ page }) => {
  test.skip(soundDemos.length === 0, 'no demo has sound yet');
  const errors = watchErrors(page);
  const { dir, data } = soundDemos[0];
  const [, skill, id] = path.relative(pub, dir).split(path.sep);
  await page.goto(`/skills/${skill}`);
  const side = page.locator(`#demo-${id} .with`);
  await side.locator('button.live').click();
  const toggle = side.locator('.sound-toggle');
  await expect(toggle).toBeVisible({ timeout: 15_000 });
  await expect(toggle).toHaveText('Sound off');
  // Big enough to tap, unlike the scaled-down button inside the frame.
  expect((await toggle.boundingBox())!.height).toBeGreaterThan(24);
  await toggle.click();
  await expect(toggle).toHaveText('Sound on');
  const frame = page.frames().find((f) => f.url().includes(`/${id}/${data.with.file}`))!;
  await expect
    .poll(() => frame.evaluate(() => (window as unknown as { LabSound: { on: boolean } }).LabSound.on))
    .toBe(true);
  await expect(frame.locator('button.lab-sound-btn')).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(toggle).toHaveText('Sound off');
  expect(errors).toEqual([]);
});

test('every live demo has sound', () => {
  const html = walk(path.join(pub, 'skills'))
    .filter((f) => f.endsWith('demo.json'))
    .map((f) => ({ f, d: JSON.parse(fs.readFileSync(f, 'utf8')) }))
    .filter(({ d }) => d.kind === 'html');
  expect(html.filter(({ d }) => !d.sound).map(({ f }) => path.relative(pub, f))).toEqual([]);
});

// The site's own pages: the speaker shows once a component with sound has mounted.
const sitePages = [
  ...builtPages.map((p) => `/c/${p.slug}`),
  ...laws.map((l) => `/laws/${l.slug}`),
  '/backgrounds',
  '/tools/lenis',
  '/tools/gsap',
  '/tools/vanta',
];
for (const url of sitePages) {
  test(`${url}: silent until the speaker is tapped`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'checked on desktop');
    test.setTimeout(60_000);
    await tapAndCheck(page, url);
  });
}

test('a page with no sound shows no speaker', async ({ page }) => {
  await page.goto('/sounds');
  await page.waitForTimeout(500);
  await expect(page.locator('button.lab-sound-btn:not([hidden])')).toHaveCount(0);
});
