/**
 * Asks Claude through Claude Code on this PC, with the login that is already there.
 *
 * Every tool is switched off, so whatever a screenshot or a web page says, Claude can only answer.
 * The question goes in through stdin and nothing goes through a shell.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Puts the newest Claude Code in the person's own folder. A copy that is already there stays. */
export const INSTALL = 'irm https://claude.ai/install.ps1 | iex';
/** Signs in the copy that line installs. The installer doesn't add it to the PATH, so `claude` alone may not work. */
const SIGN_IN = '& "$env:USERPROFILE\\.local\\bin\\claude.exe" auth login';
/** The first version that can say if it's signed in. Older ones take `auth status` as a question for Claude. */
const OLDEST = [2, 1, 41];

const MESSAGES = {
  missing: 'Claude Code isn’t installed on this PC yet. Open Set up to see how.',
  old: 'Claude Code on this PC is too old. Open Set up to see how to update it.',
  'signed-out': 'Claude Code isn’t signed in. Open Set up to see how.',
  limit: 'You’ve reached your Claude plan’s limit for now. Try again when it resets.',
  timeout: 'Claude took too long to answer. Try again.',
  stopped: 'Stopped.',
  failed: 'Claude couldn’t answer that. Try again.',
};
const problem = (code, detail) => ({ ok: false, code, message: MESSAGES[code], detail });

const numbers = (version) => String(version).split('.').map(Number);
const compare = (a, b) => a.map((n, i) => n - b[i]).find((n) => n !== 0) ?? 0;
const tooOld = (version) => Boolean(version) && compare(numbers(version), OLDEST) < 0;

/** Every Claude Code on this PC, as a program and the arguments that come first. There can be more than one. */
export function findCopies({ env = process.env, home, platform = process.platform } = {}) {
  const command = (file) => (/\.m?js$/.test(file) ? { file: process.execPath, first: [file] } : { file, first: [] });
  if (env.WORKSHOP_CLAUDE) return [command(env.WORKSHOP_CLAUDE)];

  const windows = platform === 'win32';
  const onPath = (env.PATH ?? env.Path ?? '')
    .split(windows ? ';' : ':')
    .filter(Boolean)
    // An old Claude app for Windows leaves its own Claude.exe here. Running it would open the app.
    .filter((d) => !windows || !/[\\/]WindowsApps([\\/]|$)/i.test(d));
  const found = [];
  if (!windows) {
    found.push(...onPath.map((d) => path.join(d, 'claude')), path.join(home, '.local', 'bin', 'claude'));
  } else {
    found.push(...onPath.map((d) => path.join(d, 'claude.exe')));
    found.push(path.join(home, '.local', 'bin', 'claude.exe'));
    if (env.LOCALAPPDATA) found.push(path.join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'claude.exe'));
    // npm leaves a claude.cmd, which needs a shell to run. Go to the program behind it instead.
    const npm = [...onPath, ...(env.APPDATA ? [path.join(env.APPDATA, 'npm')] : [])];
    for (const d of npm.filter((dir) => fs.existsSync(path.join(dir, 'claude.cmd')))) {
      const pkg = path.join(d, 'node_modules', '@anthropic-ai', 'claude-code');
      found.push(path.join(pkg, 'bin', 'claude.exe'), path.join(pkg, 'cli.js'));
    }
  }
  const seen = new Set();
  return found
    .filter((f) => {
      const key = windows ? path.resolve(f).toLowerCase() : path.resolve(f);
      return fs.existsSync(f) && !seen.has(key) && seen.add(key);
    })
    .map(command);
}

async function askVersion(cmd, env, timeout) {
  const { code, out } = await run(cmd, ['--version'], { cwd: os.tmpdir(), env, timeout });
  return (code === 0 && /^\s*v?(\d+\.\d+\.\d+)/.exec(out)?.[1]) || null;
}
/** What each copy said its version is. An update changes the file, so it's asked again after one. */
const versions = new Map();

/**
 * The newest Claude Code on this PC, with its version, or null. Updating one copy leaves the others as they
 * were, and an old one can come first on the PATH.
 *
 * @param {{ env?: object, home: string, platform?: string, fresh?: boolean, timeout?: number }} where
 *   `fresh` asks every copy again.
 * @returns {Promise<{ file: string, first: string[], version: string | null, key: string } | null>}
 *   `version` is null when it didn't say.
 */
export async function findClaude({ fresh = false, timeout = 15_000, ...where } = {}) {
  const copies = await Promise.all(
    findCopies(where).map(async (cmd) => {
      const file = cmd.first[0] ?? cmd.file;
      const { mtimeMs, size } = fs.statSync(file, { throwIfNoEntry: false }) ?? {};
      const key = `${file}|${mtimeMs}|${size}`;
      if (fresh || !versions.has(key)) versions.set(key, askVersion(cmd, { ...process.env, ...where.env }, timeout));
      const version = await versions.get(key);
      if (!version) versions.delete(key); // It may have been busy. Ask again next time.
      return { ...cmd, key, version };
    }),
  );
  const known = copies.filter((c) => c.version);
  known.sort((a, b) => compare(numbers(b.version), numbers(a.version)));
  return known[0] ?? copies[0] ?? null;
}

