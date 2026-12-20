import { test, expect, type Locator, type Page } from '@playwright/test';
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

test.describe('rift transition', () => {
  test('panels tear forward and seal back, with the buttons and the arrow keys', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/rift-transition');
    const rift = await mountedInView(page, '.rp');
    const status = rift.locator('.rp-status');
    const current = rift.locator('.rp-stage > .rp-panel[data-current]');
    await expect(status).toHaveText('1 / 4: Sand');

    await rift.locator('.rp-next').click();
    // Mid-tear: two cut copies of the first panel and the rip.
    await expect(rift).toHaveAttribute('data-animating', '');
    await expect(rift.locator('.rp-half')).toHaveCount(2);
    await expect(rift.locator('.rp-rip')).toHaveCount(1);
    await expect(status).toHaveText('2 / 4: Night shift');
    await expect(rift).not.toHaveAttribute('data-animating', { timeout: 5000 });
    await expect(rift.locator('.rp-half, .rp-rip')).toHaveCount(0);
    await expect(current).toHaveAttribute('aria-label', '2 of 4: Night shift');
    await expect(rift.locator('.rp-stage > .rp-panel').first()).toHaveJSProperty('inert', true);

    // Back seals the first panel over the second.
    await rift.locator('.rp-next').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(rift.locator('.rp-half')).toHaveCount(2);
    await expect(status).toHaveText('1 / 4: Sand');
    await expect(rift).not.toHaveAttribute('data-animating', { timeout: 5000 });
    await expect(current).toHaveAttribute('aria-label', '1 of 4: Sand');

    // It loops: back from the first is the last.
    await page.keyboard.press('ArrowLeft');
    await expect(status).toHaveText('4 / 4: First light');
    await expect(rift).not.toHaveAttribute('data-animating', { timeout: 5000 });
    expect(errors).toEqual([]);
  });

  test('a swipe changes the panel', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Touch only');
    await page.goto('/c/rift-transition');
    const rift = await mountedInView(page, '.rp');
    const box = (await rift.locator('.rp-stage').boundingBox())!;
    await touchDrag(page, { x: box.x + box.width * 0.8, y: box.y + box.height / 2 }, { x: -box.width * 0.5, y: 0 });
    await expect(rift.locator('.rp-status')).toHaveText('2 / 4: Night shift');
  });

  test('a page tears open to the next and seals shut going back', async ({ page }) => {
    const errors = watchErrors(page);
    // Record every tear: its direction and the keyframes it generated.
    await page.addInitScript(() => {
      const seen: { dir: string | undefined; css: string }[] = [];
      (window as unknown as { __tears: typeof seen }).__tears = seen;
      new MutationObserver(() => {
        const style = document.getElementById('rift-page-style');
        if (style && !seen.some((t) => t.css === style.textContent)) {
          seen.push({ dir: document.documentElement.dataset.rift, css: style.textContent ?? '' });
        }
      }).observe(document, { subtree: true, childList: true, attributes: true });
    });
    await page.goto('/c/rift-transition');
    await page.locator('a[data-rift]').click();
    await expect(page).toHaveURL(/\/c\/rift-transition\/next$/);
    await expect(page.locator('h1')).toHaveText('The other side');
    // Cleaned up once the transition has finished.
    await expect(page.locator('html')).not.toHaveAttribute('data-rift', { timeout: 5000 });
    await expect(page.locator('#rift-page-style')).toHaveCount(0);

    await page.locator('[data-rift-back]').click();
    await expect(page).toHaveURL(/\/c\/rift-transition$/);
    // Going back through history, the URL changes before the earlier page is even fetched,
    // so wait for the seal itself before checking that it cleaned up.
    const getTears = () =>
      page.evaluate(() => (window as unknown as { __tears: { dir: string; css: string }[] }).__tears);
    await expect.poll(async () => (await getTears()).length).toBe(2);
    await expect(page.locator('h1')).toHaveText('Rift transition');
    await expect(page.locator('html')).not.toHaveAttribute('data-rift', { timeout: 5000 });
    await expect(page.locator('#rift-page-style')).toHaveCount(0);

    const tears = await getTears();
    expect(tears.map((t) => t.dir)).toEqual(['forward', 'back']);
    expect(tears[0].css).not.toEqual(tears[1].css); // a new line every time
    expect(errors).toEqual([]);
  });
});

