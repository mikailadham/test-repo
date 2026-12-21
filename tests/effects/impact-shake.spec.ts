import { test, expect, type Locator, type Page } from '@playwright/test';
import { mountedInView, watchErrors } from '../helpers';

interface ShakeRecord {
  maxX: number;
  maxY: number;
  start: number;
  end: number;
}

/** Record how far an element moves while it shakes, and for how long. */
const recordShake = (target: Locator) =>
  target.evaluate((node) => {
    const el = node as HTMLElement & { __shake?: ShakeRecord; __shakeObs?: MutationObserver };
    el.__shakeObs?.disconnect();
    const rec: ShakeRecord = { maxX: 0, maxY: 0, start: 0, end: 0 };
    el.__shake = rec;
    el.__shakeObs = new MutationObserver(() => {
      const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(el.style.transform);
      if (m) {
        rec.maxX = Math.max(rec.maxX, Math.abs(parseFloat(m[1])));
        rec.maxY = Math.max(rec.maxY, Math.abs(parseFloat(m[2])));
      }
      const shaking = el.hasAttribute('data-shaking');
      if (shaking && !rec.start) rec.start = performance.now();
      if (!shaking && rec.start && !rec.end) rec.end = performance.now();
    });
    el.__shakeObs.observe(el, { attributes: true, attributeFilter: ['style', 'data-shaking'] });
  });
const shakeOf = (target: Locator) =>
  target.evaluate((node) => (node as HTMLElement & { __shake: ShakeRecord }).__shake);

/** Wait until it has shaken and settled again. */
async function settled(target: Locator) {
  await expect.poll(async () => (await shakeOf(target)).end, { timeout: 5_000 }).toBeGreaterThan(0);
  await expect(target).not.toHaveAttribute('data-shaking');
  expect(await target.evaluate((n) => (n as HTMLElement).style.transform)).toBe('');
  return shakeOf(target);
}

