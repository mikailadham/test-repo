import { test, expect, type Locator, type Page } from '@playwright/test';
import { disableWebGL, mountedInView, scrollThrough, watchErrors } from '../helpers';

const PAGE = '/c/glitch';

/** What the static canvas holds right now. */
const pixelsOf = (canvas: Locator) => canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());

const count = async (el: Locator) => Number((await el.getAttribute('data-glitches')) ?? 0);

/** Bursts so far, across the whole page. */
const total = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-glitches]')].reduce((n, e) => n + Number(e.dataset.glitches), 0),
  );

/** Scroll the page fast, up and down around where it is. */
async function scrollFast(page: Page, ms = 900) {
  await page.evaluate(async (ms) => {
    const start = performance.now();
    const y0 = window.scrollY;
    while (performance.now() - start < ms) {
      const t = (performance.now() - start) / 1000;
      window.scrollTo(0, y0 + Math.sin(t * 14) * 260);
      await new Promise((r) => requestAnimationFrame(r));
    }
    window.scrollTo(0, y0);
  }, ms);
}

test.describe('glitch', () => {
  test('the headline breaks into slices for a moment when pointed at, then snaps back', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Mouse hover');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const head = await mountedInView(page, 'h2.gl--text');
    await expect(head).toHaveAttribute('data-tier', 'css');
    // Screen readers get the plain heading; the slices are hidden.
    await expect(page.getByRole('heading', { name: 'Signal and noise', exact: true })).toBeVisible();
    const layers = head.locator('.gl-layers');
    await expect(layers).toHaveAttribute('aria-hidden', 'true');
    await expect(layers.locator('.gl-slice')).toHaveCount(7);

    await head.hover();
    await expect(head).toHaveAttribute('data-glitching', '');
    expect(await count(head)).toBe(1);
    // Short: it's over well within half a second, every slice back in line.
    await expect(head).not.toHaveAttribute('data-glitching', '', { timeout: 500 });
    expect(await layers.locator('.gl-slice').evaluateAll((s) => s.every((e) => !e.style.transform))).toBe(true);
    // While the pointer stays, it flickers again now and then.
    await expect.poll(() => count(head), { timeout: 3_000 }).toBeGreaterThan(1);
    await page.mouse.move(2, 2);
    expect(errors).toEqual([]);
  });

  test('never more than three bursts in a second, across the whole page', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Mouse hover');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    await scrollThrough(page);
    await mountedInView(page, '.gl--button', 1);
    await mountedInView(page, 'h2.gl--text');
    const before = await total(page);
    // Twenty triggers in a quarter of a second, on four different elements.
    await page.evaluate(async () => {
      const els = [...document.querySelectorAll<HTMLElement>('.gl--text, .gl--button, .gl--picture')];
      for (let i = 0; i < 20; i++) {
        const el = els[i % els.length];
        el.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
        el.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
        await new Promise((r) => setTimeout(r, 12));
      }
    });
    const after = await total(page);
    expect(after - before).toBeGreaterThan(0);
    expect(after - before).toBeLessThanOrEqual(3);
    expect(errors).toEqual([]);
  });

  test('the picture tears with the scroll speed through WebGL, and settles when the scroll stops', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const pic = await mountedInView(page, '.gl--picture');
    await expect(pic).toHaveAttribute('data-tier', 'webgl');
    await expect(pic).toHaveClass(/gl--gl/);
    await expect(pic.locator('img')).toHaveAttribute('alt', 'A city skyline at night with lit windows');
    await expect(pic.locator('canvas')).toHaveAttribute('aria-hidden', 'true');

    const before = await count(pic);
    const seen = pic.evaluate(
      (n) =>
        new Promise<boolean>((resolve) => {
          new MutationObserver(() => n.hasAttribute('data-glitching') && resolve(true)).observe(n, {
            attributes: true,
          });
          setTimeout(() => resolve(false), 2_500);
        }),
    );
    await scrollFast(page);
    expect(await seen).toBe(true);
    expect(await count(pic)).toBeGreaterThan(before);
    await expect(pic).not.toHaveAttribute('data-glitching', '', { timeout: 3_000 });
    expect(errors).toEqual([]);
  });

  test('without WebGL the picture glitches on a 2D canvas', async ({ page }) => {
    const errors = watchErrors(page);
    await disableWebGL(page);
    await page.goto(PAGE);
    const pic = await mountedInView(page, '.gl--picture');
    await expect(pic).toHaveAttribute('data-tier', 'canvas');
    await expect(pic.locator('canvas')).toHaveCount(1);
    await expect(pic.locator('canvas')).toHaveAttribute('aria-hidden', 'true');
    const before = await count(pic);
    await scrollFast(page);
    expect(await count(pic)).toBeGreaterThan(before);
    await expect(pic).not.toHaveAttribute('data-glitching', '', { timeout: 3_000 });
    expect(errors).toEqual([]);
  });

  test('the signal-lost panel glitches on its own over live static, and the static can be stopped', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const panel = await mountedInView(page, '.gl--panel');
    await expect(panel.getByRole('heading', { name: 'Signal lost', exact: true })).toBeVisible();
    await expect(panel.getByRole('link', { name: 'Back to the start' })).toHaveAttribute('href', '/');
    const noise = panel.locator('canvas.gl-noise');
    await expect(noise).toHaveAttribute('aria-hidden', 'true');
    // Glitches every few seconds (2.6 s ± 40%).
    await expect.poll(() => count(panel), { timeout: 6_000 }).toBeGreaterThan(0);

    const stop = panel.getByRole('button', { name: 'Stop the static' });
    await stop.click();
    await expect(panel).toHaveAttribute('data-running', 'false');
    await expect(panel.getByRole('button', { name: 'Start the static' })).toBeVisible();
    await expect(panel).not.toHaveAttribute('data-glitching', '');
    const held = await count(panel);
    const frame = await pixelsOf(noise);
    await page.waitForTimeout(4_500);
    expect(await count(panel)).toBe(held);
    expect(await pixelsOf(noise)).toBe(frame);
    await panel.getByRole('button', { name: 'Start the static' }).click();
    await expect(panel).toHaveAttribute('data-running', 'true');
    await expect.poll(() => pixelsOf(noise)).not.toBe(frame);
    expect(errors).toEqual([]);
  });

  test('buttons glitch on keyboard focus and still work as links', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Keyboard');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const link = await mountedInView(page, 'a.gl--button');
    const dark = await mountedInView(page, 'button.gl--button');
    await expect(page.getByRole('link', { name: 'Back to the signal' })).toBeVisible();
    await page.getByRole('heading', { name: 'Signal lost' }).scrollIntoViewIfNeeded();
    await link.focus();
    await page.keyboard.press('Tab');
    await expect(dark).toBeFocused();
    await expect(dark).toHaveAttribute('data-glitching', '');
    await expect(dark).not.toHaveAttribute('data-glitching', '', { timeout: 500 });
    await page.keyboard.press('Shift+Tab');
    await expect(link).toBeFocused();
    await page.waitForTimeout(400); // past the three-a-second limit
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#signal-lost$/);
    expect(errors).toEqual([]);
  });

  test('a tap glitches on a touch screen', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Touch');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const head = await mountedInView(page, 'h2.gl--text');
    await head.tap();
    await expect.poll(() => count(head)).toBe(1);
    await expect(head).not.toHaveAttribute('data-glitching', '', { timeout: 500 });
    const button = await mountedInView(page, 'button.gl--button');
    await page.waitForTimeout(400);
    await button.tap();
    await expect.poll(() => count(button)).toBe(1);
    expect(errors).toEqual([]);
  });

  test('leaving the page cleans up', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await page.waitForTimeout(500);
    const before = await page.locator('[data-mounted]').count();
    await page.goto(PAGE);
    await scrollThrough(page);
    await mountedInView(page, '.gl--panel');
    await page.click('.demo-foot a');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('[data-mounted]')).toHaveCount(before);
    await expect(page.locator('.gl-layers, .gl-noise, .gl-canvas')).toHaveCount(0);
    await page.waitForTimeout(4_000); // past the panel's interval: no timers left to fire
    expect(errors).toEqual([]);
  });
});