test.describe('particle morph', () => {
  test('the buttons morph between shapes, and clicks during a morph are queued', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/particle-morph');
    const morph = await mountedInView(page, '.pm');
    await expect(morph).toHaveAttribute('data-gl', 'ready', { timeout: 10_000 });
    await expect(morph.locator('canvas')).toHaveCount(1);

    const button = (i: number) => morph.locator(`.pm-controls [data-index="${i}"]`);
    await button(4).click();
    await expect(morph).toHaveAttribute('data-shape', '4');
    await expect(button(4)).toHaveAttribute('aria-pressed', 'true');
    await expect(morph.locator('.pm-current')).toHaveText('Bye');
    await expect(morph).toHaveAttribute('data-morphing', '');

    // Two clicks while it's still moving: it finishes, then goes to the last one asked for.
    await button(2).click();
    await button(3).click();
    await expect(morph).toHaveAttribute('data-shape', '3', { timeout: 10_000 });
    await expect(morph.locator('.pm-current')).toHaveText('Wave');
    await expect(morph).not.toHaveAttribute('data-morphing', { timeout: 10_000 });
    await expect(morph.locator('[aria-pressed="true"]')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
});

test.describe('walkthrough zoom', () => {
  test('scrolling zooms through the scenes, settles on one, and runs backwards', async ({ page, viewport }) => {
    const errors = watchErrors(page);
    await page.goto('/c/walkthrough-zoom');
    const walk = page.locator('.wz');
    await expect(walk).toHaveAttribute('data-mounted', '');
    await expect(walk).toHaveAttribute('data-scene', '0');
    await expect(walk.locator('.wz-count')).toHaveText('01 / 05');

    const scenes = walk.locator('.wz-scene');
    const n = await scenes.count();
    const { top, length } = await walk.evaluate((el: HTMLElement) => ({
      top: el.getBoundingClientRect().top + window.scrollY,
      length: el.offsetHeight - window.innerHeight,
    }));
    const scrollAt = (p: number) => top + (p / (n - 1)) * length;
    const progress = () => page.evaluate(([t, l, k]) => ((window.scrollY - t) / l) * (k - 1), [top, length, n]);
    // Wait until a glide has landed (an instant jump while Lenis is still gliding would be overridden by it).
    const settlesOn = async (scene: number) => {
      await expect.poll(progress, { timeout: 5000 }).toBeCloseTo(scene, 3);
      await page.waitForTimeout(200);
      await expect(walk).toHaveAttribute('data-scene', String(scene));
    };

    // Exactly on scene 1: it fills the stage, and scene 2 is a window 0.3 times its size.
    await page.evaluate((y) => window.scrollTo(0, y), scrollAt(1));
    await expect(walk).toHaveAttribute('data-scene', '1');
    await expect(walk.locator('.wz-count')).toHaveText('02 / 05');
    const full = (await scenes.nth(1).boundingBox())!;
    const window2 = (await scenes.nth(2).boundingBox())!;
    expect(full.width).toBeCloseTo(viewport!.width, 0);
    expect(window2.width / full.width).toBeCloseTo(0.3, 2);

    // Stop partway on to scene 2: it glides on to scene 2.
    await page.evaluate((y) => window.scrollTo(0, y), scrollAt(1.35));
    await settlesOn(2);

    // Back a little: it glides back to scene 1.
    await page.evaluate((y) => window.scrollTo(0, y), scrollAt(1.75));
    await settlesOn(1);

    // Clicking a window walks into it.
    const box = (await scenes.nth(2).boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.15, box.y + box.height * 0.8);
    await settlesOn(2);

    // Focusing a link in a later scene walks to that scene.
    await walk.locator('.wz-scene a').focus();
    await expect(walk).toHaveAttribute('data-scene', String(n - 1), { timeout: 5000 });
    expect(errors).toEqual([]);
  });

  test('starts cleanly when the page is already scrolled into it before the script arrives', async ({ page }) => {
    const errors = watchErrors(page);
    // Hold the script back, as a slow phone or network would, and scroll into the walkthrough meanwhile.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/_astro\/walkthrough-zoom\.[^/]+\.js$/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/c/walkthrough-zoom');
    const walk = page.locator('.wz');
    const middle = await walk.evaluate(
      (el: HTMLElement) => el.offsetTop + el.offsetHeight / 2 - window.innerHeight / 2,
    );
    await page.evaluate((y) => window.scrollTo(0, y), middle);
    await page.waitForTimeout(300);
    release();
    await expect(walk).toHaveAttribute('data-mounted', '');
    await expect(walk).toHaveClass(/wz--live/);
    await expect(walk).not.toHaveAttribute('data-static');
    await expect(walk).toHaveAttribute('data-scene', '2');
    expect(errors).toEqual([]);
  });
});

test.describe('clip-path reveal', () => {
  const clipOf = (el: Locator) => el.evaluate((node) => getComputedStyle(node).clipPath);

  test('pointing at a project wipes its picture in, and leaving goes back to the intro', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Pointing needs a mouse; touch has its own test');
    const errors = watchErrors(page);
    await page.goto('/c/clip-path-reveal');
    const list = await mountedInView(page, '.cr');
    const links = list.locator('.cr-link');
    await expect(list).toHaveAttribute('data-active', '-1');

    await links.nth(2).hover();
    await expect(list).toHaveAttribute('data-active', '2');
    await expect(links.nth(2)).toHaveAttribute('aria-current', 'true');
    await expect.poll(() => clipOf(list.locator('.cr-preview').nth(2))).toMatch(/^inset\(0%?\)$/);

    // Moving to another project wipes it in over the first, which then closes.
    await links.nth(4).hover();
    await expect.poll(() => clipOf(list.locator('.cr-preview').nth(4))).toMatch(/^inset\(0%?\)$/);
    await expect.poll(() => clipOf(list.locator('.cr-preview').nth(2))).toContain('100%');

    await page.locator('.demo-head h1').hover(); // off the section
    await expect(list).toHaveAttribute('data-active', '-1');

    // The keyboard shows each project as it's focused.
    await links.nth(0).focus();
    await page.keyboard.press('Tab');
    await expect(list).toHaveAttribute('data-active', '1');
    expect(errors).toEqual([]);
  });

  test('on touch, the first tap shows the project and the second opens it', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Touch only');
    await page.goto('/c/clip-path-reveal');
    const list = await mountedInView(page, '.cr');
    const link = list.locator('.cr-link').nth(2);
    await link.tap();
    await expect(list).toHaveAttribute('data-active', '2');
    await expect(page).toHaveURL(/clip-path-reveal$/);
    await link.tap();
    await expect(page).toHaveURL(/#dune-atlas$/);
  });

  test('scroll mode wipes each picture in as it comes into view', async ({ page }) => {
    await page.goto('/c/clip-path-reveal');
    const grid = await mountedInView(page, '.cr-scroll');
    const last = grid.locator('[data-reveal]').last();
    expect(await clipOf(last)).not.toBe('none'); // still closed, below the fold
    await last.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await expect.poll(() => clipOf(last)).toBe('none');
  });
});

test.describe('agentic build', () => {
  /** Inline styles left on the page itself (not the overlay). A finished build leaves none. */
  const leftovers = (page: Page) =>
    page.$$eval('.ab [style]', (nodes) => nodes.filter((n) => !n.closest('.ab-overlay')).length);

  test('cursors gather, build the page, and Skip leaves exactly the page as written', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/agentic-build');
    const title = page.locator('.ab .hero-title');
    const offset = () =>
      title.evaluate((node) => {
        const [r, b] = [node.getBoundingClientRect(), node.closest('.ab')!.getBoundingClientRect()];
        return [r.left - b.left, r.top - b.top, r.width, r.height];
      });
    const before = await offset();
    const board = await mountedInView(page, '.ab');
    await expect(board).toHaveAttribute('data-state', 'gathering');
    await expect(board.locator('.ab-cursor')).toHaveCount(12);
    await expect(board).toHaveAttribute('data-state', 'building', { timeout: 10_000 });
    // Text is typed through a clip-path: the words are in the DOM the whole time.
    await expect(title).toHaveText('Plan the work, then watch it come together.');
    await expect(page.locator('.ab-status')).toContainText(/of \d+ parts built/);

    await page.getByRole('button', { name: 'Skip' }).click();
    await expect(board).toHaveAttribute('data-state', 'done');
    await expect(board.locator('.ab-overlay')).toBeHidden();
    expect(await leftovers(page)).toBe(0);
    // Nothing moved: the build only ever hides things in place.
    expect(await offset()).toEqual(before);

    await page.getByRole('button', { name: 'Build again' }).click();
    await expect(board).toHaveAttribute('data-state', 'gathering');
    expect(await leftovers(page)).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('scrolling down builds the rest of the page, then the swarm leaves', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Same logic on mobile; once is enough for a slow test');
    test.slow();
    await page.goto('/c/agentic-build');
    const board = page.locator('.ab');
    // Start at the top: each section builds once it has been on screen.
    await board.evaluate((node) => window.scrollTo(0, node.getBoundingClientRect().top + window.scrollY - 20));
    await expect(board).toHaveAttribute('data-state', 'building', { timeout: 10_000 });
    const box = (await board.boundingBox())!;
    for (let y = box.y; y < box.y + box.height; y += 300) {
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(700);
    }
    await expect(board).toHaveAttribute('data-state', 'done', { timeout: 40_000 });
    await expect(board.locator('.ab-overlay')).toBeHidden();
    expect(await leftovers(page)).toBe(0);
  });
});

test.describe('page flythrough', () => {
  const mode = (page: Page) => page.locator('.pf').getAttribute('data-mode');

  test('folds into 3D and back, landing where you left off', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/page-flythrough');
    await page
      .locator('.changes')
      .evaluate((node) => window.scrollTo(0, node.getBoundingClientRect().top + window.scrollY - 100));
    await expect(page.locator('.pf')).toHaveAttribute('data-mounted', '');
    const toggle = page.locator('.pf-toggle');
    await expect(toggle).toBeVisible();
    const start = await page.evaluate(() => window.scrollY);

    // There and back without moving: the exact same scroll position.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => mode(page)).toBe('3d');
    await expect(page.locator('.pf-where')).toContainText("02 / 07 · What's new");
    await toggle.click();
    await expect.poll(() => mode(page)).toBe('flat');
    expect(await page.evaluate(() => window.scrollY)).toBe(start);

    // Move two panels on, then leave with Escape: the page is scrolled to that section.
    await toggle.click();
    await expect.poll(() => mode(page)).toBe('3d');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.pf-where')).toContainText('04 / 07 · Quote');
    await page.keyboard.press('Escape');
    await expect.poll(() => mode(page)).toBe('flat');
    const top = await page.locator('.quote').evaluate((node) => node.getBoundingClientRect().top);
    expect(Math.abs(top - 24)).toBeLessThan(2);
    // Nothing left behind on the page.
    expect(await page.locator('.pf-stage [style]').count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.classList.contains('pf-locked'))).toBe(false);
    expect(errors).toEqual([]);
  });

  test('clicking a panel behind brings it forward instead of following its link', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Covered by the swipe test on mobile');
    await page.goto('/c/page-flythrough');
    await page.locator('.cover').evaluate((node) => node.scrollIntoView());
    await page.locator('.pf-toggle').click();
    await expect.poll(() => mode(page)).toBe('3d');
    await page.getByRole('button', { name: 'Next part' }).click();
    await expect(page.locator('.pf-where')).toContainText('02 / 07');
    // The cover is behind the camera now; the gallery is the next one along, off to the side.
    const gallery = page.locator('.gallery');
    await expect.poll(async () => (await gallery.boundingBox())?.width).toBeGreaterThan(50);
    // Find a spot where the gallery panel is the top-most thing (the front panel covers part of it).
    const spot = await gallery.evaluate((node) => {
      const r = node.getBoundingClientRect();
      for (let fx = 0.05; fx < 1; fx += 0.05)
        for (let fy = 0.2; fy < 0.9; fy += 0.1) {
          const [x, y] = [r.left + r.width * fx, r.top + r.height * fy];
          if (node.contains(document.elementFromPoint(x, y))) return { x, y };
        }
      return null;
    });
    expect(spot).not.toBeNull();
    await page.mouse.click(spot!.x, spot!.y);
    await expect(page.locator('.pf-where')).toContainText('03 / 07 · Made with Almanac');
    await expect(gallery).toHaveAttribute('data-pf-focus', '');
  });

  test('a swipe moves through the panels', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Touch only');
    await page.goto('/c/page-flythrough');
    await page.locator('.cover').evaluate((node) => node.scrollIntoView());
    await page.locator('.pf-toggle').tap();
    await expect.poll(() => mode(page)).toBe('3d');
    await touchDrag(page, { x: 200, y: 650 }, { x: 0, y: -420 });
    await expect(page.locator('.pf-where')).toContainText('02 / 07');
  });
});

