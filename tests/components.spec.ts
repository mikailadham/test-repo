import { test, expect } from '@playwright/test';
import { mountedInView, watchErrors } from './helpers';

test.describe('floral scramble', () => {
  test('blooms and settles back into the real text', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/floral-scramble');
    const heading = await mountedInView(page, 'h2[aria-label]');
    await expect(heading).toHaveAttribute('aria-label', 'Design that grows on you');
    // Every letter ends in the plain-text state.
    await expect(heading.locator('.fs-char:not([data-fs="text"])')).toHaveCount(0, { timeout: 5_000 });
    expect(errors).toEqual([]);
  });
});

test.describe('grid collage', () => {
  test('opens an image full screen and closes it with Escape', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/grid-collage');
    const collage = await mountedInView(page, '.gc');
    const opener = collage.locator('.gc-open').nth(2);
    await opener.click();
    await expect(page.locator('.gc-lightbox')).toBeVisible();
    await expect(page.locator('.gc-close')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.gc-lightbox')).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(errors).toEqual([]);
  });

  test('toggle mode switches between collage and grid', async ({ page }) => {
    await page.goto('/c/grid-collage');
    const collage = await mountedInView(page, '.gc--toggle');
    await expect(collage).toHaveAttribute('data-state', 'collage');
    await collage.locator('.gc-toggle').click();
    await expect(collage).toHaveAttribute('data-state', 'grid');
    await expect(collage.locator('.gc-toggle')).toHaveText('Back to collage');
  });
});

test.describe('record wall', () => {
  test('hover pulls the record out', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Hover only');
    await page.goto('/c/record-wall');
    const wall = await mountedInView(page, '.rw');
    const item = wall.locator('.rw-item').first();
    await item.locator('.rw-record').hover();
    await expect(item).toHaveClass(/is-active/);
    await page.mouse.move(5, 5);
    await expect(item).not.toHaveClass(/is-active/);
  });

  test('on touch, the first tap pulls the record out and the second opens it', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Touch only');
    await page.goto('/c/record-wall');
    const wall = await mountedInView(page, '.rw');
    const record = wall.locator('.rw-record').first();
    await record.tap();
    await expect(wall.locator('.rw-item').first()).toHaveClass(/is-active/);
    await expect(page).not.toHaveURL(/#record-1$/);
    await record.tap();
    await expect(page).toHaveURL(/#record-1$/);
  });
});

test.describe('book flip', () => {
  test('turns pages with the buttons and the arrow keys', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto('/c/book-flip');
    const book = await mountedInView(page, '.bf');
    const status = book.locator('.bf-status');
    await expect(status).toHaveText('Page 1 of 8');
    await book.locator('.bf-next').click();
    await expect(status).toHaveText(isMobile ? 'Page 2 of 8' : 'Pages 2–3 of 8');
    await book.focus();
    await page.keyboard.press('ArrowRight');
    await expect(status).toHaveText(isMobile ? 'Page 3 of 8' : 'Pages 4–5 of 8');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(status).toHaveText('Page 1 of 8');
    // Hidden pages can't be tabbed into.
    await expect(book.locator('.bf-page:not([inert])')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
});

test.describe('dot matrix reveal', () => {
  test('draws dots, then resolves into the image', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/dot-matrix-reveal');
    const frame = await mountedInView(page, '.dm');
    await expect(frame.locator('canvas')).toHaveCount(1);
    const img = frame.locator('img');
    await expect.poll(() => img.evaluate((n) => getComputedStyle(n).opacity), { timeout: 6_000 }).toBe('1');
    expect(errors).toEqual([]);
  });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('content is shown right away, without animation', async ({ page }) => {
    await page.goto('/c/dot-matrix-reveal');
    const frame = await mountedInView(page, '.dm');
    await expect(frame.locator('img')).toHaveCSS('opacity', '1');

    await page.goto('/c/grid-collage');
    const collage = await mountedInView(page, '.gc');
    await expect(collage).toHaveClass(/gc--static/);
    await expect(collage).toHaveAttribute('data-state', 'grid');

    await page.goto('/c/floral-scramble');
    const heading = page.locator('h2').first();
    await expect(heading).toBeVisible();
    await expect(heading.locator('.fs-flower')).toHaveCount(0);
  });
});
