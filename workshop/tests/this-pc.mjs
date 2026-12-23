/** What differs between the PCs the tests run on. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const { SystemRoot = 'C:\\Windows', ProgramFiles = '', 'ProgramFiles(x86)': x86 = '' } = process.env;

/** A browser for the tests: the one in the cloud container, or the Edge or Chrome on this PC. */
export const BROWSER =
  [
    '/opt/pw-browsers/chromium',
    path.join(x86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(ProgramFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ].find((file) => path.isAbsolute(file) && fs.existsSync(file)) ?? '/opt/pw-browsers/chromium';

/** Opens a zip with a different program than the one that made it. Windows has no unzip, but its tar can. */
export function openZip(file, folder) {
  fs.mkdirSync(folder, { recursive: true });
  if (process.platform === 'win32')
    execFileSync(path.join(SystemRoot, 'System32', 'tar.exe'), ['-xf', file, '-C', folder]);
  else execFileSync('unzip', ['-q', file, '-d', folder]);
}
