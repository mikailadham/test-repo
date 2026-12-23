/** What a project can run: which commands Claude may use, the checks afterwards, and a way to see it. */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { openBrowser } from '../../../core/browser.mjs';
import { shrink } from '../../../core/images.mjs';
import { inside } from '../../../core/store.mjs';
import { run, which } from './programs.mjs';

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
};

const LOCKS = [
  ['pnpm', 'pnpm-lock.yaml'],
  ['yarn', 'yarn.lock'],
  ['bun', 'bun.lock'],
  ['bun', 'bun.lockb'],
];
/** Sends something out, or signs in somewhere. */
const RISKY =
  /\b(publish|deploy|release|push|upload|vercel|netlify|wrangler|gh-pages|firebase|surge|heroku|flyctl|fly|ssh|scp|rsync|sftp|ftp|gh|semantic-release|changeset|np|twine)\b/i;
/** Keeps going until it's stopped. */
const ENDLESS = /^(dev|start|serve|server|watch|preview|storybook)\b|:(dev|watch|serve)$/i;
const NAME = /^[\w][\w:.-]*$/;

/** The project's own commands, sorted into ones a night shift may run and ones it may not. */
export function readProject(copy) {
  const pkg = readJson(path.join(copy, 'package.json'));
  const manager = LOCKS.find(([, file]) => fs.existsSync(path.join(copy, file)))?.[0] ?? 'npm';
  const scripts = pkg?.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
  /** A script is risky if it, or any script it calls, is. */
  const risky = (name, seen = new Set()) => {
    if (seen.has(name)) return false;
    seen.add(name);
    const text = [`pre${name}`, name, `post${name}`].map((s) => String(scripts[s] ?? '')).join(' ; ');
    if (/publish|deploy|release/i.test(name) || RISKY.test(name) || RISKY.test(text)) return true;
    return Object.keys(scripts).some(
      (s) =>
        s !== name && new RegExp(`(^|[\\s"'])${s.replace(/[^\w]/g, '\\$&')}($|[\\s"'])`).test(text) && risky(s, seen),
    );
  };
  const names = Object.keys(scripts).filter((s) => NAME.test(s));
  const held = names.filter((s) => risky(s));
  return {
    pkg,
    manager,
    scripts,
    held,
    safe: names.filter(
      (s) =>
        !held.includes(s) &&
        !ENDLESS.test(s) &&
        !/^(pre|post)(install|pack|publish|version)|^(install|prepare|preinstall|postinstall)$/.test(s),
    ),
    packages: Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies }),
  };
}

const USUAL = ['build', 'test', 'check', 'lint', 'typecheck', 'format'];

/** The rules Claude Code gets: what it may do without anyone there to ask, and what it may never do. */
export function rules(project, { windows = process.platform === 'win32' } = {}) {
  const { manager: m } = project;
  const usual = USUAL.filter((s) => !project.held.includes(s));
  const scripts = [...new Set([...usual, ...project.safe])].map((s) => `${m} run ${s}`);
  const add = m === 'npm' ? 'install' : 'add';
  const commands = [
    ...scripts,
    ...(usual.includes('test') ? [`${m} test`] : []),
    // Scripts that packages run while they install are off, since nobody is there to say yes to a new one.
    `${m} ${add} --ignore-scripts *`,
    ...(m === 'npm'
      ? ['npm install --ignore-scripts', 'npm ci --ignore-scripts', 'npm ls *']
      : [`${m} install --ignore-scripts`]),
    'git add *',
    'git rm *',
    'git mv *',
  ];
  const never = [
    'git push *',
    'git remote *',
    'git config *',
    'git commit *',
    'git submodule *',
    'gh *',
    ...['publish', 'login', 'logout', 'adduser', 'token', 'config', 'exec', 'unpublish'].map((c) => `${m} ${c} *`),
    `${m} * --ignore-scripts=false*`,
    `${m} * --no-ignore-scripts*`,
    `${m} * -g*`,
    `${m} * --global*`,
    `${m} * --prefix*`,
    ...project.held.map((s) => `${m} run ${s}*`),
    'curl *',
    'wget *',
    'ssh *',
    'scp *',
  ];
  const shells = windows ? ['Bash', 'PowerShell'] : ['Bash'];
  const wrap = (list) => shells.flatMap((shell) => list.map((c) => `${shell}(${c})`));
  return {
    commands: commands.map((c) => c.replace(/ \*$/, ' …')),
    tools: ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'TodoWrite', ...shells],
    // `/**` is the working folder, which is the copy.
    allow: ['Read(/**)', 'Edit(/**)', ...wrap(commands)],
    deny: [
      ...wrap(windows ? [...never, 'Remove-Item *', 'Invoke-WebRequest *', 'Invoke-RestMethod *'] : never),
      'WebFetch',
      'WebSearch',
      'Read(.env)',
      'Read(.env.local)',
      'Read(.env.production)',
      'Edit(/.git/**)',
      'Edit(/.claude/**)',
    ],
  };
}