/** The line that signs this copy in, with its full path. */
export function signInLine(cmd, platform = process.platform) {
  const windows = platform === 'win32';
  const quote = (text) => `'${text.replaceAll("'", windows ? "''" : "'\\''")}'`;
  return `${windows ? '& ' : ''}${[cmd.file, ...cmd.first].map(quote).join(' ')} auth login`;
}

/** Runs a program to the end. Never rejects. */
function run(cmd, args, { input, cwd, env, timeout, signal }) {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let ended = null;
    const child = spawn(cmd.file, [...cmd.first, ...args], { cwd, env, windowsHide: true });
    const stop = (why) => {
      ended ??= why;
      child.kill();
    };
    const timer = setTimeout(() => stop('timeout'), timeout);
    const onAbort = () => stop('stopped');
    if (signal?.aborted) onAbort();
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.setEncoding('utf8').on('data', (d) => (out += d));
    child.stderr.setEncoding('utf8').on('data', (d) => (err += d));
    const done = (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve({ code, out, err, ended });
    };
    child.on('error', (e) => {
      err += String(e);
      done(-1);
    });
    child.on('close', done);
    child.stdin.on('error', () => {}); // It may quit before reading everything.
    child.stdin.end(input ?? '');
  });
}

export function makeClaude({ home, folder, log = () => {}, atOnce = 2 }) {
  fs.mkdirSync(folder, { recursive: true });
  // An API key set for something else would be billed separately. Use the plan's login.
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;

  const helps = new Map();
  const has = async (cmd, flag) => {
    if (!helps.has(cmd.key))
      helps.set(cmd.key, (await run(cmd, ['--help'], { cwd: folder, env, timeout: 20_000 })).out);
    return helps.get(cmd.key).includes(flag);
  };

  let busy = 0;
  const waiting = [];
  const turn = async () => {
    if (busy >= atOnce) await new Promise((r) => waiting.push(r));
    busy++;
    return () => {
      busy--;
      waiting.shift()?.();
    };
  };

  /** For Set up. It looks at everything again, so an update or a new copy shows up. */
  async function status() {
    const cmd = await findClaude({ home, fresh: true });
    const say = (state, message, more) => ({
      state,
      message,
      installed: state !== 'missing',
      signedIn: state === 'ready',
      version: cmd?.version ?? null,
      ...more,
    });
    if (!cmd?.version)
      return say('missing', 'Claude Code isn’t installed on this PC yet.', { install: INSTALL, signIn: SIGN_IN });
    if (tooOld(cmd.version))
      return say('old', `Claude Code on this PC is too old. Workshop needs ${OLDEST.join('.')} or newer.`, {
        install: INSTALL,
      });
    const auth = await run(cmd, ['auth', 'status'], { cwd: folder, env, timeout: 20_000 });
    if (auth.code === 0) return say('ready', 'Claude is ready.');
    return say('signed-out', 'Claude Code isn’t signed in.', { signIn: signInLine(cmd) });
  }

  /**
   * @param {{ prompt: string, images?: { data: Buffer, type: string }[], schema?: object, system?: string,
   *   signal?: AbortSignal, timeout?: number }} ask
   */
  async function ask({ prompt, images = [], schema, system, signal, timeout = 240_000 }) {
    const cmd = await findClaude({ home });
    if (!cmd) return problem('missing');
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'];
    args.push('--tools', '', '--strict-mcp-config');
    // Newer switches: leave out other skills, hooks and notes, and don't fill the chat history.
    for (const flag of ['--safe-mode', '--no-session-persistence']) if (await has(cmd, flag)) args.push(flag);
    if (system) args.push('--system-prompt', system);
    if (schema) args.push('--json-schema', JSON.stringify(schema));

    const content = images.map((i) => ({
      type: 'image',
      source: { type: 'base64', media_type: i.type, data: i.data.toString('base64') },
    }));
    content.push({ type: 'text', text: prompt });
    const input = JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n';

    const release = await turn();
    let got;
    try {
      got = await run(cmd, args, { input, cwd: folder, env, timeout, signal });
    } finally {
      release();
    }
    if (got.ended) return problem(got.ended);

    let result = null;
    for (const line of got.out.split('\n')) {
      if (!line.startsWith('{')) continue;
      try {
        const m = JSON.parse(line);
        if (m.type === 'result') result = m;
      } catch {
        // A cut-off line: the check below catches a missing result.
      }
    }
    if (result && !result.is_error && result.subtype === 'success') {
      if (!schema) return { ok: true, text: String(result.result ?? '') };
      if (result.structured_output) return { ok: true, data: result.structured_output };
    }
    const why = `${result?.result ?? ''} ${got.err}`.trim().slice(0, 600);
    log('claude failed', got.code, result?.subtype ?? 'no result', why);
    if (/log ?in|logged out|sign in|authenticat|oauth/i.test(why))
      return problem(tooOld(cmd.version) ? 'old' : 'signed-out', why);
    if (/limit/i.test(why)) return problem('limit', why);
    return problem('failed', why);
  }

  return { ask, status };
}