test.describe('glitch, reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('nothing glitches: a still colour offset and one still frame of static', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(PAGE);
    for (const sel of ['h2.gl--text', '.gl--picture', '.gl--panel', 'button.gl--button']) {
      const el = await mountedInView(page, sel);
      await expect(el).toHaveAttribute('data-tier', 'still');
    }
    await expect(page.locator('.gl-layers')).toHaveCount(0);
    await expect(page.locator('.gl--picture canvas')).toHaveCount(0);
    const noise = page.locator('.gl--panel canvas.gl-noise');
    await expect(noise).toHaveCount(1);
    const frame = await pixelsOf(noise);
    const head = page.locator('h2.gl--text');
    await head.hover();
    await head.click();
    await page.waitForTimeout(3_500);
    await expect(page.locator('[data-glitching]')).toHaveCount(0);
    await expect(page.locator('[data-glitches]')).toHaveCount(0);
    expect(await pixelsOf(noise)).toBe(frame);
    await expect(page.locator('.gl-pause:visible')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test.describe('glitch without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the words, the picture and the panel are all there', async ({ page }) => {
    await page.goto(PAGE);
    await expect(page.getByRole('heading', { name: 'Signal and noise' })).toBeVisible();
    await expect(page.getByAltText('A city skyline at night with lit windows')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Signal lost' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to the signal' })).toBeVisible();
  });
});
