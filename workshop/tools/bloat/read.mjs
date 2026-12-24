/** Turns what the scan found into one list of things a person can understand. */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { judge } from './catalogue.mjs';

const win = path.win32;
const idOf = (...parts) => createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 14);
const text = (v, most = 160) =>
  String(v ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, most);
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).filter((x) => x && typeof x === 'object');
const number = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
const day = (v) => (/^\d{4}-\d\d-\d\dT/.test(v ?? '') && !Number.isNaN(Date.parse(v)) ? v : null);

/** The program at the start of a command line, or an empty string. */
export function exeOf(line) {
  const t = String(line ?? '').trim();
  return (t.match(/^"([^"]+)"/)?.[1] ?? t.match(/^(.+?\.(?:exe|lnk|ico|dll))(?=[\s,]|$)/i)?.[1] ?? '').replace(
    /,-?\d+$/,
    '',
  );
}

/** Folders that hold many programs, so being inside one says nothing. */
const SHARED = new RegExp(
  [
    '^[a-z]:$',
    '^[a-z]:\\\\windows(\\\\|$)',
    '^[a-z]:\\\\(program files( \\(x86\\))?|programdata|users|users\\\\[^\\\\]+)$',
    '\\\\(package cache|installer|installshield installation information|common files|temp|appdata|local|roaming|programs)$',
    '\\\\package cache\\\\',
  ].join('|'),
  'i',
);

/** Where a program lives, or an empty string when that isn't clear. */
export function homeOf({ folder, icon, uninstall }) {
  for (const at of [folder, win.dirname(exeOf(icon)), win.dirname(exeOf(uninstall))]) {
    const f = win.normalize(String(at ?? '').replace(/^"|"$/g, '')).replace(/\\+$/, '');
    if (win.isAbsolute(f) && /^[a-z]:\\/i.test(f) && !SHARED.test(f)) return f;
  }
  return '';
}
const within = (file, folder) => Boolean(folder) && file.toLowerCase().startsWith(`${folder.toLowerCase()}\\`);

const rot13 = (s) =>
  s.replace(/[a-z]/gi, (c) => String.fromCharCode(c.charCodeAt(0) + (c.toLowerCase() < 'n' ? 13 : -13)));
/** "Paint Tool 4.2 (64-bit)" and "Paint Tool" are the same program. */
const bare = (name) =>
  name
    .toLowerCase()
    .replace(/\(.*?\)|\b(version|x64|x86|64-bit|32-bit)\b|\bv?\d+(\.\d+)+\S*/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** What Windows remembers about opening things: it keeps the names lightly scrambled. */
function openings(found) {
  const folders = Object.fromEntries(Object.entries(found.folders ?? {}).map(([k, v]) => [k.toUpperCase(), v]));
  return list(found.opened).flatMap((o) => {
    const last = day(o.last);
    if (!last) return [];
    const name = rot13(String(o.name)).replace(/^\{([0-9A-F-]{36})\}/i, (all, id) => folders[id.toUpperCase()] ?? all);
    const app = name.match(/^([^!\\]+_[a-z0-9]{13})!/i)?.[1];
    const link = /\.lnk$/i.test(name) ? bare(win.basename(name, win.extname(name))) : '';
    return [{ last, app, link, file: app || link ? '' : name }];
  });
}
const latest = (all) => all.reduce((max, o) => (o.last > (max ?? '') ? o.last : max), null);

/** A name from "Maker.SomeApp_123", for apps that aren't in the Start menu. */
const fromPackage = (id) =>
  text(id.replace(/^[^.]+\.(com\.)?/i, '').replace(/\./g, ' '))
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/^\d+$/, '') || text(id);
const makerOf = (p) => text(p.match(/^CN=([^,"]+)/i)?.[1] ?? '').replace(/^[0-9A-F-]{36}$/i, '');

/**
 * @param {object} found what `scan.ps1` said
 * @param {{ own?: string }} options `own` is where Workshop itself is, so it leaves itself out
 */
export function sortOut(found, { own = '' } = {}) {
  const opened = openings(found);
  const running = list(found.running).map((r) => ({ path: String(r.path), bytes: number(r.bytes) }));
  const startup = list(found.startup).map((s) => ({
    id: idOf('startup', s.place, s.name),
    place: s.place,
    key: String(s.name),
    name: text(String(s.name).replace(/\.lnk$/i, ''), 80),
    file: exeOf(s.runs) || String(s.runs ?? ''),
    on: s.on === true,
    /** The rest belongs to everyone who uses this PC, so only Windows itself may change it. */
    ours: ['user', 'folder'].includes(s.place),
  }));

  const items = [];
  const seen = new Set();
  for (const p of list(found.programs)) {
    const name = text(p.name);
    const same = `${name}|${p.version}`.toLowerCase();
    if (!name || seen.has(same)) continue;
    seen.add(same);
    const home = homeOf(p);
    if ((own && within(`${own}\\`, home)) || /^workshop \d/i.test(name)) continue;
    const words = bare(name);
    items.push({
      id: idOf('program', p.place, p.key),
      kind: 'program',
      name,
      maker: text(p.maker, 80),
      fixed: p.fixed === true,
      ask: { do: 'program', place: p.place, id: String(p.key), name: String(p.name) },
      bytes: number(p.kb) * 1024,
      installed: /^\d{8}$/.test(p.installed) ? p.installed.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3T00:00:00Z') : null,
      last: latest(opened.filter((o) => within(o.file, home) || (o.link && o.link === words))),
      memory: running.filter((r) => within(r.path, home)).reduce((sum, r) => sum + r.bytes, 0),
      starts: startup.filter((s) => s.on && within(s.file, home)).map((s) => s.id),
    });
  }
  for (const a of list(found.apps)) {
    // Parts of Windows without a name in the Start menu would only be noise.
    if ((a.system || a.fixed) && !a.name) continue;
    items.push({
      id: idOf('app', a.family),
      kind: 'app',
      package: String(a.package),
      family: String(a.family),
      name: text(a.name) || fromPackage(String(a.package)),
      maker: makerOf(String(a.maker)),
      fixed: a.fixed === true,
      system: a.system === true,
      ask: { do: 'app', id: String(a.full) },
      bytes: 0,
      installed: day(a.installed),
      last: latest(opened.filter((o) => o.app?.toLowerCase() === String(a.family).toLowerCase())),
      memory: running.filter((r) => within(r.path, String(a.folder ?? ''))).reduce((sum, r) => sum + r.bytes, 0),
      starts: a.starts === true ? ['app'] : [],
    });
  }
  for (const item of items) Object.assign(item, judge(item));
  for (const s of startup) {
    const owner = items.find((i) => i.starts.includes(s.id));
    // Turning off a driver's helper is as bad as removing it, so say which ones to leave.
    const known = owner ?? { ...judge({ kind: 'program', name: s.name }), name: '' };
    Object.assign(s, {
      of: owner?.name ?? '',
      say: /securityhealth/i.test(s.key) ? 'stay' : known.say,
      what: known.what,
    });
  }
  return { items, startup };
}
