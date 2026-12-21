import { test, expect } from '@playwright/test';
import { laws } from '../src/data/laws';
import { watchErrors } from './helpers';

test.describe('design laws (set 8)', () => {
  test('the index lists all twenty and offers the file to give Claude', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/laws');
    await expect(page.locator('.list > li')).toHaveCount(laws.length);
    for (const law of laws) await expect(page.locator(`a.row[href="/laws/${law.slug}"]`)).toBeVisible();
    await expect(page.locator('a[href="/laws/SKILL.md"][download]')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('SKILL.md is a skill with every law in it', async ({ request }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'a file check: once is enough');
    const res = await request.get('/laws/SKILL.md');
    expect(res.ok()).toBe(true);
    const text = await res.text();
    expect(text).toMatch(/^---\nname: design-laws\ndescription: .+\n---\n/);
    for (const law of laws) {
      expect(text).toContain(`## ${law.number}. ${law.name}`);
      expect(text).toContain(law.rule);
    }
  });

  for (const law of laws) {
    test(`${law.slug}: both versions are on the page, with the rule to give Claude`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(`/laws/${law.slug}`);
      await expect(page.locator('h1')).toHaveText(law.name);
      for (const side of ['breaks', 'follows']) {
        const screen = page.locator(`[data-law-side="${side}"]`);
        await expect(screen).toBeVisible();
        // Something real to look at and use on each side, not an empty slot.
        expect(await screen.locator('*').count()).toBeGreaterThan(3);
      }
      await expect(page.locator('.rule button[data-copy]')).toHaveAttribute('data-copy', law.rule);
      expect(errors).toEqual([]);
    });
  }
});