test.describe('liquid cursor reveal', () => {
  test('moving over it opens a trail that closes again, and the button swaps the pictures', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'Uses a mouse; the touch path is the same brush');
    const errors = watchErrors(page);
    await page.goto('/c/liquid-cursor-reveal');
    const reveal = await mountedInView(page, '.lr');
    await expect(reveal).toHaveAttribute('data-tier', 'webgl');
    await expect(reveal).toHaveClass(/lr--gl/);
    const box = (await reveal.boundingBox())!;
    for (let i = 0; i <= 10; i++) await page.mouse.move(box.x + box.width * (0.3 + i * 0.03), box.y + box.height * 0.5);
    await expect(reveal).toHaveAttribute('data-active', '');
    // Off the picture, the trail closes and the canvas goes still.
    await page.mouse.move(2, 2);
    await expect(reveal).not.toHaveAttribute('data-active', { timeout: 6000 });

    const swap = reveal.locator('.lr-swap');
    await swap.click();
    await expect(swap).toHaveAttribute('aria-pressed', 'true');
    await expect(reveal).toHaveAttribute('data-swapped', '');
    await swap.click();
    await expect(swap).toHaveAttribute('aria-pressed', 'false');
    expect(errors).toEqual([]);
  });
});

test.describe('cylinder carousel', () => {
  /** The number of the card in front, from the "07 / 18 · Title" caption. */
  const frontIndex = async (cc: Locator) => parseInt((await cc.locator('.cc-now').textContent()) ?? '', 10);

  test('dragging turns it, and clicking the card in front opens it', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Uses a mouse; the swipe test covers touch');
    const errors = watchErrors(page);
    await page.goto('/c/cylinder-carousel');
    const cc = await mountedInView(page, '.cc');
    await expect(cc).toHaveAttribute('data-tier', 'webgl');
    await expect(cc).toHaveClass(/cc--gl/);
    await expect(cc.locator('.cc-now')).toContainText('/ 18');
    const before = await frontIndex(cc);
    const box = (await cc.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.85, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 15; i++) await page.mouse.move(box.x + box.width * (0.85 - i * 0.045), box.y + box.height / 2);
    await page.mouse.up();
    // Dragged left by most of the width: several cards further on (it only drifts one card in ~6s on its own).
    await expect.poll(async () => ((await frontIndex(cc)) - before + 18) % 18).toBeGreaterThanOrEqual(2);

    // Wait for the throw to end: the card in front holds still for a second (on its own it takes ~6s
    // to turn one card). A press while it's still spinning fast only stops it, and opens nothing.
    let held = -1;
    await expect
      .poll(
        async () => {
          const index = await frontIndex(cc);
          const still = index === held;
          held = index;
          return still;
        },
        { intervals: [1000], timeout: 10_000 },
      )
      .toBe(true);

    // overCard() nudges the pointer at the centre by a pixel, so it really moves, and says whether the
    // carousel then counts it as over a card. Chrome passes a move to the page at its next frame, which can
    // be after mouse.move() returns, so note what the carousel made of each move (this listener runs after
    // its own) and wait for the one just made.
    type Move = { x: number; over: boolean };
    await cc.evaluate((node) =>
      node.addEventListener('pointermove', (e) => {
        const move: Move = { x: (e as PointerEvent).clientX, over: node.classList.contains('cc--over-card') };
        (window as unknown as { __ccMove: Move }).__ccMove = move;
      }),
    );
    const centre = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    let nudge = 0;
    const overCard = async () => {
      const x = centre.x + (nudge ^= 1);
      await page.mouse.move(x, centre.y);
      const seen = await page.waitForFunction((x) => {
        const move = (window as unknown as { __ccMove?: Move }).__ccMove;
        return move?.x === x && (move.over ? 'card' : 'gap');
      }, x);
      return (await seen.jsonValue()) === 'card';
    };

    // Hovering the card in front makes the pointer a hand. The class is only worked out when the pointer
    // moves, and the cylinder keeps turning slowly, so try until it is: for a moment the centre can be
    // over the gap between two cards.
    await expect.poll(overCard).toBe(true);

    // Click it. Holding the button down stops the turn, so check again once pressed: in the moment
    // since the hover, the card may have turned out from under the pointer. If so, let go (over the
    // gap, which opens nothing) and press again.
    await expect
      .poll(async () => {
        await page.mouse.down();
        if (await overCard()) return true;
        await page.mouse.up();
        return false;
      })
      .toBe(true);
    await page.mouse.up();
    await expect(page).toHaveURL(/#work-\d+$/);
    expect(errors).toEqual([]);
  });

  test('tabbing to a card turns it to the front', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Keyboard');
    await page.goto('/c/cylinder-carousel');
    const cc = await mountedInView(page, '.cc');
    await expect(cc).toHaveClass(/cc--gl/);
    await cc.locator('.cc-link').nth(9).focus();
    await expect(cc.locator('.cc-now')).toHaveText('10 / 18 · Quarry Bath');
    await page.keyboard.press('Shift+Tab');
    await expect(cc.locator('.cc-now')).toHaveText('09 / 18 · Saltmarsh Records');
  });

  test('a sideways swipe turns it, and the page still scrolls', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Touch');
    const errors = watchErrors(page);
    await page.goto('/c/cylinder-carousel');
    const cc = await mountedInView(page, '.cc');
    await expect(cc).toHaveClass(/cc--gl/);
    const before = await frontIndex(cc);
    const box = (await cc.boundingBox())!;
    await touchDrag(page, { x: box.x + box.width * 0.9, y: box.y + box.height / 2 }, { x: -box.width * 0.8, y: 0 });
    await expect.poll(async () => ((await frontIndex(cc)) - before + 18) % 18).toBeGreaterThanOrEqual(1);
    const y = await page.evaluate(() => window.scrollY);
    await touchDrag(page, { x: box.x + box.width / 2, y: box.y + box.height * 0.7 }, { x: 0, y: -250 });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(y + 50);
    expect(errors).toEqual([]);
  });
});

