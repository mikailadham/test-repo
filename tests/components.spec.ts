import { test, expect } from '@playwright/test';
import { disableWebGL, mountedInView, touchDrag, watchErrors } from './helpers';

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

test.describe('liquid distortion', () => {
  test('stirs under the cursor, then settles back to the exact image', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Hover needs a mouse; the tap test covers touch');
    const errors = watchErrors(page);
    // A screenshot takes longer than the liquid takes to settle (software WebGL),
    // so freeze the clock and step frames by hand.
    await page.clock.install();
    await page.goto('/c/liquid-distortion');
    const frame = await mountedInView(page, '.ld');
    await expect(frame).toHaveAttribute('data-tier', 'webgl');
    await expect(frame.locator('canvas')).toHaveCount(1);
    await page.clock.runFor(100);
    await expect(frame).not.toHaveAttribute('data-active');
    const before = await frame.screenshot();

    const box = (await frame.boundingBox())!;
    for (let i = 0; i <= 20; i++) {
      await page.mouse.move(box.x + box.width * (0.3 + i * 0.02), box.y + box.height * (0.4 + (i % 4) * 0.02));
      await page.clock.runFor(16);
    }
    await expect(frame).toHaveAttribute('data-active', '');
    expect((await frame.screenshot()).equals(before)).toBe(false);

    await page.mouse.move(1, 1); // leave, and let it settle
    await page.clock.runFor(4_000);
    await expect(frame).not.toHaveAttribute('data-active');
    expect((await frame.screenshot()).equals(before)).toBe(true);
    expect(errors).toEqual([]);
  });

  test('a tap sends out a ripple that settles', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Touch only');
    await page.goto('/c/liquid-distortion');
    const frame = await mountedInView(page, '.ld');
    await expect(frame).toHaveAttribute('data-tier', 'webgl');
    await frame.tap();
    await expect(frame).toHaveAttribute('data-active', '');
    await expect(frame).not.toHaveAttribute('data-active', { timeout: 8_000 });
  });

  test('the SVG version distorts on hover', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Hover needs a mouse');
    await page.goto('/c/liquid-distortion');
    const frame = await mountedInView(page, '.ld', 4);
    await expect(frame).toHaveAttribute('data-tier', 'svg');
    const img = frame.locator('img');
    await frame.hover();
    await expect(img).toHaveCSS('filter', /url\("?#ld-filter-/);
    await page.mouse.move(1, 1);
    await expect(img).toHaveCSS('filter', 'none', { timeout: 6_000 });
  });
});

test.describe('warped grid', () => {
  test('drags, opens a focused image with Enter, and opens the tile under a click', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto('/c/warped-grid');
    const grid = await mountedInView(page, '.wg');
    await expect(grid).toHaveAttribute('data-gl', 'ready');
    await page.waitForTimeout(800); // textures fade in
    const before = await grid.screenshot();

    const box = (await grid.boundingBox())!;
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    if (isMobile) {
      const scrollBefore = await page.evaluate(() => window.scrollY);
      await touchDrag(page, centre, { x: -180, y: -120 });
      // Dragging the grid must not scroll the page.
      expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
    } else {
      await page.mouse.move(centre.x, centre.y);
      await page.mouse.down();
      await page.mouse.move(centre.x - 300, centre.y - 120, { steps: 12 });
      await page.mouse.up();
    }
    await page.waitForTimeout(1500); // let the throw finish
    expect((await grid.screenshot()).equals(before)).toBe(false);

    // Keyboard: focusing an image's link brings it to the middle; Enter opens it.
    const link = grid.locator('.wg-link').first();
    await link.focus();
    await page.waitForTimeout(1200);
    await page.keyboard.press('Enter');
    const view = page.locator('.wg-view');
    await expect(view).toHaveAttribute('aria-label', 'Abstract cover no. 1: sun over stripes');
    await expect(page.locator('.wg-close')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(view).toHaveCount(0);
    await expect(link).toBeFocused();

    // That image is now in the middle, so a click (or tap) there opens it too.
    if (isMobile) await page.touchscreen.tap(centre.x, centre.y);
    else await page.mouse.click(centre.x, centre.y);
    await expect(view).toHaveAttribute('aria-label', 'Abstract cover no. 1: sun over stripes');
    await page.locator('.wg-close').click();
    await expect(view).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test.describe('without WebGL', () => {
  test.beforeEach(async ({ page }) => disableWebGL(page));

  test('liquid distortion uses the SVG filter and warped grid shows a plain list that still opens', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto('/c/liquid-distortion');
    const frame = await mountedInView(page, '.ld');
    await expect(frame).toHaveAttribute('data-tier', 'svg');

    await page.goto('/c/warped-grid');
    const grid = await mountedInView(page, '.wg');
    await expect(grid).toHaveAttribute('data-gl', 'failed');
    await expect(grid.locator('canvas')).toHaveCount(0);
    const link = grid.locator('.wg-link').nth(1);
    await expect(link).toBeVisible();
    await link.click();
    await expect(page.locator('.wg-view')).toHaveAttribute('aria-label', 'Abstract cover no. 2: concentric rings');
    await page.keyboard.press('Escape');
    await expect(page.locator('.wg-view')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test('Three.js is only downloaded on pages that use WebGL', async ({ page }) => {
  const bodies: Promise<string>[] = [];
  page.on('response', (res) => {
    if (res.request().resourceType() === 'script') bodies.push(res.text().catch(() => ''));
  });
  const loadsThree = async () => (await Promise.all(bodies.splice(0))).some((js) => js.includes('THREE.WebGLRenderer'));

  for (const path of ['/', '/c/book-flip', '/c/grid-collage']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    expect(await loadsThree(), path).toBe(false);
  }
  await page.goto('/c/liquid-distortion');
  await mountedInView(page, '.ld');
  await page.waitForLoadState('networkidle');
  expect(await loadsThree()).toBe(true);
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

    await page.goto('/c/liquid-distortion');
    const liquid = await mountedInView(page, '.ld');
    await expect(liquid).toHaveAttribute('data-tier', 'static');
    await expect(liquid.locator('canvas')).toHaveCount(0);
  });
});
