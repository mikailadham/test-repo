/** Reads a skill's files, and finds what someone might not want to send to friends. Nothing is run. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { findSecrets, mask, secretFile } from '../../../core/secrets.mjs';

const JUNK_FOLDERS = new Set([
  '.git',
  '.svn',
  '.hg',
  'node_modules',
  '__pycache__',
  '.venv',
  'venv',
  '.cache',
  '.idea',
  '.vscode',
  '__macosx',
]);
const JUNK =
  /^(\.ds_store|thumbs\.db|desktop\.ini|\.gitignore|\.gitattributes|npm-debug\.log.*|\._.*|.*\.(pyc|pyo|swp|tmp|bak|orig)|.*~)$/i;
/** Files that hold other files. Something could be inside that can't be seen from here. */
const CLOSED =
  /\.(zip|skill|docx?|xlsx?|pptx?|od[tsp]|pdf|7z|rar|gz|tgz|tar|bz2|xz|jar|epub|sqlite3?|db|psd|blend|fig|sketch)$/i;
export const MAX_FILE = 5 * 1024 * 1024;
const MAX_FILES = 500;

/** Text as text, including what Windows PowerShell saves as UTF-16. Null for anything else. */
export function asText(data) {
  if (data[0] === 0xff && data[1] === 0xfe) return data.subarray(2).toString('utf16le');
  if (data[0] === 0xfe && data[1] === 0xff)
    return Buffer.from(data.subarray(2, 2 + 2 * Math.floor((data.length - 2) / 2)))
      .swap16()
      .toString('utf16le');
  return data.subarray(0, 8000).includes(0) ? null : data.toString('utf8').replace(/^\uFEFF/, '');
}

/** @returns {{ files: { name: string, data: Buffer, text: string | null }[], skipped: { name: string, why: string }[] }} */
export function readFiles(folder) {
  // The skill itself may be a link, which is how some people keep them. Links inside it are another matter.
  const root = fs.realpathSync(folder);
  const files = [];
  const skipped = [];
  const walk = (at) => {
    for (const item of fs
      .readdirSync(path.join(root, at), { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const name = at ? `${at}/${item.name}` : item.name;
      const skip = (why) => skipped.push({ name, why });
      if (item.isSymbolicLink()) skip('A link to somewhere else');
      else if (item.isDirectory()) {
        if (JUNK_FOLDERS.has(item.name.toLowerCase())) skip('Not part of the skill');
        else walk(name);
      } else if (!item.isFile()) skip('Not a normal file');
      else if (JUNK.test(item.name)) skip('Not part of the skill');
      else if (/[\\:*?"<>|\u0000-\u001f]/.test(item.name)) skip('Its name doesn’t work on every PC');
      else if (fs.statSync(path.join(root, name)).size > MAX_FILE) skip('Bigger than 5 MB');
      else if (files.length >= MAX_FILES) skip('There are too many files');
      else {
        const data = fs.readFileSync(path.join(root, name));
        files.push({ name: name.toLowerCase() === 'skill.md' ? 'SKILL.md' : name, data, text: asText(data) });
      }
    }
  };
  walk('');
  return { files, skipped };
}

const EMAIL = /\b[A-Za-z0-9][\w.+-]*@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}\b/g;
const NOT_EMAIL =
  /@(?:[\w-]+\.)*(?:example\.\w+|test|invalid|localhost)$|^git@|^(?:you|your[\w.-]*|name|user|me|someone|email|jane|john|foo)@|\.(?:png|jpe?g|webp|svg|gif|js|ts|css|mjs)$/i;
const PHONES = [
  /(?<![\w.+-])\+\d{1,3}[\s.-]?\(?\d{1,4}\)?(?:[\s.-]?\d{2,4}){2,4}(?![\w-])/g,
  /(?<![\w.+/-])\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?![\w-])/g,
  /(?<![\w.+/-])\(?0\d{2,4}\)?[\s-]\d{3,4}[\s-]?\d{3,4}(?![\w-])/g,
];
const PATHS = [
  /\b[A-Za-z]:[\\/]{1,2}Users[\\/]{1,2}([^\\/\s"'`<>|:*?]+)/gi,
  /(?<![\w.])\/(?:Users|home)\/([^/\s"'`<>|:*?)]+)/g,
];
const NOT_PERSON =
  /^(?:you|your[\w-]*|user|username|name|me|public|shared|default|runner|node|app|ubuntu|vscode|alice|bob|jane|john|[<{$%[].*|\.+)$/i;

/** What in this text could point to a person. */
function findPersonal(text, { paths = true, phones = true } = {}) {
  const found = [];
  text.split(/\r\n|\r|\n/).forEach((line, i) => {
    const add = (kind, value) => {
      if (!found.some((f) => f.line === i + 1 && f.value.includes(value)))
        found.push({ line: i + 1, kind, hint: value.slice(0, 80), value });
    };
    for (const [value] of line.matchAll(EMAIL)) if (!NOT_EMAIL.test(value)) add('An email address', value);
    if (paths)
      for (const p of PATHS)
        for (const m of line.matchAll(p)) if (!NOT_PERSON.test(m[1])) add('A folder on your PC', m[0]);
    if (phones)
      for (const p of PHONES)
        for (const [value] of line.matchAll(p)) {
          const digits = value.replace(/\D/g, '');
          // 555-01xx numbers are kept for examples, and the rest here are dates.
          if (
            digits.length >= 9 &&
            digits.length <= 15 &&
            !/55501\d\d$/.test(digits) &&
            !/^(19|20)\d\d[\s.-]\d\d/.test(value)
          )
            add('A phone number', value.trim());
        }
  });
  return found;
}

/** Everything worth asking about, with where it is. `key` stays the same until the words change. */
export function findings(files) {
  const out = [];
  for (const { name, data, text } of files) {
    const add = (f, value) =>
      out.push({
        ...f,
        file: name,
        key: createHash('sha256').update(`${name}\n${f.kind}\n${value}`).digest('hex').slice(0, 16),
      });
    if (secretFile(name)) add({ kind: 'A file for passwords or keys', line: null, hint: null, secret: true }, 'file');
    if (CLOSED.test(name)) {
      add(
        {
          kind: 'A file Workshop can’t look inside',
          line: null,
          hint: 'Open it and check it yourself.',
          secret: false,
        },
        createHash('sha256').update(data).digest('hex'),
      );
      continue;
    }
    if (text === null) {
      // Pictures and the like can carry a name or an address in their hidden details.
      const words = (data.toString('latin1').match(/[\x20-\x7e]{8,}/g) ?? []).join('\n');
      const seen = new Set();
      for (const f of [
        ...findSecrets(words, { name: 'x.map' }).map((s) => ({ ...s, secret: true })),
        ...findPersonal(words, { phones: false }),
      ])
        if (!seen.has(f.value) && seen.add(f.value))
          add(
            {
              kind: `${f.kind}, hidden in the file`,
              line: null,
              hint: f.secret ? mask(f.value) : f.hint,
              secret: Boolean(f.secret),
            },
            f.value,
          );
      continue;
    }
    for (const { value, ...f } of findSecrets(text, { name })) add({ ...f, secret: true }, value);
    for (const { value, ...f } of findPersonal(text)) add({ ...f, secret: false }, value);
  }
  // The same words on several lines are one question.
  const once = new Map();
  for (const f of out) {
    const had = once.get(f.key);
    if (had) had.more = (had.more ?? 0) + 1;
    else once.set(f.key, f);
  }
  return [...once.values()];
}