test.describe('hyperspace tunnel', () => {
  /** Scroll to a point (0–1) of the tunnel's track. */
  const scrollTrack = (tunnel: Locator, p: number) =>
    tunnel.evaluate((node, p) => {
      const rect = node.getBoundingClientRect();
      window.scrollTo(0, rect.top + window.scrollY + (rect.height - window.innerHeight) * p);
    }, p);

  test('scrolling flies down it into the light, and back up flies back out', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/hyperspace-tunnel');
    const tunnel = await mountedInView(page, '.ht');
    await expect(tunnel).toHaveAttribute('data-tier', 'webgl');
    await expect(tunnel).toHaveClass(/ht--gl/);
    // The track is several screens tall, and the stage sticks.
    const { track, stage } = await tunnel.evaluate((node) => ({
      track: node.getBoundingClientRect().height,
      stage: node.querySelector('.ht-stage')!.getBoundingClientRect().height,
    }));
    expect(track).toBeGreaterThan(stage * 4);

    await scrollTrack(tunnel, 0);
    await expect(tunnel).toHaveAttribute('data-phase', 'tunnel');
    const end = tunnel.locator('.ht-end');
    await expect(end).toHaveCSS('opacity', '0');
    await scrollTrack(tunnel, 0.5);
    await expect(tunnel).toHaveAttribute('data-phase', 'tunnel');
    await scrollTrack(tunnel, 1);
    await expect(tunnel).toHaveAttribute('data-phase', 'end', { timeout: 8000 });
    await expect(end).toHaveCSS('opacity', '1');
    await expect(tunnel.locator('.ht-light')).toHaveCSS('opacity', '1');
    await end.getByRole('link', { name: 'Say hello' }).click();
    await expect(page).toHaveURL(/#hello$/);

    await scrollTrack(tunnel, 0.2);
    await expect(tunnel).toHaveAttribute('data-phase', 'tunnel', { timeout: 8000 });
    await expect(end).toHaveCSS('opacity', '0');
    expect(errors).toEqual([]);
  });

  test('tabbing to the link at the end takes you to the end', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Keyboard');
    await page.goto('/c/hyperspace-tunnel');
    const tunnel = await mountedInView(page, '.ht');
    await expect(tunnel).toHaveClass(/ht--gl/);
    await tunnel.getByRole('link', { name: 'Say hello' }).focus();
    await expect(tunnel).toHaveAttribute('data-phase', 'end', { timeout: 8000 });
    await expect(tunnel.locator('.ht-end')).toHaveCSS('opacity', '1');
  });
});

