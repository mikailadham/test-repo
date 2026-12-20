import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { watchErrors } from './helpers';

/** Sets 4 and 5: 11 Claude skills, five before/after demos each, in public/skills/<skill>/<nn>-<slug>/. */
const skills = [
  'antialgorithm',
  'ai-studio',
  'visualize',
  'claude-shorts',
  'sprite-stacking',
  'teardown',
  'anatomy',
  'factory',
  'tinycharts',
  'seecode',
  'anima',
];
const root = path.join(process.cwd(), 'public', 'skills');

interface Side {
  file: string;
  thumb?: string | null;
}
interface DemoJson {
  title: string;
  kind: 'html' | 'video' | 'image' | 'text';
  prompt: string;
  without: Side;
  with: Side;
}

const demos = skills.flatMap((skill) => {
  const dir = path.join(root, skill);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .sort()
    .filter((id) => fs.existsSync(path.join(dir, id, 'demo.json')))
    .map((id) => ({
      skill,
      id,
      data: JSON.parse(fs.readFileSync(path.join(dir, id, 'demo.json'), 'utf8')) as DemoJson,
    }));
});

test('the skills page lists all 11 skills and links each one', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/skills');
  for (const skill of skills) await expect(page.locator(`a.skill[href="/skills/${skill}"]`)).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('every skill has five demos, each with a prompt and both versions on disk', async ({ request }) => {
  for (const skill of skills) {
    expect(
      demos.filter((d) => d.skill === skill).map((d) => d.id),
      skill,
    ).toHaveLength(5);
  }
  for (const { skill, id, data } of demos) {
    expect(data.prompt.length, `${skill}/${id} prompt`).toBeGreaterThan(10);
    for (const side of [data.without, data.with]) {
      for (const file of [side.file, side.thumb]) {
        if (!file) continue;
        const res = await request.get(`/skills/${skill}/${id}/${file}`);
        expect(res.ok(), `${skill}/${id}/${file}`).toBe(true);
      }
    }
  }
});

for (const skill of skills) {
  test(`${skill}: its page shows every demo, without and with the skill`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(`/skills/${skill}`);
    const count = demos.filter((d) => d.skill === skill).length;
    await expect(page.locator('.demo')).toHaveCount(count);
    await expect(page.locator('.demo .side.without')).toHaveCount(count);
    await expect(page.locator('.demo .side.with')).toHaveCount(count);
    expect(errors).toEqual([]);
  });
}

test('a live demo loads in place, scaled to its frame', async ({ page }) => {
  const html = demos.find((d) => d.data.kind === 'html');
  test.skip(!html, 'no html demo yet');
  await page.goto(`/skills/${html!.skill}`);
  const demo = page.locator(`#demo-${html!.id}`);
  await demo.locator('.with button.live').click();
  const iframe = demo.locator('.with iframe');
  await expect(iframe).toHaveCount(1);
  const box = await demo.locator('.with .frame').boundingBox();
  const frameBox = await iframe.boundingBox();
  expect(Math.abs(frameBox!.width - box!.width)).toBeLessThan(3);
});

// Each live page on its own: it must run without errors and load nothing that isn't in its folder.
for (const { skill, id, data } of demos.filter((d) => d.data.kind === 'html')) {
  for (const key of ['without', 'with'] as const) {
    test(`${skill}/${id} ${key}: runs offline without errors`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'checked on desktop');
      test.setTimeout(60_000);
      const errors = watchErrors(page);
      const outside: string[] = [];
      page.on('request', (req) => {
        const url = new URL(req.url());
        if (
          !['localhost', '127.0.0.1'].includes(url.hostname) &&
          !url.protocol.startsWith('data') &&
          !url.protocol.startsWith('blob')
        )
          outside.push(req.url());
      });
      await page.goto(`/skills/${skill}/${id}/${data[key].file}`);
      await page.waitForTimeout(1500);
      await page.mouse.wheel(0, 1600);
      await page.waitForTimeout(800);
      expect(outside).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
}
