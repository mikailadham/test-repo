#!/usr/bin/env node
/**
 * Writes workshop/lab.json: the lab's effects and design laws, for Workshop to read.
 *
 * The lists live in TypeScript, which Workshop can't load on its own, so this bundles them with the
 * bundler Astro already brings. Run it after adding an effect: `npm run workshop:lab`.
 * With --check it only says whether the file is up to date.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'workshop', 'lab.json');

export async function labJson() {
  const load = async (file) => {
    const bundle = await rolldown({ input: path.join(root, 'src', 'data', file), logLevel: 'silent' });
    const { output } = await bundle.generate({ format: 'esm' });
    await bundle.close();
    return import(`data:text/javascript;base64,${Buffer.from(output[0].code).toString('base64')}`);
  };
  const [{ components }, { laws }] = await Promise.all([load('components.ts'), load('laws.ts')]);
  return {
    effects: components
      .filter((c) => c.status === 'built')
      .sort((a, b) => a.number - b.number)
      .map((c) => ({
        id: c.slug,
        number: c.number,
        name: c.name,
        summary: c.summary,
        page: c.set === 3 ? `/backgrounds/${c.slug}` : `/c/${c.slug}`,
      })),
    laws: laws.map(({ number, slug, name, principle, rule }) => ({ number, id: slug, name, principle, rule })),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = JSON.stringify(await labJson(), null, 2) + '\n';
  if (process.argv.includes('--check')) {
    const same = fs.existsSync(target) && fs.readFileSync(target, 'utf8').replaceAll('\r\n', '\n') === text;
    console.log(
      same ? 'workshop/lab.json is up to date' : 'workshop/lab.json is out of date: run npm run workshop:lab',
    );
    process.exitCode = same ? 0 : 1;
  } else {
    fs.writeFileSync(target, text);
    console.log(`Wrote ${path.relative(root, target)}`);
  }
}
