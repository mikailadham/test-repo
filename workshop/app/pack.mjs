/**
 * Builds the Windows installer: `npm ci && npm run pack` in this folder, after `npm ci` in the project.
 *
 * Everything the app needs is gathered in `stage/` first: Workshop itself, the few libraries it uses, and
 * its own copy of Node. The installer has to be made on Windows. `npm run pack -- --folder` only makes the
 * unpacked app, and works anywhere.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKSHOP = path.dirname(HERE);
const REPO = path.dirname(WORKSHOP);
const STAGE = path.join(HERE, 'stage');
const NODE = {
  version: 'v22.24.0',
  sha256: 'f691be7921d1e32d13307f3ed4ef16958d2ea36b69586c5a51043cbd220ca825',
};
const SHARP = '@img/sharp-win32-x64';

/** What to take from each library. `true` takes all of it. */
const LIBRARIES = {
  'playwright-core': (f) => !f.startsWith('types/') && !f.endsWith('.d.ts'),
  sharp: true,
  [SHARP]: true,
  '@img/colour': true,
  'detect-libc': true,
  semver: true,
  three: (f) =>
    ['LICENSE', 'package.json', 'build/three.module.js', 'build/three.core.js'].includes(f) ||
    /^examples\/jsm\/(loaders\/GLTFLoader|utils\/(BufferGeometry|Skeleton)Utils)\.js$/.test(f),
  gsap: (f) => ['package.json', 'README.md', 'index.js', 'gsap-core.js', 'CSSPlugin.js'].includes(f),
  ...Object.fromEntries(
    [
      '@fontsource-variable/inter',
      '@fontsource-variable/bricolage-grotesque',
      '@fontsource-variable/space-grotesk',
      '@fontsource-variable/fraunces',
      '@fontsource-variable/jetbrains-mono',
      '@fontsource/instrument-serif',
      '@fontsource/anton',
    ].map((name) => [
      name,
      (f) => ['LICENSE', 'package.json'].includes(f) || /-latin-(wght|400)-normal\.woff2$/.test(f),
    ]),
  ),
};
/** Parts of Workshop that only matter while working on it. */
const LEAVE_OUT =
  /^(app|tests|desk|data)(\/|$)|^tools\/taste-test\/art(\/|$)|^guide\/(?!workshop-guide\.pdf$)|stand-in\.mjs$|^start\.bat$|^CONTRACT\.md$/;

function copy(from, to, wanted = true) {
  let count = 0;
  for (const entry of fs.readdirSync(from, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const name = path.relative(from, file).split(path.sep).join('/');
    if (wanted !== true && !wanted(name)) continue;
    const target = path.join(to, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(file, target);
    count++;
  }
  if (!count) throw new Error(`Nothing to take from ${from}`);
}

async function download(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}
function check(data, how, wanted, what) {
  const [kind, encoding] = how;
  if (createHash(kind).update(data).digest(encoding) !== wanted)
    throw new Error(`${what} isn’t the file it should be.`);
  return data;
}

/** The Windows half of sharp. npm only fetches it on Windows, so elsewhere get the one in the lock file. */
async function sharpForWindows() {
  const folder = path.join(REPO, 'node_modules', SHARP);
  if (fs.existsSync(folder)) return folder;
  const lock = JSON.parse(fs.readFileSync(path.join(REPO, 'package-lock.json'), 'utf8')).packages[
    `node_modules/${SHARP}`
  ];
  const data = check(await download(lock.resolved), ['sha512', 'base64'], lock.integrity.replace('sha512-', ''), SHARP);
  const at = path.join(HERE, 'out', 'sharp');
  fs.rmSync(at, { recursive: true, force: true });
  fs.mkdirSync(at, { recursive: true });
  execFileSync('tar', ['-xzf', '-', '-C', at], { input: data });
  return path.join(at, 'package');
}

async function stage() {
  fs.rmSync(STAGE, { recursive: true, force: true });
  copy(WORKSHOP, path.join(STAGE, 'workshop'), (f) => !LEAVE_OUT.test(f));
  for (const [name, wanted] of Object.entries(LIBRARIES))
    copy(
      name === SHARP ? await sharpForWindows() : path.join(REPO, 'node_modules', name),
      path.join(STAGE, 'node_modules', name),
      wanted,
    );
  const node = await download(`https://nodejs.org/dist/${NODE.version}/win-x64/node.exe`);
  fs.writeFileSync(path.join(STAGE, 'node.exe'), check(node, ['sha256', 'hex'], NODE.sha256, 'Node'));
  fs.writeFileSync(
    path.join(STAGE, 'NODE-LICENSE.txt'),
    await download(`https://raw.githubusercontent.com/nodejs/node/${NODE.version}/LICENSE`),
  );
}

await stage();
if (!process.argv.includes('--stage')) {
  const builder = createRequire(import.meta.url).resolve('electron-builder/cli.js');
  const target = process.argv.includes('--folder') ? ['--dir'] : [];
  execFileSync(process.execPath, [builder, '--win', '--x64', ...target, '--publish', 'never'], {
    cwd: HERE,
    stdio: 'inherit',
  });
  // The packer leaves some files out without saying so, and the app wouldn't start without them.
  const packed = path.join(HERE, 'out', 'win-unpacked', 'resources');
  const missing = fs.readdirSync(STAGE, { recursive: true }).filter((f) => !fs.existsSync(path.join(packed, f)));
  if (missing.length) throw new Error(`${missing.length} files didn’t make it into the app, like ${missing[0]}`);
}