test.describe('genie scroll', () => {
  test('cards bend while you scroll fast and flatten when you stop', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto('/c/genie-scroll');
    const list = await mountedInView(page, '.gs');
    await expect(list).toHaveAttribute('data-tier', 'canvas');
    // Cards in view are drawn into their canvas; the plain picture underneath is hidden.
    const media = list.locator('.gs-media[data-gs-ready]').first();
    await expect(media).toBeAttached();
    await expect(media.locator('canvas')).toHaveCount(1);
    await expect(media.locator('img')).toHaveCSS('opacity', '0');
    await expect(list).toHaveAttribute('data-bending', 'false');
    // The bend springs back within a few tenths of a second, so record its peak in the page
    // rather than sampling it afterwards (on a busy machine the sample can come too late).
    await list.evaluate((node: HTMLElement & { peakBend?: number }) => {
      node.peakBend = 0;
      new MutationObserver(() => {
        const bend = parseFloat(node.style.getPropertyValue('--gs-bend')) || 0;
        node.peakBend = Math.max(node.peakBend ?? 0, bend);
      }).observe(node, { attributes: true, attributeFilter: ['style'] });
    });

    if (isMobile) {
      await touchDrag(page, { x: 200, y: 650 }, { x: 0, y: -450 }, 6);
    } else {
      await page.mouse.move(400, 400);
      for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 500);
    }
    await expect
      .poll(() => list.evaluate((node: HTMLElement & { peakBend?: number }) => node.peakBend ?? 0))
      .toBeGreaterThan(0.05);
    await expect(list).toHaveAttribute('data-bending', 'false', { timeout: 6000 });
    await expect(list).toHaveCSS('--gs-bend', '0.000');
    expect(errors).toEqual([]);
  });
});

