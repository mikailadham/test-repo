#!/usr/bin/env node
/**
 * Packs the Claude skills on this site into zips you can upload to the Claude app or unzip into
 * ~/.claude/skills. Each zip is made straight from the author's git repository, at the commit the demos
 * were made with, and holds one folder named after the skill with its SKILL.md inside:
 *
 *   teardown.zip
 *   └── teardown/
 *       ├── SKILL.md
 *       ├── LICENSE
 *       └── ...
 *
 * README media, tests, CI files and the built pages of the examples are left out to keep the zips small;
 * PACKED.txt in each zip says where it came from and lists every file left out.
 *
 *   node scripts/package-skills.mjs                 clones each repository into node_modules/.cache
 *   node scripts/package-skills.mjs --src ~/clones  uses clones at <dir>/<owner>/<repo> (lower case) if present
 *   node scripts/package-skills.mjs teardown        packs one skill
 *
 * Writes public/skills/<slug>/download/<name>.zip and src/data/skill-downloads.json. Nothing in the
 * repositories is run: files are only read with git.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');

/** Files only the repository needs, never the skill. */
const REPO_ONLY = ['.github/', '.gitignore', '.gitattributes', '.claude-plugin/'];
/** Built example pages, PDFs and recorded voices can be big; the skill makes them again. */
const BIG = 256 * 1024;

