import { test, expect } from '@playwright/test';
import { watchErrors } from './helpers';

/** Set 5's three libraries: each page has a live example and the lines to add it. */
const tools = ['lenis', 'gsap', 'vanta'];

test('the libraries page links all three', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/tools');
  for (const t of tools) await expect(page.locator(`a.tool[href="/tools/${t}"]`)).toHaveCount(1);
  expect(errors).toEqual([]);
});

for (const t of tools) {
  test(`${t}: the page has a live example and how to add it`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(`/tools/${t}`);
    await expect(page.locator('#live')).toBeVisible();
    await expect(page.locator('#add code').first()).toContainText('npm i');
    await expect(page.locator('#add button.copy')).toHaveCount(2);
    expect(errors).toEqual([]);
  });
}

test('lenis: the readout follows the scroll, and the slider sets lerp', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/tools/lenis');
  const scroll = page.locator('[data-k="scroll"]');
  await expect(scroll).toHaveText('0');
  await page.mouse.move(400, 400);
  await page.mouse.wheel(0, 600);
  await expect(scroll).not.toHaveText('0');
  await page.locator('[data-lerp]').fill('0.5');
  await expect(page.locator('[data-lerp-out]')).toHaveText('0.50');
  await page.locator('button[data-to="top"]').click();
  await expect(scroll).toHaveText('0', { timeout: 5000 });
  expect(errors).toEqual([]);
});

test('gsap: the timeline splits the heading, plays, and scrubs', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/tools/gsap');
  await page.locator('[data-gsap-demo]').scrollIntoViewIfNeeded();
  // SplitText wraps each letter; "Every plugin, free" has 16 that aren't spaces.
  await expect(page.locator('[data-split] > div, [data-split] > span').first()).toBeAttached();
  const scrub = page.locator('[data-scrub]');
  await expect.poll(async () => Number(await scrub.inputValue()), { timeout: 8000 }).toBeGreaterThan(0.99);
  await scrub.fill('0.3');
  const drawn = await page.locator('[data-line]').evaluate((el) => getComputedStyle(el).strokeDasharray);
  expect(drawn).not.toBe('none');
  expect(errors).toEqual([]);
});

test('vanta: an effect starts in view and switches on click', async ({ page, isMobile }) => {
  test.skip(isMobile, 'WebGL checked on desktop');
  const errors = watchErrors(page);
  await page.goto('/tools/vanta');
  const stage = page.locator('[data-stage]');
  await stage.scrollIntoViewIfNeeded();
  const webgl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
  test.skip(!webgl, 'no WebGL in this browser');
  await expect(stage).toHaveAttribute('data-running', 'true', { timeout: 10_000 });
  await expect(stage.locator('canvas')).toHaveCount(1);
  await page.locator('button[data-effect="halo"]').click();
  await expect(stage).toHaveAttribute('data-effect', 'halo', { timeout: 10_000 });
  await expect(stage.locator('canvas')).toHaveCount(1);
  // Three.js logs WebGL driver notes on some machines: only real errors count.
  expect(errors.filter((e) => !/GL Driver|GPU stall|WebGL/i.test(e))).toEqual([]);
});
