import { test, expect, type Locator, type Page } from '@playwright/test';
import { watchErrors } from '../helpers';

/**
 * Design laws 1–10 (laws-a). Each page has the same small app twice, one breaking the law and one following
 * it, under a task strip ("Try …"). For every page: it loads with no console errors, both screens mount, Tab
 * reaches into each, the task can be done on each side by pointer and by keyboard alone, and Start over puts
 * the screen back.
 */

type Side = 'breaks' | 'follows';
const SIDES: Side[] = ['breaks', 'follows'];

/** One way of operating the page: with a pointer, or with the keyboard only (focus, Enter, Space, typing). */
class Hands {
  constructor(
    readonly page: Page,
    readonly keys: boolean,
  ) {}

  async press(target: Locator) {
    if (!this.keys) return target.click();
    await target.focus();
    await this.page.keyboard.press('Enter');
  }

  /** Tick a checkbox or radio (or flip a switch). */
  async tick(target: Locator) {
    if (!this.keys) return target.click();
    await target.focus();
    await this.page.keyboard.press('Space');
  }

  async type(target: Locator, text: string) {
    if (!this.keys) return target.fill(text);
    await target.focus();
    await this.page.keyboard.press('ControlOrMeta+A');
    await this.page.keyboard.type(text);
  }

  /** A date field, given as YYYY-MM-DD. By keyboard it's typed the way the en-US field reads: MMDDYYYY. */
  async date(target: Locator, iso: string) {
    if (!this.keys) return target.fill(iso);
    const [y, m, d] = iso.split('-');
    await target.focus();
    await this.page.keyboard.type(`${m}${d}${y}`);
  }
}

const screenOf = (page: Page, side: Side) => page.locator(`[data-law-side="${side}"] [data-la-screen]`);

async function open(page: Page, slug: string) {
  await page.goto(`/laws/${slug}`);
  for (const side of SIDES) await expect(screenOf(page, side)).toHaveAttribute('data-mounted', '');
}

async function expectDone(page: Page, side: Side, note?: RegExp) {
  const screen = screenOf(page, side);
  await expect(screen).toHaveAttribute('data-done', '');
  await expect(screen.locator('[data-la-status]')).toHaveText(/^Done in \d+ s/);
  if (note) await expect(screen.locator('[data-la-status]')).toHaveText(note);
}

