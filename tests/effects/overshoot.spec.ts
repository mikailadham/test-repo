import { test, expect, type Locator } from '@playwright/test';
import { mountedInView, scrollThrough, touchDrag, watchErrors } from '../helpers';

/**
 * Something about an element every frame for `ms` milliseconds: `x` is its transform's x translation,
 * `right` its right edge on screen. Start it before the action.
 */
const sample = (node: Locator, what: 'x' | 'right', ms: number) =>
  node.evaluate(
    (el, { what, ms }) =>
      new Promise<number[]>((resolve) => {
        const out: number[] = [];
        const end = performance.now() + ms;
        const tick = () => {
          if (what === 'right') out.push(el.getBoundingClientRect().right);
          else {
            const t = getComputedStyle(el).transform;
            out.push(t === 'none' ? 0 : new DOMMatrix(t).e);
          }
          if (performance.now() < end) requestAnimationFrame(tick);
          else resolve(out);
        };
        tick();
      }),
    { what, ms },
  );

const translateX = (node: Locator) =>
  node.evaluate((el) => {
    const t = getComputedStyle(el).transform;
    return t === 'none' ? 0 : new DOMMatrix(t).e;
  });

test.describe('overshoot', () => {
  test('the content is in the server HTML', async ({ request }) => {
    const html = await (await request.get('/c/overshoot')).text();
    for (const text of [
      'Do not disturb',
      'Lake loop',
      'Mira, Tomas, Ana and you.',
      'The Salt Road',
      'Damping ratio 0.34',
    ])
      expect(html).toContain(text);
  });

  test('a switch knob runs past the end and springs back', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/overshoot');
    const group = await mountedInView(page, '.os--toggle');
    const sw = group.getByRole('switch', { name: 'Do not disturb' });
    const knob = sw.locator('.os-knob');
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    const samples = sample(knob, 'x', 1_000);
    await sw.click();
    const xs = await samples;
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    const end = await translateX(knob);
    expect(end).toBeGreaterThan(10);
    expect(Math.max(...xs)).toBeGreaterThan(end + 1);
    // And back from the keyboard.
    await sw.focus();
    await page.keyboard.press('Space');
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => translateX(knob)).toBeCloseTo(0, 1);
    expect(errors).toEqual([]);
  });

  test('tabs: the underline overshoots the new tab; arrow keys move between tabs', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/overshoot');
    const tabs = await mountedInView(page, '.os--tabs');
    const ink = tabs.locator('.os-ink');
    const riders = tabs.getByRole('tab', { name: 'Riders' });
    await expect(tabs.getByRole('tabpanel')).toHaveCount(1); // the others are hidden
    await expect(tabs.getByRole('tabpanel')).toContainText('Lake loop');

    const samples = sample(ink, 'right', 1_200);
    await riders.click();
    const rights = await samples;
    await expect(riders).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.getByRole('tabpanel')).toContainText('Four going');
    const tabRight = (await riders.boundingBox())!;
    await expect
      .poll(async () => (await ink.boundingBox())!.x + (await ink.boundingBox())!.width)
      .toBeCloseTo(tabRight.x + tabRight.width, 0);
    expect(Math.max(...rights)).toBeGreaterThan(tabRight.x + tabRight.width + 1);

    await page.keyboard.press('ArrowLeft');
    const weather = tabs.getByRole('tab', { name: 'Weather' });
    await expect(weather).toBeFocused();
    await expect(weather).toHaveAttribute('aria-selected', 'true');
    await expect(weather).toHaveAttribute('tabindex', '0');
    await expect(riders).toHaveAttribute('tabindex', '-1');
    await page.keyboard.press('Home');
    await expect(tabs.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('End');
    await expect(riders).toHaveAttribute('aria-selected', 'true');
    expect(errors).toEqual([]);
  });

  test('the drawer slides in past its place, and closes with Escape', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/overshoot');
    const app = await mountedInView(page, '.os--drawer');
    const menu = app.locator('.os-menu');
    const drawer = app.locator('.os-drawer');
    await expect(drawer).toBeHidden();
    const samples = sample(drawer, 'x', 1_000);
    await menu.click();
    const xs = await samples;
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await expect(drawer).toBeVisible();
    expect(Math.max(...xs)).toBeGreaterThan(1); // past its resting place (0)
    await expect.poll(() => translateX(drawer)).toBeCloseTo(0, 0);
    await expect(app.locator('.os-close')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(drawer).toBeHidden();
    await expect(menu).toBeFocused();

    // Picking a page shows it and closes the drawer.
    await menu.click();
    await drawer.getByRole('link', { name: 'Finished' }).click();
    await expect(app.locator('.os-screen-title')).toHaveText('Finished');
    await expect(drawer.getByRole('link', { name: 'Finished' })).toHaveAttribute('aria-current', 'page');
    await expect(drawer).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('a thrown card springs back past its spot; the critically damped one does not', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto('/c/overshoot');
    const deck = await mountedInView(page, '.os--drag');
    const cards = deck.locator('.os-card');

    async function pull(card: Locator) {
      const box = (await card.boundingBox())!;
      const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const samples = sample(card, 'x', 1_800);
      if (isMobile) await touchDrag(page, from, { x: -90, y: 0 });
      else {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        for (let k = 1; k <= 12; k++) {
          await page.mouse.move(from.x - (k * 90) / 12, from.y);
          await page.waitForTimeout(16);
        }
        await page.mouse.up();
      }
      const xs = await samples;
      await expect.poll(() => translateX(card)).toBeCloseTo(0, 0);
      return xs;
    }

    const bouncy = await pull(cards.nth(0));
    expect(Math.min(...bouncy)).toBeLessThan(-30); // it followed the pull…
    expect(Math.max(...bouncy)).toBeGreaterThan(3); // …and went past its spot on the way back
    const none = await pull(cards.nth(2));
    expect(Math.min(...none)).toBeLessThan(-30);
    expect(Math.max(...none)).toBeLessThan(0.5);
    expect(errors).toEqual([]);
  });

  test('the arrow keys throw a card', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/overshoot');
    const deck = await mountedInView(page, '.os--drag');
    const card = deck.locator('.os-card').first();
    await card.focus();
    const samples = sample(card, 'x', 1_500);
    await page.keyboard.press('ArrowRight');
    expect(Math.max(...(await samples))).toBeGreaterThan(20);
    await expect.poll(() => translateX(card)).toBeCloseTo(0, 0);
    expect(errors).toEqual([]);
  });

  test('the graph follows the sliders, and No overshoot sets critical damping', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/overshoot');
    const lab = await mountedInView(page, '.os--graph');
    const curve = lab.locator('.os-curve-spring');
    const describe = lab.locator('.os-describe');
    /** How far the curve goes above the target line, in graph units. */
    const past = async () => {
      const d = (await curve.getAttribute('d'))!;
      const ys = [...d.matchAll(/[ML][\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
      const target = Number(await lab.locator('.os-target').getAttribute('y1'));
      return target - Math.min(...ys);
    };
    await expect(describe).toContainText('Damping ratio 0.34: goes 33% past');
    expect(await past()).toBeGreaterThan(20);

    await lab.locator('input[name="damping"]').fill('30');
    await expect(lab.locator('output').nth(1)).toHaveText('30');
    await expect(describe).toContainText('no overshoot');
    expect(await past()).toBeLessThan(0.5);

    await lab.locator('input[name="damping"]').fill('6');
    await expect(describe).toContainText('% past');
    await lab.getByRole('button', { name: 'No overshoot' }).click();
    await expect(lab.locator('input[name="damping"]')).toHaveValue('27'); // 2√180, rounded
    await expect(describe).toContainText('Damping ratio 1.01: no overshoot');

    // The sliders work from the keyboard, and Play runs the balls.
    await lab.locator('input[name="stiffness"]').focus();
    await page.keyboard.press('ArrowRight');
    await expect(lab.locator('output').first()).toHaveText('190');
    const ball = lab.locator('.os-lane[data-curve="spring"]');
    const lane = () => ball.evaluate((el) => parseFloat((el as HTMLElement).style.getPropertyValue('--x')));
    await lab.getByRole('button', { name: 'Play' }).click();
    await expect.poll(lane).toBeLessThan(0.9);
    await expect.poll(lane, { timeout: 5_000 }).toBeCloseTo(1, 2);
    expect(errors).toEqual([]);
  });

  test('leaving the page cleans up', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await page.waitForTimeout(500);
    const before = await page.locator('[data-mounted]').count();
    await page.goto('/c/overshoot');
    await scrollThrough(page);
    const app = await mountedInView(page, '.os--drawer');
    await app.locator('.os-menu').click();
    await page.click('.demo-foot a');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('[data-mounted]')).toHaveCount(before);
    expect(errors).toEqual([]);
  });
});

