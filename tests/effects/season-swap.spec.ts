import { test, expect, type Locator, type Page } from '@playwright/test';
import { mountedInView, watchErrors } from '../helpers';

const PAGE = '/c/season-swap';

/** A CSS variable on the scene's root, as a number. */
const cssNum = (el: Locator, name: string) =>
  el.evaluate((node, n) => parseFloat(getComputedStyle(node).getPropertyValue(n)), name);

/** How much is drawn on the particle canvas (sum of alpha over a coarse grid). */
const inked = (el: Locator) =>
  el.locator('canvas.ss-particles').evaluate((c: HTMLCanvasElement) => {
    const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let sum = 0;
    for (let i = 3; i < data.length; i += 4 * 7) sum += data[i];
    return sum;
  });

/** Scroll the tall section to a share of its run. */
async function scrollYear(scene: Locator, p: number) {
  await scene.locator('.ss-track').evaluate((track, share) => {
    const rect = track.getBoundingClientRect();
    const top = rect.top + window.scrollY;
    window.scrollTo({ top: top + share * (rect.height - window.innerHeight), behavior: 'instant' });
  }, p);
}

/** Counts listeners on window and document that the page's own scripts added while recording. */
async function trackListeners(page: Page) {
  await page.addInitScript(() => {
    type Rec = { target: string; type: string; fn: unknown; capture: boolean; recorded: boolean };
    const records: Rec[] = [];
    let recording = false;
    const name = (t: EventTarget) => (t === window ? 'window' : t === document ? 'document' : '');
    const capture = (o: unknown) =>
      typeof o === 'boolean' ? o : !!(o as AddEventListenerOptions | undefined)?.capture;
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    EventTarget.prototype.addEventListener = function (type: string, fn: unknown, options?: unknown) {
      const target = name(this);
      const once = typeof options === 'object' && !!(options as AddEventListenerOptions | null)?.once;
      // Playwright's own listeners, and React's one per document, don't count.
      const ours = (new Error().stack ?? '').includes(location.origin);
      if (target && fn && !once && ours && type !== 'selectionchange') {
        const c = capture(options);
        if (!records.some((r) => r.target === target && r.type === type && r.fn === fn && r.capture === c)) {
          const rec = { target, type, fn, capture: c, recorded: recording };
          records.push(rec);
          (options as AddEventListenerOptions | undefined)?.signal?.addEventListener('abort', () => {
            const i = records.indexOf(rec);
            if (i >= 0) records.splice(i, 1);
          });
        }
      }
      return add.call(this, type, fn as EventListener, options as AddEventListenerOptions);
    };
    EventTarget.prototype.removeEventListener = function (type: string, fn: unknown, options?: unknown) {
      const target = name(this);
      if (target) {
        const c = capture(options);
        const i = records.findIndex((r) => r.target === target && r.type === type && r.fn === fn && r.capture === c);
        if (i >= 0) records.splice(i, 1);
      }
      return remove.call(this, type, fn as EventListener, options as EventListenerOptions);
    };
    Object.assign(window, {
      __record: (on: boolean) => (recording = on),
      __leaks: () => records.filter((r) => r.recorded).map((r) => `${r.target}:${r.type}`),
    });
  });
}

