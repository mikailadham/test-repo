import { test, expect, type Locator, type Page } from '@playwright/test';
import { mountedInView, scrollThrough, watchErrors } from '../helpers';

const PAGE = '/c/kinetic-typography';

const progress = async (line: Locator) => Number((await line.getAttribute('data-progress')) ?? -1);

/** Where each word sits, rounded to whole pixels. */
const positions = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return `${Math.round(r.left)},${Math.round(r.top)}`;
    }),
  );

test.describe('kinetic typography', () => {
  test('the manifesto plays out with the scroll, reads whole to screen readers, and undoes itself going back up', async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const block = await mountedInView(page, '.kt--scroll');
    await expect(block).toHaveAttribute('data-live', '');
    const line = block.locator('.kt-line').last();
    // The animated copy is hidden from assistive tech; a hidden copy of the whole line is read instead.
    await expect(line.locator('.kt-text')).toHaveAttribute('aria-hidden', 'true');
    await expect(line.locator('.kt-sr')).toHaveText('and split the work with you.');
    await expect(line).toHaveAttribute('data-act', 'split');
    await expect(line.locator('.kt-actor > .kt-w .kt-c')).toHaveCount(5);
    // "split" gets a top and a bottom half, drawn over it.
    await expect(line.locator('.kt-half')).toHaveCount(2);
    await expect(line.locator('.kt-half').first()).toHaveAttribute('aria-hidden', 'true');

    // Line at the bottom of the screen: not started. Scrolled up past the middle: done.
    await line.evaluate((n) => window.scrollTo(0, n.getBoundingClientRect().top + window.scrollY - innerHeight * 0.98));
    await page.waitForTimeout(1_200);
    expect(await progress(line)).toBeLessThan(0.1);
    await line.evaluate((n) => window.scrollTo(0, n.getBoundingClientRect().top + window.scrollY - innerHeight * 0.3));
    await expect.poll(() => progress(line)).toBe(1);
    // Every letter is back in place.
    await expect
      .poll(() => line.locator('.kt-c').evaluateAll((cs) => cs.every((c) => getComputedStyle(c).opacity === '1')))
      .toBe(true);
    // Back up: it runs backwards.
    await line.evaluate((n) => window.scrollTo(0, n.getBoundingClientRect().top + window.scrollY - innerHeight * 0.98));
    await expect.poll(() => progress(line)).toBeLessThan(0.1);
    expect(errors).toEqual([]);
  });

  test('the title sequence loops through its phrases, and pauses and plays', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const seq = await mountedInView(page, '.kt--sequence');
    await expect(seq).toHaveAttribute('data-playing', 'true');
    const toggle = seq.locator('.kt-toggle');
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveText('Pause');
    // It moves on from the first phrase.
    await expect.poll(async () => Number(await seq.getAttribute('data-phrase')), { timeout: 8_000 }).toBeGreaterThan(0);
    // Every phrase is in the page for screen readers, whatever is showing.
    await expect(seq.locator('.kt-sr')).toHaveCount(8);
    await expect(seq.locator('.kt-sr').nth(6)).toHaveText('Half Light');

    await toggle.click();
    await expect(toggle).toHaveText('Play');
    await expect(seq).toHaveAttribute('data-playing', 'false');
    const held = await seq.getAttribute('data-phrase');
    await page.waitForTimeout(2_500);
    await expect(seq).toHaveAttribute('data-phrase', held!);
    await toggle.click();
    await expect(toggle).toHaveText('Pause');
    await expect.poll(async () => seq.getAttribute('data-phrase'), { timeout: 8_000 }).not.toBe(held);
    expect(errors).toEqual([]);
  });

  test('words act when pointed at or tabbed to, and "heavy" moves none of its neighbours', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'Mouse and keyboard');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const list = await mountedInView(page, '.kt--hover');
    const words = list.locator('.kt-word');
    await expect(words).toHaveCount(8);
    await expect(words.nth(3)).toHaveAccessibleName('Heavy');

    const before = await positions(page, '.kt--hover .kt-word');
    await words.nth(3).hover();
    await expect(words.nth(3)).toHaveAttribute('data-acting', '');
    await page.waitForTimeout(250);
    const during = await positions(page, '.kt--hover .kt-word');
    // The words around it stay put while its weight changes (the list itself shakes as one).
    const others = (p: string[]) => p.filter((_, i) => i !== 3);
    const offsets = others(during).map((d, i) => {
      const [x1, y1] = others(before)[i].split(',').map(Number);
      const [x2, y2] = d.split(',').map(Number);
      return `${x2 - x1},${y2 - y1}`;
    });
    expect(new Set(offsets).size).toBe(1);
    await expect(words.nth(3)).not.toHaveAttribute('data-acting', '', { timeout: 4_000 });
    expect(await positions(page, '.kt--hover .kt-word')).toEqual(before);

    // Keyboard: focusing a word plays it.
    await page.mouse.move(2, 2);
    await words.nth(0).focus();
    await page.keyboard.press('Tab');
    await expect(words.nth(1)).toBeFocused();
    await expect(words.nth(1)).toHaveAttribute('data-acting', '');
    await expect(words.nth(1)).not.toHaveAttribute('data-acting', '', { timeout: 4_000 });
    expect(errors).toEqual([]);
  });

  test('a tap makes a word act on a touch screen', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Touch');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const list = await mountedInView(page, '.kt--hover');
    const fall = list.locator('.kt-word').nth(1);
    await fall.tap();
    await expect(fall).toHaveAttribute('data-acting', '');
    await expect(fall).not.toHaveAttribute('data-acting', '', { timeout: 4_000 });
    expect(errors).toEqual([]);
  });

  test('the marquee drifts, races and stretches with the scroll, and stops when paused', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const mq = await mountedInView(page, '.kt--marquee');
    const track = mq.locator('.kt-mq-track');
    // Copies fill the row; only the first is read.
    expect(await mq.locator('.kt-mq-clone').count()).toBeGreaterThan(0);
    await expect(mq.locator('.kt-mq-clone').first()).toHaveAttribute('aria-hidden', 'true');
    const t0 = await track.evaluate((n) => n.style.transform);
    await expect.poll(() => track.evaluate((n) => n.style.transform)).not.toBe(t0);

    // A fast scroll: speed and stretch rise, then fall away.
    const speeds: number[] = [];
    for (let i = 0; i < 8; i++) {
      await page.mouse.wheel(0, i % 2 ? -900 : 900);
      await page.waitForTimeout(40);
      speeds.push(Number(await mq.evaluate((n) => n.style.getPropertyValue('--kt-speed') || 0)));
    }
    expect(Math.max(...speeds)).toBeGreaterThan(0.05);
    await expect
      .poll(() => mq.evaluate((n) => Number(n.style.getPropertyValue('--kt-speed') || 0)), { timeout: 5_000 })
      .toBe(0);

    await mq.evaluate((n) => n.scrollIntoView({ block: 'center' }));
    const toggle = mq.locator('.kt-toggle');
    await toggle.click();
    await expect(toggle).toHaveText('Play');
    await expect(mq).toHaveAttribute('data-playing', 'false');
    // Once any scroll speed has died away, it stands still.
    await expect
      .poll(() => mq.evaluate((n) => Number(n.style.getPropertyValue('--kt-speed') || 0)), { timeout: 5_000 })
      .toBe(0);
    await page.waitForTimeout(100);
    const held = await track.evaluate((n) => n.style.transform);
    await page.waitForTimeout(600);
    expect(await track.evaluate((n) => n.style.transform)).toBe(held);
    await toggle.click();
    await expect.poll(() => track.evaluate((n) => n.style.transform)).not.toBe(held);
    expect(errors).toEqual([]);
  });

  test('leaving the page cleans up', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await page.waitForTimeout(500);
    const before = await page.locator('[data-mounted]').count();
    await page.goto(PAGE);
    await scrollThrough(page);
    await mountedInView(page, '.kt--marquee');
    await page.mouse.wheel(0, -800);
    await page.click('.demo-foot a');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('[data-mounted]')).toHaveCount(before);
    await expect(page.locator('.kt-mq-clone, .kt-sr, .kt-half')).toHaveCount(0);
    await page.waitForTimeout(1_000);
    expect(errors).toEqual([]);
  });
});

