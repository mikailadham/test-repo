/** Starts the Windows helper, listens to it, and starts it again if it falls over. */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const AGAIN = [500, 2000, 5000, 15_000];
const FORGET = 5 * 60_000;

/** The program to run, or null when there is none for this kind of computer. */
export function helperCommand({ env = process.env, platform = process.platform } = {}) {
  if (env.WORKSHOP_BUG_HELPER) return { file: process.execPath, first: [env.WORKSHOP_BUG_HELPER] };
  if (platform !== 'win32') return null;
  const windows = env.SystemRoot || env.windir || 'C:\\Windows';
  return {
    file: path.win32.join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    first: [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      path.join(HERE, 'helper.ps1'),
    ],
  };
}

/**
 * @param {{ command: { file: string, first: string[] } | null, folder: string, shortcut: () => ({ mods: number, key: number } | null),
 *   onPicture: (picture: object) => void, onChange: () => void, log?: (...parts: unknown[]) => void, again?: number[], patience?: number }} options
 *   `shortcut` is asked each time it starts, so it always takes the newest one.
 */
export function makeHelper({
  command,
  folder,
  shortcut,
  onPicture,
  onChange,
  log = () => {},
  again = AGAIN,
  patience = 30_000,
}) {
  let child = null;
  let falls = [];
  let retry = null;
  let stopping = false;
  /** starting, on, off, taken, blocked, stopped or none */
  let status = command ? 'starting' : 'none';
  const waiting = new Set();

  const set = (next) => {
    if (status === next) return;
    status = next;
    onChange();
  };
  const tell = (line) => {
    if (!child?.stdin.writable) return false;
    child.stdin.write(`${line}\n`);
    return true;
  };
  /** Waits for the helper to say something, or gives null. */
  const hear = (wanted, ms) =>
    new Promise((resolve) => {
      const entry = { wanted, done: (said) => (clearTimeout(timer), waiting.delete(entry), resolve(said)) };
      const timer = setTimeout(() => entry.done(null), ms);
      waiting.add(entry);
    });

  function heard(said) {
    if (said.event === 'ready') set(shortcut() ? 'starting' : 'off');
    if (said.event === 'shortcut' && said.ok) set('on');
    // A change that didn't work leaves the old shortcut as it was. Only the first one can leave us with none.
    if (said.event === 'shortcut' && !said.ok && status === 'starting') set('taken');
    if (said.event === 'blocked') set('blocked');
    if (said.event === 'failed') log('no picture', said.text);
    for (const w of [...waiting]) if (w.wanted(said)) w.done(said);
    if (said.event === 'picture') onPicture(said);
  }

  function begin() {
    if (!command || stopping) return;
    set('starting');
    const keys = shortcut() ?? { mods: 0, key: 0 };
    const args = ['-Mods', keys.mods, '-Key', keys.key, '-Folder', folder, '-ParentPid', process.pid].map(String);
    const me = spawn(command.file, [...command.first, ...args], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    child = me;
    let gone = false;
    let ready = false;
    let rest = '';
    let errors = '';
    const slow = setTimeout(() => ready || me.kill(), patience);
    me.stdin.on('error', () => {});
    me.stdout.setEncoding('utf8').on('data', (d) => {
      const lines = (rest + d).split(/\r?\n/);
      rest = lines.pop().slice(-10_000);
      for (const line of lines) {
        if (!line.startsWith('{')) continue;
        let said;
        try {
          said = JSON.parse(line);
        } catch {
          continue;
        }
        ready ||= said.event === 'ready';
        if (child === me) heard(said);
      }
    });
    me.stderr.setEncoding('utf8').on('data', (d) => (errors = (errors + d).slice(-600)));
    const over = (why) => {
      if (gone) return;
      gone = true;
      clearTimeout(slow);
      if (child !== me) return;
      child = null;
      for (const w of [...waiting]) w.done(null);
      if (stopping || status === 'blocked') return;
      log('helper stopped', why, errors.trim());
      if (why === 'ENOENT' || why === 'EACCES' || why === 'EPERM') return set('blocked');
      falls = [...falls.filter((at) => Date.now() - at < FORGET), Date.now()];
      if (falls.length > again.length) return set('stopped');
      set('starting');
      retry = setTimeout(begin, again[falls.length - 1]);
    };
    me.on('error', (err) => over(err.code));
    me.on('close', (code) => over(code));
  }
  begin();

  return {
    get status() {
      return status;
    },
    /** A picture of the screen the mouse is on. It arrives through `onPicture`. */
    async snap() {
      const answer = hear(
        (s) => (s.event === 'picture' && s.why === 'asked') || (s.event === 'failed' && s.why === 'asked'),
        15_000,
      );
      return tell('snap') ? (await answer)?.event === 'picture' : false;
    },
    /** Tries another shortcut. The old one stays if this one can't be had. */
    async change({ mods, key }) {
      const answer = hear((s) => s.event === 'shortcut' && s.mods === mods && s.key === key, 5000);
      if (!tell(`shortcut ${mods} ${key}`)) return { ok: false, gone: true };
      return (await answer) ?? { ok: false, gone: true };
    },
    off() {
      tell('off');
      if (['on', 'taken'].includes(status)) set('off');
    },
    /** Starts over after it gave up. */
    restart() {
      if (child || !command) return;
      clearTimeout(retry);
      falls = [];
      status = 'none';
      begin();
    },
    async stop() {
      stopping = true;
      clearTimeout(retry);
      const me = child;
      if (!me) return;
      const over = new Promise((r) => me.once('close', r));
      tell('quit');
      me.stdin.end();
      const force = setTimeout(() => me.kill(), 1500);
      await Promise.race([over, new Promise((r) => setTimeout(r, 3000))]);
      clearTimeout(force);
    },
  };
}
