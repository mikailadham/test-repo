import { test, expect, type Locator, type Page } from '@playwright/test';
import { existsSync, statSync } from 'node:fs';
import sharp from 'sharp';
import { bakedUrl, isLive, KINDS, PICTURES } from '../src/components/backdrop/kinds';
import type { KindDef } from '../src/components/backdrop/types';
import { disableWebGL, scrollThrough, watchErrors } from './helpers';

/** What the playground's background should settle into with default options. */
function expectedMode(kind: KindDef) {
  if (isLive(kind, kind.defaults)) return 'live';
  return kind.tier === 'css' ? 'css' : 'still';
}

const KB = 1024;
/** Dot patterns are all detail: they bake at a lower density and still come out larger. */
const BUDGET: Record<string, number> = { halftone: 220 * KB, 'stippled-gradient': 220 * KB };

// WCAG relative luminance and contrast.
const channel = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (r: number, g: number, b: number) =>
  0.2126 * channel(r / 255) + 0.7152 * channel(g / 255) + 0.0722 * channel(b / 255);
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/**
 * Contrast of an element's text against what is behind it: the text is hidden, the box is
 * screenshotted, and the text colour is compared with the darkest and lightest 5% of it.
 */
async function textContrast(page: Page, el: Locator) {
  const color = await el.evaluate((node) => getComputedStyle(node).color);
  const [r, g, b] = color.match(/[\d.]+/g)!.map(Number);
  await el.evaluate((node: HTMLElement) => {
    node.style.setProperty('color', 'transparent', 'important');
    node.style.setProperty('text-shadow', 'none', 'important');
  });
  const box = (await el.boundingBox())!;
  const shot = await page.screenshot({ clip: box, scale: 'css', animations: 'disabled' });
  await el.evaluate((node: HTMLElement) => {
    node.style.removeProperty('color');
    node.style.removeProperty('text-shadow');
  });
  const { data, info } = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const behind: number[] = [];
  for (let i = 0; i < data.length; i += info.channels) behind.push(luminance(data[i], data[i + 1], data[i + 2]));
  behind.sort((x, y) => x - y);
  const text = luminance(r, g, b);
  const at = (q: number) => behind[Math.floor(q * (behind.length - 1))];
  return Math.min(contrast(text, at(0.05)), contrast(text, at(0.95)));
}

/** Screenshots the area until two in a row match (the animation has come to rest). */
async function settled(page: Page, clip: { x: number; y: number; width: number; height: number }, timeout = 12_000) {
  const end = Date.now() + timeout;
  let last = await page.screenshot({ clip });
  while (Date.now() < end) {
    await page.waitForTimeout(400);
    const next = await page.screenshot({ clip });
    if (next.equals(last)) return next;
    last = next;
  }
  throw new Error('Still moving after the pointer stopped');
}

/** Average red, green and blue of the stage, from a screenshot. */
async function averageColour(stage: Locator) {
  const { channels } = await sharp(await stage.screenshot()).stats();
  return { r: channels[0].mean, g: channels[1].mean, b: channels[2].mean };
}

declare global {
  interface Window {
    bake(kind: string, w: number, h: number, dpr: number, tileOnly: boolean, seed?: number): Promise<string>;
  }
}

async function openBakePage(page: Page) {
  await page.goto('/backgrounds/bake');
  await page.locator('body[data-ready]').waitFor();
  return (kind: string, w: number, h: number, tileOnly = false, seed = 1) =>
    page.evaluate(([k, w, h, t, s]) => window.bake(k, w, h, 1, t, s), [kind, w, h, tileOnly, seed] as const);
}

