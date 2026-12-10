/**
 * npm run bake
 *
 * Makes the images the backgrounds need, and saves them under public/backgrounds/:
 *
 * 1. blur/<picture>.webp: the lab's pictures, small and blurred, for the blurred-photo
 *    background (CSS shows them; blurring at build time saves the browser the work).
 * 2. <kind>.webp: each drawn background's default look, shown while it draws, and in
 *    place of it with no WebGL or no JavaScript. Tiled kinds bake one tile.
 *    small/<kind>.webp: the same at 640 px wide, for the overview's preview cards.
 *
 * It builds the site, serves dist/ on a local port, and draws each one in Chromium through
 * the page /backgrounds/bake, with the same code visitors run. (It serves the files itself:
 * Astro allows one preview server per project, and you may have one open already.)
 *
 * npm run bake -- felt-texture halftone   only these; `blur` for the blurred pictures
 */
import { execSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { chromium } from '@playwright/test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = fileURLToPath(new URL('../public/backgrounds/', import.meta.url));
const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const PORT = 4329;
const PICTURES = ['landscape', 'city', 'ocean', 'dunes', 'mesh'];
const only = process.argv.slice(2);

// Kinds with a baked image: everything that isn't plain CSS. [id, tiled]
const KINDS = [
  ['felt-texture', true],
  ['fluted-glass', false],
  ['thermal-gradients', false],
  ['water-ripples', false],
  ['speckled-graphite', true],
  ['halftone', false],
  ['grass-texture', true],
  ['dithered-image', false],
  ['paper-texture', true],
  ['contour-lines', false],
  ['cloud-sky', false],
  ['pixel-mosaic', false],
  ['lens-distortion', false],
  ['stippled-gradient', false],
  ['iridescent-shapes', false],
  ['impressionist-painting', false],
  ['ascii-art', false],
];
const TILES = { 'felt-texture': 320, 'speckled-graphite': 256, 'grass-texture': 360, 'paper-texture': 384 };
/**
 * Pixels per CSS pixel, where the default (1 for pictures, 2 for tiles) makes a file far over
 * budget: dot patterns are all detail, so they bake at a lower density and stretch to fit.
 */
const DENSITY = { halftone: 0.6, 'stippled-gradient': 0.6, 'contour-lines': 0.75, 'grass-texture': 1.5 };

async function blurPictures() {
  await mkdir(`${OUT}blur`, { recursive: true });
  for (const name of PICTURES) {
    const file = `${OUT}blur/${name}.webp`;
    await sharp(`${ROOT}src/assets/demo/hero-${name}.jpg`)
      .resize(400)
      .blur(12)
      .webp({ quality: 90, smartSubsample: true })
      .toFile(file);
    console.log(`blur/${name}.webp`);
  }
}

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

/** A static server for dist/, on localhost only. */
function serve() {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
    const file = join(DIST, path, extname(path) ? '' : 'index.html');
    if (!file.startsWith(DIST)) return res.writeHead(403).end();
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve(server)));
}

/** Lossy or lossless WebP, whichever is smaller (dot patterns often do better lossless). */
async function smallest(image, quality) {
  const [lossy, lossless] = await Promise.all([
    image.clone().webp({ quality }).toBuffer(),
    image.clone().webp({ lossless: true, effort: 6 }).toBuffer(),
  ]);
  return lossless.length < lossy.length ? lossless : lossy;
}

async function bakeKinds() {
  await mkdir(`${OUT}small`, { recursive: true });
  console.log('Building the site…');
  execSync('npx astro build', { cwd: ROOT, stdio: 'inherit' });
  const server = await serve();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    page.on('console', (msg) => msg.type() === 'error' && console.error('  page:', msg.text()));
    await page.goto(`http://127.0.0.1:${PORT}/backgrounds/bake`);
    await page.waitForSelector('body[data-ready]');
    for (const [id, tiled] of KINDS) {
      if (only.length && !only.includes(id)) continue;
      const started = Date.now();
      const [w, h] = tiled ? [TILES[id], TILES[id]] : [1600, 1000];
      const dpr = DENSITY[id] ?? (tiled ? 2 : 1);
      const dataUrl = await page.evaluate(([k, w, h, dpr, t]) => window.bake(k, w, h, dpr, t), [id, w, h, dpr, tiled]);
      const png = Buffer.from(dataUrl.split(',')[1], 'base64');
      const webp = await smallest(sharp(png), tiled ? 80 : 72);
      await writeFile(`${OUT}${id}.webp`, webp);
      // A tile is already small: cards repeat it like the page does.
      const small = tiled ? null : await smallest(sharp(png).resize(640), 74);
      if (small) await writeFile(`${OUT}small/${id}.webp`, small);
      const kb = (b) => `${(b.length / 1024).toFixed(0)} KB`;
      console.log(`${id}.webp  ${kb(webp)}${small ? `, small ${kb(small)}` : ''}  ${Date.now() - started} ms`);
    }
  } finally {
    await browser.close();
    server.close();
  }
}

await mkdir(OUT, { recursive: true });
if (!only.length || only.includes('blur')) await blurPictures();
if (!only.length || only.some((k) => k !== 'blur')) await bakeKinds();
