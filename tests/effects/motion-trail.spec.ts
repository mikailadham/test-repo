import { test, expect, type Locator, type Page } from '@playwright/test';
import { mountedInView, touchDrag, watchErrors } from '../helpers';

/** How many pixels of the canvas have something drawn on them (every 4th pixel sampled). */
const lit = (canvas: Locator) =>
  canvas.evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 16) if (d[i] > 12) n++;
    return n;
  });

/** Keep a running maximum of `lit` in the page while something happens. */
const watchLit = (canvas: Locator) =>
  canvas.evaluate((c: HTMLCanvasElement) => {
    const g = c.getContext('2d')!;
    const state = { max: 0 };
    (c as unknown as { __lit: typeof state }).__lit = state;
    const id = setInterval(() => {
      if (!c.isConnected) return clearInterval(id);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 16) if (d[i] > 12) n++;
      state.max = Math.max(state.max, n);
    }, 40);
  });
const maxLit = (canvas: Locator) => canvas.evaluate((c) => (c as unknown as { __lit: { max: number } }).__lit.max);

/** Move across the stage: the mouse on desktop, a dragging finger on a phone. */
async function sweep(page: Page, stage: Locator, isMobile: boolean) {
  const box = (await stage.boundingBox())!;
  const from = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.3 };
  const by = { x: box.width * 0.6, y: box.height * 0.4 };
  if (isMobile) {
    await touchDrag(page, from, by, 16);
    return;
  }
  await page.mouse.move(from.x, from.y);
  for (let k = 1; k <= 16; k++) {
    await page.mouse.move(from.x + (by.x * k) / 16, from.y + (by.y * k) / 16 + Math.sin(k) * 30);
    await page.waitForTimeout(16);
  }
}

test.describe('motion trail', () => {
  test('comet: flies its loop, then leaves a trail behind the pointer and settles', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto('/c/motion-trail');
    const comet = await mountedInView(page, '.mt--comet');
    await expect(comet).toHaveAttribute('data-tier', 'live');
    const canvas = comet.locator('canvas.mt-canvas');
    await expect(canvas).toHaveCount(1);
    await expect(canvas).toHaveAttribute('aria-hidden', 'true');
    // The intro loop ends and the loop stops.
    await expect(comet).toHaveAttribute('data-settled', '', { timeout: 10_000 });
    await expect(comet).toHaveAttribute('data-running', 'false');
    const rest = await lit(canvas);
    expect(rest).toBeGreaterThan(0); // the glow itself

    await watchLit(canvas);
    await sweep(page, comet.locator('.mt-stage'), isMobile);
    expect(await maxLit(canvas)).toBeGreaterThan(rest * 2);
    // The tail shrinks away and it settles again.
    await expect(comet).toHaveAttribute('data-settled', '', { timeout: 6_000 });
    await expect(comet).toHaveAttribute('data-running', 'false');

    // "Fly a loop" flies it again.
    await comet.locator('.mt-play').click();
    await expect(comet).not.toHaveAttribute('data-settled', '');
    await expect(comet).toHaveAttribute('data-settled', '', { timeout: 8_000 });
    expect(errors).toEqual([]);
  });

  test('onion skin: a thrown ball leaves ghosts, then comes to rest', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto('/c/motion-trail');
    const onion = await mountedInView(page, '.mt--onion');
    const canvas = onion.locator('canvas.mt-canvas');
    await expect(onion).toHaveAttribute('data-settled', '', { timeout: 15_000 });
    const rest = await lit(canvas);

    await watchLit(canvas);
    const stage = onion.locator('.mt-stage');
    const box = (await stage.boundingBox())!;
    const at = { x: box.x + box.width * 0.25, y: box.y + box.height * 0.25 };
    if (isMobile) await page.touchscreen.tap(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
    await expect(onion).not.toHaveAttribute('data-settled', '');
    await expect.poll(() => maxLit(canvas)).toBeGreaterThan(rest * 1.6);
    await expect(onion).toHaveAttribute('data-settled', '', { timeout: 15_000 });

    // The keyboard throws it too.
    const ball = onion.locator('.mt-ball');
    await ball.focus();
    await page.keyboard.press('ArrowRight');
    await expect(onion).not.toHaveAttribute('data-settled', '');
    await expect(onion).toHaveAttribute('data-settled', '', { timeout: 15_000 });
    expect(errors).toEqual([]);
  });

  test('echo: dragging the mark leaves fading DOM copies that are removed again', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto('/c/motion-trail');
    const echo = await mountedInView(page, '.mt--echo');
    const thing = echo.locator('.mt-thing');
    // Count the copies as they're added.
    await echo.locator('.mt-echoes').evaluate((layer) => {
      const w = window as unknown as { __echoes: { added: number; hidden: number } };
      w.__echoes = { added: 0, hidden: 0 };
      new MutationObserver((list) => {
        for (const m of list)
          m.addedNodes.forEach((n) => {
            w.__echoes.added++;
            if ((n as Element).getAttribute?.('aria-hidden') === 'true') w.__echoes.hidden++;
          });
      }).observe(layer, { childList: true });
    });
    const box = (await thing.boundingBox())!;
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    if (isMobile) await touchDrag(page, from, { x: 110, y: -90 }, 14);
    else {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (let k = 1; k <= 16; k++) {
        await page.mouse.move(from.x + k * 18, from.y - Math.sin(k / 3) * 60);
        await page.waitForTimeout(16);
      }
      await page.mouse.up();
    }
    const counts = () =>
      page.evaluate(() => (window as unknown as { __echoes: { added: number; hidden: number } }).__echoes);
    await expect.poll(async () => (await counts()).added).toBeGreaterThan(2);
    const c = await counts();
    expect(c.hidden).toBe(c.added);
    // They fade out and are taken out of the page; the mark comes to rest.
    await expect(echo.locator('.mt-echo')).toHaveCount(0, { timeout: 8_000 });
    await expect(echo).toHaveAttribute('data-settled', '', { timeout: 8_000 });

    // Back to the middle.
    await echo.locator('.mt-home').click();
    await expect(echo).toHaveAttribute('data-settled', '', { timeout: 8_000 });
    await expect(thing).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');

    // Arrow keys push it.
    await thing.focus();
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(() => thing.evaluate((n) => new DOMMatrix(getComputedStyle(n).transform).m41))
      .toBeGreaterThan(20);
    await page.keyboard.press('Home');
    await expect(echo).toHaveAttribute('data-settled', '', { timeout: 8_000 });
    expect(errors).toEqual([]);
  });

  test('light painting: draws ribbons that fade away, and stops when they have', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto('/c/motion-trail');
    const paint = await mountedInView(page, '.mt--paint');
    const canvas = paint.locator('canvas.mt-canvas');
    // The figure it draws by itself fades, and the canvas ends up empty.
    await expect(paint).toHaveAttribute('data-settled', '', { timeout: 12_000 });
    expect(await lit(canvas)).toBe(0);

    await watchLit(canvas);
    const stage = paint.locator('.mt-stage');
    await sweep(page, stage, isMobile);
    await expect.poll(() => maxLit(canvas)).toBeGreaterThan(400);
    if (!isMobile) await page.mouse.move(2, 2); // leave the stage: the light goes out
    await expect(paint).toHaveAttribute('data-settled', '', { timeout: 10_000 });
    await expect(paint).toHaveAttribute('data-running', 'false');
    expect(await lit(canvas)).toBe(0);
    expect(errors).toEqual([]);
  });

  test('nothing runs off screen, and leaving the page cleans everything up', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/motion-trail');
    const comet = await mountedInView(page, '.mt--comet');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(comet).toHaveAttribute('data-running', 'false');

    const all = page.locator('.mt');
    for (let i = 0; i < 4; i++) await mountedInView(page, '.mt', i);
    await page.evaluate(() => {
      (window as unknown as { __mt: Element[] }).__mt = [...document.querySelectorAll('.mt')];
    });
    await expect(all).toHaveCount(4);
    await page.locator('a.back').first().click();
    await expect(page).toHaveURL(/\/$/);
    const left = await page.evaluate(() =>
      (window as unknown as { __mt: HTMLElement[] }).__mt.map((el) => ({
        mounted: el.hasAttribute('data-mounted'),
        running: el.dataset.running ?? null,
        canvases: el.querySelectorAll('canvas').length,
        echoes: el.querySelectorAll('.mt-echo').length,
      })),
    );
    for (const l of left) expect(l).toEqual({ mounted: false, running: null, canvases: 0, echoes: 0 });
    expect(errors).toEqual([]);
  });
});