test.describe('background pages', () => {
  for (const kind of KINDS) {
    test(`${kind.number} ${kind.name}: draws, and its text stays readable`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(`/backgrounds/${kind.id}`);
      const stage = page.locator('.pg-stage');
      await expect(stage).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
      await expect(stage).toHaveAttribute('data-mode', expectedMode(kind));
      await expect(page.locator('.pg-sample h1')).toHaveText('Make designs less flat');
      if (expectedMode(kind) !== 'live') {
        // Drawn once means drawn once: nothing changes afterwards.
        const first = await stage.screenshot();
        await page.waitForTimeout(600);
        expect((await stage.screenshot()).equals(first), 'still after drawing').toBe(true);
      }

      // Large text needs 3:1, body text and the small nav links 4.5:1.
      expect(await textContrast(page, page.locator('.pg-sample h1'))).toBeGreaterThanOrEqual(3);
      expect(await textContrast(page, page.locator('.pg-summary'))).toBeGreaterThanOrEqual(4.5);
      expect(await textContrast(page, page.locator('.pg-nav a').first())).toBeGreaterThanOrEqual(4.5);

      // Nothing sticks out sideways, on a phone either.
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    });
  }
});

test.describe('overview', () => {
  test('shows all 22, drawn once, and a card plays while hovered', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    // The drawn-once cards share one WebGL context, so 22 cards stay far under Chrome's 16.
    const contextWarnings: string[] = [];
    page.on('console', (msg) => {
      if (/too many active webgl contexts/i.test(msg.text())) contextWarnings.push(msg.text());
    });
    await page.goto('/backgrounds');
    const cards = page.locator('a.bg-card');
    await expect(cards).toHaveCount(KINDS.length);
    await scrollThrough(page);
    for (let i = 0; i < KINDS.length; i++) {
      await expect(cards.nth(i).locator('.bd')).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
    }
    // Nothing runs on its own: a page of 22 animations would be heavy.
    await expect(page.locator('.bg-card .bd[data-mode="live"]')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    if (!isMobile) {
      const water = page.locator('a.bg-card[href="/backgrounds/water-ripples"]');
      await water.hover();
      await expect(water.locator('.bd')).toHaveAttribute('data-mode', 'live');
      await page.mouse.move(1, 1);
      await expect(water.locator('.bd')).toHaveAttribute('data-mode', 'still');
    }
    expect(contextWarnings).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('cards use the small baked images', async ({ page }) => {
    await page.goto('/backgrounds');
    const style = await page
      .locator('a.bg-card[href="/backgrounds/cloud-sky"] .bd')
      .evaluate((node) => getComputedStyle(node).getPropertyValue('--bd-fallback'));
    expect(style).toContain('/backgrounds/small/cloud-sky.webp');
  });
});

test.describe('fallbacks', () => {
  test('without WebGL, shader kinds show their baked image and the others still draw', async ({ page }) => {
    await disableWebGL(page);
    const errors = watchErrors(page);
    const stage = page.locator('.pg-stage');

    await page.goto('/backgrounds/halftone');
    await expect(stage).toHaveAttribute('data-state', 'failed', { timeout: 20_000 });
    expect(await stage.evaluate((node) => getComputedStyle(node).backgroundImage)).toContain(
      '/backgrounds/halftone.webp',
    );
    await expect(page.locator('.pg-sample h1')).toBeVisible();

    for (const id of ['felt-texture', 'dithered-image', 'impressionist-painting', 'grainy-gradient']) {
      await page.goto(`/backgrounds/${id}`);
      await expect(stage).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
    }
    expect(errors).toEqual([]);
  });

  test.describe('with reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('moving backgrounds are drawn once', async ({ page }) => {
      for (const id of ['water-ripples', 'thermal-gradients', 'ascii-art']) {
        await page.goto(`/backgrounds/${id}`);
        const stage = page.locator('.pg-stage');
        await expect(stage).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
        await expect(stage).toHaveAttribute('data-mode', 'still');
      }
    });
  });
});

