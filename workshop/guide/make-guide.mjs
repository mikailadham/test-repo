/**
 * Makes workshop-guide.pdf from guide.html: `node workshop/guide/make-guide.mjs`.
 *
 * The page numbers in the contents are filled in here. It stops if a page runs over, since every
 * section is meant to be one page.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openBrowser } from '../core/browser.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const browser = await openBrowser();
if (!browser) throw new Error('This needs Edge or Chrome.');
try {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(path.join(HERE, 'guide.html')).href);
  const long = await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((i) => i.decode()));
    const pages = [...document.querySelectorAll('.page')];
    pages.forEach((p, i) => p.style.setProperty('--n', `"${i + 1}"`));
    for (const a of document.querySelectorAll('.contents a'))
      a.querySelector('span').textContent = pages.indexOf(document.querySelector(a.getAttribute('href'))) + 1;
    return pages.filter((p) => p.scrollHeight > p.clientHeight + 1).map((p) => p.id);
  });
  if (long.length) throw new Error(`Too long for one page: ${long.join(', ')}`);
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, outline: true, tagged: true });
  fs.writeFileSync(path.join(HERE, 'workshop-guide.pdf'), pdf);
  console.log(`workshop-guide.pdf, ${Math.round(pdf.length / 1024)} KB`);
} finally {
  await browser.close();
}
