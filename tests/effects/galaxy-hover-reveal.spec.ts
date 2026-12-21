import { test, expect, type Locator, type Page } from '@playwright/test';
import { disableWebGL, mountedInView, watchErrors } from '../helpers';

const PAGE = '/c/galaxy-hover-reveal';

/** Pixels of an element, as PNG bytes. */
const pixels = async (page: Page, el: Locator) => {
  const box = (await el.boundingBox())!;
  return page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: box.height } });
};

async function hover(page: Page, el: Locator, fx = 0.5, fy = 0.5) {
  const box = (await el.boundingBox())!;
  await page.mouse.move(box.x + box.width * fx, box.y + box.height * fy, { steps: 6 });
}

/** Somewhere on the page that isn't one of the galaxies. */
async function moveAway(page: Page) {
  await page.mouse.move(2, 2, { steps: 4 });
}

/**
 * Counts listeners on window and document that the page's own scripts added while recording and
 * haven't removed since. (Playwright's own listeners, and React's one per document, don't count.)
 */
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

test.describe('galaxy hover reveal', () => {
  test('a card opens onto a moving galaxy under the cursor, then closes and gives the canvas back', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'Mouse hover');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const card = await mountedInView(page, 'a.card.gx', 1);
    await expect(card).toHaveAttribute('data-tier', 'webgl');
    await expect(card).toHaveAttribute('data-reveal', 'closed');
    // Nothing is drawn, and no context is held, until someone comes near.
    await expect(page.locator('.gx-layer canvas')).toHaveCount(0);
    const layer = card.locator('.gx-layer');
    await expect(layer).toHaveAttribute('aria-hidden', 'true');
    // The real content is in the page.
    await expect(card).toContainText('Blue Hour');

    const before = await pixels(page, card);
    await hover(page, card, 0.45, 0.5);
    await expect(card).toHaveAttribute('data-reveal', 'open');
    await expect(card).toHaveAttribute('data-active', '');
    await expect(card).toHaveClass(/gx--ready/);
    await expect(layer.locator('canvas')).toHaveCount(1);
    // Only the card under the pointer holds a canvas.
    await expect(page.locator('.gx-layer canvas')).toHaveCount(1);
    await expect.poll(async () => (await pixels(page, card)).equals(before)).toBe(false);
    // It keeps moving while open (turning, twinkling, following).
    const a = await pixels(page, card);
    await page.waitForTimeout(250);
    expect((await pixels(page, card)).equals(a)).toBe(false);

    // Moving to another card opens that one and closes this one.
    const next = page.locator('a.card.gx').nth(2);
    await hover(page, next);
    await expect(next).toHaveAttribute('data-reveal', 'open');
    await expect(card).toHaveAttribute('data-reveal', 'closed');

    await moveAway(page);
    await expect(next).toHaveAttribute('data-reveal', 'closed');
    // Closed: the loop stops, and a little later the canvas and its context go.
    await expect(next).not.toHaveAttribute('data-active', '');
    await expect(page.locator('.gx-layer canvas')).toHaveCount(0, { timeout: 8_000 });
    expect(errors).toEqual([]);
  });

  test('the headline shows the galaxy through its letters only', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Mouse hover');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const headline = await mountedInView(page, 'h2.gx');
    await expect(headline).toHaveAttribute('data-through', 'text');
    await expect(headline).toHaveText('Look up. There is more out there.');
    await expect(headline.locator('.gx-layer')).toHaveCSS('mix-blend-mode', 'multiply');
    await hover(page, headline, 0.3, 0.5);
    await expect(headline).toHaveAttribute('data-reveal', 'open');
    await expect(headline).toHaveClass(/gx--ready/);
    expect(errors).toEqual([]);
  });

  test('the button bursts open when pressed, and says what it did', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const button = await mountedInView(page, 'button.gx');
    if (isMobile) {
      const box = (await button.boundingBox())!;
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    } else await button.click();
    await expect(button).toHaveAttribute('data-reveal', 'full');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(button).toHaveText('You’re on the list');
    await expect(page.locator('.sky-status')).toHaveText('One letter a month, on the night of the new moon.');
    // The burst passes.
    await expect(button).not.toHaveAttribute('data-reveal', 'full', { timeout: 5_000 });
    expect(errors).toEqual([]);
  });

  test('touch: hold to look through at the finger, tap to open the whole card, tap again to follow it', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'Touch');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const held = await mountedInView(page, 'a.card.gx', 1);
    const box = (await held.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const at = [{ x: box.x + box.width * 0.4, y: box.y + box.height * 0.5, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at });
    await expect(held).toHaveAttribute('data-reveal', 'open');
    await expect(held).toHaveClass(/gx--ready/);
    await page.waitForTimeout(500);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    // A long press isn't a tap: it closes when the finger lifts, and doesn't follow the link.
    await expect(held).toHaveAttribute('data-reveal', 'closed');
    expect(page.url()).not.toContain('#');

    const card = await mountedInView(page, 'a.card.gx', 0);
    const tapCard = async () => {
      const b = (await card.boundingBox())!;
      await page.touchscreen.tap(b.x + b.width * 0.5, b.y + b.height * 0.5);
    };
    await tapCard();
    await expect(card).toHaveAttribute('data-reveal', 'full');
    await page.waitForTimeout(300);
    expect(page.url()).not.toContain('#');

    // A tap somewhere else closes it.
    const intro = page.locator('.intro .label').first();
    const ib = (await intro.boundingBox())!;
    await page.touchscreen.tap(ib.x + 10, ib.y + 10);
    await expect(card).not.toHaveAttribute('data-reveal', 'full');

    // Tap to open, tap again to follow the link.
    await tapCard();
    await expect(card).toHaveAttribute('data-reveal', 'full');
    await page.waitForTimeout(800);
    await tapCard();
    await expect.poll(() => page.url()).toContain('#galaxy-cards');
    expect(errors).toEqual([]);
  });

  test('keyboard: focus opens the whole card, Enter on the button bursts it', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Keyboard');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const cards = page.locator('a.card.gx');
    await mountedInView(page, 'a.card.gx', 0);
    await mountedInView(page, 'a.card.gx', 1);
    await cards.nth(0).focus();
    await expect(cards.nth(0)).toHaveAttribute('data-reveal', 'full');
    await page.keyboard.press('Tab');
    await expect(cards.nth(1)).toBeFocused();
    await expect(cards.nth(1)).toHaveAttribute('data-reveal', 'full');
    await expect(cards.nth(0)).not.toHaveAttribute('data-reveal', 'full');

    const button = await mountedInView(page, 'button.gx');
    await button.focus();
    await expect(button).toHaveAttribute('data-reveal', 'full');
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Space');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Tab');
    await expect(button).toHaveAttribute('data-reveal', 'closed');
    expect(errors).toEqual([]);
  });

  test('without WebGL it draws the galaxy on a 2D canvas', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await disableWebGL(page);
    await page.goto(PAGE);
    const card = await mountedInView(page, 'a.card.gx', 0);
    await expect(card).toHaveAttribute('data-tier', '2d');
    const box = (await card.boundingBox())!;
    if (isMobile) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: box.x + box.width * 0.5, y: box.y + box.height * 0.5, id: 1 }],
      });
      await expect(card).toHaveAttribute('data-reveal', 'open');
      await page.waitForTimeout(400);
      await expect(card.locator('canvas.gx-canvas')).toHaveCount(1);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    } else {
      await hover(page, card);
      await expect(card).toHaveAttribute('data-reveal', 'open');
      const canvas = card.locator('canvas.gx-canvas');
      await expect(canvas).toHaveCount(1);
      // Something is drawn where the pointer is, and nothing far from it.
      const lit = () =>
        canvas.evaluate((c: HTMLCanvasElement) => {
          const ctx = c.getContext('2d')!;
          const mid = ctx.getImageData(Math.floor(c.width / 2) - 20, Math.floor(c.height / 2) - 20, 40, 40).data;
          let sum = 0;
          for (let i = 3; i < mid.length; i += 4) sum += mid[i];
          return sum / (mid.length / 4);
        });
      await expect.poll(lit).toBeGreaterThan(100);
      await moveAway(page);
      await expect(card).toHaveAttribute('data-reveal', 'closed');
      await expect(canvas).toHaveCount(0, { timeout: 8_000 });
    }
    expect(errors).toEqual([]);
  });

  test('reduced motion: a still galaxy, revealed on hover', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Mouse hover');
    const errors = watchErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(PAGE);
    const card = await mountedInView(page, 'a.card.gx', 3);
    await expect(card).toHaveAttribute('data-motion', 'still');
    await hover(page, card);
    await expect(card).toHaveAttribute('data-reveal', 'open');
    await expect(card).toHaveClass(/gx--ready/);
    // Nothing drifts or twinkles while the pointer stays still: it settles on one picture.
    let last = await pixels(page, card);
    await expect
      .poll(async () => {
        await page.waitForTimeout(300);
        const now = await pixels(page, card);
        const same = now.equals(last);
        last = now;
        return same;
      })
      .toBe(true);
    expect(errors).toEqual([]);
  });

  test('leaving the page removes every listener and canvas', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Mouse hover');
    const errors = watchErrors(page);
    await trackListeners(page);
    await page.goto(PAGE);
    await page.evaluate(() => (window as unknown as { __record: (on: boolean) => void }).__record(true));
    const card = await mountedInView(page, 'a.card.gx', 0);
    await hover(page, card);
    await expect(card).toHaveClass(/gx--ready/);
    const button = await mountedInView(page, 'button.gx');
    await hover(page, button);
    await expect(button).toHaveClass(/gx--ready/);
    await page.evaluate(() => (window as unknown as { __record: (on: boolean) => void }).__record(false));
    // While mounted, each galaxy listens for taps elsewhere on the page.
    const live = await page.evaluate(() => (window as unknown as { __leaks: () => string[] }).__leaks());
    expect(live).toContain('document:pointerdown');

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('a.back').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('.gx')).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __leaks: () => string[] }).__leaks()))
      .toEqual([]);
    expect(errors).toEqual([]);
  });
});
