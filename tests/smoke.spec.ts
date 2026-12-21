import { test, expect } from '@playwright/test';
import { builtPages, scrollThrough, watchErrors } from './helpers';

test('gallery lists 59 components in five sets, 11 skills, three libraries and 20 design laws, and links them all', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.locator('.set')).toHaveCount(8);
  await expect(page.locator('.list > li')).toHaveCount(59 + 11 + 3 + 20);
  await expect(page.locator('.row.is-planned')).toHaveCount(0);
  await expect(page.locator('a.row[href^="/laws/"]')).toHaveCount(20);
  await expect(page.locator('a.row[href^="/skills/"]')).toHaveCount(11);
  await expect(page.locator('a.row[href^="/tools/"]')).toHaveCount(3);
  await expect(page.locator('a.row[href^="/c/"]')).toHaveCount(builtPages.length);
  await expect(page.locator('a.row[href^="/backgrounds/"]')).toHaveCount(22);
  await expect(page.locator('a.set-link[href="/backgrounds"]')).toBeVisible();
  // The heading blooms, then reads as plain text to assistive tech.
  const title = page.locator('h1');
  await expect(title).toHaveAttribute('aria-label', 'Portfolio components lab');
  await expect(title).not.toHaveAttribute('data-motion-pending');
  expect(errors).toEqual([]);
});

test('an unknown address gets the 404 page, with a 404 status', async ({ page }) => {
  const errors = watchErrors(page);
  const res = await page.goto('/no-such-page');
  expect(res?.status()).toBe(404);
  await expect(page.locator('h1')).toHaveText('Nothing here');
  await expect(page.locator('a[href="/"]')).toBeVisible();
  // Chrome logs the page's own 404 as a console error; anything else is a real error.
  expect(errors.filter((e) => !e.includes('status of 404'))).toEqual([]);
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
  test.setTimeout(builtPages.length * 6_000); // scrolls through every demo page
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

const rounds = 4;
test(`${builtPages.length * rounds} page visits (each component mounted and destroyed ${rounds} times) do not leak`, async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Heap measurement uses Chrome DevTools Protocol');
  test.setTimeout(builtPages.length * rounds * 6_000); // every demo page, scrolled through, `rounds` times
  // Chrome warns when more than 16 WebGL contexts are alive at once: every page must free its own.
  const contextWarnings: string[] = [];
  page.on('console', (msg) => {
    if (msg.text().includes('Too many active WebGL contexts')) contextWarnings.push(msg.text());
  });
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
  for (let i = 1; i < rounds; i++) await visitAll();
  const after = await heap();
  const growthMb = (after - before) / 1024 / 1024;
  console.log(`heap growth over the last ${(rounds - 1) * builtPages.length} visits: ${growthMb.toFixed(2)} MB`);
  expect(growthMb).toBeLessThan(4);
  expect(contextWarnings).toEqual([]);
});