test.describe('season swap', () => {
  test('tabs: picking a season changes the scene over, snow settles in winter', async ({ page }) => {
    test.setTimeout(45_000);
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const scene = await mountedInView(page, '.ss--tabs');
    await expect(scene).toHaveAttribute('data-season', 'spring');
    await expect(scene.locator('.ss-stage svg')).toHaveAttribute('role', 'img');
    await expect(scene.locator('.ss-caption[data-for="spring"]')).toBeVisible();
    await expect(scene.locator('.ss-caption[data-for="winter"]')).toBeHidden();
    const canvas = scene.locator('canvas.ss-particles');
    await expect(canvas).toHaveAttribute('aria-hidden', 'true');
    // Petals drift down from the tree while it's on screen.
    await expect(scene).toHaveAttribute('data-running', '');
    await expect.poll(() => inked(scene)).toBeGreaterThan(0);

    await scene.getByRole('radio', { name: 'Winter' }).check();
    await expect(scene.locator('input[value="winter"]')).toBeChecked();
    await expect(scene).toHaveAttribute('data-season', 'winter');
    await expect(scene.locator('.ss-caption[data-for="winter"]')).toBeVisible();
    await expect(scene.locator('.ss-caption[data-for="spring"]')).toBeHidden();
    // A smooth change: part way through, between the two.
    await expect.poll(() => cssNum(scene, '--ss-w-winter')).toBeGreaterThan(0.05);
    await expect.poll(() => cssNum(scene, '--ss-w-winter')).toBeGreaterThan(0.999);
    expect(await cssNum(scene, '--ss-w-spring')).toBeLessThan(0.001);
    // Snow settles a few seconds after winter arrives.
    const early = await cssNum(scene, '--ss-snow');
    expect(early).toBeLessThan(0.9);
    await expect.poll(() => cssNum(scene, '--ss-snow'), { timeout: 10_000 }).toBeGreaterThan(0.99);

    // Arrow keys move between the tabs; the snow melts again.
    await scene.locator('input[value="winter"]').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(scene).toHaveAttribute('data-season', 'autumn');
    await expect(scene.locator('.ss-caption[data-for="autumn"]')).toBeVisible();
    await expect.poll(() => cssNum(scene, '--ss-snow')).toBeLessThan(0.8);

    // Off screen, the loop stops (once the ambience has faded out).
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await expect(scene).not.toHaveAttribute('data-running', '', { timeout: 8_000 });
    expect(errors).toEqual([]);
  });

  test('scroll: the year passes as the tall section scrolls by', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const scene = page.locator('.ss--scroll');
    await scene.locator('.ss-track').evaluate((n) => n.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await expect(scene).toHaveAttribute('data-mounted', '', { timeout: 10_000 });
    // The chapters are real text.
    await expect(scene.locator('.ss-chapter')).toHaveCount(4);
    for (const [p, season, month] of [
      [0.37, 'summer', 'July'],
      [0.62, 'autumn', 'October'],
      [0.9, 'winter', 'January'],
      [0.05, 'spring', 'March'],
    ] as const) {
      await scrollYear(scene, p);
      await expect(scene).toHaveAttribute('data-season', season);
      await expect(scene.locator('.ss-month')).toHaveText(month);
      await expect(scene.locator('.ss-sticky')).toBeInViewport();
    }
    // Part way between two seasons, the scene is a blend of both.
    await scrollYear(scene, 0.25);
    await expect
      .poll(async () => [await cssNum(scene, '--ss-w-spring'), await cssNum(scene, '--ss-w-summer')])
      .toEqual([expect.closeTo(0.5, 1), expect.closeTo(0.5, 1)]);
    expect(errors).toEqual([]);
  });

  test('card: hover or tap for the next season, arrow keys step back and forth', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const card = await mountedInView(page, '.ss--card', 0);
    const button = card.locator('button.ss-card');
    await expect(card).toHaveAttribute('data-season', 'autumn');
    await expect(card.locator('.ss-card-line[data-for="autumn"]')).toBeVisible();
    await expect(card).toContainText('Hollow Lane · Today');
    // Idle until someone uses it.
    await expect(card).not.toHaveAttribute('data-running', '');

    if (isMobile) {
      await button.tap();
      await expect(card).toHaveAttribute('data-season', 'winter');
      await button.tap();
      await expect(card).toHaveAttribute('data-season', 'spring');
    } else {
      await button.hover();
      await expect(card).toHaveAttribute('data-season', 'winter');
      await expect(card.locator('.ss-card-line[data-for="winter"]')).toBeVisible();
      await expect(card.locator('.ss-card-big').filter({ visible: true })).toHaveText('−2°');
      // A click straight after the hover doesn't skip a season.
      await button.click();
      await expect(card).toHaveAttribute('data-season', 'winter');
      await page.mouse.move(2, 2);
      await button.hover();
      await expect(card).toHaveAttribute('data-season', 'spring');
      await page.mouse.move(2, 2);

      await button.focus();
      await page.keyboard.press('ArrowLeft');
      await expect(card).toHaveAttribute('data-season', 'winter');
      await page.keyboard.press('ArrowRight');
      await expect(card).toHaveAttribute('data-season', 'spring');
      await page.keyboard.press('Enter');
      await expect(card).toHaveAttribute('data-season', 'summer');
    }
    await expect(card).toHaveAttribute('data-running', '');
    // A few seconds after the last change it settles and stops.
    await expect(card).not.toHaveAttribute('data-running', '', { timeout: 20_000 });
    expect(errors).toEqual([]);
  });

  test('reduced motion: quick crossfades, no particles, snow just there in winter', async ({ page }) => {
    const errors = watchErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(PAGE);
    const scene = await mountedInView(page, '.ss--tabs');
    await expect(scene).toHaveAttribute('data-motion', 'reduced');
    await expect(scene.locator('canvas.ss-particles')).toHaveCount(0);
    await expect(scene).not.toHaveAttribute('data-running', '');
    await scene.getByRole('radio', { name: 'Winter' }).check();
    await expect(scene).toHaveAttribute('data-season', 'winter');
    await expect.poll(() => cssNum(scene, '--ss-snow'), { timeout: 1_000 }).toBeGreaterThan(0.999);
    await expect(scene).not.toHaveAttribute('data-running', '');

    // The scroll section switches at each quarter.
    const year = page.locator('.ss--scroll');
    await year.locator('.ss-track').evaluate((n) => n.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await expect(year).toHaveAttribute('data-mounted', '', { timeout: 10_000 });
    await scrollYear(year, 0.62);
    await expect(year).toHaveAttribute('data-season', 'autumn');
    await expect.poll(() => cssNum(year, '--ss-w-autumn'), { timeout: 1_000 }).toBeGreaterThan(0.999);
    expect(errors).toEqual([]);
  });

  test('leaving the page removes its listeners and canvases', async ({ page }) => {
    const errors = watchErrors(page);
    await trackListeners(page);
    // With reduced motion the scroll section listens to scroll itself.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(PAGE);
    await page.evaluate(() => (window as unknown as { __record: (on: boolean) => void }).__record(true));
    await mountedInView(page, '.ss--tabs');
    const year = page.locator('.ss--scroll');
    await year.locator('.ss-track').evaluate((n) => n.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await expect(year).toHaveAttribute('data-mounted', '', { timeout: 10_000 });
    await mountedInView(page, '.ss--card', 1);
    await page.evaluate(() => (window as unknown as { __record: (on: boolean) => void }).__record(false));
    const live = await page.evaluate(() => (window as unknown as { __leaks: () => string[] }).__leaks());
    expect(live).toContain('window:scroll');

    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.locator('a.back').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('.ss')).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __leaks: () => string[] }).__leaks()))
      .toEqual([]);
    expect(errors).toEqual([]);
  });
});

test.describe('season swap without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the tabs still switch the scene and its caption', async ({ page }) => {
    await page.goto(PAGE);
    const scene = page.locator('.ss--tabs');
    await expect(scene.locator('.ss-caption[data-for="spring"]')).toBeVisible();
    expect(await cssNum(scene, '--ss-snow')).toBe(0);
    await scene.getByRole('radio', { name: 'Winter' }).check();
    await expect(scene.locator('.ss-caption[data-for="winter"]')).toBeVisible();
    await expect(scene.locator('.ss-caption[data-for="spring"]')).toBeHidden();
    expect(await cssNum(scene, '--ss-snow')).toBe(1);
    // The other variants are there too, in their first season.
    await expect(page.locator('.ss--scroll .ss-chapter').first()).toBeVisible();
    await expect(page.locator('.ss--card').first()).toContainText('Hollow Lane · Today');
  });
});
