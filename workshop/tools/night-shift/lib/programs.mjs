/** Starts programs, and ends everything they started. */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const WINDOWS = process.platform === 'win32';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The full path of a program, or null. Windows looks in the working folder first when it's given a bare
 * name, so a git.exe left in a project would run instead of the real one. A full path avoids that.
 */
export function which(name, env = process.env) {
  const folders = (env.PATH ?? env.Path ?? '').split(path.delimiter).filter((d) => path.isAbsolute(d));
  const file = WINDOWS ? `${name}.exe` : name;
  return folders.map((d) => path.join(d, file)).find((f) => fs.existsSync(f)) ?? null;
}
export const system32 = (...parts) => path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', ...parts);

/** Every process as `{ pid, parent }`, on Linux and Mac. */
async function processes() {
  const { out } = await run('/bin/ps', ['-axo', 'pid=,ppid='], { timeout: 5000, plain: true });
  return out.split('\n').flatMap((line) => {
    const [pid, parent] = line.trim().split(/\s+/).map(Number);
    return pid ? [{ pid, parent }] : [];
  });
}

/** The processes a run started: its children and theirs, and any that broke away but still carry its mark. */
export async function familyOf(pid, mark) {
  const all = await processes();
  const family = new Set(all.some((p) => p.pid === pid) ? [pid] : []);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of all)
      if (!family.has(p.pid) && (p.parent === pid || family.has(p.parent))) {
        family.add(p.pid);
        grew = true;
      }
  }
  if (mark && fs.existsSync('/proc/self/environ'))
    for (const p of all)
      try {
        if (fs.readFileSync(`/proc/${p.pid}/environ`, 'latin1').split('\0').includes(`WORKSHOP_RUN=${mark}`))
          family.add(p.pid);
      } catch {
        // Not ours to read, so not ours.
      }
  family.delete(process.pid);
  return [...family];
}

const send = (pid, signal) => {
  try {
    process.kill(pid, signal);
  } catch {
    // It has already gone.
  }
};

/** Ends one run's processes, politely first. Nothing outside its family is touched. */
export async function endFamily(pid, mark, keeper) {
  if (WINDOWS) {
    keeper?.end(pid);
    await run(system32('taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { timeout: 15_000, plain: true });
    return;
  }
  for (const p of await familyOf(pid, mark)) send(p, 'SIGTERM');
  for (let i = 0; i < 15; i++) {
    await sleep(100);
    if (!(await familyOf(pid, mark)).length) return;
  }
  for (let i = 0; i < 5; i++) {
    const left = await familyOf(pid, mark);
    if (!left.length) return;
    for (const p of left) send(p, 'SIGKILL');
    await sleep(100);
  }
}

/**
 * Runs a program to the end. Never rejects.
 *
 * Unless it's `plain`, the whole family is ended when it finishes, is stopped or runs out of time.
 * @returns {Promise<{ code: number, out: string, err: string, ended: null | 'timeout' | 'stopped' }>}
 */
export function run(file, args, options = {}) {
  const {
    cwd,
    env = process.env,
    input,
    timeout = 60_000,
    signal,
    onLine,
    onStart,
    keeper,
    plain,
    binary,
    max = 4e6,
  } = options;
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve({ code: -1, out: '', err: '', ended: 'stopped' });
    const mark = randomBytes(12).toString('hex');
    const child = spawn(file, args, { cwd, env: plain ? env : { ...env, WORKSHOP_RUN: mark }, windowsHide: true });
    let ended = null;
    let ending = null;
    let settled = false;
    const chunks = [];
    let size = 0;
    let err = '';
    let rest = '';

    const end = () =>
      (ending ??= plain ? (child.kill('SIGKILL'), Promise.resolve()) : endFamily(child.pid, mark, keeper));
    const stop = (why) => {
      ended ??= why;
      if (child.pid) end();
    };
    const timer = setTimeout(() => stop('timeout'), timeout);
    const onAbort = () => stop('stopped');
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (d) => {
      if (size < max) chunks.push(d);
      size += d.length;
      if (!onLine) return;
      rest += d.toString('utf8');
      const lines = rest.split('\n');
      rest = lines.pop();
      lines.forEach(onLine);
    });
    child.stderr.setEncoding('utf8').on('data', (d) => (err = (err + d).slice(-200_000)));
    const done = async (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (onLine && rest) onLine(rest);
      if (!plain && child.pid) await end();
      const out = Buffer.concat(chunks);
      resolve({ code: code ?? -1, out: binary ? out : out.toString('utf8'), err, ended });
    };
    child.on('error', (e) => {
      err += String(e);
      done(-1);
    });
    child.on('exit', (code) => {
      // Something it left running can hold the output open, so end that, and don't wait for ever.
      if (!plain) end();
      setTimeout(() => done(code), 5000).unref();
    });
    child.on('close', done);
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
    if (child.pid) onStart?.({ pid: child.pid, mark });
  });
}

const PRIVATE_NAME = /token|secret|passw|api_?key|access_?key|credential|private_?key|_auth$|_pat$/i;

/**
 * The settings a night's work runs with. It can't reach any git server, isn't signed in to GitHub or npm,
 * and doesn't get the keys in this PC's environment. Claude keeps its own sign-in.
 */
export function lockedEnv(empty, { claude = false } = {}) {
  fs.mkdirSync(empty, { recursive: true });
  const npmrc = path.join(empty, 'npmrc');
  if (!fs.existsSync(npmrc)) fs.writeFileSync(npmrc, '');
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^ANTHROPIC_(API_KEY|AUTH_TOKEN)$/i.test(k) || /^(GIT_|npm_)/i.test(k)) continue;
    if (PRIVATE_NAME.test(k) && !(claude && /^CLAUDE_/i.test(k))) continue;
    env[k] = v;
  }
  for (const k of [
    'npm_config_https_proxy',
    'npm_config_proxy',
    'npm_config_noproxy',
    'npm_config_cache',
    'npm_config_registry',
  ])
    if (process.env[k]) env[k] = process.env[k];
  return Object.assign(env, {
    GIT_ALLOW_PROTOCOL: 'none',
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'credential.helper',
    GIT_CONFIG_VALUE_0: '',
    GCM_INTERACTIVE: 'never',
    GH_CONFIG_DIR: empty,
    npm_config_userconfig: npmrc,
    NO_COLOR: '1',
    NO_UPDATE_NOTIFIER: '1',
  });
}