test.describe('kinetic typography, reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('plain, still, readable text: nothing is split or moved', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(PAGE);
    for (const sel of ['.kt--scroll', '.kt--sequence', '.kt--hover', '.kt--marquee']) {
      const block = await mountedInView(page, sel);
      await expect(block).toHaveAttribute('data-state', 'still');
      await expect(block).not.toHaveAttribute('data-live', '');
    }
    await expect(page.locator('.kt-c, .kt-sr, .kt-mq-clone')).toHaveCount(0);
    // Every phrase of the sequence shows at once, and there's nothing to pause.
    const phrases = page.locator('.kt--sequence .kt-line');
    await expect(phrases).toHaveCount(8);
    for (let i = 0; i < 8; i++) await expect(phrases.nth(i)).toBeVisible();
    await expect(page.locator('.kt-toggle')).toHaveCount(2);
    await expect(page.locator('.kt-toggle:visible')).toHaveCount(0);
    // A word does nothing when tapped or clicked.
    await page.locator('.kt-word').first().click();
    await expect(page.locator('[data-acting]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test.describe('kinetic typography without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('all the words are there to read', async ({ page }) => {
    await page.goto(PAGE);
    await expect(page.getByText('We stretch an idea until it holds.')).toBeVisible();
    await expect(page.getByText('Coming this autumn')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Heavy' })).toBeVisible();
    await expect(page.locator('.kt--marquee').getByText('Words that act')).toBeVisible();
  });
});
