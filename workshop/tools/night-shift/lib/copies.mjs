/**
 * Makes the copy a job works in, saves the work, and takes it back to the project or up to GitHub.
 *
 * The original is only ever read here, except in `bringIn`, which runs after the person says yes.
 * After a run nothing in the copy's git settings is trusted: they are put back as they were first.
 */
import fs from 'node:fs';
import path from 'node:path';
import { inside } from '../../../core/store.mjs';
import { run, which } from './programs.mjs';
import { secretFile } from '../../../core/secrets.mjs';

const SKIP_FOLDERS = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  '.venv',
  'venv',
  '__pycache__',
  '.next',
  '.nuxt',
  '.astro',
  '.cache',
  '.turbo',
  '.parcel-cache',
  '.vercel',
  '.netlify',
  '$recycle.bin',
  'system volume information',
]);
const MAX_FILES = 20_000;
const MAX_BYTES = 2e9;
const BIG_FILE = 2e8;

/** What went wrong, in words for the person. */
export class CopyProblem extends Error {}

/** Runs git with hooks and background helpers off. `at` is the project, or null. */
export async function git(at, args, { env, own = false, ...options } = {}) {
  const file = which('git');
  if (!file) throw new CopyProblem('Git isn’t installed on this PC. Get it from git-scm.com, then try again.');
  const safe = [
    'core.hooksPath=/dev/null',
    'core.fsmonitor=false',
    'core.longpaths=true',
    'gc.auto=0',
    'maintenance.auto=false',
    'protocol.ext.allow=never',
  ];
  const first = safe.flatMap((s) => ['-c', s]);
  // The copy names its own git folder. Otherwise, if a run deleted it, git would use a folder further up.
  if (at && own) first.push(`--git-dir=${path.join(at, '.git')}`, `--work-tree=${at}`);
  return run(file, [...first, ...args], {
    cwd: at ?? undefined,
    plain: true,
    ...options,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_OPTIONAL_LOCKS: '0',
      GIT_LITERAL_PATHSPECS: '1',
      LC_ALL: 'C',
      ...env,
    },
  });
}
async function must(at, args, options, message = 'Git couldn’t do that.') {
  const got = await git(at, args, options);
  if (got.ended === 'stopped') throw new CopyProblem('Stopped.');
  if (got.code !== 0) throw Object.assign(new CopyProblem(message), { detail: got.err.trim().slice(-600) });
  return got.out;
}

