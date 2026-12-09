import { test, expect } from '@playwright/test';
import { builtPages, scrollThrough, watchErrors } from './helpers';

test('gallery lists all 10 components and links the built ones', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.locator('.list > li')).toHaveCount(10);
  await expect(page.locator('a.row')).toHaveCount(builtPages.length);
  // The heading blooms, then reads as plain text to assistive tech.
  const title = page.locator('h1');
  await expect(title).toHaveAttribute('aria-label', 'Portfolio components lab');
  await expect(title).not.toHaveAttribute('data-motion-pending');
  expect(errors).toEqual([]);
});

for (const { slug, serverText } of builtPages) {
  test(`${slug}: real content is in the server HTML`, async ({ request }) => {
    const res = await request.get(`/c/${slug}`);
    expect(res.ok()).toBe(true);
    expect(await res.text()).toContain(serverText);
  });

  test(`${slug}: loads and scrolls through without errors`, async ({ page }, testInfo) => {
    const errors = watchErrors(page);
    await page.goto(`/c/${slug}`);
    await scrollThrough(page);
    await page.waitForTimeout(500);
    // Nothing should still be waiting to be shown once every island has loaded.
    await expect(page.locator('[data-motion-pending]')).toHaveCount(0);
    await testInfo.attach(`${slug}.png`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    expect(errors).toEqual([]);
  });
}

test('page navigation with ClientRouter mounts and unmounts cleanly', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  for (const { slug } of builtPages) {
    await page.click(`a.row[href="/c/${slug}"]`);
    await expect(page).toHaveURL(new RegExp(`/c/${slug}$`));
    await scrollThrough(page);
    await page.click('.demo-foot a');
    await expect(page).toHaveURL(/\/$/);
  }
  // Every component on the gallery page is mounted once; leftovers from earlier pages would add more.
  await expect(page.locator('[data-mounted]')).toHaveCount(1);
  await expect(page.locator('.gc-lightbox')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('20 page visits (each component mounted and destroyed 4 times) do not leak memory', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Heap measurement uses Chrome DevTools Protocol');
  test.slow();
  const cdp = await page.context().newCDPSession(page);
  const heap = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    return (await cdp.send('Runtime.getHeapUsage')).usedSize;
  };

  await page.goto('/');
  const visitAll = async () => {
    for (const { slug } of builtPages) {
      await page.click(`a.row[href="/c/${slug}"]`);
      await expect(page).toHaveURL(new RegExp(`/c/${slug}$`));
      await scrollThrough(page);
      await page.click('.demo-foot a');
      await expect(page).toHaveURL(/\/$/);
    }
  };

  await visitAll(); // warm up caches and lazy chunks
  const before = await heap();
  for (let i = 0; i < 3; i++) await visitAll(); // with the warm-up: 4 rounds × 5 pages = 20 visits
  const after = await heap();
  const growthMb = (after - before) / 1024 / 1024;
  console.log(`heap growth over the last 15 visits: ${growthMb.toFixed(2)} MB`);
  expect(growthMb).toBeLessThan(4);
});