test.describe('drawing', () => {
  test('a seed always draws the same picture, and another seed a different one', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Draws off screen: once is enough');
    const bake = await openBakePage(page);
    for (const id of [
      'felt-texture',
      'speckled-graphite',
      'grainy-gradient',
      'contour-lines',
      'cloud-sky',
      'impressionist-painting',
    ]) {
      const first = await bake(id, 240, 160, false, 7);
      expect(await bake(id, 240, 160, false, 7), id).toBe(first);
      expect(await bake(id, 240, 160, false, 8), id).not.toBe(first);
    }
  });

  test('tiles repeat without a visible seam', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Draws off screen: once is enough');
    const bake = await openBakePage(page);
    for (const kind of KINDS.filter((k) => k.tiled)) {
      const size = Number(kind.defaults.tile);
      const url = await bake(kind.id, size, size, true);
      const { data, info } = await sharp(Buffer.from(url.split(',')[1], 'base64'))
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const { width: w, height: h, channels: n } = info;
      const at = (x: number, y: number, c: number) => data[(y * w + x) * n + c];
      // Mean difference between two columns (or rows) of pixels.
      const cols = (a: number, b: number) => {
        let sum = 0;
        for (let y = 0; y < h; y++) for (let c = 0; c < 3; c++) sum += Math.abs(at(a, y, c) - at(b, y, c));
        return sum / (h * 3);
      };
      const rows = (a: number, b: number) => {
        let sum = 0;
        for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) sum += Math.abs(at(x, a, c) - at(x, b, c));
        return sum / (w * 3);
      };
      let inside = 0;
      for (let x = 0; x < w - 1; x++) inside += cols(x, x + 1);
      inside /= w - 1;
      let insideRows = 0;
      for (let y = 0; y < h - 1; y++) insideRows += rows(y, y + 1);
      insideRows /= h - 1;
      // Where the tile meets its copy, neighbours differ no more than they do inside it.
      expect(cols(w - 1, 0), `${kind.id} left/right`).toBeLessThan(inside * 1.4 + 1);
      expect(rows(h - 1, 0), `${kind.id} top/bottom`).toBeLessThan(insideRows * 1.4 + 1);
    }
  });

  test('changing an option or the seed draws again', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/backgrounds/felt-texture');
    const stage = page.locator('.pg-stage');
    await expect(stage).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
    const before = await stage.screenshot();

    await page.locator('#pg-seed').fill('42');
    await expect(stage).toHaveAttribute('data-state', 'ready');
    await expect.poll(async () => (await stage.screenshot()).equals(before), { timeout: 10_000 }).toBe(false);

    await page.locator('#pg-color').fill('#2f6f4f');
    await expect
      .poll(async () => (await averageColour(stage)).g > (await averageColour(stage)).r, { timeout: 10_000 })
      .toBe(true);
    expect(errors).toEqual([]);
  });

  test('a filter can take another background as its source', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/backgrounds/fluted-glass');
    const stage = page.locator('.pg-stage');
    await expect(stage).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
    // The default source is the orange-to-violet grainy gradient; a sky is much bluer.
    const blueness = async () => {
      const c = await averageColour(stage);
      return c.b - c.r;
    };
    const before = await blueness();
    await page.locator('#pg-source').selectOption('cloud-sky');
    await expect.poll(blueness, { timeout: 15_000 }).toBeGreaterThan(before + 25);
    await expect(stage).toHaveAttribute('data-state', 'ready');
    expect(errors).toEqual([]);
  });
});

test.describe('pointer', () => {
  for (const id of ['lens-distortion', 'pixel-mosaic', 'water-ripples']) {
    test(`${id} answers the pointer`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'Needs a mouse');
      const errors = watchErrors(page);
      await page.goto(`/backgrounds/${id}`);
      const stage = page.locator('.pg-stage');
      await expect(stage).toHaveAttribute('data-mode', 'live', { timeout: 20_000 });
      const clip = { x: 0, y: 0, ...page.viewportSize()! };
      await page.mouse.move(clip.width * 0.15, clip.height * 0.8);
      const resting = await settled(page, clip);
      await page.mouse.move(clip.width * 0.8, clip.height * 0.7, { steps: 10 });
      await page.waitForTimeout(500);
      expect((await page.screenshot({ clip })).equals(resting)).toBe(false);
      expect(errors).toEqual([]);
    });
  }
});