test.describe('click momentum', () => {
  test('a click knocks the objects flying and changes their colours; they settle again', async ({ page }) => {
    test.setTimeout(60_000);
    const errors = watchErrors(page);
    await page.goto('/c/click-momentum');
    const box = await mountedInView(page, '.om');
    await expect(box).toHaveAttribute('data-tier', 'webgl');
    await expect(box).toHaveClass(/om--gl/);
    await expect(box).toHaveAttribute('data-moving', 'false');
    const rect = (await box.boundingBox())!;
    await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await expect(box).toHaveAttribute('data-palette', '1');
    await expect(box).toHaveAttribute('data-moving', 'true');
    await page.mouse.move(2, 2);
    await expect(box).toHaveAttribute('data-moving', 'false', { timeout: 30_000 });
    expect(errors).toEqual([]);
  });

  test('the button knocks them from the keyboard', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Keyboard');
    await page.goto('/c/click-momentum');
    const box = await mountedInView(page, '.om');
    await expect(box).toHaveClass(/om--gl/);
    await box.getByRole('button', { name: 'Knock them about' }).focus();
    await page.keyboard.press('Enter');
    await expect(box).toHaveAttribute('data-palette', '1');
    await page.keyboard.press('Enter');
    await expect(box).toHaveAttribute('data-palette', '2');
  });
});

test.describe('particle disintegration', () => {
  test('scrolling breaks the object into dust and forms the next one; scrolling back undoes it', async ({ page }) => {
    test.setTimeout(60_000);
    const errors = watchErrors(page);
    await page.goto('/c/particle-disintegration');
    const section = await mountedInView(page, '.pd');
    await expect(section).toHaveAttribute('data-tier', 'webgl');
    await expect(section.locator('.pd-stage canvas')).toHaveCount(1);
    const scrollTrack = (p: number) =>
      section.evaluate((node, p) => {
        const rect = node.getBoundingClientRect();
        window.scrollTo(0, rect.top + window.scrollY + (rect.height - window.innerHeight) * p);
      }, p);
    for (const [p, phase] of [
      [0, 'whole'],
      [0.25, 'breaking'],
      [0.5, 'dust'],
      [0.72, 'forming'],
      [1, 'formed'],
      [0.25, 'breaking'],
      [0, 'whole'],
    ] as const) {
      await scrollTrack(p);
      await expect(section, `at ${p}`).toHaveAttribute('data-phase', phase, { timeout: 8000 });
    }
    expect(errors).toEqual([]);
  });
});