/** Each law: what doing its task looks like, on one side. */
const drivers: Record<string, (s: Locator, h: Hands, side: Side, page: Page) => Promise<void>> = {
  'aesthetic-usability': async (s, h, side, page) => {
    await h.press(s.getByRole('button', { name: 'Continue' }));
    await expect(s.getByText('Enter your name.')).toBeVisible();
    await h.type(s.getByLabel('Name', { exact: true }), 'Sam Reed');
    await expect(s.getByText('Enter your name.')).toBeHidden();
    await h.type(s.getByLabel('Email', { exact: true }), 'sam@mail.com');
    await h.type(s.getByLabel('Password', { exact: true }), 'wrenwren8');
    await h.press(s.getByRole('button', { name: 'Continue' }));
    await expect(s.getByRole('heading', { name: 'Your birding' })).toBeFocused();
    await h.type(s.getByLabel('Where do you watch birds most?'), 'Fenby Marsh');
    await h.press(s.getByRole('button', { name: 'Create account' }));
    await expect(s.getByRole('heading', { name: 'Welcome, Sam' })).toBeVisible();
    await expectDone(page, side);
  },

  proximity: async (s, h, side, page) => {
    await h.press(s.getByRole('button', { name: 'Create trip' }));
    await expect(s.getByText('Give the trip a name.')).toBeVisible();
    await h.type(s.getByLabel('Trip name'), 'Coast weekend');
    await h.type(s.getByLabel('Destination'), 'Saltmere');
    await h.date(s.getByLabel('Leave on'), '2027-03-12');
    await h.date(s.getByLabel('Back on'), '2027-03-10');
    await h.press(s.getByRole('button', { name: 'Create trip' }));
    await expect(s.getByText('Must be after the day you leave.')).toBeVisible();
    await h.date(s.getByLabel('Back on'), '2027-03-15');
    await h.press(s.getByRole('button', { name: 'More adults' }));
    await h.press(s.getByRole('button', { name: 'More children' }));
    await h.press(s.getByRole('button', { name: 'Create trip' }));
    await expect(s.getByText('2 adults, 1 child')).toBeVisible();
    await expect(s.getByText('12 Mar 2027 to 15 Mar 2027')).toBeVisible();
    await expectDone(page, side);
  },

  'von-restorff': async (s, h, side, page) => {
    await h.press(s.getByRole('button', { name: 'Newest first' }));
    await expect(s.getByRole('button', { name: 'Oldest first' })).toBeVisible();
    await h.press(s.getByRole('button', { name: 'Slideshow' }));
    await expect(s.getByRole('dialog', { name: 'Slideshow' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(s.getByRole('dialog', { name: 'Slideshow' })).toBeHidden();
    await h.press(s.getByRole('button', { name: 'Favourites' }));
    await expect(s.locator('.lwa-vr-tile:visible')).toHaveCount(2);
    await h.press(s.getByRole('button', { name: 'Favourites' }));
    await h.press(s.getByRole('button', { name: 'Add photo' }));
    await h.press(s.getByRole('button', { name: 'Back up 4' }));
    await expect(s.getByRole('button', { name: 'Backed up' })).toBeDisabled({ timeout: 5_000 });
    await expect(s.getByText('not backed up')).toBeHidden();
    await expectDone(page, side);
  },

  zeigarnik: async (s, h, side, page) => {
    if (side === 'breaks') {
      await h.press(s.getByRole('button', { name: 'Continue' }));
      await expect(s.getByText('Choose a picture first.')).toBeVisible();
      await h.tick(s.getByRole('radio', { name: 'Moss' }));
      await h.press(s.getByRole('button', { name: 'Continue' }));
      await expect(s.getByRole('heading', { name: 'Set a weekly goal' })).toBeFocused();
      // Leave halfway: the setup goes, and nothing says it's unfinished. Profile brings it back where you were.
      await h.press(s.getByRole('button', { name: 'Skip for now' }));
      await expect(s.getByRole('heading', { name: 'Set a weekly goal' })).toBeHidden();
      await expect(s.getByText(/of 4/)).toHaveCount(0);
      await h.press(s.getByRole('button', { name: 'Profile' }));
      await h.press(s.getByRole('button', { name: 'One run more' }));
      await h.press(s.getByRole('button', { name: 'Continue' }));
      await h.tick(s.getByRole('radio', { name: 'Kilometres' }));
      await h.press(s.getByRole('button', { name: 'Continue' }));
      await h.tick(s.getByRole('radio', { name: /Park Pacers/ }));
      await h.press(s.getByRole('button', { name: 'Continue' }));
      await expect(s.getByRole('heading', { name: 'You’re all set' })).toBeVisible();
    } else {
      await expect(s.getByText('0 of 4 done · 4 to go')).toBeVisible();
      await h.press(s.getByRole('button', { name: 'Save' }));
      await expect(s.getByText('Choose a picture first.')).toBeVisible();
      await h.tick(s.getByRole('radio', { name: 'Moss' }));
      await h.press(s.getByRole('button', { name: 'Save' }));
      await expect(s.getByText('1 of 4 done · 3 to go')).toBeVisible();
      // Leave halfway: it shrinks to a reminder that stays, and Finish opens it again.
      await h.press(s.getByRole('button', { name: 'Later' }));
      const slim = s.getByRole('button', { name: /Profile: 1 of 4 done/ });
      await expect(slim).toBeVisible();
      await h.press(slim);
      await h.press(s.getByRole('button', { name: 'Save' }));
      await expect(s.getByText('2 of 4 done · 2 to go')).toBeVisible();
      await h.tick(s.getByRole('radio', { name: 'Kilometres' }));
      await h.press(s.getByRole('button', { name: 'Save' }));
      await h.tick(s.getByRole('radio', { name: /Park Pacers/ }));
      await h.press(s.getByRole('button', { name: 'Save' }));
      await expect(s.getByRole('heading', { name: 'Profile complete' })).toBeVisible();
    }
    await expectDone(page, side);
  },

  tesler: async (s, h, side, page) => {
    if (side === 'breaks') {
      await h.press(s.getByRole('button', { name: 'Save address' }));
      await expect(s.getByText('Enter your house number and street.')).toBeVisible();
      await h.type(s.getByLabel('House number and street'), '14 Mill Row');
      await h.type(s.getByLabel('Town'), 'Harrowby');
      await h.type(s.getByLabel('County'), 'Wealdshire');
      await h.type(s.getByRole('textbox', { name: 'Postcode' }), 'HB4 2LT');
      const zone = s.getByRole('combobox', { name: 'Time zone' });
      if (h.keys) {
        await zone.focus();
        await page.keyboard.press('ArrowDown');
      } else await zone.selectOption('Europe/London');
      await expect(zone).not.toHaveValue('');
    } else {
      // The time zone is already there, from the device.
      await expect(s.getByText('from this device')).toBeVisible();
      await h.type(s.getByRole('textbox', { name: 'Postcode' }), 'hb4 2lt');
      if (h.keys) await page.keyboard.press('Enter');
      else await h.press(s.getByRole('button', { name: 'Find' }));
      await expect(s.getByRole('radio')).toHaveCount(4);
      await h.tick(s.getByRole('radio', { name: '14 Mill Row' }));
      await expect(s.getByText('14 Mill Row, Harrowby, Wealdshire HB4 2LT')).toBeVisible();
    }
    await h.press(s.getByRole('button', { name: 'Save address' }));
    await expect(s.getByText('14 Mill Row, Harrowby', { exact: true })).toBeVisible();
    await expectDone(page, side);
  },

  pragnanz: async (s, h, side, page) => {
    await expect(s.getByRole('button', { name: /Plan the picnic/ })).toBeDisabled();
    await h.tick(s.getByRole('radio', { name: /Thursday/ }));
    await expect(s.getByText('Thursday: sunny, 10% chance of rain')).toBeVisible();
    await h.press(s.getByRole('button', { name: 'Plan the picnic for Thursday' }));
    await expect(s.getByText('Thursday at Saltmere')).toBeVisible();
    await expectDone(page, side, /Thursday, the driest day/);
  },

  'serial-position': async (s, h, side, page) => {
    await h.press(s.getByRole('button', { name: 'Serves 4' }));
    await h.press(s.getByRole('button', { name: 'List' }));
    await expect(s.getByText('45 g butter')).toBeVisible();
    await h.press(s.getByRole('button', { name: 'Close' }));
    for (let step = 1; step <= 6; step++) {
      await expect(s.getByRole('heading', { name: `Step ${step} of 6` })).toBeVisible();
      if (step <= 4) {
        await h.press(s.getByRole('button', { name: 'Timer' }));
        await expect(s.getByRole('list', { name: 'Running timers' }).getByRole('listitem')).toHaveCount(step);
      }
      await h.press(s.getByRole('button', { name: step === 6 ? 'Finish' : 'Next' }));
    }
    await expect(s.getByText('Enjoy your chowder.')).toBeVisible();
    await expectDone(page, side, /4 of 4 timers started/);
  },

  'progressive-disclosure': async (s, h, side, page) => {
    const bg = s.getByRole('checkbox', { name: /Transparent background/ });
    await expect(bg).toBeDisabled(); // JPG to start with
    if (side === 'follows') {
      await expect(s.getByLabel('File name')).toBeHidden();
      await h.press(s.getByRole('button', { name: 'More options' }));
      await expect(s.getByLabel('File name')).toBeVisible();
      await h.press(s.getByRole('button', { name: 'Fewer options' }));
    } else await expect(s.getByLabel('File name')).toBeAttached();
    await h.tick(s.getByRole('radio', { name: 'PNG' }));
    await expect(bg).toBeEnabled();
    await h.tick(bg);
    await expect(s.getByText('PNG · 2048 × 1536 · transparent')).toBeVisible();
    await h.press(s.getByRole('button', { name: 'Export', exact: true }));
    await expect(s.getByText('harbour-at-dusk.png')).toBeVisible();
    await expectDone(page, side);
  },

  'common-region': async (s, h, side, page) => {
    // The other "New episodes" (downloads) doesn't do it.
    const downloads = s.getByRole('region', { name: 'Downloads' }).getByRole('switch', { name: 'New episodes' });
    await h.tick(downloads);
    await expect(downloads).not.toBeChecked();
    await expect(screenOf(page, side)).not.toHaveAttribute('data-done');
    await h.tick(downloads);
    const notify = s.getByRole('region', { name: 'Notifications' }).getByRole('switch', { name: 'New episodes' });
    await h.tick(notify);
    await expect(notify).not.toBeChecked();
    await expectDone(page, side);
  },

  'goal-gradient': async (s, h, side, page) => {
    await expect(s.locator('[data-books]')).toHaveText(side === 'breaks' ? 'Books read: 0' : '1 of 6 books');
    await h.press(s.getByRole('button', { name: '+20' }));
    await expect(s.getByText('Page 200 of 240')).toBeVisible();
    await expect(
      s.getByText(side === 'breaks' ? 'Logged 20 pages.' : '20 pages closer: 40 pages to the next stop.'),
    ).toBeVisible();
    const pages = s.getByLabel('Pages read tonight');
    await h.type(pages, '40');
    if (h.keys) await page.keyboard.press('Enter');
    else await h.press(s.getByRole('button', { name: 'Log', exact: true }));
    await expect(s.getByText('Winter Light', { exact: true })).toBeVisible();
    await expect(s.locator('[data-books]')).toHaveText(side === 'breaks' ? 'Books read: 1' : '2 of 6 books');
    await expectDone(page, side, side === 'breaks' ? /books read: 1/ : /2 of 6 books/);
  },
};

for (const [slug, drive] of Object.entries(drivers)) {
  test.describe(`law: ${slug}`, () => {
    test('loads with both screens, no errors, and Tab reaches into each', async ({ page, isMobile }) => {
      const errors = watchErrors(page);
      await open(page, slug);
      for (const side of SIDES) {
        const screen = screenOf(page, side);
        await expect(screen.locator('.la-task')).toContainText('Try');
        await expect(screen.locator('[data-la-app]')).toBeVisible();
        // The page title and app chrome are the same on both sides: only the law differs.
        await expect(screen.locator('.la-name')).toHaveText(
          await screenOf(page, 'breaks').locator('.la-name').innerText(),
        );
        if (!isMobile) {
          // Start the focus walk from the note above the screen, then Tab: focus lands on a control in the app.
          await page.locator(`.side.${side} .side-note`).click();
          await page.keyboard.press('Tab');
          const inside = await screen.evaluate((el) =>
            el.querySelector('[data-la-app]')!.contains(document.activeElement),
          );
          expect(inside).toBe(true);
        }
      }
      expect(errors).toEqual([]);
    });

    for (const side of SIDES) {
      test(`${side}: the task works, and Start over puts it back`, async ({ page }) => {
        const errors = watchErrors(page);
        await open(page, slug);
        const s = page.locator(`[data-law-side="${side}"]`);
        // The app's markup, less what changes by itself (announcements, a clock).
        const markup = () =>
          s.locator('[data-la-app]').evaluate((el) => {
            const copy = el.cloneNode(true) as HTMLElement;
            copy.querySelectorAll('[data-la-live], [data-zone-time]').forEach((n) => (n.textContent = ''));
            return copy.innerHTML;
          });
        const before = await markup();
        await drive(s, new Hands(page, false), side, page);
        // The other side is untouched.
        await expect(screenOf(page, side === 'breaks' ? 'follows' : 'breaks')).not.toHaveAttribute('data-done');
        await s.getByRole('button', { name: 'Start over' }).click();
        await expect(screenOf(page, side)).not.toHaveAttribute('data-done');
        await expect(s.locator('[data-la-status]')).toHaveText('Started over');
        expect(await markup()).toBe(before);
        // And it works again from the start.
        await drive(s, new Hands(page, false), side, page);
        expect(errors).toEqual([]);
      });

      test(`${side}: the task can be done by keyboard alone`, async ({ page, isMobile }) => {
        test.skip(isMobile, 'Keyboard: once, on desktop');
        const errors = watchErrors(page);
        await open(page, slug);
        await drive(page.locator(`[data-law-side="${side}"]`), new Hands(page, true), side, page);
        expect(errors).toEqual([]);
      });
    }
  });
}

test('no sound file loads before the speaker is tapped', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/sound/lib/')) requests.push(r.url());
  });
  await open(page, 'von-restorff');
  await drivers['von-restorff'](page.locator('[data-law-side="follows"]'), new Hands(page, false), 'follows', page);
  expect(requests).toEqual([]);
});

test('navigating between the pages with ClientRouter mounts and unmounts cleanly', async ({ page }) => {
  const errors = watchErrors(page);
  const slugs = Object.keys(drivers);
  await open(page, slugs[0]);
  for (const next of slugs.slice(1)) {
    await page.locator('.pager a').last().click();
    await expect(page).toHaveURL(new RegExp(`/laws/${next}$`));
    for (const side of SIDES) await expect(screenOf(page, side)).toHaveAttribute('data-mounted', '');
    // Only this page's two screens are on the page, and both are running.
    await expect(page.locator('[data-la-screen]')).toHaveCount(2);
  }
  expect(errors).toEqual([]);
});