test.describe('download', () => {
  test('Download PNG saves the picture at the chosen size', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Same code on every screen');
    const stage = page.locator('.pg-stage');
    const save = async () => {
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download PNG' }).click(),
      ]);
      const meta = await sharp(await download.path()).metadata();
      return { name: download.suggestedFilename(), format: meta.format, width: meta.width, height: meta.height };
    };

    await page.goto('/backgrounds/cloud-sky');
    await expect(stage).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
    await page.locator('#pg-size').selectOption('1920x1080');
    expect(await save()).toEqual({ name: 'cloud-sky-1-1920x1080.png', format: 'png', width: 1920, height: 1080 });

    // Tiled kinds offer one tile, at twice its size for sharp screens.
    await page.goto('/backgrounds/felt-texture');
    await expect(stage).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
    expect(await save()).toEqual({ name: 'felt-texture-1-640x640.png', format: 'png', width: 640, height: 640 });
  });
});

test.describe('baked images', () => {
  test('exist for every drawn kind and stay small', async ({ request }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Checks files: once is enough');
    for (const kind of KINDS.filter((k) => k.tier !== 'css')) {
      for (const small of kind.tiled ? [false] : [false, true]) {
        const url = bakedUrl(kind.id, small);
        const file = `public${url}`;
        expect(existsSync(file), `${file} (run npm run bake)`).toBe(true);
        const limit = small ? 100 * KB : (BUDGET[kind.id] ?? 150 * KB);
        expect(statSync(file).size, file).toBeLessThanOrEqual(limit);
        const res = await request.get(url);
        expect(res.ok(), url).toBe(true);
        expect(res.headers()['content-type']).toBe('image/webp');
      }
    }
    for (const name of PICTURES) {
      const file = `public/backgrounds/blur/${name}.webp`;
      expect(existsSync(file), file).toBe(true);
      expect(statSync(file).size, file).toBeLessThanOrEqual(8 * KB);
    }
  });
});

test.describe('navigation', () => {
  test('two laps of all 22 with the page router leave nothing behind', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Same code on every screen');
    test.setTimeout(KINDS.length * 2 * 10_000); // 44 page loads, compiling shaders on a software GPU
    const errors = watchErrors(page);
    // Chrome keeps 16 WebGL contexts at most and warns when it drops one. Each lap makes a
    // context for every live kind, so two laps would pass 16 if pages didn't free theirs.
    const contextWarnings: string[] = [];
    page.on('console', (msg) => {
      if (/too many active webgl contexts/i.test(msg.text())) contextWarnings.push(msg.text());
    });
    const cdp = await page.context().newCDPSession(page);
    const heap = async () => {
      await cdp.send('HeapProfiler.collectGarbage');
      return (await cdp.send('Runtime.getHeapUsage')).usedSize;
    };

    const stage = page.locator('.pg-stage');
    const lap = async () => {
      for (const kind of KINDS) {
        await expect(page).toHaveURL(new RegExp(`/backgrounds/${kind.id}$`));
        await expect(stage).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
        await page.locator('.pg-actions a.is-ghost').click(); // Next: …, wrapping round at the end
      }
    };
    await page.goto(`/backgrounds/${KINDS[0].id}`);
    await lap(); // warm up caches and lazy chunks
    const before = await heap();
    await lap();
    await expect(stage).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
    const growthMb = ((await heap()) - before) / 1024 / 1024;
    console.log(`heap growth over a lap of ${KINDS.length} backgrounds: ${growthMb.toFixed(2)} MB`);
    expect(growthMb).toBeLessThan(4);
    expect(await page.evaluate(() => document.querySelectorAll('canvas').length)).toBeLessThanOrEqual(1);
    expect(contextWarnings).toEqual([]);
    expect(errors).toEqual([]);
  });
});
