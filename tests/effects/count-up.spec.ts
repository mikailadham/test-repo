import { test, expect, type Locator } from '@playwright/test';
import { mountedInView, scrollThrough, watchErrors } from '../helpers';

/** The visible text of a counter every frame for `ms` milliseconds. Start it before the action. */
const sampleText = (node: Locator, ms: number) =>
  node.evaluate(
    (el, ms) =>
      new Promise<string[]>((resolve) => {
        const out: string[] = [];
        const end = performance.now() + ms;
        const tick = () => {
          out.push(el.textContent ?? '');
          if (performance.now() < end) requestAnimationFrame(tick);
          else resolve(out);
        };
        tick();
      }),
    ms,
  );

/** Where each odometer wheel has stopped: its digits, or null while any wheel is between digits. */
const wheels = (num: Locator) =>
  num.locator('.cu-strip').evaluateAll((strips) => {
    const pos = strips.map((s) => {
      const m = /translateY\((-?[\d.]+)em\)/.exec((s as HTMLElement).style.transform);
      return -(m ? parseFloat(m[1]) : 0) / 1.15;
    });
    if (pos.some((p) => Math.abs(p - Math.round(p)) > 0.002)) return null;
    return pos.map((p) => Math.round(p) % 10).join('');
  });

const asNumber = (s: string) => Number(s.replace(/[^\d.]/g, ''));

test.describe('count-up', () => {
  test('the final values are in the server HTML', async ({ request }) => {
    const html = await (await request.get('/c/count-up')).text();
    for (const text of [
      '48,212 km',
      '12.4k',
      '1.9M',
      '98.6%',
      '04,812.6 km',
      '038,940 m',
      '8,240',
      '72%',
      '7.4 h',
      '18,402',
    ])
      expect(html).toContain(text);
  });

  test('a stats band counts up and lands on the value; screen readers only get the value', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/count-up');
    const band = await mountedInView(page, '.cu.year');
    const num = band.locator('.cu-num').first();
    await expect(num.locator('.cu-final')).toHaveText('48,212 km');
    const visual = num.locator('.cu-visual');
    await expect(visual).toHaveAttribute('aria-hidden', 'true');
    await expect(visual).toHaveText('48,212 km', { timeout: 6_000 });
    await expect(band.locator('.cu-num').nth(1).locator('.cu-visual')).toHaveText('12.4k');
    await expect(band.locator('.cu-num').nth(2).locator('.cu-visual')).toHaveText('1.9M');

    const samples = sampleText(visual, 2_800);
    await band.locator('.cu-replay').click();
    const all = (await samples).map(asNumber);
    // Starts again from low down (expo.out is already a few thousand in on the first frame)…
    const low = Math.min(...all);
    expect(low).toBeLessThan(10_000);
    // …then only ever goes up, and lands exactly.
    const values = all.slice(all.indexOf(low));
    for (let i = 1; i < values.length; i++) expect(values[i]).toBeGreaterThanOrEqual(values[i - 1]);
    await expect(visual).toHaveText('48,212 km');
    await expect(num.locator('.cu-final')).toHaveText('48,212 km');
    expect(errors).toEqual([]);
  });

  test('odometer wheels spin up and stop on the digits', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/count-up');
    const odo = await mountedInView(page, '.bike .cu');
    const nums = odo.locator('.cu-num');
    await expect(nums.first().locator('.cu-final')).toHaveText('04,812.6 km');
    await expect.poll(() => wheels(nums.nth(0)), { timeout: 8_000 }).toBe('048126');
    await expect.poll(() => wheels(nums.nth(1))).toBe('038940');
    await expect.poll(() => wheels(nums.nth(2))).toBe('312');
    await odo.locator('.cu-replay').click();
    await expect.poll(() => wheels(nums.nth(0))).not.toBe('048126');
    await expect.poll(() => wheels(nums.nth(0)), { timeout: 8_000 }).toBe('048126');
    expect(errors).toEqual([]);
  });

  test('progress rings fill while their number counts', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/count-up');
    const rings = await mountedInView(page, '.today .cu');
    const fill = rings.locator('.cu-ring-fill').first();
    const offset = () => fill.evaluate((el) => parseFloat(getComputedStyle(el).strokeDashoffset));
    await expect(rings.locator('.cu-visual').first()).toHaveText('8,240', { timeout: 6_000 });
    await expect.poll(offset).toBeCloseTo(1 - 0.824, 3);
    await rings.locator('.cu-replay').click();
    await expect.poll(offset).toBeGreaterThan(0.5); // emptied, then fills again
    await expect.poll(offset, { timeout: 6_000 }).toBeCloseTo(1 - 0.824, 3);
    expect(errors).toEqual([]);
  });

  test('live counters keep ticking up, only while on screen', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/count-up');
    const live = await mountedInView(page, '.cu.live');
    const finals = live.locator('.cu-final');
    const read = () => finals.allTextContents();
    await expect(finals.first()).toHaveText('18,402');
    await expect.poll(async () => asNumber((await read())[0]), { timeout: 12_000 }).toBeGreaterThan(18_402);

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(500);
    const away = await read();
    await page.waitForTimeout(4_000);
    expect(await read()).toEqual(away);

    await live.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expect.poll(async () => asNumber((await read())[0]), { timeout: 8_000 }).toBeGreaterThan(asNumber(away[0]));
    expect(errors).toEqual([]);
  });

  test('leaving the page cleans up', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await page.waitForTimeout(500);
    const before = await page.locator('[data-mounted]').count();
    await page.goto('/c/count-up');
    await scrollThrough(page);
    await page.click('.demo-foot a');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('[data-mounted]')).toHaveCount(before);
    await page.waitForTimeout(4_000); // live counters' timers would fire by now
    expect(errors).toEqual([]);
  });
});

test.describe('count-up, reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('shows the final values straight away; live counters still go up', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/count-up');
    const band = await mountedInView(page, '.cu.year');
    await expect(band).toHaveAttribute('data-reduced', '');
    await expect(band.locator('.cu-visual')).toHaveCount(0);
    await expect(band.locator('.cu-num').first()).toHaveText('48,212 km');
    await expect(band.locator('.cu-replay')).toBeHidden();

    const rings = await mountedInView(page, '.today .cu');
    const offset = await rings
      .locator('.cu-ring-fill')
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).strokeDashoffset));
    expect(offset).toBeCloseTo(1 - 0.824, 3);

    const live = await mountedInView(page, '.cu.live');
    const first = live.locator('.cu-num').first();
    await expect(first).toHaveText('18,402');
    await expect
      .poll(async () => asNumber((await first.textContent()) ?? ''), { timeout: 12_000 })
      .toBeGreaterThan(18_402);
    expect(errors).toEqual([]);
  });
});

test.describe('count-up without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the final values show', async ({ page }) => {
    await page.goto('/c/count-up');
    await expect(page.getByText('48,212 km')).toBeVisible();
    await expect(page.getByText('04,812.6 km')).toBeVisible();
    await expect(page.getByText('18,402')).toBeVisible();
  });
});
