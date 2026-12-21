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
  { slug: 'liquid-distortion', serverText: 'A pale sun rising behind layered purple mountains' },
  { slug: 'warped-grid', serverText: 'Abstract cover no. 7' },
  { slug: 'rift-transition', serverText: 'Night shift' },
  { slug: 'particle-morph', serverText: 'Cover no. 1' },
  { slug: 'walkthrough-zoom', serverText: 'Teal waves in layers under an orange sun' },
  { slug: 'clip-path-reveal', serverText: 'A visual identity for a mountain observatory' },
  { slug: 'agentic-build', serverText: 'Plan the work, then watch it come together.' },
  { slug: 'page-flythrough', serverText: 'Sixty-two changes' },
  { slug: 'liquid-cursor-reveal', serverText: 'The same skyline drawn as a blueprint' },
  { slug: 'cylinder-carousel', serverText: 'Halden Ferries' },
  { slug: 'hyperspace-tunnel', serverText: "That's everything." },
  { slug: 'genie-scroll', serverText: 'Low Orbit' },
  { slug: 'click-momentum', serverText: 'Knock them about' },
  { slug: 'particle-disintegration', serverText: 'Everything solid is temporary.' },
  { slug: 'product-flip', serverText: 'Tea that went to the seaside.' },
  { slug: 'liquid-transition', serverText: 'Tide line' },
  { slug: 'shape-transition', serverText: 'Halden Ferries' },
  { slug: 'pop-in', serverText: 'Halden Ferries' },
  { slug: 'count-up', serverText: '48,212 km' },
  { slug: 'burst', serverText: 'Spring poster, third draft' },
  { slug: 'overshoot', serverText: 'Lake loop' },
  { slug: 'kinetic-typography', serverText: 'Coming this autumn' },
  { slug: 'glitch', serverText: 'Signal and noise' },
  { slug: 'light-sweep', serverText: 'Open Studio Day' },
  { slug: 'video-ribbon', serverText: 'Stories that move like water.' },
  { slug: 'pixel-animals', serverText: 'Tidepool Studio' },
  { slug: 'motion-trail', serverText: 'Follow the light' },
  { slug: 'parallax', serverText: 'Into the valley' },
  { slug: 'impact-shake', serverText: 'Check your phone' },
  { slug: 'galaxy-hover-reveal', serverText: 'Northlight Radio' },
  { slug: 'follow-eyes', serverText: 'Pim looked everywhere for this page.' },
  { slug: 'season-swap', serverText: 'Garden diary' },
] as const;

/** Make the browser report no WebGL, to test the fallbacks. Call before page.goto. */
export async function disableWebGL(page: Page) {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    // @ts-expect-error: narrowing the overloads isn't worth it in a test shim
    HTMLCanvasElement.prototype.getContext = function (type: string, ...rest: unknown[]) {
      if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null;
      return original.call(this, type as '2d', ...(rest as []));
    };
  });
}

/** Drag with one finger (real touch events, so the browser handles them like a phone would). */
export async function touchDrag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }, steps = 12) {
  const cdp = await page.context().newCDPSession(page);
  const point = (k: number) => [{ x: from.x + (by.x * k) / steps, y: from.y + (by.y * k) / steps, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(0) });
  for (let k = 1; k <= steps; k++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(k) });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
