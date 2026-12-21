import { test, expect, type Page } from '@playwright/test';
import { watchErrors } from '../helpers';

/** Design laws 11–20: each page's two screens load, work by keyboard, and do what the law is about. */

const SLUGS = [
  'similarity',
  'recognition-over-recall',
  'pareto',
  'occams-razor',
  'parkinsons-law',
  'uniform-connectedness',
  'active-user',
  'cognitive-load',
  'default-effect',
  'peak-end',
];
const SIDES = ['breaks', 'follows'] as const;

const app = (page: Page, side: (typeof SIDES)[number]) => page.locator(`[data-law-side="${side}"] .lb-app`);

async function open(page: Page, slug: string) {
  const errors = watchErrors(page);
  await page.goto(`/laws/${slug}`);
  for (const side of SIDES) await expect(app(page, side)).toHaveAttribute('data-mounted', '');
  return errors;
}

for (const slug of SLUGS) {
  test(`${slug}: both screens load with no errors and Tab reaches them`, async ({ page }) => {
    const errors = await open(page, slug);
    for (const side of SIDES) {
      const screen = app(page, side);
      await expect(screen).toBeVisible();
      // Start from the note above the screen, then Tab: the next stop is a control inside the app.
      await page.locator(`.side.${side} .side-note`).click();
      await page.keyboard.press('Tab');
      await expect
        .poll(() => screen.evaluate((el) => el.contains(document.activeElement)), { timeout: 2_000 })
        .toBe(true);
    }
    expect(errors).toEqual([]);
  });
}

test.describe('11 similarity', () => {
  for (const side of SIDES) {
    test(`${side}: Play, Save and the artist link work by keyboard`, async ({ page }) => {
      const errors = await open(page, 'similarity');
      const a = app(page, side);
      const play = a.locator('[data-play]');
      await play.focus();
      await page.keyboard.press('Enter');
      await expect(a).toHaveAttribute('data-playing', 'true');
      await expect(a.locator('[data-now]')).toBeVisible();
      await expect(play).toHaveText(/Pause/);
      await page.keyboard.press('Enter');
      await expect(a).toHaveAttribute('data-playing', 'false');

      const save = a.locator('[data-save]');
      await save.focus();
      await page.keyboard.press('Space');
      await expect(save).toHaveAttribute('aria-pressed', 'true');
      await expect(save).toHaveText(/Saved/);

      await a.locator('[data-artist]').focus();
      await page.keyboard.press('Enter');
      await expect(a.locator('[data-view="artist"]')).toBeVisible();
      await expect(a.locator('[data-view="artist"] .lb-title')).toBeFocused();
      await a.locator('[data-back]').click();
      await expect(a.locator('[data-view="album"]')).toBeVisible();
      await expect(a.locator('[data-artist]')).toBeFocused();
      expect(errors).toEqual([]);
    });
  }

  test('breaks: the tags look like the buttons but are not controls; follows: they look like labels', async ({
    page,
  }) => {
    await open(page, 'similarity');
    const pill = (side: 'breaks' | 'follows', sel: string) =>
      app(page, side)
        .locator(sel)
        .first()
        .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await pill('breaks', '.tags li')).toBe(await pill('breaks', '[data-play]'));
    expect(await pill('follows', '.tags li')).not.toBe(await pill('follows', '[data-play]'));
    for (const side of SIDES) await expect(app(page, side).locator('.tags button')).toHaveCount(0);
  });
});