test.describe('product flip', () => {
  test('the can follows the story, and the arrows spin it to a new flavour', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/product-flip');
    const section = await mountedInView(page, '.pc');
    await expect(section).toHaveAttribute('data-tier', 'webgl');
    await expect(section).toHaveClass(/pc--gl/);
    const scrollTrack = (p: number) =>
      section.evaluate((node, p) => {
        const rect = node.getBoundingClientRect();
        window.scrollTo(0, rect.top + window.scrollY + (rect.height - window.innerHeight) * p);
      }, p);
    for (const [p, step] of [
      [0, '0'],
      [0.34, '1'],
      [0.67, '2'],
      [1, '3'],
    ] as const) {
      await scrollTrack(p);
      await expect(section).toHaveAttribute('data-step', step);
    }

    const name = section.locator('.pc-name');
    await expect(name).toHaveText('Yuzu & Ginger');
    await section.getByRole('button', { name: 'Next flavour' }).click();
    await expect(section).toHaveAttribute('data-flavour', '1');
    await expect(name).toHaveText('Mint & Lime');
    // The page takes the flavour's colours.
    await expect(section).toHaveCSS('background-color', 'rgb(205, 238, 219)');
    await section.getByRole('button', { name: 'Previous flavour' }).click();
    await expect(name).toHaveText('Yuzu & Ginger');
    await section.getByRole('button', { name: 'Previous flavour' }).click();
    await expect(name).toHaveText('Blackcurrant');
    expect(errors).toEqual([]);
  });

  test('arrow keys change flavour while a button has focus', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Keyboard');
    await page.goto('/c/product-flip');
    const section = await mountedInView(page, '.pc');
    await expect(section).toHaveClass(/pc--gl/);
    await section.getByRole('button', { name: 'Next flavour' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(section.locator('.pc-name')).toHaveText('Mint & Lime');
    await page.keyboard.press('ArrowLeft');
    await expect(section.locator('.pc-name')).toHaveText('Yuzu & Ginger');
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

  test('liquid cursor reveal falls back to a CSS mask that follows the pointer', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Uses a mouse');
    const errors = watchErrors(page);
    await page.goto('/c/liquid-cursor-reveal');
    const reveal = await mountedInView(page, '.lr');
    await expect(reveal).toHaveAttribute('data-tier', 'css');
    await expect(reveal.locator('canvas')).toHaveCount(0);
    const box = (await reveal.boundingBox())!;
    for (let i = 0; i <= 6; i++) await page.mouse.move(box.x + box.width * (0.4 + i * 0.02), box.y + box.height * 0.5);
    await expect
      .poll(() => reveal.evaluate((node) => parseFloat(node.style.getPropertyValue('--lr-r')) || 0))
      .toBeGreaterThan(20);
    expect(errors).toEqual([]);
  });

  test('cylinder carousel is a row of cards that scrolls sideways and opens', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/cylinder-carousel');
    const cc = await mountedInView(page, '.cc');
    await expect(cc).toHaveAttribute('data-tier', 'list');
    await expect(cc.locator('canvas')).toHaveCount(0);
    const list = cc.locator('.cc-list');
    expect(await list.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
    await cc.locator('.cc-link').first().click();
    await expect(page).toHaveURL(/#work-1$/);
    expect(errors).toEqual([]);
  });

  test('hyperspace tunnel is a grid of the projects, then the end', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/hyperspace-tunnel');
    const tunnel = await mountedInView(page, '.ht');
    await expect(tunnel).toHaveAttribute('data-tier', 'list');
    await expect(tunnel).not.toHaveClass(/ht--gl/);
    await expect(tunnel.locator('canvas')).toHaveCount(0);
    await expect(tunnel.locator('.ht-link').first()).toBeVisible();
    await expect(tunnel.locator('.ht-end')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('click momentum draws the objects as balls on a 2D canvas, and they still get knocked', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/click-momentum');
    const box = await mountedInView(page, '.om');
    await expect(box).toHaveAttribute('data-tier', '2d');
    await expect(box.locator('canvas.om-canvas')).toHaveCount(1);
    await box.getByRole('button', { name: 'Knock them about' }).click();
    await expect(box).toHaveAttribute('data-palette', '1');
    await expect(box).toHaveAttribute('data-moving', 'true');
    expect(errors).toEqual([]);
  });

  test('particle disintegration shows its steps as plain text', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/particle-disintegration');
    const section = await mountedInView(page, '.pd');
    await expect(section).toHaveAttribute('data-tier', 'static');
    await expect(section.locator('.pd-stage')).toBeHidden();
    await expect(section.locator('canvas')).toHaveCount(0);
    await expect(section.getByText('Every point has its moment.')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('product flip shows a flat can that still changes flavour', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/product-flip');
    const section = await mountedInView(page, '.pc');
    await expect(section).toHaveAttribute('data-tier', '2d');
    await expect(section.locator('canvas.pc-flat')).toBeVisible();
    await section.getByRole('button', { name: 'Next flavour' }).click();
    await expect(section.locator('.pc-name')).toHaveText('Mint & Lime');
    expect(errors).toEqual([]);
  });

  test('particle morph draws the shape as dots on a 2D canvas, and the buttons still switch it', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/particle-morph');
    const morph = await mountedInView(page, '.pm');
    await expect(morph).toHaveAttribute('data-gl', 'failed');
    await expect(morph.locator('canvas.pm-still')).toHaveCount(1);
    await morph.locator('.pm-controls [data-index="1"]').click();
    await expect(morph).toHaveAttribute('data-shape', '1');
    await expect(morph.locator('.pm-current')).toHaveText('Knot');
    expect(errors).toEqual([]);
  });
});

test('Three.js is only downloaded on pages that use WebGL', async ({ page }) => {
  const bodies: Promise<string>[] = [];
  page.on('response', (res) => {
    if (res.request().resourceType() === 'script') bodies.push(res.text().catch(() => ''));
  });
  const loadsThree = async () => (await Promise.all(bodies.splice(0))).some((js) => js.includes('THREE.WebGLRenderer'));

  for (const path of [
    '/',
    '/c/book-flip',
    '/c/grid-collage',
    '/c/rift-transition',
    '/c/walkthrough-zoom',
    '/c/clip-path-reveal',
    '/c/agentic-build',
    '/c/page-flythrough',
    '/c/genie-scroll',
  ]) {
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

  test('rift panels crossfade, particles switch at once, and the walkthrough is a plain list', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/rift-transition');
    const rift = await mountedInView(page, '.rp');
    await rift.locator('.rp-next').click();
    await expect(rift.locator('.rp-status')).toHaveText('2 / 4: Night shift');
    await expect(rift.locator('.rp-half')).toHaveCount(0);

    await page.goto('/c/particle-morph');
    const morph = await mountedInView(page, '.pm');
    await morph.locator('.pm-controls [data-index="1"]').click();
    await expect(morph).toHaveAttribute('data-shape', '1');
    await expect(morph).not.toHaveAttribute('data-morphing');

    await page.goto('/c/walkthrough-zoom');
    const walk = await mountedInView(page, '.wz');
    await expect(walk).toHaveAttribute('data-static', '');
    await expect(walk.locator('.wz-hud')).toBeHidden();
    const scenes = walk.locator('.wz-scene');
    await expect(scenes.nth(1)).toHaveCSS('transform', 'none');
    // Stacked one after another, at full size.
    const [a, b] = [(await scenes.nth(0).boundingBox())!, (await scenes.nth(1).boundingBox())!];
    expect(b.y).toBeGreaterThan(a.y + a.height);
    expect(b.width).toBeCloseTo(a.width, 0);
    expect(errors).toEqual([]);
  });

  test('set 2: clip reveals fade, the liquid reveal only swaps, the flythrough jumps, the agentic page shows at once', async ({
    page,
    isMobile,
  }) => {
    const errors = watchErrors(page);
    await page.goto('/c/clip-path-reveal');
    const list = await mountedInView(page, '.cr');
    if (!isMobile) {
      await list.locator('.cr-link').nth(1).hover();
      await expect(list).toHaveAttribute('data-active', '1');
      await expect(list.locator('.cr-preview').nth(1)).toHaveCSS('opacity', '1');
    }
    const grid = await mountedInView(page, '.cr-scroll');
    await expect(grid.locator('[data-reveal]').last()).toHaveCSS('clip-path', 'none');

    await page.goto('/c/liquid-cursor-reveal');
    const reveal = await mountedInView(page, '.lr');
    await expect(reveal).toHaveAttribute('data-tier', 'static');
    await expect(reveal.locator('canvas')).toHaveCount(0);
    await reveal.locator('.lr-swap').click();
    await expect(reveal.locator('.lr-hidden')).toHaveCSS('opacity', '1');

    await page.goto('/c/page-flythrough');
    const fly = await mountedInView(page, '.pf');
    await fly.locator('.pf-toggle').click();
    // No flying: straight into 3D, and straight to the next panel.
    await expect(fly).toHaveAttribute('data-mode', '3d', { timeout: 500 });
    await page.keyboard.press('ArrowDown');
    await expect(fly.locator('[data-pf-focus]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(fly).toHaveAttribute('data-mode', 'flat', { timeout: 500 });

    await page.goto('/c/agentic-build');
    const board = await mountedInView(page, '.ab');
    await expect(board).toHaveAttribute('data-state', 'static');
    await expect(board.locator('.ab-overlay')).toHaveCount(0);
    await expect(page.locator('.ab-bar')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('the hyperspace tunnel is a grid of the projects, then the end, with no flying', async ({ page }) => {
    await page.goto('/c/hyperspace-tunnel');
    const tunnel = await mountedInView(page, '.ht');
    await expect(tunnel).toHaveAttribute('data-tier', 'static');
    await expect(tunnel.locator('canvas')).toHaveCount(0);
    await expect(tunnel.locator('.ht-end')).toBeVisible();
    await expect(tunnel.locator('.ht-link').nth(5)).toBeVisible();
  });

  test('genie scroll cards stay flat', async ({ page }) => {
    await page.goto('/c/genie-scroll');
    const list = await mountedInView(page, '.gs');
    await expect(list).toHaveAttribute('data-tier', 'static');
    await page.mouse.wheel(0, 800);
    await page.waitForTimeout(300);
    await expect(list.locator('canvas')).toHaveCount(0);
    await expect(list.locator('img').first()).toHaveCSS('opacity', '1');
  });

  test('click momentum: a click only changes the colours', async ({ page }) => {
    await page.goto('/c/click-momentum');
    const box = await mountedInView(page, '.om');
    await expect(box).toHaveClass(/om--gl/);
    const rect = (await box.boundingBox())!;
    await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await expect(box).toHaveAttribute('data-palette', '1');
    await page.waitForTimeout(300);
    await expect(box).toHaveAttribute('data-moving', 'false');
  });

  test('particle disintegration crossfades from one object to the next, with no dust', async ({ page }) => {
    await page.goto('/c/particle-disintegration');
    const section = await mountedInView(page, '.pd');
    await expect(section).toHaveAttribute('data-tier', 'webgl');
    const scrollTrack = (p: number) =>
      section.evaluate((node, p) => {
        const rect = node.getBoundingClientRect();
        window.scrollTo(0, rect.top + window.scrollY + (rect.height - window.innerHeight) * p);
      }, p);
    await scrollTrack(0.3);
    await expect(section).toHaveAttribute('data-phase', 'whole');
    await scrollTrack(0.7);
    await expect(section).toHaveAttribute('data-phase', 'formed');
  });

  test('product flip: the can stays put and the flavour changes at once', async ({ page }) => {
    await page.goto('/c/product-flip');
    const section = await mountedInView(page, '.pc');
    await expect(section).toHaveClass(/pc--gl/);
    await section.getByRole('button', { name: 'Next flavour' }).click();
    await expect(section).toHaveAttribute('data-flavour', '1');
    await expect(section.locator('.pc-name')).toHaveText('Mint & Lime');
  });

  test('the cylinder carousel stays still until you drag it', async ({ page }) => {
    await page.goto('/c/cylinder-carousel');
    const cc = await mountedInView(page, '.cc');
    await expect(cc).toHaveClass(/cc--gl/);
    const caption = cc.locator('.cc-now');
    await expect(caption).toHaveText('01 / 18 · Halden Ferries');
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(1500);
    await expect(caption).toHaveText('01 / 18 · Halden Ferries');
  });
});
