/** Starts the helper that keeps a Windows PC awake while jobs run. Does nothing on other systems. */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { system32 } from './programs.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'awake.ps1');

export function startKeeper({ log = () => {}, onAwake = () => {} } = {}) {
  if (process.platform !== 'win32') return { hold() {}, end() {}, stop() {} };
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT];
  const child = spawn(system32('WindowsPowerShell', 'v1.0', 'powershell.exe'), args, { windowsHide: true });
  let up = true;
  const gone = (why) => {
    if (!up) return;
    up = false;
    log('the keep-awake helper stopped', why);
    onAwake(false);
  };
  child.on('error', gone);
  child.on('exit', gone);
  child.stdin.on('error', () => {});
  child.stdout.setEncoding('utf8').on('data', (text) => {
    if (/^awake/m.test(text)) onAwake(true);
    if (/^no /m.test(text)) log('keep-awake helper:', text.trim());
  });
  child.stderr.setEncoding('utf8').on('data', (text) => log('keep-awake helper:', text.trim()));
  const say = (line) => up && child.stdin.write(`${line}\n`);
  return {
    hold: (pid) => say(`hold ${pid}`),
    end: () => say('end'),
    stop() {
      up = false;
      child.stdin.end();
    },
  };
}
