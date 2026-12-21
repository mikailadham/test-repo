import { test, expect } from '@playwright/test';
import { mountedInView, scrollThrough, watchErrors } from '../helpers';

test.describe('burst', () => {
  test('liking bursts over the page, and the canvas goes again when the pieces have landed', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/burst');
    const like = await mountedInView(page, '.bu-like');
    await expect(like).toHaveAttribute('aria-pressed', 'false');
    await expect(like.locator('.bu-count')).toHaveText('128');
    await expect(page.locator('.bu-overlay')).toHaveCount(0);

    await like.click();
    await expect(like).toHaveAttribute('aria-pressed', 'true');
    await expect(like.locator('.bu-count')).toHaveText('129');
    const overlay = page.locator('canvas.bu-overlay');
    await expect(overlay).toHaveCount(1);
    await expect(overlay).toHaveAttribute('aria-hidden', 'true');
    // Pixel density capped at 2.
    const ratio = await overlay.evaluate((c: HTMLCanvasElement) => c.width / c.clientWidth);
    expect(ratio).toBeLessThanOrEqual(2.01);
    // Idle again: no canvas, no frame loop.
    await expect(overlay).toHaveCount(0, { timeout: 5_000 });

    // Unliking only pops it.
    await like.click();
    await expect(like).toHaveAttribute('aria-pressed', 'false');
    await expect(like.locator('.bu-count')).toHaveText('128');
    await page.waitForTimeout(200);
    await expect(overlay).toHaveCount(0);

    // Keyboard works the same.
    await like.focus();
    await page.keyboard.press('Space');
    await expect(like).toHaveAttribute('aria-pressed', 'true');
    await expect(overlay).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('ticking tasks bursts confetti, and finishing the list says so', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/burst');
    const list = await mountedInView(page, '.bu-list');
    const progress = list.locator('.bu-progress');
    await expect(progress).toHaveText('1 of 5 done');
    // The real checkbox sits under the drawn box: click the task, as people do.
    await list.getByText('Water the balcony plants').click();
    await expect(list.getByLabel('Water the balcony plants')).toBeChecked();
    await expect(progress).toHaveText('2 of 5 done');
    await expect(page.locator('canvas.bu-overlay')).toHaveCount(1);
    for (const task of ['Pump up the bike tyres', 'Call Grandad about Sunday']) await list.getByText(task).click();
    await expect(progress).toHaveText('4 of 5 done');
    // The last one from the keyboard.
    await list.getByLabel('Sketch three cover ideas').focus();
    await page.keyboard.press('Space');
    await expect(progress).toHaveText('All done');
    expect(errors).toEqual([]);
  });

  test('fireworks go off where you click in the sky, and from the Launch button', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto('/c/burst');
    const sky = await mountedInView(page, '.sky');
    const canvas = sky.locator('canvas.bu-canvas');
    await expect(canvas).toHaveCount(0);
    const box = (await sky.boundingBox())!;
    const at = { x: box.width * 0.4, y: box.height * 0.3 };
    if (isMobile) await sky.tap({ position: at });
    else await sky.click({ position: at });
    await expect(canvas).toHaveCount(1);
    await expect(canvas).toHaveAttribute('aria-hidden', 'true');
    // Something bright is drawn near the point.
    await expect
      .poll(
        () =>
          canvas.evaluate((c: HTMLCanvasElement, p) => {
            const s = c.width / c.clientWidth;
            const r = 60 * s;
            const d = c.getContext('2d')!.getImageData(p.x * s - r, p.y * s - r, r * 2, r * 2).data;
            let lit = 0;
            for (let i = 3; i < d.length; i += 4) if (d[i] > 0) lit++;
            return lit;
          }, at),
        { timeout: 2_000 },
      )
      .toBeGreaterThan(20);
    await expect(canvas).toHaveCount(0, { timeout: 6_000 });

    const launch = sky.getByRole('button', { name: 'Launch one' });
    await launch.focus();
    await page.keyboard.press('Enter');
    await expect(canvas).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('Send bursts into paper and says it was sent', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/burst');
    const compose = page.locator('.bu-compose');
    const send = await mountedInView(page, '.bu-send');
    await expect(send).toHaveText('Send');
    await send.click();
    await expect(send).toHaveText('Sent');
    await expect(compose.locator('.bu-status')).toHaveText('Sent');
    await expect(page.locator('canvas.bu-overlay')).toHaveCount(1);
    await expect(send).toHaveText('Send', { timeout: 4_000 });
    expect(errors).toEqual([]);
  });

  test('leaving the page mid-burst cleans up', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await page.waitForTimeout(500);
    const before = await page.locator('[data-mounted]').count();
    await page.goto('/c/burst');
    await scrollThrough(page);
    const like = await mountedInView(page, '.bu-like');
    await like.click();
    await expect(page.locator('canvas.bu-overlay')).toHaveCount(1);
    await page.click('.demo-foot a');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('[data-mounted]')).toHaveCount(before);
    await expect(page.locator('canvas.bu-overlay')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test.describe('burst, reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('no particles: a small pulse on buttons, a still glow in the sky', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/burst');
    const like = await mountedInView(page, '.bu-like');
    await expect(like).toHaveAttribute('data-reduced', '');
    await like.click();
    await expect(like).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(300);
    await expect(page.locator('canvas')).toHaveCount(0);

    const sky = await mountedInView(page, '.sky');
    await sky.click({ position: { x: 200, y: 80 } });
    await expect(sky.locator('.bu-spot')).toHaveCount(1);
    await expect(sky.locator('canvas')).toHaveCount(0);
    await expect(sky.locator('.bu-spot')).toHaveCount(0, { timeout: 3_000 });
    expect(errors).toEqual([]);
  });
});

test.describe('burst without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the content shows and the checkboxes still tick', async ({ page }) => {
    await page.goto('/c/burst');
    await expect(page.getByText('Spring poster, third draft')).toBeVisible();
    await page.getByText('Water the balcony plants').click();
    await expect(page.getByLabel('Water the balcony plants')).toBeChecked();
  });
});
