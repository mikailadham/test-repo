import { test, expect, type Locator } from '@playwright/test';
import { mountedInView, scrollThrough, touchDrag, watchErrors } from '../helpers';

const PAGE = '/c/light-sweep';

/** Resolves true if the attribute shows up on the element within `ms`. Start it before the action. */
const sees = (el: Locator, name: string, ms = 2_000) =>
  el.evaluate(
    (n, [name, ms]) =>
      new Promise<boolean>((resolve) => {
        if (n.hasAttribute(name as string)) return resolve(true);
        const mo = new MutationObserver(() => {
          if (n.hasAttribute(name as string)) {
            mo.disconnect();
            resolve(true);
          }
        });
        mo.observe(n, { attributes: true });
        setTimeout(() => {
          mo.disconnect();
          resolve(false);
        }, ms as number);
      }),
    [name, ms] as const,
  );

const cssVar = (el: Locator, name: string) => el.evaluate((n, name) => n.style.getPropertyValue(name), name);
const num = async (el: Locator, name: string) => Number(await cssVar(el, name));

test.describe('light sweep', () => {
  test('the button shines when it comes into view, when pointed at, and every few seconds', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'Mouse hover');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const button = page.locator('a.ls--button');
    const onView = sees(button, 'data-sweeping', 3_000);
    await mountedInView(page, 'a.ls--button');
    expect(await onView).toBe(true);
    await expect(button.locator('.ls-band')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.getByRole('link', { name: 'Plan your visit' })).toBeVisible();
    await expect(button).not.toHaveAttribute('data-sweeping', '', { timeout: 2_000 });

    const onHover = sees(button, 'data-sweeping');
    await button.hover();
    expect(await onHover).toBe(true);
    await expect(button).not.toHaveAttribute('data-sweeping', '', { timeout: 2_000 });
    await page.mouse.move(2, 2);
    // On its own (every 4 s ± 15%).
    expect(await sees(button, 'data-sweeping', 6_000)).toBe(true);
    expect(errors).toEqual([]);
  });

  test('keyboard focus sweeps the button; the heading sweeps through its letters', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Keyboard');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const heading = await mountedInView(page, '.ls--heading');
    await expect(page.getByRole('heading', { name: 'Light catches the edges' })).toBeVisible();
    // The highlight is a gradient clipped to the text.
    expect(await heading.evaluate((n) => getComputedStyle(n).backgroundClip)).toBe('text');
    await page.waitForTimeout(1_800); // the sweep on coming into view is over
    const onHover = sees(heading, 'data-sweeping');
    await heading.hover();
    expect(await onHover).toBe(true);
    await page.mouse.move(2, 2);

    const glass = await mountedInView(page, 'button.ls--button');
    await page.waitForTimeout(1_500);
    await expect(glass).not.toHaveAttribute('data-sweeping', '');
    const onFocus = sees(glass, 'data-sweeping', 1_000);
    await page.locator('a.ls--button').focus();
    await page.keyboard.press('Tab');
    await expect(glass).toBeFocused();
    expect(await onFocus).toBe(true);
    expect(errors).toEqual([]);
  });

  test('the ticket tilts towards the pointer, its light follows, and it settles flat when left', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'Mouse hover');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const card = await mountedInView(page, '.ls--card');
    await expect(card.getByRole('heading', { name: 'Open Studio Day' })).toBeVisible();
    await expect(card.locator('.ls-holo')).toHaveAttribute('aria-hidden', 'true');
    await page.waitForTimeout(2_000); // the sweep on coming into view is over
    const ticket = card.locator('.ls-tilt');
    const box = (await ticket.boundingBox())!;

    // Top left: tilts that way, light up there.
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.1, { steps: 5 });
    await expect(card).toHaveAttribute('data-active', '');
    await expect.poll(() => num(card, '--ls-lit')).toBeGreaterThan(0.9);
    expect(await num(card, '--ls-x')).toBeLessThan(0.3);
    expect(parseFloat(await cssVar(card, '--ls-ry'))).toBeLessThan(-4);
    // Bottom right: the other way.
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.9, { steps: 8 });
    await expect.poll(() => num(card, '--ls-x')).toBeGreaterThan(0.75);
    expect(parseFloat(await cssVar(card, '--ls-ry'))).toBeGreaterThan(4);

    // Pointing beside the ticket does nothing.
    await page.mouse.move(box.x - 60, box.y + box.height / 2, { steps: 4 });
    await expect(card).not.toHaveAttribute('data-active', '');
    await expect.poll(() => num(card, '--ls-lit')).toBe(0);
    expect(await cssVar(card, '--ls-ry')).toBe('0.00deg');
    expect(errors).toEqual([]);
  });

  test('on a touch screen the ticket follows a finger, and a tap sweeps it', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Touch');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const card = await mountedInView(page, '.ls--card');
    await page.waitForTimeout(2_000);
    const box = (await card.locator('.ls-tilt').boundingBox())!;
    let lit = 0;
    const watch = card.evaluate(
      (n) =>
        new Promise<number>((resolve) => {
          let max = 0;
          const mo = new MutationObserver(() => (max = Math.max(max, Number(n.style.getPropertyValue('--ls-lit')))));
          mo.observe(n, { attributes: true, attributeFilter: ['style'] });
          setTimeout(() => (mo.disconnect(), resolve(max)), 1_500);
        }),
    );
    await touchDrag(page, { x: box.x + box.width * 0.15, y: box.y + box.height * 0.5 }, { x: box.width * 0.7, y: 0 });
    lit = await watch;
    expect(lit).toBeGreaterThan(0.5);
    // Let go: it settles.
    await expect.poll(() => num(card, '--ls-lit')).toBe(0);

    const swept = sees(card, 'data-sweeping');
    await card.locator('.ls-tilt').tap();
    expect(await swept).toBe(true);
    await expect(card).not.toHaveAttribute('data-sweeping', '', { timeout: 3_000 });
    expect(errors).toEqual([]);
  });

  test('on a touch screen a tap shines the button and sweeps the plaque', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Touch');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const glass = await mountedInView(page, 'button.ls--button');
    await expect(glass).not.toHaveAttribute('data-sweeping', '', { timeout: 3_000 });
    const shone = sees(glass, 'data-sweeping', 1_000);
    await glass.tap();
    expect(await shone).toBe(true);

    const plaque = await mountedInView(page, '.ls--plaque');
    await expect(plaque).not.toHaveAttribute('data-sweeping', '', { timeout: 4_000 });
    const swept = sees(plaque, 'data-sweeping', 1_000);
    await plaque.locator('.ls-plate').tap();
    expect(await swept).toBe(true);
    await expect(plaque).not.toHaveAttribute('data-sweeping', '', { timeout: 4_000 });
    expect(await num(plaque, '--ls-lit')).toBe(0);
    expect(errors).toEqual([]);
  });

  test('the plaque is brushed metal with a streak of light that follows the pointer', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Mouse hover');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const plaque = await mountedInView(page, '.ls--plaque');
    expect(await cssVar(plaque, '--ls-brush')).toMatch(/^url\("?data:image\/png/);
    await page.waitForTimeout(2_500);
    const plate = plaque.locator('.ls-plate');
    const box = (await plate.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2, { steps: 5 });
    await expect.poll(() => num(plaque, '--ls-x')).toBeCloseTo(0.3, 1);
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2, { steps: 5 });
    await expect.poll(() => num(plaque, '--ls-x')).toBeCloseTo(0.7, 1);
    await page.mouse.move(2, 2);
    await expect.poll(() => num(plaque, '--ls-lit')).toBe(0);
    expect(errors).toEqual([]);
  });

  test('the skeleton shimmers while the stories load, then shows them, and loads again on request', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const skeleton = page.locator('.ls--skeleton');
    // It's loading from the start, and stays so until it's seen.
    await expect(skeleton).toHaveAttribute('data-loading', '');
    await mountedInView(page, '.ls--skeleton');
    const feed = skeleton.locator('.ls-feed');
    const status = skeleton.locator('.ls-status');
    await expect(feed).toHaveAttribute('aria-busy', 'true');
    await expect(status).toHaveText('Loading stories…');
    await expect(skeleton.locator('.ls-skel')).toBeVisible();
    await expect(skeleton.locator('.ls-skel')).toHaveAttribute('aria-hidden', 'true');
    expect(
      await skeleton
        .locator('.ls-bone')
        .first()
        .evaluate((n) => getComputedStyle(n).animationName),
    ).toBe('ls-shimmer');
    await expect(feed).not.toBeVisible();

    await expect(skeleton).not.toHaveAttribute('data-loading', '', { timeout: 4_000 });
    await expect(status).toHaveText('Stories loaded.');
    await expect(feed).not.toHaveAttribute('aria-busy');
    await expect(skeleton.getByRole('heading', { name: 'Maps for walking slowly' })).toBeVisible();
    await expect(skeleton.locator('.ls-skel')).not.toBeVisible();

    const again = skeleton.getByRole('button', { name: 'Load again' });
    await again.click();
    await expect(skeleton).toHaveAttribute('data-loading', '');
    await expect(again).toBeDisabled();
    await expect(skeleton).not.toHaveAttribute('data-loading', '', { timeout: 4_000 });
    await expect(again).toBeEnabled();
    expect(errors).toEqual([]);
  });

  test('leaving the page cleans up', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await page.waitForTimeout(500);
    const before = await page.locator('[data-mounted]').count();
    await page.goto(PAGE);
    await scrollThrough(page);
    await mountedInView(page, '.ls--skeleton');
    await page.click('.demo-foot a');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('[data-mounted]')).toHaveCount(before);
    await expect(page.locator('.ls-band')).toHaveCount(0);
    await page.waitForTimeout(5_000); // past the intervals and the load: no timers left to fire
    expect(errors).toEqual([]);
  });
});