/**
 * How to start npm and the others without a shell. On Windows they are .cmd files, which need one, so go
 * to the JavaScript behind them.
 */
export function packageManager(name) {
  const node = path.dirname(process.execPath);
  if (name === 'bun') {
    const file = which('bun');
    return file && { file, first: [] };
  }
  const inFolder = {
    npm: ['npm', 'bin', 'npm-cli.js'],
    pnpm: ['pnpm', 'bin', 'pnpm.cjs'],
    yarn: ['yarn', 'bin', 'yarn.js'],
  }[name];
  const folders = [node, ...(process.env.PATH ?? process.env.Path ?? '').split(path.delimiter)].filter((d) =>
    path.isAbsolute(d),
  );
  const tries = folders.flatMap((d) => [
    path.join(d, 'node_modules', ...inFolder),
    path.join(d, '..', 'lib', 'node_modules', ...inFolder),
  ]);
  if (name !== 'npm')
    tries.push(
      ...[path.join(node, 'node_modules'), path.join(node, '..', 'lib', 'node_modules')].map((d) =>
        path.join(d, 'corepack', 'dist', `${name}.js`),
      ),
    );
  const script = tries.find((f) => fs.existsSync(f));
  return script ? { file: process.execPath, first: [script] } : null;
}

const tail = (text, lines = 30) =>
  text
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '')
    .trim()
    .split(/\r?\n/)
    .slice(-lines)
    .join('\n')
    .slice(-3000);

/** Gets the project's packages. Resolves to null when there are none to get, or `{ ok, out }`. */
export async function getPackages(copy, options, { scripts = true } = {}) {
  const project = readProject(copy);
  if (!project.packages.length) return null;
  const cmd = packageManager(project.manager);
  if (!cmd) return { ok: false, out: `${project.manager} isn’t on this PC.` };
  const locked = project.manager === 'npm' && fs.existsSync(path.join(copy, 'package-lock.json'));
  const args = [
    locked ? 'ci' : 'install',
    ...(scripts ? [] : ['--ignore-scripts']),
    ...(project.manager === 'npm' ? ['--no-audit', '--no-fund', '--prefer-offline'] : []),
  ];
  const got = await run(cmd.file, [...cmd.first, ...args], { cwd: copy, timeout: 900_000, ...options });
  return { ok: got.code === 0 && !got.ended, ended: got.ended, out: tail(`${got.out}\n${got.err}`) };
}

const CHECKS = ['check', 'typecheck', 'lint', 'build', 'test'];
const SAYS = {
  check: 'Its own check',
  typecheck: 'The type check',
  lint: 'The lint check',
  build: 'The build',
  test: 'The tests',
};

/** Runs the project's own checks. An empty list means it has none. */
export async function runChecks(copy, options, tell = () => {}) {
  const project = readProject(copy);
  const todo = CHECKS.filter((s) => project.safe.includes(s) && !/no test specified/i.test(project.scripts[s]));
  const cmd = packageManager(project.manager);
  const done = [];
  for (const name of todo) {
    const command = `${project.manager} run ${name}`;
    if (!cmd) {
      done.push({
        name: SAYS[name],
        command,
        ok: null,
        out: `${project.manager} isn’t on this PC, so this didn’t run.`,
      });
      continue;
    }
    tell(`Running ${command}`);
    const start = Date.now();
    const got = await run(cmd.file, [...cmd.first, 'run', name], {
      cwd: copy,
      timeout: 600_000,
      ...options,
      env: { ...options.env, CI: '1' },
    });
    if (got.ended === 'stopped') break;
    done.push({
      name: SAYS[name],
      command,
      ok: got.code === 0 && !got.ended,
      seconds: Math.round((Date.now() - start) / 1000),
      out:
        got.ended === 'timeout'
          ? `It was still going after 10 minutes, so it was stopped.\n${tail(got.out)}`
          : tail(`${got.out}\n${got.err}`),
    });
  }
  return done;
}

const TYPES = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  txt: 'text/plain; charset=utf-8',
  xml: 'application/xml',
  wasm: 'application/wasm',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  webmanifest: 'application/manifest+json',
};