test.describe('motion trail, reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('no trails: just the object', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto('/c/motion-trail');
    const comet = await mountedInView(page, '.mt--comet');
    await expect(comet).toHaveAttribute('data-tier', 'static');
    await expect(comet.locator('.mt-play')).toBeHidden();
    const canvas = comet.locator('canvas.mt-canvas');
    const rest = await lit(canvas);
    await watchLit(canvas);
    await sweep(page, comet.locator('.mt-stage'), isMobile);
    await page.waitForTimeout(200);
    expect(await maxLit(canvas)).toBeLessThan(rest * 1.3 + 50);

    // The ball goes straight to where you tap and stays on the floor.
    const onion = await mountedInView(page, '.mt--onion');
    const ball = onion.locator('.mt-ball');
    const before = (await ball.boundingBox())!;
    const stage = (await onion.locator('.mt-stage').boundingBox())!;
    const at = { x: stage.x + stage.width * 0.15, y: stage.y + stage.height * 0.3 };
    if (isMobile) await page.touchscreen.tap(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
    await expect.poll(async () => (await ball.boundingBox())!.x).toBeLessThan(before.x - 20);
    expect(Math.abs((await ball.boundingBox())!.y - before.y)).toBeLessThan(2);

    // Dragging the mark leaves no copies.
    const echo = await mountedInView(page, '.mt--echo');
    const thing = echo.locator('.mt-thing');
    const box = (await thing.boundingBox())!;
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    if (isMobile) await touchDrag(page, from, { x: 100, y: -60 }, 12);
    else {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + 200, from.y - 40, { steps: 12 });
      await page.mouse.up();
    }
    await page.waitForTimeout(150);
    await expect(echo.locator('.mt-echo')).toHaveCount(0);
    expect((await thing.boundingBox())!.x).toBeGreaterThan(box.x + 40);

    const paint = await mountedInView(page, '.mt--paint');
    await expect(paint.locator('.mt-play')).toBeHidden();
    expect(errors).toEqual([]);
  });
});