test.describe('overshoot, reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('quick and critically damped: nothing goes past', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/overshoot');
    const group = await mountedInView(page, '.os--toggle');
    await expect(group).toHaveAttribute('data-reduced', '');
    const sw = group.getByRole('switch', { name: 'Do not disturb' });
    const knob = sw.locator('.os-knob');
    const samples = sample(knob, 'x', 600);
    await sw.click();
    const xs = await samples;
    const end = await translateX(knob);
    expect(end).toBeGreaterThan(10);
    expect(Math.max(...xs)).toBeLessThanOrEqual(end + 0.05);

    const app = await mountedInView(page, '.os--drawer');
    const drawer = app.locator('.os-drawer');
    const opening = sample(drawer, 'x', 600);
    await app.locator('.os-menu').click();
    expect(Math.max(...(await opening))).toBeLessThanOrEqual(0.05);

    // The graph shows the end of the run straight away.
    const lab = await mountedInView(page, '.os--graph');
    await lab.getByRole('button', { name: 'Play' }).click();
    const x = await lab
      .locator('.os-lane[data-curve="spring"]')
      .evaluate((el) => parseFloat((el as HTMLElement).style.getPropertyValue('--x')));
    expect(x).toBeCloseTo(1, 2);
    expect(errors).toEqual([]);
  });
});

test.describe('overshoot without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('every tab panel and the menu show', async ({ page }) => {
    await page.goto('/c/overshoot');
    await expect(page.getByText('Lake loop')).toBeVisible();
    await expect(page.getByText('Four going')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Want to read' })).toBeVisible();
    await expect(page.getByText('Damping ratio 0.34')).toBeVisible();
  });
});