async function press(page: Page, at: Locator, isMobile: boolean, fx = 0.5, fy = 0.5) {
  const box = (await at.boundingBox())!;
  const x = box.x + box.width * fx;
  const y = box.y + box.height * fy;
  if (isMobile) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

test.describe('impact shake', () => {
  test('stamp: a click stamps the page, which shakes and settles', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto('/c/impact-shake');
    const stamp = await mountedInView(page, '.is--stamp');
    await expect(stamp).toHaveAttribute('data-tier', 'live');
    const paper = stamp.locator('.is-paper');
    const marks = stamp.locator('.is-marks .is-mark');
    await expect(marks).toHaveCount(1); // one already on the page, from the server
    await recordShake(paper);
    await press(page, paper, isMobile, 0.7, 0.4);
    // The rubber stamp comes down…
    await expect(stamp.locator('.is-tool')).toHaveCount(1);
    // …the mark goes in, the page jolts up and down and settles, and the stamp lifts away.
    await expect(marks).toHaveCount(2);
    const s = await settled(paper);
    expect(s.maxY).toBeGreaterThan(2);
    expect(s.end - s.start).toBeLessThan(1_000);
    await expect(stamp.locator('.is-tool')).toHaveCount(0, { timeout: 3_000 });
    await expect(stamp.locator('.is-status')).toHaveText(/^Stamped: /);

    // The button stamps too (keyboard).
    await stamp.locator('.is-go').focus();
    await page.keyboard.press('Enter');
    await expect(marks).toHaveCount(3);
    await stamp.locator('.is-clear').click();
    await expect(marks).toHaveCount(0);
    await expect(stamp.locator('.is-status')).toHaveText('The page is clear.');
    expect(errors).toEqual([]);
  });

  test('drop: the heavier the thing, the harder the shelf shakes', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/impact-shake');
    const drop = await mountedInView(page, '.is--drop');
    const shelf = drop.locator('.is-shelf');
    const pot = drop.locator('[data-drop="pot"]');
    const paperback = drop.locator('[data-drop="paperback"]');

    await recordShake(shelf);
    await paperback.click();
    await expect(paperback).toHaveAttribute('aria-pressed', 'true');
    const light = await settled(shelf);
    await expect(drop.locator('.is-slot > *')).toHaveCount(1);

    await page.waitForTimeout(300);
    await recordShake(shelf);
    await pot.click();
    await expect(pot).toHaveAttribute('aria-pressed', 'true');
    await expect(paperback).toHaveAttribute('aria-pressed', 'false');
    const heavy = await settled(shelf);
    expect(heavy.maxY).toBeGreaterThan(light.maxY * 2);
    // The old one was lifted off.
    await expect(drop.locator('.is-slot > *')).toHaveCount(1);
    await expect(drop.locator('.is-status')).toHaveText('You dropped a cast-iron pot on the shelf.');
    // Neighbours hop and come back.
    await expect
      .poll(() =>
        drop.locator('.is-item').evaluateAll((n) => n.filter((e) => getComputedStyle(e).transform !== 'none').length),
      )
      .toBe(0);
    expect(errors).toEqual([]);
  });

  test('error: a wrong code shakes the field side to side and says why; the right one signs in', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/impact-shake');
    const form = await mountedInView(page, '.is--error');
    const field = form.locator('.is-field');
    const input = form.locator('input');
    const msg = form.locator('.is-msg');

    await recordShake(field);
    await input.fill('123456');
    await input.press('Enter');
    await expect(form).toHaveAttribute('data-state', 'wrong');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(msg).toHaveText("That code doesn't match. Check the message and try again.");
    const first = await settled(field);
    expect(first.maxX).toBeGreaterThan(3);
    expect(first.maxY).toBe(0); // side to side only
    // The field is selected again, ready to retype.
    expect(await input.evaluate((n: HTMLInputElement) => n.selectionEnd! - n.selectionStart!)).toBe(6);

    // Too short says so, and shakes harder.
    await recordShake(field);
    await input.fill('48');
    await form.locator('.is-submit').click();
    await expect(msg).toHaveText('The code has 6 digits. Check the message and try again.');
    const second = await settled(field);
    expect(second.maxX).toBeGreaterThan(first.maxX);

    await input.fill('482 913');
    await input.press('Enter');
    await expect(form).toHaveAttribute('data-state', 'right');
    await expect(input).toHaveAttribute('aria-invalid', 'false');
    expect(errors).toEqual([]);
  });

  test('hit: the panel is knocked about, in the direction and for as long as you choose', async ({
    page,
    isMobile,
  }) => {
    const errors = watchErrors(page);
    await page.goto('/c/impact-shake');
    const hit = await mountedInView(page, '.is--hit');
    const panel = hit.locator('.is-panel');
    const parts = panel.locator('[data-jolt]');

    // Every way, from a tap on the panel: loose parts follow.
    await recordShake(panel);
    await recordShake(parts.first());
    await press(page, panel, isMobile, 0.15, 0.2);
    await expect(hit).toHaveAttribute('data-hits', '1');
    const all = await settled(panel);
    expect(all.maxX).toBeGreaterThan(2);
    expect(all.maxY).toBeGreaterThan(2);
    expect((await shakeOf(parts.first())).start).toBeGreaterThan(all.start);
    await expect(panel.locator('.is-ring')).toHaveCount(0, { timeout: 3_000 });

    // Side to side, quick.
    await hit.locator('label', { hasText: 'Side to side' }).click();
    await hit.locator('label', { hasText: 'Quick' }).click();
    await recordShake(panel);
    await hit.locator('[data-hit="1.4"]').click();
    const quick = await settled(panel);
    expect(quick.maxY).toBe(0);
    expect(quick.maxX).toBeGreaterThan(5);
    expect(quick.end - quick.start).toBeLessThan(600);

    // Up and down, slow.
    await hit.locator('label', { hasText: 'Up and down' }).click();
    await hit.locator('label', { hasText: 'Slow' }).click();
    await recordShake(panel);
    await hit.locator('[data-hit="0.8"]').click();
    const slow = await settled(panel);
    expect(slow.maxY).toBeGreaterThan(slow.maxX);
    expect(slow.end - slow.start).toBeGreaterThan(900);
    await expect(hit).toHaveAttribute('data-hits', '3');
    expect(errors).toEqual([]);
  });

  test('leaving the page stops everything and removes what it added', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/impact-shake');
    const stamp = await mountedInView(page, '.is--stamp');
    await stamp.locator('.is-go').click();
    await expect(stamp.locator('.is-marks .is-mark')).toHaveCount(2);
    const drop = await mountedInView(page, '.is--drop');
    await drop.locator('[data-drop="dictionary"]').click();
    await mountedInView(page, '.is--error');
    const hit = await mountedInView(page, '.is--hit');
    await hit.locator('[data-hit="1.4"]').click();
    await page.evaluate(() => {
      (window as unknown as { __is: Element[] }).__is = [...document.querySelectorAll('.is')];
    });
    await page.locator('a.back').first().click();
    await expect(page).toHaveURL(/\/$/);
    const left = await page.evaluate(() =>
      (window as unknown as { __is: HTMLElement[] }).__is.map((el) => ({
        mounted: el.hasAttribute('data-mounted'),
        shaking: el.querySelectorAll('[data-shaking]').length,
        moved: [...el.querySelectorAll<HTMLElement>('.is-target, [data-jolt]')].filter((n) => n.style.transform).length,
        fx: [...el.querySelectorAll('.is-fx')].reduce((n, fx) => n + fx.childElementCount, 0),
        dropped: el.querySelector('.is-slot')?.childElementCount ?? 0,
        marks: el.querySelectorAll('.is-marks .is-mark').length,
      })),
    );
    expect(left).toHaveLength(4);
    for (const l of left) expect(l).toMatchObject({ mounted: false, shaking: 0, moved: 0, fx: 0, dropped: 0 });
    expect(left[0].marks).toBe(1); // the server-rendered stamp stays
    expect(errors).toEqual([]);
  });
});

