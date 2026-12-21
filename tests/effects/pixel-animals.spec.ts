import { test, expect, type Locator, type Page } from '@playwright/test';
import { mountedInView, touchDrag, watchErrors } from '../helpers';

const num = async (sea: Locator, key: string) => parseInt((await sea.getAttribute(`data-${key}`)) ?? 'NaN', 10);

/** Pixels of the element, as PNG bytes. */
const pixels = async (page: Page, sea: Locator) => {
  const box = (await sea.boundingBox())!;
  return page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, 600) } });
};

test.describe('pixel animals', () => {
  test('swims on a crisp pixel grid while on screen, and stops off screen', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto('/c/pixel-animals');
    const sea = await mountedInView(page, '.ps.hero');
    await expect(sea).toHaveAttribute('data-running', 'true');
    const canvas = sea.locator('canvas.ps-canvas');
    await expect(canvas).toHaveAttribute('aria-hidden', 'true');
    await expect(canvas).toHaveCSS('image-rendering', 'pixelated');
    // Each art pixel is a whole number of device pixels.
    const scale = await canvas.evaluate(
      (c: HTMLCanvasElement) => (parseFloat(c.style.width) / c.width) * window.devicePixelRatio,
    );
    expect(Math.abs(scale - Math.round(scale))).toBeLessThan(1e-3);
    expect(Math.round(scale)).toBeGreaterThanOrEqual(3);

    // Every creature asked for on a desktop; fewer, and no more than the cap, on a phone.
    const count = await num(sea, 'creatures');
    if (isMobile) {
      expect(count).toBeLessThanOrEqual(22);
      expect(count).toBeLessThan(31);
    } else expect(count).toBe(31);

    // It moves.
    const a = await pixels(page, sea);
    await expect.poll(async () => (await pixels(page, sea)).equals(a)).toBe(false);

    // Off screen it stops.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(sea).toHaveAttribute('data-running', 'false');
    await sea.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await expect(sea).toHaveAttribute('data-running', 'true');
    expect(errors).toEqual([]);
  });

  test('the Feed button drops food, and the fish eat it', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/pixel-animals');
    const sea = await mountedInView(page, '.ps.tank');
    const feed = sea.locator('.ps-feed');
    await expect(feed).toBeVisible();
    await expect(feed).toHaveText('Feed');
    await feed.click();
    await expect.poll(() => num(sea, 'food')).toBeGreaterThan(0);
    // One handful (3–5 pieces): pressing the button isn't also a click in the water.
    expect(await num(sea, 'food')).toBeLessThanOrEqual(5);
    await expect(sea.locator('.ps-status')).toHaveText('Food dropped.');
    await expect.poll(() => num(sea, 'eaten'), { timeout: 20_000 }).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('the keyboard can feed them too', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Keyboard');
    await page.goto('/c/pixel-animals');
    const sea = await mountedInView(page, '.ps.night');
    await sea.locator('.ps-feed').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => num(sea, 'food')).toBeGreaterThan(0);
    await page.keyboard.press('Space');
    await expect.poll(() => num(sea, 'food')).toBeGreaterThan(5);
  });

  test('a click in the water drops food where you clicked', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto('/c/pixel-animals');
    const sea = await mountedInView(page, '.ps.hero');
    const box = (await sea.boundingBox())!;
    const at = { x: box.x + box.width * 0.7, y: box.y + box.height * 0.6 };
    if (isMobile) await page.touchscreen.tap(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
    await expect.poll(() => num(sea, 'food')).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('the fish scatter from the cursor', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Mouse; the next test covers touch');
    const errors = watchErrors(page);
    await page.goto('/c/pixel-animals');
    const sea = await mountedInView(page, '.ps.hero');
    const box = (await sea.boundingBox())!;
    expect(await num(sea, 'scared')).toBe(0);
    // Sweep quickly back and forth through the water.
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i <= 20; i++) {
        const k = pass % 2 ? 1 - i / 20 : i / 20;
        await page.mouse.move(box.x + box.width * (0.05 + 0.9 * k), box.y + box.height * (0.25 + 0.12 * pass));
      }
    }
    await expect.poll(() => num(sea, 'scared')).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('a finger dragged through the water scatters them', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Touch');
    const errors = watchErrors(page);
    await page.goto('/c/pixel-animals');
    const sea = await mountedInView(page, '.ps.hero');
    const box = (await sea.boundingBox())!;
    // Sweeps across the water at several depths (the fish keep below the words at the top).
    for (let pass = 0; pass < 4; pass++) {
      await touchDrag(
        page,
        { x: box.x + 10, y: box.y + box.height * (0.3 + pass * 0.15) },
        { x: box.width - 20, y: 0 },
        16,
      );
    }
    await expect.poll(() => num(sea, 'scared')).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });

  test('an up-and-down swipe over the sea still scrolls the page', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Touch');
    const errors = watchErrors(page);
    await page.goto('/c/pixel-animals');
    const sea = await mountedInView(page, '.ps.hero');
    const box = (await sea.boundingBox())!;
    const y = await page.evaluate(() => window.scrollY);
    await touchDrag(page, { x: box.x + box.width / 2, y: box.y + box.height * 0.6 }, { x: 0, y: -260 });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(y + 60);
    expect(errors).toEqual([]);
  });

  test('reduced motion: placed and still, and Feed shows them fed', async ({ page }) => {
    const errors = watchErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/c/pixel-animals');
    const sea = await mountedInView(page, '.ps.tank');
    await expect(sea).toHaveAttribute('data-running', 'false');
    await page.waitForTimeout(300);
    const a = await pixels(page, sea);
    await page.waitForTimeout(800);
    expect((await pixels(page, sea)).equals(a)).toBe(true);
    await sea.locator('.ps-feed').click();
    await expect.poll(() => num(sea, 'eaten')).toBeGreaterThan(0);
    await expect(sea).toHaveAttribute('data-running', 'false');
    expect((await pixels(page, sea)).equals(a)).toBe(false);
    expect(errors).toEqual([]);
  });

  test('the copy is in the server HTML', async ({ request }) => {
    const html = await (await request.get('/c/pixel-animals')).text();
    expect(html).toContain('Down where it');
    expect(html).toContain('Lit by its own jellyfish.');
    expect(html).toContain('Office tank');
  });
});
