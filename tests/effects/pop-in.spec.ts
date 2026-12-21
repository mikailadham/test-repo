import { test, expect, type Locator } from '@playwright/test';
import { mountedInView, scrollThrough, watchErrors } from '../helpers';

/** An element's scale every frame for `ms` milliseconds (1 with no transform). Start it before the action. */
const sampleScale = (node: Locator, ms: number) =>
  node.evaluate(
    (el, ms) =>
      new Promise<number[]>((resolve) => {
        const out: number[] = [];
        const end = performance.now() + ms;
        const tick = () => {
          const t = getComputedStyle(el).transform;
          const m = t === 'none' ? null : new DOMMatrix(t);
          out.push(m ? Math.hypot(m.a, m.b) : 1);
          if (performance.now() < end) requestAnimationFrame(tick);
          else resolve(out);
        };
        tick();
      }),
    ms,
  );

const settled = (node: Locator) =>
  expect.poll(() => node.evaluate((el) => getComputedStyle(el).transform + ' ' + getComputedStyle(el).opacity), {
    timeout: 8_000,
  });

test.describe('pop-in', () => {
  test('the content is in the server HTML', async ({ request }) => {
    const html = await (await request.get('/c/pop-in')).text();
    expect(html).toContain('Halden Ferries');
    expect(html).toContain('Still on for the lake loop on Saturday?');
    expect(html).toContain('Backup finished');
    expect(html).toContain('data-motion-pending');
  });

  test('cards pop in with a bounce, and Replay pops them out and in again', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/pop-in');
    const items = await mountedInView(page, '.pi-items');
    await expect(items).not.toHaveAttribute('data-motion-pending');
    const cards = items.locator('[data-pop]');
    await expect(cards).toHaveCount(12);
    const card = cards.nth(1);
    // Centring the whole grid can leave its first row above the screen, where it hasn't popped yet.
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await settled(card).toBe('none 1');

    const samples = sampleScale(card, 1_800);
    await page.locator('.pi-replay').first().click();
    const scales = await samples;
    expect(Math.min(...scales)).toBeLessThan(0.2); // out to nothing…
    expect(Math.max(...scales)).toBeGreaterThan(1.03); // …and back in, past full size
    await settled(card).toBe('none 1');
    expect(errors).toEqual([]);
  });

  test('picking an origin: with Pointer, a click ripples them out from where you clicked', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/pop-in');
    const items = await mountedInView(page, '.pi-items');
    const pi = page.locator('.pi').first();
    const topLeft = pi.getByRole('button', { name: 'Top left' });
    await topLeft.click();
    await expect(topLeft).toHaveAttribute('aria-pressed', 'true');
    await expect(pi).toHaveAttribute('data-origin', 'top-left');

    await pi.getByRole('button', { name: 'Pointer' }).click();
    await expect(pi).toHaveAttribute('data-origin', 'pointer');
    const cards = items.locator('[data-pop]');
    await settled(cards.nth(5)).toBe('none 1');

    // Click near the first card's top left corner: a card below and to the right grows from a point
    // above and to the left of itself.
    await cards.nth(0).click({ position: { x: 8, y: 8 } });
    await expect
      .poll(() => cards.nth(5).evaluate((el) => el.style.transformOrigin), { timeout: 3_000 })
      .toMatch(/^-[\d.]+px -[\d.]+px/);
    await settled(cards.nth(5)).toBe('none 1');
    expect(errors).toEqual([]);
  });

  test('chat bubbles arrive one by one', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/pop-in');
    const chat = await mountedInView(page, '.pi-items', 1);
    const bubbles = chat.locator('[data-pop]');
    await expect(bubbles).toHaveCount(6);
    await expect(bubbles.first()).toHaveCSS('opacity', '1');
    // 0.8 s apart, so the last one is still on its way.
    expect(await bubbles.last().evaluate((el) => getComputedStyle(el).opacity)).not.toBe('1');
    await expect(bubbles.last()).toHaveCSS('opacity', '1', { timeout: 8_000 });
    expect(errors).toEqual([]);
  });

  test('toasts pop in, can be dismissed from the keyboard, and pop out by themselves', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/pop-in');
    const pt = await mountedInView(page, '.pt');
    const toasts = pt.locator('.pt-toast');
    await expect(toasts).toHaveCount(1);
    await expect(toasts.first()).toContainText('Backup finished');

    const notify = pt.locator('.pt-notify');
    await notify.click();
    await expect(toasts).toHaveCount(2);
    await toasts.nth(1).locator('.pt-close').focus();
    await page.keyboard.press('Enter');
    await expect(toasts).toHaveCount(1);
    // Focus stays in the stack (or on the button), not lost to the page.
    await expect.poll(() => page.evaluate(() => document.activeElement?.className ?? '')).toMatch(/pt-close|pt-notify/);

    // No more than three at once.
    for (let i = 0; i < 4; i++) await notify.click();
    await expect.poll(() => toasts.count()).toBeLessThanOrEqual(3);

    // Left alone, they go again after five seconds (the first one already made room for the newer ones).
    await page.mouse.move(2, 2);
    await notify.focus();
    await expect(toasts).toHaveCount(0, { timeout: 9_000 });
    expect(errors).toEqual([]);
  });

  test('dock icons pop up from the bottom, and pop again when pressed', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/pop-in');
    const dock = await mountedInView(page, '.dock-pop .pi-items');
    const item = dock.locator('[data-pop]').nth(2);
    await settled(item).toBe('none 1');
    const samples = sampleScale(item, 1_200);
    await item.locator('button').click();
    const scales = await samples;
    expect(Math.min(...scales)).toBeLessThan(0.7);
    expect(Math.max(...scales)).toBeGreaterThan(1.03);
    await settled(item).toBe('none 1');
    expect(errors).toEqual([]);
  });

  test('leaving the page cleans up', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await page.waitForTimeout(500);
    const before = await page.locator('[data-mounted]').count();
    await page.goto('/c/pop-in');
    await scrollThrough(page);
    await mountedInView(page, '.pt');
    await page.locator('.pt-notify').click();
    await page.click('.demo-foot a');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('[data-mounted]')).toHaveCount(before);
    await expect(page.locator('.pt-toast')).toHaveCount(0);
    await page.waitForTimeout(6_000); // past the toast timeout: no timers left to fire
    expect(errors).toEqual([]);
  });
});

test.describe('pop-in, reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('a plain fade, never a scale', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/pop-in');
    const items = await mountedInView(page, '.pi-items');
    await expect(items).toHaveAttribute('data-reduced', '');
    const card = items.locator('[data-pop]').nth(1);
    await settled(card).toBe('none 1');
    const samples = sampleScale(card, 1_200);
    await page.locator('.pi-replay').first().click();
    expect(new Set(await samples)).toEqual(new Set([1]));
    await settled(card).toBe('none 1');
    expect(errors).toEqual([]);
  });
});

test.describe('pop-in without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('everything shows', async ({ page }) => {
    await page.goto('/c/pop-in');
    await expect(page.getByText('Halden Ferries')).toBeVisible();
    await expect(page.getByText('Deal. See you there')).toBeVisible();
    await expect(page.getByText('Backup finished')).toBeVisible();
  });
});