/** `owner/name` when an address is on GitHub, else null. */
export function gitHubRepo(address) {
  const m =
    /^(?:https:\/\/(?:[^/@\s]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(
      address ?? '',
    );
  return m && !/^\.+$/.test(m[2]) ? `${m[1]}/${m[2]}` : null;
}

export const branchName = (title, id) => {
  const short = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 32)
    .replace(/^-+|-+$/g, '');
  return `workshop/${short || 'job'}-${id}`;
};

/** Looks at a folder without changing anything in it. */
export async function lookAt(folder, { home, data }) {
  if (typeof folder !== 'string' || !path.isAbsolute(folder)) throw new CopyProblem('Choose a folder on this PC.');
  if (/^[\\/]{2}/.test(folder)) throw new CopyProblem('That folder is on another computer. Copy it to this PC first.');
  let at;
  try {
    at = fs.realpathSync(folder);
    if (!fs.statSync(at).isDirectory()) throw new Error('not a folder');
  } catch {
    throw new CopyProblem('That folder isn’t there any more. Choose another one.');
  }
  const has = (parent, child) =>
    child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
  if (path.dirname(at) === at || has(at, path.resolve(home)))
    throw new CopyProblem('That’s too big. Choose the folder of one project.');
  if (has(path.resolve(data), at))
    throw new CopyProblem('That’s where Workshop keeps its own files. Choose one of your projects.');

  const top = await git(at, ['rev-parse', '--show-toplevel']);
  if (/dubious ownership/.test(top.err))
    throw new CopyProblem(
      'Git doesn’t trust that folder because another Windows user owns it. Copy the project to a folder of yours.',
    );
  const root = top.code === 0 ? path.resolve(top.out.trim()) : null;
  const head = root ? await git(root, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']) : null;
  if (!root || head.code !== 0) {
    if (has(at, path.resolve(data)))
      throw new CopyProblem('Workshop’s own files are in that folder. Choose one of your projects.');
    return { folder: at, name: path.basename(at), git: false, github: null, branch: null, unsaved: 0 };
  }
  const read = async (...args) => (await git(root, args)).out.trim();
  const origin = await read('config', '--get', 'remote.origin.url');
  const changes = await read('status', '--porcelain', '--untracked-files=normal');
  return {
    folder: root,
    name: path.basename(root),
    git: true,
    github: gitHubRepo(origin),
    ssh: /^(ssh:|git@)/i.test(origin),
    branch: (await read('symbolic-ref', '--quiet', '--short', 'HEAD')) || null,
    unsaved: changes ? changes.split('\n').length : 0,
    submodules: fs.existsSync(path.join(root, '.gitmodules')),
  };
}

/** Copies a folder that has no git. Returns what was left behind, and why. */
export async function copyFolder(from, to, { signal } = {}) {
  const left = [];
  let files = 0;
  let bytes = 0;
  const walk = async (rel) => {
    for (const item of await fs.promises.readdir(path.join(from, rel), { withFileTypes: true })) {
      if (signal?.aborted) throw new CopyProblem('Stopped.');
      const name = path.join(rel, item.name);
      const source = path.join(from, name);
      if (item.isSymbolicLink()) left.push({ name, why: 'It’s a link to somewhere else.' });
      else if (item.isDirectory()) {
        if (SKIP_FOLDERS.has(item.name.toLowerCase())) continue;
        await fs.promises.mkdir(path.join(to, name), { recursive: true });
        await walk(name);
      } else if (item.isFile()) {
        if (secretFile(item.name)) {
          left.push({ name, why: 'It’s for passwords or keys.' });
          continue;
        }
        const { size } = await fs.promises.stat(source);
        if (size > BIG_FILE) {
          left.push({ name, why: 'It’s very big.' });
          continue;
        }
        files++;
        bytes += size;
        if (files > MAX_FILES || bytes > MAX_BYTES)
          throw new CopyProblem('That folder is too big to copy. Choose the folder of one project.');
        await fs.promises.copyFile(source, path.join(to, name));
      }
    }
  };
  await fs.promises.mkdir(to, { recursive: true });
  await walk('');
  return left;
}

/** Never saved by night shift, whatever the project's own .gitignore says. */
const EXCLUDE = [
  'node_modules/',
  '.env',
  '.env.*',
  '!.env.example',
  '!.env.sample',
  '!.env.template',
  '.DS_Store',
  'Thumbs.db',
  '',
].join('\n');

const settings = (copy) => path.join(copy, '.git', 'config');
const saveSettings = (copy) => fs.readFileSync(settings(copy), 'utf8');

/**
 * Makes the job's copy on its own new branch, with no address to push to.
 * @returns {Promise<{ copy: string, branch: string, base: string, config: string, left: object[] }>}
 */
export async function makeCopy(job, { folder, signal }) {
  const copy = path.join(folder, 'project');
  await clearAway(folder);
  fs.mkdirSync(folder, { recursive: true });
  // Tools look in the folders above for one of these. Without it, npm would install into Workshop itself.
  fs.writeFileSync(path.join(folder, 'package.json'), '{ "private": true }\n');
  const branch = branchName(job.title, job.id);
  const place = job.place;
  let left = [];
  const own = { own: true, signal };

  if (place.kind === 'copy' && place.git) {
    const message = 'The project couldn’t be copied.';
    await must(
      null,
      ['clone', '--no-hardlinks', '--single-branch', '--no-tags', '--quiet', '--', place.folder, copy],
      { signal, timeout: 600_000 },
      message,
    );
    await must(copy, ['remote', 'remove', 'origin'], own);
    await must(copy, ['checkout', '--quiet', '-b', branch], own);
  } else {
    if (place.kind === 'copy') left = await copyFolder(place.folder, copy, { signal });
    else fs.mkdirSync(copy);
    await must(null, ['init', '--quiet', '--', copy], { signal });
    // Keep every byte as it is, so files can go back unchanged.
    for (const [k, v] of [
      ['core.autocrlf', 'false'],
      ['core.safecrlf', 'false'],
    ])
      await must(copy, ['config', k, v], own);
    await must(copy, ['symbolic-ref', 'HEAD', `refs/heads/${branch}`], own);
  }
  fs.mkdirSync(path.join(copy, '.git', 'info'), { recursive: true });
  fs.writeFileSync(path.join(copy, '.git', 'info', 'exclude'), EXCLUDE);
  if (place.kind !== 'copy' || !place.git)
    await commit(copy, { branch, parent: null, message: 'Before night shift', signal });
  const base = (await must(copy, ['rev-parse', 'HEAD'], own)).trim();
  return { copy, branch, base, config: saveSettings(copy), left };
}

/** Puts the copy's git settings back, so nothing a run left in them can act later. */
export function resetSettings(copy, config) {
  const dir = path.join(copy, '.git');
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!stat?.isDirectory())
    throw new CopyProblem('The copy was damaged during the run, so nothing could be saved from it.');
  for (const name of ['config', 'config.worktree', 'commondir', 'hooks', 'info', path.join('objects', 'info')])
    fs.rmSync(path.join(dir, name), { recursive: true, force: true });
  for (const name of ['info', path.join('objects', 'info')]) fs.mkdirSync(path.join(dir, name), { recursive: true });
  fs.writeFileSync(settings(copy), config);
  fs.writeFileSync(path.join(dir, 'info', 'exclude'), EXCLUDE);
  fs.rmSync(path.join(dir, 'index.lock'), { force: true });
}

/** Saves everything in the copy as one commit on the job's branch. Null when nothing changed. */
export async function commit(copy, { branch, parent, message, signal }) {
  const own = { own: true, signal, timeout: 300_000 };
  await must(copy, ['add', '--all', '--', '.'], own, 'The work couldn’t be saved in the copy.');
  // A secrets file someone added on purpose still stays out.
  const listed = (await must(copy, ['ls-files', '-z', '--cached'], own)).split('\0');
  const before = parent
    ? new Set((await must(copy, ['ls-tree', '-r', '-z', '--name-only', parent], own)).split('\0'))
    : new Set();
  const secret = listed.filter((f) => f && !before.has(f) && secretFile(f));
  if (secret.length) await must(copy, ['rm', '--cached', '--quiet', '-f', '--', ...secret], own);
  const tree = (await must(copy, ['write-tree'], own)).trim();
  if (parent && tree === (await must(copy, ['rev-parse', `${parent}^{tree}`], own)).trim()) {
    await must(copy, ['update-ref', `refs/heads/${branch}`, parent], own);
    await must(copy, ['symbolic-ref', 'HEAD', `refs/heads/${branch}`], own);
    return null;
  }
  const who = {};
  if (!(await git(copy, ['config', '--get', 'user.email'], own)).out.trim())
    for (const role of ['AUTHOR', 'COMMITTER'])
      Object.assign(who, {
        [`GIT_${role}_NAME`]: 'Workshop night shift',
        [`GIT_${role}_EMAIL`]: 'night-shift@workshop.invalid',
      });
  // One commit straight on top of the start, so what gets checked is all there is.
  const id = (
    await must(copy, ['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-F', '-'], {
      ...own,
      env: who,
      input: message,
    })
  ).trim();
  await must(copy, ['update-ref', `refs/heads/${branch}`, id], own);
  await must(copy, ['symbolic-ref', 'HEAD', `refs/heads/${branch}`], own);
  return id;
}

/** The files a commit changed: `{ name, how: 'added' | 'changed' | 'removed' }`. */
export async function changedFiles(copy, from, to) {
  const out = await must(copy, ['diff', '--name-status', '--no-renames', '--no-ext-diff', '-z', from, to], {
    own: true,
  });
  const parts = out.split('\0');
  const files = [];
  for (let i = 0; i + 1 < parts.length; i += 2)
    files.push({ name: parts[i + 1], how: { A: 'added', D: 'removed' }[parts[i]] ?? 'changed' });
  return files;
}

/** Every line a commit added, by file, with binary files read as text too. */
export async function addedText(copy, from, to) {
  const args = [
    'diff',
    '--unified=0',
    '--text',
    '--no-renames',
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '--src-prefix=a/',
    '--dst-prefix=b/',
    from,
    to,
  ];
  const { out, code } = await git(copy, ['-c', 'core.quotePath=false', ...args], {
    own: true,
    max: 2e8,
    timeout: 120_000,
  });
  if (code !== 0) throw new CopyProblem('The changes couldn’t be read.');
  const files = new Map();
  let name = '';
  let line = 0;
  let heading = true;
  for (const text of out.split('\n')) {
    if (text.startsWith('diff --git ')) heading = true;
    else if (heading && text.startsWith('+++ ')) name = text.replace(/^\+\+\+ "?(?:b\/)?/, '').replace(/"?\t?$/, '');
    else if (text.startsWith('@@ ')) {
      heading = false;
      line = Number(/\+(\d+)/.exec(text)[1]);
    } else if (!heading && text.startsWith('+')) {
      if (!files.has(name)) files.set(name, []);
      files.get(name).push({ line: line++, text: text.slice(1) });
    }
  }
  return files;
}

/** Whether everything the branch stands on is already on GitHub, so pushing uploads only the new work. */
export async function alreadyThere(copy, address, base, signal) {
  const got = await git(
    copy,
    ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--', address, '+refs/heads/*:refs/workshop/there/*'],
    { own: true, signal, timeout: 300_000 },
  );
  if (got.code !== 0)
    throw Object.assign(new CopyProblem('GitHub couldn’t be reached.'), { detail: got.err.trim().slice(-600) });
  const heads = await must(
    copy,
    ['for-each-ref', `--contains=${base}`, '--format=%(refname)', 'refs/workshop/there/'],
    { own: true },
  );
  return heads
    .split('\n')
    .filter(Boolean)
    .map((r) => r.replace('refs/workshop/there/', ''));
}

/** Points the job's branch at its own commit, whatever happened to it since. */
export async function setBranch(copy, branch, id) {
  await must(copy, ['update-ref', `refs/heads/${branch}`, id], { own: true });
}

/** Up to 200 of a project's files, for telling Claude what's there. Leaves out the ones that hold secrets. */
export async function listFiles(place) {
  let names = [];
  if (place.git) names = (await git(place.folder, ['ls-files', '-z'])).out.split('\0');
  else {
    const folders = [''];
    while (folders.length && names.length < 400) {
      const at = folders.shift();
      for (const item of fs.readdirSync(path.join(place.folder, at), { withFileTypes: true })) {
        const name = path.join(at, item.name);
        if (item.isFile()) names.push(name);
        else if (item.isDirectory() && !SKIP_FOLDERS.has(item.name.toLowerCase())) folders.push(name);
      }
    }
  }
  return names.filter((n) => n && !secretFile(n)).slice(0, 200);
}

/** Pushes one commit to the job's own new branch and nothing else. Never forced. */
export async function push(copy, { address, branch, commit: id, signal }) {
  if (!/^workshop\/[a-z0-9-]+$/.test(branch)) throw new CopyProblem('That isn’t a branch night shift made.');
  await must(
    copy,
    [
      '-c',
      'push.followTags=false',
      'push',
      '--no-force',
      '--no-follow-tags',
      '--no-verify',
      '--quiet',
      '--',
      address,
      `${id}:refs/heads/${branch}`,
    ],
    { own: true, signal, timeout: 300_000 },
    'GitHub didn’t take the branch.',
  );
}

async function show(copy, commitId, name) {
  const got = await git(copy, ['cat-file', 'blob', `${commitId}:${name}`], { own: true, binary: true, max: 1e9 });
  if (got.code !== 0) throw new CopyProblem(`“${name}” couldn’t be read from the copy, so nothing was changed.`);
  return got.out;
}

/** Brings finished work into the person's project. Only called after they say yes. */
export async function bringIn(job, { copy, backup, switchTo = false, into }) {
  const { base, commit: made, branch } = job.result;
  if (job.place.kind === 'new') {
    const name = branch.slice('workshop/'.length).replace(/-[a-z0-9]+$/, '');
    let target = path.join(into, name);
    for (let i = 2; fs.existsSync(target); i++) target = path.join(into, `${name}-${i}`);
    fs.mkdirSync(into, { recursive: true });
    await must(null, ['clone', '--quiet', '--no-hardlinks', '--', copy, target]);
    await must(target, ['remote', 'remove', 'origin'], { own: true });
    await must(target, ['branch', '--quiet', '-m', 'main'], { own: true });
    return { kind: 'folder', folder: target };
  }
  const folder = job.place.folder;
  if (!fs.existsSync(folder)) throw new CopyProblem('Your project isn’t where it was. Nothing was changed.');
  if (job.place.git) {
    const ref = `refs/heads/${branch}`;
    await must(
      folder,
      ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--', copy, `${ref}:${ref}`],
      {},
      'The branch couldn’t be added to your project.',
    );
    if (!switchTo) return { kind: 'branch', folder, branch };
    const from = (await git(folder, ['symbolic-ref', '--quiet', '--short', 'HEAD'])).out.trim();
    if ((await must(folder, ['status', '--porcelain', '--untracked-files=no'])).trim())
      return {
        kind: 'branch',
        folder,
        branch,
        note: 'Your project has changes that aren’t saved in git, so it wasn’t switched.',
      };
    const moved = await git(folder, ['switch', '--quiet', branch]);
    if (moved.code !== 0)
      return { kind: 'branch', folder, branch, note: 'Your project couldn’t be switched, so it stayed as it was.' };
    return { kind: 'branch', folder, branch, switched: true, from };
  }

  // No git, so files are copied back. Anything the person changed since stops it.
  const files = await changedFiles(copy, base, made);
  const root = fs.realpathSync(folder);
  const plan = [];
  const clash = [];
  for (const { name, how } of files) {
    const target = inside(root, name);
    if (!target) throw new CopyProblem(`“${name}” would land outside your project, so nothing was changed.`);
    const now = fs.existsSync(target) ? fs.readFileSync(target) : null;
    const was = how === 'added' ? null : await show(copy, base, name);
    if (now === null ? was !== null : was === null || !now.equals(was)) clash.push(name);
    plan.push({ name, target, how, had: now !== null });
  }
  if (clash.length)
    throw new CopyProblem(
      `You changed ${clash.slice(0, 3).join(', ')}${clash.length > 3 ? ' and more' : ''} since night shift made its copy, so nothing was replaced.`,
    );
  const fresh = new Map();
  for (const { name, how } of plan) if (how !== 'removed') fresh.set(name, await show(copy, made, name));
  for (const { name, target, had } of plan)
    if (had) {
      fs.mkdirSync(path.dirname(path.join(backup, name)), { recursive: true });
      fs.copyFileSync(target, path.join(backup, name));
    }
  for (const { name, target, how } of plan) {
    if (how === 'removed') fs.rmSync(target, { force: true });
    else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, fresh.get(name));
    }
  }
  return { kind: 'files', folder, count: plan.length, backup: plan.some((p) => p.had) ? backup : null };
}

/** Deletes a job's copy. Git marks its files read-only, which stops Windows deleting them at first. */
export async function clearAway(folder) {
  const go = () => fs.promises.rm(folder, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
  try {
    await go();
  } catch {
    for (const f of await fs.promises.readdir(folder, { recursive: true, withFileTypes: true }))
      if (f.isFile()) await fs.promises.chmod(path.join(f.parentPath, f.name), 0o666).catch(() => {});
    await go();
  }
}