test.describe('impact shake, reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('things appear in place without shaking', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto('/c/impact-shake');
    const stamp = await mountedInView(page, '.is--stamp');
    await expect(stamp).toHaveAttribute('data-tier', 'static');
    const paper = stamp.locator('.is-paper');
    await recordShake(paper);
    await press(page, paper, isMobile, 0.7, 0.4);
    // The mark is there at once, with no rubber stamp and no shake.
    await expect(stamp.locator('.is-marks .is-mark')).toHaveCount(2);
    await expect(stamp.locator('.is-tool')).toHaveCount(0);

    const drop = await mountedInView(page, '.is--drop');
    const shelf = drop.locator('.is-shelf');
    await recordShake(shelf);
    await drop.locator('[data-drop="pot"]').click();
    await expect(drop.locator('.is-slot > *')).toHaveCount(1);
    await expect(drop.locator('.is-status')).toHaveText('You dropped a cast-iron pot on the shelf.');

    const form = await mountedInView(page, '.is--error');
    const field = form.locator('.is-field');
    await recordShake(field);
    await form.locator('input').fill('111111');
    await form.locator('input').press('Enter');
    await expect(form).toHaveAttribute('data-state', 'wrong');

    const hit = await mountedInView(page, '.is--hit');
    const panel = hit.locator('.is-panel');
    await recordShake(panel);
    await hit.locator('[data-hit="1.4"]').click();
    await expect(hit).toHaveAttribute('data-hits', '1');

    await page.waitForTimeout(600);
    for (const t of [paper, shelf, field, panel])
      expect(await shakeOf(t)).toEqual({ maxX: 0, maxY: 0, start: 0, end: 0 });
    expect(errors).toEqual([]);
  });
});
