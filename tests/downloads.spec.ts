import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { watchErrors } from './helpers';

/**
 * "Use this skill": every skill page has the box; every zip it offers is the one in skill-downloads.json and
 * holds a single folder named after the skill with SKILL.md inside, which is what the Claude app and
 * ~/.claude/skills both need.
 */

const downloads: { slug: string; name: string; file: string; bytes: number; sha256: string }[] = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'src', 'data', 'skill-downloads.json'), 'utf8'),
);

/** The file names in a zip, from its central directory. */
function zipNames(buf: Buffer): string[] {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(end, 'end of central directory').toBeGreaterThan(0);
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(at)).toBe(0x02014b50);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    names.push(buf.subarray(at + 46, at + 46 + nameLen).toString('utf8'));
    at += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

/** Skills whose page links to the author's own download instead of a zip packed here. */
const linkedOut = { 'ai-studio': 'scrolltide-ai-studio.zip', tinycharts: 'april-zhu.com/tinycharts' };
const skillSlugs = [...new Set(downloads.map((d) => d.slug)), ...Object.keys(linkedOut)];

test('every packed zip holds one skill folder with SKILL.md, matches its manifest and fits Railway', async ({
  request,
}) => {
  expect(downloads.length).toBeGreaterThanOrEqual(10);
  for (const d of downloads) {
    const res = await request.get(d.file);
    expect(res.ok(), d.file).toBe(true);
    const buf = await res.body();
    expect(buf.length, `${d.name} size`).toBe(d.bytes);
    expect(buf.length, `${d.name} under 24 MB`).toBeLessThan(24 * 1024 * 1024);
    expect(createHash('sha256').update(buf).digest('hex'), `${d.name} sha256`).toBe(d.sha256);
    const names = zipNames(buf);
    // One folder, named like the skill: the Claude app refuses a zip laid out any other way.
    expect(new Set(names.map((n) => n.split('/')[0])), `${d.name} has one top folder`).toEqual(new Set([d.name]));
    expect(names, d.name).toContain(`${d.name}/SKILL.md`);
    expect(
      names.some((n) => /^[^/]+\/LICEN[CS]E/i.test(n)),
      `${d.name} has its licence`,
    ).toBe(true);
    const local = fs.readFileSync(path.join(process.cwd(), 'public', d.file));
    expect(local.equals(buf)).toBe(true);
  }
});

for (const slug of skillSlugs) {
  test(`${slug}: the page has a Use this skill box`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(`/skills/${slug}`);
    const box = page.locator('#use');
    await expect(box).toBeVisible();
    await expect(page.locator('a.use-link[href="#use"]')).toBeVisible();
    const zips = downloads.filter((d) => d.slug === slug);
    for (const z of zips) await expect(box.locator(`a.download[href="${z.file}"]`)).toHaveAttribute('download', '');
    if (slug in linkedOut) {
      await expect(box.locator(`a.download[href*="${linkedOut[slug as keyof typeof linkedOut]}"]`)).toHaveCount(1);
      await expect(box.locator('a.download[href$=".zip"][download]')).toHaveCount(0);
      if (slug === 'tinycharts') {
        // Her zip is laid out like ours, so the unzip lines still apply.
        await expect(
          box.locator('code', { hasText: 'unzip -o ~/Downloads/tinycharts.zip -d ~/.claude/skills' }),
        ).toHaveCount(1);
      }
    } else {
      // Unzip lines for macOS/Linux and Windows name every zip.
      for (const z of zips) {
        await expect(
          box.locator('code', { hasText: `unzip -o ~/Downloads/${z.name}.zip -d ~/.claude/skills` }),
        ).toHaveCount(1);
        await expect(
          box.locator('code', { hasText: `Expand-Archive -Force "$HOME\\Downloads\\${z.name}.zip"` }),
        ).toHaveCount(1);
      }
    }
    await expect(box.locator('a', { hasText: 'SKILL.md' })).toHaveCount(1);
    expect(errors).toEqual([]);
  });
}

test('a copy button copies its command', async ({ page, context, browserName, isMobile }) => {
  test.skip(isMobile || browserName !== 'chromium', 'clipboard checked in desktop Chromium');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/skills/teardown');
  const button = page.locator('#use button.copy').first();
  const text = await button.getAttribute('data-copy');
  await button.click();
  await expect(button).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  await expect(button).toHaveText('Copy', { timeout: 4000 });
});
