/** Runs the two Windows scripts: one that looks, and one that does a single thing. */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** Anything but plain letters goes as \uXXXX, so the text arrives whole whatever Windows is set to. */
const plain = (value) =>
  JSON.stringify(value).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** The program for a script, or null when this isn't Windows. Tests put a stand-in here. */
export function command(script, { env = process.env, platform = process.platform } = {}) {
  if (env.WORKSHOP_BLOAT_PC) return { file: process.execPath, args: [env.WORKSHOP_BLOAT_PC, script] };
  if (platform !== 'win32') return null;
  const windows = env.SystemRoot || env.windir || 'C:\\Windows';
  return {
    file: path.win32.join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    args: ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, `${script}.ps1`)],
  };
}

/**
 * Starts a script and hands over each thing it says.
 * @returns {{ over: Promise<{ code: number | string, errors: string }>, stop: () => void }}
 */
export function run(script, { ask, onSay, timeout } = {}) {
  const { file, args } = command(script);
  const child = spawn(file, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let rest = '';
  let errors = '';
  child.stdin.on('error', () => {});
  child.stdin.end(ask ? `${plain(ask)}\n` : '');
  child.stdout.setEncoding('utf8').on('data', (d) => {
    const lines = (rest + d).split(/\r?\n/);
    rest = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('{')) continue;
      let said;
      try {
        said = JSON.parse(line);
      } catch {
        continue;
      }
      onSay?.(said);
    }
  });
  child.stderr.setEncoding('utf8').on('data', (d) => (errors = (errors + d).slice(-800)));
  const timer = timeout && setTimeout(() => child.kill(), timeout);
  const over = new Promise((resolve) => {
    child.on('error', (err) => (clearTimeout(timer), resolve({ code: err.code, errors })));
    child.on('close', (code) => (clearTimeout(timer), resolve({ code: code ?? 'stopped', errors: errors.trim() })));
  });
  return { over, stop: () => child.kill() };
}
