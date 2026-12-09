import { expect, type Page } from '@playwright/test';

/** Collects console errors and uncaught exceptions. Assert it's empty at the end of a test. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

/** Scroll an element into view and wait until its component has mounted. */
export async function mountedInView(page: Page, selector: string, nth = 0) {
  const el = page.locator(selector).nth(nth);
  await el.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await expect(el).toHaveAttribute('data-mounted', '', { timeout: 10_000 });
  return el;
}

/** Scroll the whole page from top to bottom, so every client:visible island hydrates. */
export async function scrollThrough(page: Page) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < height; y += 500) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(60);
  }
}

/** Each built demo page, with a piece of text that must be in its server-rendered HTML. */
export const builtPages = [
  { slug: 'dot-matrix-reveal', serverText: 'Selected work' },
  { slug: 'record-wall', serverText: 'Soft Machines' },
  { slug: 'floral-scramble', serverText: 'Design that grows on you' },
  { slug: 'grid-collage', serverText: 'Abstract cover no. 1' },
  { slug: 'book-flip', serverText: 'Warm, for cold weather' },
] as const;
