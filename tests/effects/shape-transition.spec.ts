import { test, expect, type Locator, type Page } from '@playwright/test';
import { mountedInView, watchErrors } from '../helpers';

const clipOf = (node: Locator) => node.evaluate((n) => (n as HTMLElement).style.clipPath);

/** Record every page transition: whether it grew or shrank, and the keyframes it generated. */
async function recordPageShapes(page: Page) {
  await page.addInitScript(() => {
    const seen: { dir: string | null; css: string }[] = [];
    const styles = new WeakSet<Element>();
    (window as unknown as { __shapes: typeof seen }).__shapes = seen;
    new MutationObserver(() => {
      const style = document.getElementById('shape-page-style');
      if (style && !styles.has(style)) {
        styles.add(style);
        seen.push({ dir: document.documentElement.getAttribute('data-shape-vt'), css: style.textContent ?? '' });
      }
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
  return () => page.evaluate(() => (window as unknown as { __shapes: { dir: string; css: string }[] }).__shapes);
}

test.describe('shape transition', () => {
  test('a card grows its shape into the detail, and Escape shrinks it back into the card', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/shape-transition');
    const sx = await mountedInView(page, '.sx');
    const card = sx.locator('.sx-card').nth(2);
    const detail = sx.locator('#project-3');
    await expect(card).toHaveAttribute('data-shape', 'star');
    // The thumbnails are cut to their shapes.
    expect(await clipOf(card.locator('.sx-thumb'))).toContain('path(');
    await expect(detail).toBeHidden();
    await expect(detail).toHaveJSProperty('inert', true);

    await card.click();
    await expect(sx).toHaveAttribute('data-view', 'detail');
    await expect(detail).toHaveAttribute('data-open', '');
    await expect(detail).toBeFocused();
    await expect(detail.getByRole('heading', { name: 'Kiln Week' })).toBeVisible();
    // The detail is real HTML, cut by a growing star.
    await expect.poll(() => clipOf(detail)).toContain('path(');
    await expect.poll(() => clipOf(detail), { timeout: 4000 }).toBe('');
    await expect(sx.locator('.sx-grid')).toHaveJSProperty('inert', true);

    await page.keyboard.press('Escape');
    await expect(sx).not.toHaveAttribute('data-view');
    await expect.poll(() => clipOf(detail)).toContain('path(');
    await expect(card).toBeFocused({ timeout: 4000 });
    await expect(detail).not.toHaveAttribute('data-open');
    await expect(detail).toBeHidden();
    await expect(sx.locator('.sx-grid')).toHaveJSProperty('inert', false);
    expect(errors).toEqual([]);
  });

  test('the Back button closes the detail too, and Enter on a card opens it', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/shape-transition');
    const sx = await mountedInView(page, '.sx');
    const card = sx.locator('.sx-card').first();
    const detail = sx.locator('#project-1');
    await card.focus();
    await page.keyboard.press('Enter');
    await expect(detail).toBeFocused();
    await expect(detail).toHaveAttribute('data-open', '');
    // Nothing navigated: the card's link is to the detail on this page.
    expect(new URL(page.url()).hash).toBe('');
    await detail.locator('.sx-back').click();
    await expect(card).toBeFocused({ timeout: 4000 });
    await expect(detail).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('the menu grows from its button, keeps focus inside, and shrinks back on Escape', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/shape-transition');
    const sxm = await mountedInView(page, '.sxm');
    const open = sxm.getByRole('button', { name: 'Open the menu' });
    const menu = sxm.locator('.sxm-menu');
    await expect(open).toBeEnabled();
    await expect(menu).toHaveJSProperty('inert', true);

    await open.click();
    await expect(open).toHaveAttribute('aria-expanded', 'true');
    await expect(sxm.locator('.sxm-close')).toBeFocused();
    await expect(page.locator('html')).toHaveClass(/sx-locked/);
    await expect.poll(() => clipOf(menu)).toContain('path(');
    await expect.poll(() => clipOf(menu), { timeout: 4000 }).toBe('');
    await expect(menu.getByRole('link', { name: 'Theme switch' })).toBeVisible();

    await page.keyboard.press('Shift+Tab');
    await expect(menu.getByRole('link', { name: 'All components' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(sxm.locator('.sxm-close')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(open).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => clipOf(menu)).toContain('path(');
    await expect(open).toBeFocused({ timeout: 4000 });
    await expect(menu).toHaveJSProperty('inert', true);
    await expect(page.locator('html')).not.toHaveClass(/sx-locked/);
    expect(errors).toEqual([]);
  });

  test('closing the menu halfway turns it round', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/shape-transition');
    const sxm = await mountedInView(page, '.sxm');
    const open = sxm.locator('.sxm-open');
    const menu = sxm.locator('.sxm-menu');
    await open.click();
    await page.waitForTimeout(250);
    await page.keyboard.press('Escape');
    await expect(open).toHaveAttribute('aria-expanded', 'false');
    await expect(open).toBeFocused({ timeout: 4000 });
    await expect(menu).not.toHaveAttribute('data-open');
    expect(await clipOf(menu)).toContain('path(');
    expect(errors).toEqual([]);
  });

  test('the theme switch grows the new theme from the switch and shrinks it back', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/shape-transition');
    const sxt = await mountedInView(page, '.sxt');
    const toggle = sxt.getByRole('switch', { name: 'Dark mode' });
    await expect(toggle).toBeEnabled();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(sxt).toHaveAttribute('data-theme', 'dark');
    const ghost = sxt.locator('.sxt-ghost');
    await expect(ghost).toHaveCount(1);
    await expect(ghost).toHaveAttribute('aria-hidden', 'true');
    await expect(ghost).toHaveAttribute('data-theme', 'light');
    // A hole in the copy of the old theme, growing out of the switch.
    await expect.poll(() => clipOf(ghost)).toContain('evenodd');
    await expect(toggle).toBeFocused();
    await expect(sxt).not.toHaveAttribute('data-animating', { timeout: 4000 });
    await expect(ghost).toHaveCount(0);

    await toggle.press('Space');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(ghost).toHaveAttribute('data-theme', 'dark');
    await expect.poll(() => clipOf(ghost)).toContain('path(');
    await expect(sxt).not.toHaveAttribute('data-animating', { timeout: 4000 });
    await expect(ghost).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('a link grows the next page out of itself, and going back shrinks it into the link', async ({ page }) => {
    const errors = watchErrors(page);
    const getShapes = await recordPageShapes(page);
    await page.goto('/c/shape-transition');
    await page.locator('#pages a[data-shape-link="star"]').click();
    await expect(page).toHaveURL(/\/c\/shape-transition\/next$/);
    await expect(page.locator('h1')).toHaveText('Grown from a link');
    await expect(page.locator('html')).not.toHaveAttribute('data-shape-vt', { timeout: 5000 });
    await expect(page.locator('#shape-page-style')).toHaveCount(0);

    await page.locator('[data-shape-back]').click();
    await expect(page).toHaveURL(/\/c\/shape-transition$/);
    await expect.poll(async () => (await getShapes()).length).toBe(2);
    await expect(page.locator('h1')).toHaveText('Shape transition');
    await expect(page.locator('html')).not.toHaveAttribute('data-shape-vt', { timeout: 5000 });
    await expect(page.locator('#shape-page-style')).toHaveCount(0);

    const shapes = await getShapes();
    expect(shapes.map((s) => s.dir)).toEqual(['grow', 'shrink']);
    expect(shapes[0].css).toContain('path(');
    // Forward again grows from the same link.
    await page.goForward();
    await expect(page).toHaveURL(/\/c\/shape-transition\/next$/);
    await expect.poll(async () => (await getShapes()).length).toBe(3);
    expect((await getShapes())[2].dir).toBe('grow');
    expect(errors).toEqual([]);
  });

  test.describe('reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('crossfades instead of growing shapes', async ({ page }) => {
      const errors = watchErrors(page);
      const getShapes = await recordPageShapes(page);
      await page.goto('/c/shape-transition');
      const sx = await mountedInView(page, '.sx');
      const detail = sx.locator('#project-2');
      await sx.locator('.sx-card').nth(1).click();
      await expect(detail).toBeFocused();
      expect(await clipOf(detail)).toBe('');
      await expect.poll(() => detail.evaluate((n) => (n as HTMLElement).style.opacity), { timeout: 1500 }).toBe('');
      await page.keyboard.press('Escape');
      await expect(sx.locator('.sx-card').nth(1)).toBeFocused({ timeout: 1500 });

      // Between pages it's the router's plain fade.
      await page.locator('#pages a[data-shape-link="circle"]').click();
      await expect(page).toHaveURL(/\/c\/shape-transition\/next$/);
      await expect(page.locator('h1')).toHaveText('Grown from a link');
      expect(await getShapes()).toEqual([]);
      expect(errors).toEqual([]);
    });
  });

  test('the cards, details, menu and theme panel are in the server HTML', async ({ request }) => {
    const html = await (await request.get('/c/shape-transition')).text();
    expect(html).toContain('Halden Ferries');
    expect(html).toContain('Posters and a programme for a week of open studios.');
    expect(html).toContain('Orbit Notes');
    expect(html).toContain('Three things to look for');
    expect(html).toContain('Grow into another page');
  });
});