test.describe('12 recognition over recall', () => {
  test('breaks: nothing to pick until you type; typing and Enter find the station', async ({ page }) => {
    const errors = await open(page, 'recognition-over-recall');
    const a = app(page, 'breaks');
    await expect(a.locator('.option:visible')).toHaveCount(0);
    await a.locator('[data-q]').focus();
    await page.keyboard.type('salt');
    await expect(a.locator('[data-matches] .option')).toHaveText(['Saltby Pier']);
    await page.keyboard.press('Enter');
    await expect(a.locator('[data-view="times"]')).toBeVisible();
    await expect(a.locator('[data-to]')).toHaveText('Saltby Pier');
    await a.locator('.train').first().focus();
    await page.keyboard.press('Enter');
    await expect(a.locator('[data-view="saved"]')).toBeVisible();
    await expect(a.locator('[data-saved-to]')).toHaveText('Saltby Pier');
    expect(errors).toEqual([]);
  });

  test('follows: recent trips are there to pick, by arrow keys, and a new trip joins them', async ({ page }) => {
    const errors = await open(page, 'recognition-over-recall');
    const a = app(page, 'follows');
    await expect(a.locator('[data-recent] .option')).toHaveCount(3);
    await a.locator('[data-q]').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(a.locator('[data-recent] .option').nth(1)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(a.locator('[data-to]')).toHaveText('Northmere Docks');
    await a.locator('.train').nth(1).click();
    await expect(a.locator('[data-view="saved"]')).toBeVisible();
    await a.locator('[data-again]').click();
    await expect(a.locator('[data-recent] .option').first()).toContainText('Northmere Docks');
    await expect(a.locator('[data-recent] .option').first()).toContainText('Just now');
    // Typing still filters, with the match marked.
    await a.locator('[data-q]').fill('north');
    await expect(a.locator('[data-matches] .option')).toHaveText(['Northmere Central', 'Northmere Docks']);
    await expect(a.locator('[data-start]')).toBeHidden();
    expect(errors).toEqual([]);
  });
});

test.describe('13 pareto', () => {
  test('breaks: sixteen equal tools; Light edits the photo from the keyboard', async ({ page }) => {
    const errors = await open(page, 'pareto');
    const a = app(page, 'breaks');
    await expect(a.locator('[data-tool]:visible')).toHaveCount(16);
    await a.locator('[data-tool="light"]').focus();
    await page.keyboard.press('Enter');
    await expect(a.locator('[data-slider-label]')).toHaveText('Light');
    const before = await a.locator('[data-img]').evaluate((img) => img.style.filter);
    await a.locator('[data-range]').focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
    await expect(a.locator('[data-value]')).toHaveText('10');
    expect(await a.locator('[data-img]').evaluate((img) => img.style.filter)).not.toBe(before);
    await expect(a.locator('[data-revert]')).toBeEnabled();
    await a.locator('[data-revert]').click();
    await expect(a).toHaveAttribute('data-edited', 'false');
    expect(errors).toEqual([]);
  });

  test('follows: three tools up front, the rest behind More (Escape closes it)', async ({ page }) => {
    const errors = await open(page, 'pareto');
    const a = app(page, 'follows');
    await expect(a.locator('[data-tool]:visible')).toHaveText(['Crop', 'Light', 'Filters']);
    const more = a.locator('[data-more]');
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await expect(a.locator('[data-more-sheet] [data-tool]')).toHaveCount(13);
    await expect(a.locator('[data-more-sheet] [data-tool]').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(a.locator('[data-more-sheet]')).toBeHidden();
    await expect(more).toBeFocused();

    await more.click();
    await a.locator('[data-more-sheet] [data-tool="vignette"]').click();
    await expect(a.locator('[data-more-sheet]')).toBeHidden();
    await expect(a.locator('[data-slider-label]')).toHaveText('Vignette');
    await expect(more).toContainText('Vignette');

    await a.locator('[data-tool="crop"]').click();
    await a.locator('[data-choice="square"]').click();
    await expect(a.locator('[data-frame]')).toHaveAttribute('data-crop', 'square');
    const box = (await a.locator('[data-frame]').boundingBox())!;
    expect(Math.abs(box.width - box.height)).toBeLessThan(2);
    expect(errors).toEqual([]);
  });
});

test.describe("14 Occam's razor", () => {
  test('breaks: the extra field is required, the extras all answer', async ({ page }) => {
    const errors = await open(page, 'occams-razor');
    const a = app(page, 'breaks');
    await a.locator('[data-dismiss]').click();
    await expect(a.locator('[data-banner]')).toBeHidden();
    await a.locator('[data-cookie]').first().click();
    await expect(a.locator('[data-cookies]')).toBeHidden();
    await a.locator('[data-input="email"]').fill('maya@example.com');
    await a.locator('[data-alt="link"]').click();
    await expect(a.locator('[data-note]')).toContainText('maya@example.com');
    await a.locator('[data-input="password"]').fill('pencil-case');
    await a.locator('[data-input="password"]').press('Enter');
    await expect(a.locator('[data-err="workspace"]')).toBeVisible();
    await expect(a.locator('[data-input="workspace"]')).toBeFocused();
    await page.keyboard.type('north-studio');
    await page.keyboard.press('Enter');
    await expect(a.locator('[data-view="in"]')).toBeVisible();
    await expect(a.locator('[data-who]')).toHaveText('Maya');
    expect(errors).toEqual([]);
  });

  test('follows: email, password, Enter', async ({ page }) => {
    const errors = await open(page, 'occams-razor');
    const a = app(page, 'follows');
    await a.locator('[data-input="email"]').focus();
    await page.keyboard.type('not-an-email');
    await page.keyboard.press('Enter');
    await expect(a.locator('[data-err="email"]')).toBeVisible();
    await a.locator('[data-input="email"]').fill('maya@example.com');
    await a.locator('[data-input="password"]').fill('pencil-case');
    await a.locator('[data-show]').click();
    await expect(a.locator('[data-input="password"]')).toHaveAttribute('type', 'text');
    await a.locator('[data-input="password"]').press('Enter');
    await expect(a.locator('[data-view="in"]')).toBeVisible();
    await a.locator('[data-out]').click();
    await expect(a.locator('[data-view="form"]')).toBeVisible();
    await expect(a.locator('[data-input="email"]')).toHaveValue('');
    expect(errors).toEqual([]);
  });
});

test.describe("15 Parkinson's law", () => {
  test('breaks: typed answers one at a time, each required', async ({ page }) => {
    const errors = await open(page, 'parkinsons-law');
    const a = app(page, 'breaks');
    await a.locator('[data-view="q1"] [data-next]').click();
    await expect(a.locator('[data-view="q1"] [data-error]')).toBeVisible();
    for (const [i, answer] of ['Calm and well paced.', 'A little warmer.', 'Yes, it fits after work.'].entries()) {
      const view = a.locator(`[data-view="q${i + 1}"]`);
      await view.locator('textarea').fill(answer);
      await view.locator('[data-next]').click();
    }
    await expect(a.locator('[data-view="done"]')).toBeVisible();
    await expect(a.locator('[data-took]')).toContainText(/That took \d+ (second|minute)/);
    expect(errors).toEqual([]);
  });

  test('follows: three questions answered by tapping, by keyboard', async ({ page }) => {
    const errors = await open(page, 'parkinsons-law');
    const a = app(page, 'follows');
    await expect(a.locator('[data-view="q1"]')).toContainText('Question 1 of 3');
    await a.locator('[data-option="Good"]').focus();
    await page.keyboard.press('Enter');
    await expect(a.locator('[data-view="q2"]')).toBeVisible();
    await a.locator('[data-option="Pace"]').focus();
    await page.keyboard.press('Space');
    await expect(a.locator('[data-option="Pace"]')).toHaveAttribute('aria-pressed', 'true');
    await a.locator('[data-view="q2"] [data-next]').focus();
    await page.keyboard.press('Enter');
    await expect(a.locator('[data-view="q3"]')).toBeVisible();
    await a.locator('[data-option="Yes"]').focus();
    await page.keyboard.press('Enter');
    await expect(a.locator('[data-view="done"]')).toBeVisible();
    await expect(a.locator('[data-took]')).toContainText('That took');
    await a.locator('[data-again]').click();
    await expect(a.locator('[data-view="q1"]')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('16 uniform connectedness', () => {
  for (const side of SIDES) {
    test(`${side}: ticking steps counts them, and all six finish the recipe`, async ({ page }) => {
      const errors = await open(page, 'uniform-connectedness');
      const a = app(page, side);
      const boxes = a.locator('[data-step]');
      await expect(boxes).toHaveCount(6);
      await boxes.first().focus();
      await page.keyboard.press('Space');
      await expect(a).toHaveAttribute('data-done', '1');
      await expect(a.locator('li').nth(1)).toHaveClass(/is-next/);
      for (let i = 1; i < 6; i++) await boxes.nth(i).check();
      await expect(a.locator('[data-finished]')).toBeVisible();
      await a.locator('[data-reset]').click();
      await expect(a).toHaveAttribute('data-done', '0');
      expect(errors).toEqual([]);
    });
  }

  test('follows: the line fills in behind each step done', async ({ page }) => {
    await open(page, 'uniform-connectedness');
    const a = app(page, 'follows');
    const fill = (i: number) =>
      a
        .locator('.step')
        .nth(i)
        .evaluate((el) => getComputedStyle(el, '::after').transform);
    expect(await fill(0)).toBe('matrix(1, 0, 0, 0, 0, 0)');
    await a.locator('[data-step]').first().check();
    await expect.poll(() => fill(0)).toBe('matrix(1, 0, 0, 1, 0, 0)');
    expect(await fill(1)).toBe('matrix(1, 0, 0, 0, 0, 0)');
  });
});

test.describe('17 paradox of the active user', () => {
  test('breaks: a five-screen tour first, then the app', async ({ page }) => {
    const errors = await open(page, 'active-user');
    const a = app(page, 'breaks');
    await expect(a.locator('[data-new]')).toBeHidden();
    const next = a.locator('[data-next]');
    await next.focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press('Enter');
    await expect(a).toHaveAttribute('data-slide', '4');
    await expect(next).toHaveText('Get started');
    await page.keyboard.press('Enter');
    await expect(a.locator('[data-new]')).toBeFocused();
    await page.keyboard.type('Stretch for five minutes');
    await page.keyboard.press('Enter');
    await expect(a.locator('.habit')).toHaveCount(1);
    await a.locator('[data-tick]').check();
    await expect(a.locator('[data-streak]')).toHaveText('1-day streak');
    expect(errors).toEqual([]);
  });

  test('follows: start straight away, with one hint at a time', async ({ page }) => {
    const errors = await open(page, 'active-user');
    const a = app(page, 'follows');
    const hint = a.locator('[data-hint]');
    await expect(a.locator('[data-new]')).toBeVisible();
    await expect(hint).toContainText('Start here');
    await a.locator('[data-new]').focus();
    await page.keyboard.type('Drink water');
    await page.keyboard.press('Enter');
    await expect(hint).toContainText('Tap the circle');
    await a.locator('[data-tick]').focus();
    await page.keyboard.press('Space');
    await expect(a.locator('[data-streak]')).toHaveText('1-day streak');
    await expect(hint).toContainText('1-day streak');
    await a.locator('[data-got]').click();
    await expect(hint).toBeHidden();
    expect(errors).toEqual([]);
  });
});

test.describe('18 cognitive load', () => {
  test('breaks: everything at once; a summary of every problem, then it sends', async ({ page }) => {
    const errors = await open(page, 'cognitive-load');
    const a = app(page, 'breaks');
    await a.getByRole('button', { name: 'Send request' }).click();
    await expect(a.locator('[data-summary]')).toBeVisible();
    await expect(a.locator('[data-summary-title]')).toHaveText('Fix 9 problems to send this:');
    await a.locator('[name="pet"]').fill('Biscuit');
    await a.locator('[name="kind"]').selectOption('Cat');
    await a.locator('[name="from"]').fill('2027-01-04');
    await a.locator('[name="to"]').fill('2027-01-07');
    await a.locator('[name="visits"]').selectOption('1');
    await a.locator('[name="medicine"]').selectOption('No');
    await a.locator('[name="feeding"]').fill('Half a pouch at 8 and 6.');
    await a.locator('[name="keys"]').selectOption('Meet in person');
    await a.locator('[name="phone"]').fill('01632 960123');
    await a.locator('[name="phone"]').press('Enter');
    await expect(a.locator('[data-view="sent"]')).toBeVisible();
    await expect(a.locator('[data-sent-summary]')).toContainText('Biscuit (cat)');
    expect(errors).toEqual([]);
  });

  test('follows: four short steps with defaults, by keyboard', async ({ page }) => {
    const errors = await open(page, 'cognitive-load');
    const a = app(page, 'follows');
    const pet = a.locator('[name="pet"]');
    await pet.focus();
    await page.keyboard.press('Enter');
    await expect(a.locator('[data-err="pet"]')).toBeVisible();
    await expect(pet).toBeFocused();
    await page.keyboard.type('Biscuit');
    await a.locator('[name="kind"][value="Cat"]').focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    await expect(a).toHaveAttribute('data-step', '1');
    // The dates and visits are filled in already.
    await expect(a.locator('[name="from"]')).not.toHaveValue('');
    await a.locator('[name="from"]').press('Enter');
    await expect(a).toHaveAttribute('data-step', '2');
    await expect(a.locator('[data-med-detail]')).toBeHidden();
    await a.locator('[name="feeding"]').fill('Half a pouch at 8 and 6.');
    await a.locator('[name="medicine"][value="No"]').press('Enter');
    await expect(a).toHaveAttribute('data-step', '3');
    await a.locator('[name="phone"]').fill('01632 960123');
    await a.locator('[name="phone"]').press('Enter');
    await expect(a.locator('[data-view="sent"]')).toBeVisible();
    await expect(a.locator('[data-sent-summary]')).toContainText('Biscuit (cat)');
    await expect(a.locator('[data-sent-summary]')).toContainText('one visit a day');
    expect(errors).toEqual([]);
  });
});

test.describe('19 default effect', () => {
  test('breaks: everything is shared unless you switch it off', async ({ page }) => {
    const errors = await open(page, 'default-effect');
    const a = app(page, 'breaks');
    await expect(a.locator('[data-switch="phone"]')).toBeChecked();
    await expect(a.locator('[data-switch="hideEnds"]')).not.toBeChecked();
    await a.locator('[data-continue]').click();
    await expect(a.locator('[data-shared-count]')).toHaveText('You’re sharing 5 things.');
    await expect(a.locator('[data-facts]')).toContainText('Anyone can see your runs');
    await expect(a.locator('[data-facts]')).toContainText('Two kinds of marketing email');
    await a.locator('[data-change]').click();
    await a.locator('[data-switch="ads"]').uncheck();
    await a.locator('[data-continue]').click();
    await expect(a.locator('[data-shared-count]')).toHaveText('You’re sharing 4 things.');
    expect(errors).toEqual([]);
  });

  test('follows: private by default; a switch opts in, by keyboard', async ({ page }) => {
    const errors = await open(page, 'default-effect');
    const a = app(page, 'follows');
    for (const key of ['phone', 'ads', 'partners', 'newsletter', 'offers'])
      await expect(a.locator(`[data-switch="${key}"]`)).not.toBeChecked();
    await expect(a.locator('[data-switch="hideEnds"]')).toBeChecked();
    const news = a.locator('[data-switch="newsletter"]');
    await news.focus();
    await page.keyboard.press('Space');
    await expect(news).toBeChecked();
    await a.locator('[data-continue]').focus();
    await page.keyboard.press('Enter');
    await expect(a.locator('[data-shared-count]')).toHaveText('You’re not sharing anything.');
    await expect(a.locator('[data-facts]')).toContainText('Only you can see your runs.');
    await expect(a.locator('[data-facts]')).toContainText('One kind of marketing email');
    expect(errors).toEqual([]);
  });
});

test.describe('20 peak-end', () => {
  for (const side of SIDES) {
    test(`${side}: book a table`, async ({ page }) => {
      const errors = await open(page, 'peak-end');
      const a = app(page, side);
      const name = a.locator('[data-name]');
      await name.fill('Sam Okafor');
      await name.press('Enter');
      await expect(a.locator('[data-err="time"]')).toBeVisible();
      await expect(a.locator('input[name="time"][value="19:00"]')).toBeDisabled();
      await a.locator('input[name="time"][value="19:30"]').focus();
      await page.keyboard.press('Space');
      await name.press('Enter');
      await expect(a).toHaveAttribute('data-booked', '19:30');
      const done = a.locator('[data-view="done"]');
      await expect(done).toBeVisible();
      if (side === 'breaks') {
        await expect(done).toHaveText(/Submitted\./);
        await a.locator('[data-again]').click();
        await expect(name).toHaveValue('');
      } else {
        await expect(done).toContainText('You’re booked, Sam!');
        await expect(a.locator('[data-when]')).toContainText('7:30 pm');
        await expect(done).toContainText('What happens next');
        await expect(a.locator('[data-ics]')).toHaveAttribute('href', /^blob:/);
        await a.locator('[data-again]').click();
        await expect(name).toHaveValue('Sam Okafor');
      }
      expect(errors).toEqual([]);
    });
  }

  test('reduced motion: the warm ending is there at once, without the burst', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 'peak-end');
    const a = app(page, 'follows');
    await a.locator('input[name="time"][value="18:30"]').check({ force: true });
    await a.locator('[data-name]').fill('Ada');
    await a.locator('[data-name]').press('Enter');
    await expect(a.locator('[data-view="done"]')).toBeVisible();
    expect(
      await a
        .locator('.bit')
        .first()
        .evaluate((el) => getComputedStyle(el).animationName),
    ).toBe('none');
  });
});

test('moving between law pages starts the new screens and stops the old ones', async ({ page }) => {
  const errors = await open(page, 'similarity');
  await app(page, 'breaks').locator('[data-play]').click();
  await page.locator('.pager a', { hasText: 'Recognition over recall' }).click();
  await expect(page).toHaveURL(/\/laws\/recognition-over-recall$/);
  for (const side of SIDES) await expect(app(page, side)).toHaveAttribute('data-mounted', '');
  await expect(page.locator('.lb-app[data-lb="similarity"]')).toHaveCount(0);
  await page.goBack();
  for (const side of SIDES) await expect(app(page, side)).toHaveAttribute('data-mounted', '');
  await expect(app(page, 'breaks')).not.toHaveAttribute('data-playing', 'true');
  expect(errors).toEqual([]);
});
