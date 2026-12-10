import { test, expect } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

// On Windows and macOS file names ignore case, so `./Disintegrate` can resolve to
// `disintegrate.ts` instead of `Disintegrate.tsx`, and the import comes back empty.
// Linux (where the other tests run) doesn't notice. Keep such names apart.
test('no two script files in a folder differ only by letter case or extension', async ({}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'Checks files, not pages: once is enough');
  const scripts = /\.(ts|tsx|js|jsx|mjs|astro)$/;
  const clashes: string[] = [];
  const walk = (dir: string) => {
    const seen = new Map<string, string>();
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      if (!scripts.test(entry.name)) continue;
      const key = entry.name.replace(scripts, '').toLowerCase();
      const other = seen.get(key);
      if (other) clashes.push(`${relative('.', other)} and ${relative('.', path)}`);
      else seen.set(key, path);
    }
  };
  walk('src');
  expect(clashes).toEqual([]);
});