const packages = [
  {
    slug: 'antialgorithm',
    name: 'antialgorithm',
    repo: 'mankidev/antialgorithm',
    commit: 'c40b60225b07eae3b720c716f393820caae36bd6',
    exclude: ['images/', 'CONTRIBUTING.md'],
  },
  {
    slug: 'visualize',
    name: 'visualize',
    repo: 'Aaryan1524/Visualize',
    commit: 'b4811cfd3c1b7ebb3907979a22be6879c86052d2',
    exclude: ['gallery/', 'test/', 'evals/'],
    bigUnder: ['examples/'],
  },
  {
    slug: 'claude-shorts',
    name: 'cartoon-3d-short',
    repo: 'fahniazz/claude-shorts-skills',
    commit: 'e744eb1d06f87517d308531440c524c904ce0b24',
    dir: 'skills/cartoon-3d-short',
  },
  {
    slug: 'claude-shorts',
    name: 'captions',
    repo: 'fahniazz/claude-shorts-skills',
    commit: 'e744eb1d06f87517d308531440c524c904ce0b24',
    dir: 'skills/captions',
  },
  {
    slug: 'sprite-stacking',
    name: 'sprite-stacking',
    repo: 'danielwh2/sprite-stacking',
    commit: 'd375859b6950fd9b33c91dbf69a991bbf1e4a784',
    dir: 'skills/sprite-stacking',
  },
  {
    slug: 'teardown',
    name: 'teardown',
    repo: 'elvarofficial/teardown',
    commit: 'a91262ac1109051e014662d42ecb0b7bc1f113b1',
    exclude: ['docs/'],
  },
  {
    slug: 'anatomy',
    name: 'anatomy',
    repo: 'wheresryan22/anatomy',
    commit: '1482e8469b0a9e0d8cc18ea2740a01423d29ae80',
    exclude: ['tests/', 'evals/', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md'],
    bigUnder: ['examples/'],
  },
  {
    slug: 'factory',
    name: 'factory',
    repo: 'AirsupHQ/factory-skill',
    commit: '9fde7554e6a30e77ea1008dec08f2ba8d8d37f27',
    exclude: ['evals/', 'LAUNCH.md', 'CONTRIBUTING.md'],
    bigUnder: ['examples/'],
  },
  {
    slug: 'seecode',
    name: 'seecode',
    repo: 'Aryanutkarsh/SeeCode',
    commit: '99252b42731e049fc1bbe093c4e508450750b0c7',
    dir: 'skills/seecode',
  },
  {
    slug: 'anima',
    name: 'anima',
    repo: 'Garinmckayl/anima',
    commit: '688e6b611868b8a87cb6146442fb5d8c0711d5af',
    exclude: ['assets/', 'evals/', 'ani/test/', 'index.html', 'CNAME', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md'],
    bigUnder: ['examples/'],
  },
];

const args = process.argv.slice(2);
const srcAt = args.indexOf('--src');
const srcDir =
  srcAt >= 0 ? path.resolve(args.splice(srcAt, 2)[1].replace(/^~(?=$|[\\/])/, process.env.HOME ?? '')) : null;
const only = args.filter((a) => !a.startsWith('-'));

function git(cwd, argv, opts = {}) {
  const r = spawnSync('git', ['-C', cwd, ...argv], { maxBuffer: 1 << 30, ...opts });
  if (r.status !== 0) throw new Error(`git ${argv.join(' ')} failed in ${cwd}:\n${r.stderr}`);
  return r.stdout;
}

const hasCommit = (dir, commit) => spawnSync('git', ['-C', dir, 'cat-file', '-e', `${commit}^{commit}`]).status === 0;

/** A local clone that has the commit: --src first, else a cached clone of its own. */
function sourceFor(pkg) {
  const [owner, repo] = pkg.repo.split('/');
  if (srcDir) {
    const dir = path.join(srcDir, owner.toLowerCase(), repo.toLowerCase());
    if (fs.existsSync(path.join(dir, '.git')) && hasCommit(dir, pkg.commit)) return dir;
  }
  const dir = path.join(root, 'node_modules', '.cache', 'skill-sources', owner.toLowerCase(), repo.toLowerCase());
  if (!fs.existsSync(path.join(dir, '.git'))) {
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    const r = spawnSync('git', ['clone', '--quiet', '--no-checkout', `https://github.com/${pkg.repo}.git`, dir], {
      stdio: 'inherit',
    });
    if (r.status !== 0) throw new Error(`Could not clone ${pkg.repo}`);
  }
  if (!hasCommit(dir, pkg.commit)) git(dir, ['fetch', '--quiet', 'origin', pkg.commit]);
  return dir;
}

/** Every file of the commit under pkg.dir: [{ path (relative to pkg.dir), mode, size, sha }]. */
function listFiles(src, pkg) {
  const out = git(src, ['ls-tree', '-r', '-l', '-z', pkg.commit, '--', pkg.dir ? `${pkg.dir}/` : '.']).toString();
  const prefix = pkg.dir ? `${pkg.dir}/` : '';
  return out
    .split('\0')
    .filter(Boolean)
    .map((line) => {
      const [meta, p] = line.split('\t');
      const [mode, type, sha, size] = meta.trim().split(/\s+/);
      return { path: p.slice(prefix.length), mode, type, sha, size: Number(size) };
    })
    .filter((f) => f.type === 'blob');
}

/** Reads many blobs in one git process. */
function readBlobs(src, shas) {
  const buf = git(src, ['cat-file', '--batch'], { input: shas.join('\n') + '\n' });
  const blobs = new Map();
  let at = 0;
  for (const sha of shas) {
    const nl = buf.indexOf(10, at);
    const [got, , size] = buf.subarray(at, nl).toString().split(' ');
    if (got !== sha) throw new Error(`git cat-file: expected ${sha}, got ${got}`);
    const start = nl + 1;
    blobs.set(sha, buf.subarray(start, start + Number(size)));
    at = start + Number(size) + 1;
  }
  return blobs;
}

const crc32 = zlib.crc32;

/** A plain zip (deflate, UTF-8 names, Unix modes), the same bytes every run for the same files. */
function makeZip(entries, when) {
  const d = new Date(when);
  const dosTime = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1);
  const dosDate = ((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const dir = e.name.endsWith('/');
    const deflated = zlib.deflateRawSync(e.data, { level: 9 });
    const stored = dir || deflated.length >= e.data.length;
    const body = stored ? e.data : deflated;
    const crc = crc32(e.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(stored ? 0 : 8, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, body);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(stored ? 0 : 8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(e.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    // Unix mode in the high half; the MS-DOS directory bit for folders.
    central.writeUInt32LE((((dir ? 0o40755 : e.executable ? 0o100755 : 0o100644) << 16) | (dir ? 0x10 : 0)) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const TEXT = /\.(md|mjs|js|cjs|ts|tsx|json|py|html|css|txt|ya?ml|sh)$/i;

function pack(pkg) {
  const src = sourceFor(pkg);
  const all = listFiles(src, pkg);
  const leftOut = [];
  const kept = [];
  const exclude = [...REPO_ONLY, ...(pkg.exclude ?? [])];
  for (const f of all) {
    const why = exclude.some((x) => (x.endsWith('/') ? f.path.startsWith(x) : f.path === x))
      ? 'not needed to use the skill'
      : pkg.bigUnder?.some((x) => f.path.startsWith(x)) && f.size > BIG
        ? 'a built example or recording over 256 KB'
        : null;
    (why ? leftOut : kept).push({ ...f, why });
  }
  if (!kept.some((f) => f.path === 'SKILL.md'))
    throw new Error(`${pkg.name}: no SKILL.md in ${pkg.dir || 'the repository root'}`);

  // A skill in a subfolder takes the repository's licence with it.
  const extra = [];
  if (!kept.some((f) => /^LICEN[CS]E(\.md|\.txt)?$/i.test(f.path))) {
    const lic = listFiles(src, { ...pkg, dir: '' }).find((f) => /^LICEN[CS]E(\.md|\.txt)?$/i.test(f.path));
    if (!lic) throw new Error(`${pkg.name}: no licence file found`);
    extra.push({ ...lic, from: lic.path });
  }

  const blobs = readBlobs(src, [...new Set([...kept, ...extra].map((f) => f.sha))]);

  // Warn when a kept text file names a file that was left out.
  const quiet = /(^|\/)(README[^/]*|CHANGELOG[^/]*|CONTRIBUTING[^/]*)$|^docs\/|\.test\.[a-z]+$/i;
  for (const f of kept.filter((k) => TEXT.test(k.path) && k.size < 2_000_000 && !quiet.test(k.path))) {
    const text = blobs.get(f.sha).toString('utf8');
    for (const l of leftOut)
      if (l.path.includes('/') && text.includes(l.path))
        console.warn(`  ! ${pkg.name}: ${f.path} names left-out ${l.path}`);
  }

  const when = Number(git(src, ['show', '-s', '--format=%ct', pkg.commit]).toString().trim()) * 1000;
  const short = pkg.commit.slice(0, 7);
  const note = [
    `${pkg.name}, packed for the Claude app and Claude Code.`,
    '',
    `From:    https://github.com/${pkg.repo}${pkg.dir ? `/tree/${short}/${pkg.dir}` : ''}`,
    `Commit:  ${pkg.commit}`,
    `Licence: see LICENSE${extra.length ? ` (copied from the repository root)` : ''}.`,
    '',
    'Install',
    '  Claude app: Settings > Capabilities, turn on code execution; then Customize > Skills > Add > Upload skill, and pick this zip.',
    `  Claude Code: unzip it into ~/.claude/skills, so the skill sits at ~/.claude/skills/${pkg.name}/SKILL.md.`,
    '',
    'Skills can run code. Nobody reviews them for you: read SKILL.md before you use it.',
    '',
    leftOut.length
      ? `Left out of this zip (${leftOut.length} files, all still in the repository):`
      : 'Nothing was left out.',
    ...leftOut.map((l) => `  ${l.path}  (${l.why})`),
    '',
  ].join('\n');

  const files = [
    ...kept.map((f) => ({ name: `${pkg.name}/${f.path}`, data: blobs.get(f.sha), executable: f.mode === '100755' })),
    ...extra.map((f) => ({ name: `${pkg.name}/${f.from}`, data: blobs.get(f.sha), executable: false })),
    { name: `${pkg.name}/PACKED.txt`, data: Buffer.from(note, 'utf8'), executable: false },
  ];
  // A folder entry for every folder, as `zip -r` writes them: some unzippers want them.
  const dirs = new Set();
  for (const f of files)
    for (let i = f.name.indexOf('/'); i >= 0; i = f.name.indexOf('/', i + 1)) dirs.add(f.name.slice(0, i + 1));
  const entries = [...[...dirs].map((name) => ({ name, data: Buffer.alloc(0) })), ...files].sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  const zip = makeZip(entries, when);

  const out = path.join(root, 'public', 'skills', pkg.slug, 'download', `${pkg.name}.zip`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, zip);
  const record = {
    slug: pkg.slug,
    name: pkg.name,
    file: `/skills/${pkg.slug}/download/${pkg.name}.zip`,
    bytes: zip.length,
    files: entries.length,
    sha256: createHash('sha256').update(zip).digest('hex'),
    repo: pkg.repo,
    dir: pkg.dir ?? '',
    commit: pkg.commit,
    leftOut: leftOut.length,
  };
  console.log(
    `  ${record.file}  ${(zip.length / 1048576).toFixed(2)} MB, ${entries.length} files, ${leftOut.length} left out`,
  );
  if (zip.length > 24 * 1048576)
    throw new Error(`${pkg.name}: ${zip.length} bytes is over the 24 MB budget (Railway's limit is 25 MiB a file)`);
  return record;
}

const manifestFile = path.join(root, 'src', 'data', 'skill-downloads.json');
const previous = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : [];
const chosen = packages.filter((p) => !only.length || only.includes(p.slug) || only.includes(p.name));
if (!chosen.length) throw new Error(`No skill called ${only.join(', ')}`);
console.log(`Packing ${chosen.length} skill${chosen.length === 1 ? '' : 's'}`);
const fresh = chosen.map(pack);
const order = packages.map((p) => p.name);
const manifest = [...previous.filter((r) => !fresh.some((f) => f.name === r.name)), ...fresh]
  .filter((r) => order.includes(r.name))
  .sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
console.log(`Wrote ${path.relative(root, manifestFile)}`);
