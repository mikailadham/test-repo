import { test, expect, type Locator, type Page } from '@playwright/test';
import { disableWebGL, mountedInView, touchDrag, watchErrors } from '../helpers';

/** The ribbon's own readout: how far it has flowed (in videos or frames) and how much it twists. */
const readout = (vr: Locator) =>
  vr.evaluate((node) => ({
    flow: parseFloat((node as HTMLElement).style.getPropertyValue('--vr-flow')),
    twist: parseFloat((node as HTMLElement).style.getPropertyValue('--vr-twist')),
  }));

const videoState = (vr: Locator) =>
  vr.locator('video').evaluate((v: HTMLVideoElement) => ({ paused: v.paused, time: v.currentTime }));

/** Pixels of the element, as PNG bytes. */
const pixels = async (page: Page, vr: Locator) => {
  const box = (await vr.boundingBox())!;
  return page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, 700) } });
};

test.describe('video ribbon', () => {
  test('plays only while on screen, and scrolling makes it flow and twist', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/video-ribbon');
    const vr = await mountedInView(page, '.vr.hero');
    await expect(vr).toHaveAttribute('data-tier', 'webgl');
    await expect(vr).toHaveClass(/vr--gl/);
    await expect(vr.locator('canvas.gl-canvas')).toHaveCount(1);
    await expect(vr.locator('canvas.gl-canvas')).toHaveAttribute('aria-hidden', 'true');
    // The video plays: muted, inline, looping.
    await expect.poll(async () => (await videoState(vr)).time, { timeout: 10_000 }).toBeGreaterThan(0.2);
    await expect(vr).toHaveAttribute('data-state', 'playing');
    expect(await vr.locator('video').evaluate((v: HTMLVideoElement) => v.muted && v.loop)).toBe(true);

    // Scroll down past it: it flows on, and twists tighter the further through it you are.
    await expect.poll(async () => (await readout(vr)).flow).not.toBeNaN();
    const before = await readout(vr);
    await page.evaluate(() => window.scrollBy(0, 260));
    await expect.poll(async () => (await readout(vr)).twist).toBeGreaterThan(before.twist + 0.05);
    expect((await readout(vr)).flow).toBeGreaterThan(before.flow);

    // Scrolled right away, it stops playing.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(async () => (await videoState(vr)).paused).toBe(true);
    await expect(vr).toHaveAttribute('data-state', 'paused');
    // …and starts again when it's back.
    await vr.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await expect.poll(async () => (await videoState(vr)).paused).toBe(false);
    expect(errors).toEqual([]);
  });

  test('the button pauses the video and the flow, and plays them again', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/video-ribbon');
    const vr = await mountedInView(page, '.vr.film');
    const button = vr.locator('.vr-toggle');
    await expect(button).toBeVisible();
    await expect(button).toHaveText('Pause video');
    await expect(vr).toHaveAttribute('data-state', 'playing', { timeout: 10_000 });
    await button.click();
    await expect(vr).toHaveAttribute('data-state', 'paused');
    await expect(button).toHaveText('Play video');
    // Nothing moves while paused and the page is still.
    await page.waitForTimeout(400);
    const a = await readout(vr);
    await page.waitForTimeout(600);
    expect(await readout(vr)).toEqual(a);
    await button.click();
    await expect(vr).toHaveAttribute('data-state', 'playing');
    await expect(button).toHaveText('Pause video');
    await expect.poll(async () => (await readout(vr)).flow).toBeGreaterThan(a.flow);
    expect(errors).toEqual([]);
  });

  test('the pointer bends it, and it springs back when the pointer leaves', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Needs a mouse');
    const errors = watchErrors(page);
    await page.goto('/c/video-ribbon');
    const vr = await mountedInView(page, '.vr.divider');
    await expect(vr).toHaveClass(/vr--gl/);
    // Pause it, so only the pointer moves it.
    await vr.locator('.vr-toggle').click();
    await expect(vr).toHaveAttribute('data-state', 'paused');
    // Wait until it's at rest (pressing the button put the pointer over it, so it starts a little bent).
    await page.mouse.move(5, 5);
    let rest = await pixels(page, vr);
    await expect
      .poll(
        async () => {
          const now = await pixels(page, vr);
          const still = now.equals(rest);
          rest = now;
          return still;
        },
        { timeout: 10_000, intervals: [700] },
      )
      .toBe(true);
    const box = (await vr.boundingBox())!;
    for (let i = 0; i <= 10; i++) await page.mouse.move(box.x + box.width * (0.3 + i * 0.02), box.y + box.height / 2);
    await expect.poll(async () => (await pixels(page, vr)).equals(rest)).toBe(false);
    // Away again: it settles back to exactly where it was.
    await page.mouse.move(5, 5);
    await expect
      .poll(async () => (await pixels(page, vr)).equals(rest), { timeout: 10_000, intervals: [500] })
      .toBe(true);
    expect(errors).toEqual([]);
  });

  test('the ticker ring draws its front half above the heading', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/video-ribbon');
    const vr = await mountedInView(page, '.vr.ticker');
    await expect(vr).toHaveClass(/vr--gl/);
    const front = vr.locator('canvas.vr-front');
    await expect(front).toHaveAttribute('aria-hidden', 'true');
    // Above the heading, and something drawn on it (the bottom of the ring).
    const z = await vr.evaluate((node) => ({
      front: parseInt(getComputedStyle(node.querySelector('.vr-front')!).zIndex, 10),
      content: parseInt(getComputedStyle(node.querySelector('.vr-content')!).zIndex, 10),
    }));
    expect(z.front).toBeGreaterThan(z.content);
    await expect
      .poll(() =>
        front.evaluate((c: HTMLCanvasElement) => {
          const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
          let lit = 0;
          for (let i = 3; i < data.length; i += 4 * 97) if (data[i] > 200) lit++;
          return lit;
        }),
      )
      .toBeGreaterThan(20);
    expect(errors).toEqual([]);
  });

  test('a swipe over it still scrolls the page', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Touch');
    const errors = watchErrors(page);
    await page.goto('/c/video-ribbon');
    const vr = await mountedInView(page, '.vr.hero');
    await expect(vr).toHaveClass(/vr--gl/);
    const box = (await vr.boundingBox())!;
    const y = await page.evaluate(() => window.scrollY);
    await touchDrag(page, { x: box.x + box.width / 2, y: box.y + box.height * 0.6 }, { x: 0, y: -260 });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(y + 60);
    expect(errors).toEqual([]);
  });

  test('without WebGL it plays on a flat, skewed strip', async ({ page }) => {
    const errors = watchErrors(page);
    await disableWebGL(page);
    await page.goto('/c/video-ribbon');
    const vr = await mountedInView(page, '.vr.hero');
    await expect(vr).toHaveAttribute('data-tier', 'css');
    await expect(vr.locator('canvas')).toHaveCount(0);
    const strip = vr.locator('.vr-strip');
    await expect(strip).toHaveCSS('opacity', '1');
    expect(await strip.evaluate((s) => getComputedStyle(s).transform)).not.toBe('none');
    await expect.poll(async () => (await videoState(vr)).time, { timeout: 10_000 }).toBeGreaterThan(0.2);
    // The ticker has no front canvas either.
    await mountedInView(page, '.vr.ticker');
    await expect(page.locator('.vr.ticker canvas')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('reduced motion: a still ribbon on the poster, until Play is pressed', async ({ page }) => {
    const errors = watchErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/c/video-ribbon');
    const vr = await mountedInView(page, '.vr.hero');
    await expect(vr).toHaveClass(/vr--gl/);
    const button = vr.locator('.vr-toggle');
    await expect(button).toHaveText('Play video');
    await page.waitForTimeout(800);
    expect((await videoState(vr)).paused).toBe(true);
    // Scrolling doesn't move it.
    const a = await readout(vr);
    await page.evaluate(() => window.scrollBy(0, 200));
    await page.waitForTimeout(600);
    expect(await readout(vr)).toEqual(a);
    await button.click();
    await expect(vr).toHaveAttribute('data-state', 'playing', { timeout: 10_000 });
    await expect(button).toHaveText('Pause video');
    expect(errors).toEqual([]);
  });

  test('the headings are in the server HTML', async ({ request }) => {
    const html = await (await request.get('/c/video-ribbon')).text();
    expect(html).toContain('Stories that move like water.');
    expect(html).toContain('Now showing');
    expect(html).toContain('/media/video-ribbon/poster.webp');
  });
});
