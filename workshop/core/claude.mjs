/**
 * Asks Claude through Claude Code on this PC, with the login that is already there.
 *
 * Every tool is switched off, so whatever a screenshot or a web page says, Claude can only answer.
 * The question goes in through stdin and nothing goes through a shell.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const MESSAGES = {
  missing: 'Claude Code isn’t installed on this PC yet. Open Set up to see how.',
  'signed-out': 'Claude Code isn’t signed in. Open PowerShell, type claude, and sign in.',
  limit: 'You’ve reached your Claude plan’s limit for now. Try again when it resets.',
  timeout: 'Claude took too long to answer. Try again.',
  stopped: 'Stopped.',
  failed: 'Claude couldn’t answer that. Try again.',
};
const problem = (code, detail) => ({ ok: false, code, message: MESSAGES[code], detail });

/** Where Claude Code is, as a program and the arguments that come first. Null when it isn't found. */
export function findClaude({ env = process.env, home, platform = process.platform } = {}) {
  const command = (file) => (/\.m?js$/.test(file) ? { file: process.execPath, first: [file] } : { file, first: [] });
  if (env.WORKSHOP_CLAUDE) return command(env.WORKSHOP_CLAUDE);

  const windows = platform === 'win32';
  const onPath = (env.PATH ?? env.Path ?? '').split(windows ? ';' : ':').filter(Boolean);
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
  const file = found.find((f) => fs.existsSync(f));
  return file ? command(file) : null;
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

  let flags = null;
  const has = async (cmd, flag) => {
    flags ??= (await run(cmd, ['--help'], { cwd: folder, env, timeout: 20_000 })).out;
    return flags.includes(flag);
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

  async function status() {
    const cmd = findClaude({ home });
    if (!cmd) return { installed: false, signedIn: false, message: MESSAGES.missing };
    const version = await run(cmd, ['--version'], { cwd: folder, env, timeout: 20_000 });
    if (version.code !== 0) return { installed: false, signedIn: false, message: MESSAGES.missing };
    const auth = await run(cmd, ['auth', 'status'], { cwd: folder, env, timeout: 20_000 });
    return {
      installed: true,
      signedIn: auth.code === 0,
      version: version.out.trim().split(' ')[0],
      message: auth.code === 0 ? 'Claude is ready.' : MESSAGES['signed-out'],
    };
  }

  /**
   * @param {{ prompt: string, images?: { data: Buffer, type: string }[], schema?: object, system?: string,
   *   signal?: AbortSignal, timeout?: number }} ask
   */
  async function ask({ prompt, images = [], schema, system, signal, timeout = 240_000 }) {
    const cmd = findClaude({ home });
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
    if (/log ?in|logged out|sign in|authenticat|oauth/i.test(why)) return problem('signed-out', why);
    if (/limit/i.test(why)) return problem('limit', why);
    return problem('failed', why);
  }

  return { ask, status };
}