test.describe('light sweep, reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('a still highlight on everything: no sweeps, no tilt', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(PAGE);
    for (const sel of ['.ls--card', '.ls--heading', 'a.ls--button', '.ls--plaque', '.ls--skeleton']) {
      const el = await mountedInView(page, sel);
      await expect(el).toHaveAttribute('data-still', '');
      await expect(el).not.toHaveAttribute('data-live', '');
    }
    const card = page.locator('.ls--card');
    const vars = await card.getAttribute('style');
    expect(await num(card, '--ls-lit')).toBeGreaterThan(0);
    const button = page.locator('a.ls--button');
    const swept = sees(button, 'data-sweeping', 4_500);
    await card.locator('.ls-tilt').click();
    await button.hover();
    await button.click();
    expect(await swept).toBe(false);
    expect(await card.getAttribute('style')).toBe(vars);
    await expect(page.locator('[data-sweeping]')).toHaveCount(0);
    // The skeleton has no shimmer, but the stories still arrive.
    const skeleton = page.locator('.ls--skeleton');
    await skeleton.evaluate((n) => n.scrollIntoView());
    await expect(skeleton).not.toHaveAttribute('data-loading', '', { timeout: 4_000 });
    await skeleton.getByRole('button', { name: 'Load again' }).click();
    expect(
      await skeleton
        .locator('.ls-bone')
        .first()
        .evaluate((n) => getComputedStyle(n).animationName),
    ).toBe('none');
    expect(errors).toEqual([]);
  });
});

test.describe('light sweep without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the ticket, plaque and stories are all there to read', async ({ page }) => {
    await page.goto(PAGE);
    await expect(page.getByRole('heading', { name: 'Open Studio Day' })).toBeVisible();
    await expect(page.getByText('The Long Room')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'A room tuned for listening' })).toBeVisible();
    await expect(page.locator('.ls-reload')).toBeHidden();
  });
});
