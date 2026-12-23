/** Opens the Edge or Chrome that is already on this PC, hidden, to take pictures of pages. */
import { createRequire } from 'node:module';

/** A Playwright browser, or null when neither is installed. Close it when you're done. */
export async function openBrowser(options = {}) {
  const { chromium } = createRequire(import.meta.url)('playwright-core');
  const choices = process.env.WORKSHOP_BROWSER
    ? [{ executablePath: process.env.WORKSHOP_BROWSER }]
    : [{ channel: 'msedge' }, { channel: 'chrome' }];
  for (const choice of choices) {
    try {
      return await chromium.launch({ ...choice, ...options });
    } catch {
      // Not installed. Try the next one.
    }
  }
  return null;
}
