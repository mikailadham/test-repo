import { test, expect, type Locator } from '@playwright/test';
import { disableWebGL, mountedInView, touchDrag, watchErrors } from '../helpers';

/** The clip-path on the screen (or menu) that the liquid front is cutting. */
const clipOf = (node: Locator) => node.evaluate((n) => (n as HTMLElement).style.clipPath);

test.describe('liquid transition', () => {
  test('artworks flood in with the buttons and arrow keys, and drain out going back', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/liquid-transition');
    const lq = await mountedInView(page, '.lq');
    await expect(lq).toHaveAttribute('data-tier', 'webgl');
    await expect(lq.locator('.lq-fx')).toHaveAttribute('aria-hidden', 'true');
    await expect(lq.locator('.lq-fx canvas.shader-canvas')).toHaveCount(1);
    await expect(lq.locator('.lq-fx canvas')).toHaveAttribute('aria-hidden', 'true');
    const status = lq.locator('.lq-status');
    const screens = lq.locator('.lq-stage > .lq-screen');
    await expect(status).toHaveText('1 / 4: Tide line');
    await expect(screens.nth(1)).toHaveJSProperty('inert', true);

    await lq.locator('.lq-next').click();
    await expect(lq).toHaveAttribute('data-animating', '');
    await expect(status).toHaveText('2 / 4: Colour field');
    // The next screen is real HTML, cut along the wavy front as it floods in.
    await expect(screens.nth(1)).toHaveAttribute('data-moving', 'top');
    await expect.poll(() => clipOf(screens.nth(1))).toContain('polygon(');
    await expect(lq).not.toHaveAttribute('data-animating', { timeout: 6000 });
    expect(await clipOf(screens.nth(1))).toBe('');
    await expect(screens.nth(1)).toHaveAttribute('data-current', '');
    await expect(screens.nth(0)).toHaveJSProperty('inert', true);
    await expect(screens.nth(1)).toHaveJSProperty('inert', false);

    // Back drains this screen out, uncovering the first.
    await lq.locator('.lq-next').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(status).toHaveText('1 / 4: Tide line');
    await expect(screens.nth(1)).toHaveAttribute('data-moving', 'top');
    await expect.poll(() => clipOf(screens.nth(1))).toContain('polygon(');
    await expect(lq).not.toHaveAttribute('data-animating', { timeout: 6000 });
    expect(await clipOf(screens.nth(1))).toBe('');
    await expect(screens.nth(0)).toHaveAttribute('data-current', '');
    await expect(lq.locator('.lq-screen[data-current]')).toHaveCount(1);

    // It loops: back from the first is the last.
    await page.keyboard.press('ArrowLeft');
    await expect(status).toHaveText('4 / 4: First light');
    // A second press mid-flood finishes the first one and starts the next.
    await page.keyboard.press('ArrowRight');
    await expect(status).toHaveText('1 / 4: Tide line');
    await expect(lq).not.toHaveAttribute('data-animating', { timeout: 6000 });
    await expect(lq.locator('.lq-screen[data-current]')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('the colour screens stop at the ends', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/liquid-transition');
    const steps = await mountedInView(page, '.lq.steps');
    await expect(steps.locator('.lq-prev')).toBeDisabled();
    await steps.locator('.lq-next').click();
    await expect(steps.locator('.lq-status')).toHaveText('2 / 4: Every plant gets a plan');
    await expect(steps.locator('.lq-prev')).toBeEnabled();
    await expect(steps).not.toHaveAttribute('data-animating', { timeout: 8000 });
    expect(errors).toEqual([]);
  });

  test('a swipe changes the screen', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Touch only');
    const errors = watchErrors(page);
    await page.goto('/c/liquid-transition');
    const lq = await mountedInView(page, '.lq');
    const box = (await lq.locator('.lq-stage').boundingBox())!;
    await touchDrag(page, { x: box.x + box.width * 0.8, y: box.y + box.height / 2 }, { x: -box.width * 0.5, y: 0 });
    await expect(lq.locator('.lq-status')).toHaveText('2 / 4: Colour field');
    await expect(lq).not.toHaveAttribute('data-animating', { timeout: 6000 });
    await touchDrag(page, { x: box.x + box.width * 0.2, y: box.y + box.height / 2 }, { x: box.width * 0.5, y: 0 });
    await expect(lq.locator('.lq-status')).toHaveText('1 / 4: Tide line');
    expect(errors).toEqual([]);
  });

  test('the menu pours in, keeps focus inside, and drains away on Escape', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/liquid-transition');
    const lqm = await mountedInView(page, '.lqm');
    const open = lqm.locator('.lqm-open');
    const menu = lqm.locator('.lqm-menu');
    await expect(open).toBeEnabled();
    await expect(menu).toHaveJSProperty('inert', true);

    await open.click();
    await expect(open).toHaveAttribute('aria-expanded', 'true');
    await expect(lqm.locator('.lqm-close')).toBeFocused();
    await expect(page.locator('html')).toHaveClass(/lq-locked/);
    await expect.poll(() => clipOf(menu)).toContain('polygon(');
    await expect(lqm).not.toHaveAttribute('data-animating', { timeout: 6000 });
    await expect(menu.getByRole('link', { name: /Theme switch/ })).toBeVisible();

    // Tab stays inside the menu: back from Close is the last link.
    await page.keyboard.press('Shift+Tab');
    await expect(menu.getByRole('link', { name: /All components/ })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(lqm.locator('.lqm-close')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(open).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => clipOf(menu)).toContain('polygon(');
    await expect(lqm).not.toHaveAttribute('data-animating', { timeout: 6000 });
    await expect(open).toBeFocused();
    await expect(menu).toHaveJSProperty('inert', true);
    await expect(page.locator('html')).not.toHaveClass(/lq-locked/);
    expect(errors).toEqual([]);
  });

  test('a link in the menu drains it first, then goes to that part of the page', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/liquid-transition');
    const lqm = await mountedInView(page, '.lqm');
    await lqm.locator('.lqm-open').click();
    await expect(lqm).not.toHaveAttribute('data-animating', { timeout: 6000 });
    await lqm.getByRole('link', { name: /Colour screens/ }).click();
    await expect(page.locator('#colours')).toBeFocused({ timeout: 6000 });
    await expect(lqm.locator('.lqm-menu')).toHaveJSProperty('inert', true);
    await expect(page.locator('#colours')).toBeInViewport();
    expect(errors).toEqual([]);
  });

  test('the theme switch pours dark down the panel and drains it back', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/liquid-transition');
    const lqt = await mountedInView(page, '.lqt');
    const toggle = lqt.getByRole('switch', { name: 'Dark mode' });
    await expect(toggle).toBeEnabled();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    const bg = () =>
      lqt
        .locator('.lqt-panel')
        .first()
        .evaluate((n) => getComputedStyle(n).backgroundColor);
    const light = await bg();

    await toggle.click();
    // The real panel changes at once; a copy of the old theme sits on top while the liquid runs.
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(lqt).toHaveAttribute('data-theme', 'dark');
    await expect(lqt.locator('.lqt-ghost')).toHaveCount(1);
    await expect(lqt.locator('.lqt-ghost')).toHaveAttribute('aria-hidden', 'true');
    await expect(toggle).toBeFocused();
    await expect(lqt).not.toHaveAttribute('data-animating', { timeout: 6000 });
    await expect(lqt.locator('.lqt-ghost')).toHaveCount(0);
    expect(await bg()).not.toBe(light);

    await toggle.press('Space');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(lqt.locator('.lqt-ghost')).toHaveCount(1);
    await expect(lqt).not.toHaveAttribute('data-animating', { timeout: 6000 });
    await expect(lqt.locator('.lqt-ghost')).toHaveCount(0);
    expect(await bg()).toBe(light);
    expect(errors).toEqual([]);
  });

  test('without WebGL the front is drawn in SVG', async ({ page }) => {
    const errors = watchErrors(page);
    await disableWebGL(page);
    await page.goto('/c/liquid-transition');
    const lq = await mountedInView(page, '.lq');
    await expect(lq).toHaveAttribute('data-tier', 'svg');
    await expect(lq.locator('canvas')).toHaveCount(0);
    await expect(lq.locator('.lq-fx svg')).toHaveCount(1);
    await lq.locator('.lq-next').click();
    await expect.poll(() => clipOf(lq.locator('.lq-screen').nth(1))).toContain('polygon(');
    await expect(lq.locator('.lq-status')).toHaveText('2 / 4: Colour field');
    await expect(lq).not.toHaveAttribute('data-animating', { timeout: 6000 });
    expect(errors).toEqual([]);
  });

  test.describe('reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('a short crossfade, with no liquid drawn', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto('/c/liquid-transition');
      const lq = await mountedInView(page, '.lq');
      await expect(lq).toHaveAttribute('data-tier', 'static');
      await expect(lq.locator('.lq-fx > *')).toHaveCount(0);
      await lq.locator('.lq-next').click();
      await expect(lq.locator('.lq-status')).toHaveText('2 / 4: Colour field');
      await expect(lq).not.toHaveAttribute('data-animating', { timeout: 1500 });
      expect(await clipOf(lq.locator('.lq-screen').nth(1))).toBe('');

      const lqm = await mountedInView(page, '.lqm');
      await lqm.locator('.lqm-open').click();
      await expect(lqm.locator('.lqm-close')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(lqm.locator('.lqm-open')).toBeFocused({ timeout: 1500 });
      expect(errors).toEqual([]);
    });
  });

  test('the screens, menu and article are in the server HTML', async ({ request }) => {
    const html = await (await request.get('/c/liquid-transition')).text();
    expect(html).toContain('Tide line');
    expect(html).toContain('Harbour Studio');
    expect(html).toContain('Water less, worry less');
    expect(html).toContain('Colour screens');
  });
});