/** Shows a folder of finished pages on this PC only. Hidden files such as .env are never sent. */
export async function serveFolder(folder) {
  const server = http.createServer((req, res) => {
    const none = () => ((res.statusCode = 404), res.end('Not found'));
    try {
      if (!/^(localhost|127\.0\.0\.1):\d+$/.test(req.headers.host ?? '')) return none();
      const at = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (/(^|[\\/])\./.test(at) || at.includes('node_modules')) return none();
      const wanted = inside(folder, `.${at}`);
      if (!wanted) return none();
      const file = [wanted, path.join(wanted, 'index.html'), `${wanted}.html`].find((f) =>
        fs.statSync(f, { throwIfNoEntry: false })?.isFile(),
      );
      if (!file) return none();
      res.setHeader('Content-Type', TYPES[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      fs.createReadStream(file)
        .on('error', () => res.destroy())
        .pipe(res);
    } catch {
      none();
    }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    async stop() {
      server.close();
      server.closeAllConnections();
    },
  };
}

/** Starts the project's own server, for ones that aren't a folder of finished pages. */
async function serveProject(copy, { env, keeper, signal }) {
  const project = readProject(copy);
  const script = ['preview', 'start', 'dev'].find((s) => project.scripts[s] && !project.held.includes(s));
  const cmd = script && packageManager(project.manager);
  if (!cmd) return null;
  const off = new AbortController();
  const both = signal ? AbortSignal.any([signal, off.signal]) : off.signal;
  let found;
  const url = new Promise((resolve) => (found = resolve));
  let seen = '';
  const finished = run(cmd.file, [...cmd.first, 'run', script], {
    cwd: copy,
    env,
    keeper,
    signal: both,
    timeout: 2 ** 31 - 1,
    onLine(line) {
      // eslint-disable-next-line no-control-regex
      seen = `${seen}\n${line.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '')}`.slice(-4000);
      const at = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0):(\d+)/.exec(seen);
      if (at) found(`http://localhost:${at[1]}`);
    },
  }).then(() => found(null));
  const at = await Promise.race([url, new Promise((r) => setTimeout(r, 60_000, null).unref())]);
  const stop = async () => {
    off.abort();
    await finished;
  };
  if (at) return { url: at, stop };
  await stop();
  return null;
}

/** Whatever way there is to see the project. Null when it isn't something you look at in a browser. */
export async function serve(copy, options) {
  const page = (dir) => fs.existsSync(path.join(copy, dir, 'index.html'));
  const built = ['dist', 'build', 'out', '_site', path.join('dist', 'client')].find(page);
  const { scripts } = readProject(copy);
  if (built) return serveFolder(path.join(copy, built));
  // An index.html beside a dev script is usually the unbuilt page, which shows nothing by itself.
  if (page('.') && !scripts.dev && !scripts.build) return serveFolder(copy);
  return (
    (await serveProject(copy, options)) ??
    (page('.') ? serveFolder(copy) : page('public') ? serveFolder(path.join(copy, 'public')) : null)
  );
}

/**
 * Opens the result in a hidden browser, notes anything broken and takes pictures.
 * @returns {Promise<{ pictures: object[], check: object | null }>}
 */
export async function takePictures(url, { pages, save, signal }) {
  const browser = await openBrowser();
  if (!browser)
    return {
      pictures: [],
      check: {
        name: 'Opening it in a browser',
        ok: null,
        out: 'There’s no Edge or Chrome on this PC, so there are no pictures.',
      },
    };
  const stop = () => browser.close().catch(() => {});
  signal?.addEventListener('abort', stop, { once: true });
  const wrong = [];
  const pictures = [];
  const home = new URL(url);
  try {
    for (const at of pages) {
      const target = new URL(at, home);
      if (target.origin !== home.origin) continue;
      for (const [size, width, height] of [
        ['PC', 1280, 800],
        ['phone', 390, 844],
      ]) {
        const context = await browser.newContext({
          viewport: { width, height },
          deviceScaleFactor: size === 'phone' ? 2 : 1,
          acceptDownloads: false,
        });
        const page = await context.newPage();
        if (size === 'PC') {
          page.on('pageerror', (e) => wrong.push(`${at}: ${String(e.message).split('\n')[0]}`));
          page.on('response', (r) => {
            if (r.status() >= 400 && new URL(r.url()).origin === home.origin && !/favicon/.test(r.url()))
              wrong.push(`${at}: ${new URL(r.url()).pathname} is missing (${r.status()})`);
          });
        }
        try {
          await page.goto(target.href, { waitUntil: 'load', timeout: 30_000 });
          await page.waitForTimeout(1500); // Let the page finish arriving.
          if (size === 'PC') {
            const empty = await page.evaluate(
              () => !document.body?.innerText.trim() && !document.querySelector('img, svg, canvas, video'),
            );
            if (empty) wrong.push(`${at}: the page is blank`);
          }
          const small = await shrink(await page.screenshot({ timeout: 20_000 }), { max: 1400 });
          if (small)
            pictures.push({ file: await save(small), page: at, size, width: small.width, height: small.height });
        } catch (err) {
          if (signal?.aborted) return { pictures, check: null };
          wrong.push(`${at}: ${/timeout/i.test(err.message) ? 'took too long to open' : 'didn’t open'}`);
        }
        await context.close();
      }
    }
  } finally {
    signal?.removeEventListener('abort', stop);
    await stop();
  }
  const list = [...new Set(wrong)];
  return {
    pictures,
    check: { name: 'Opening it in a browser', ok: list.length === 0, out: list.slice(0, 12).join('\n') },
  };
}
