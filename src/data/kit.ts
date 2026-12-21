/**
 * What goes in a prompt-builder kit, worked out at build time from the code itself.
 *
 * For each effect (the 59 components and the 22 backgrounds) this follows the imports out of its
 * folder, so a kit holds the component, the shared helpers it uses (`src/lib/…`, a spring from
 * another component) and nothing else. It also finds the sounds the code plays and the files it
 * needs from `public/`. Server-only: it reads the repo with node:fs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { components } from './components';
import { SOUNDS } from '../components/backdrop/sounds';

const ROOT = process.cwd();
const rel = (p: string) => path.relative(ROOT, p).split(path.sep).join('/');
const abs = (p: string) => path.join(ROOT, p);

/** A file the kit carries, with its size so the page can say how big the zip will be. */
export interface KitFile {
  /** Repo path, e.g. `src/components/burst/burst-core.ts`, or `public/…` for assets. */
  path: string;
  bytes: number;
}

export interface KitItem {
  /** The component's slug, or the background kind's id. */
  id: string;
  number: number;
  name: string;
  summary: string;
  set: 1 | 2 | 3 | 6 | 7;
  /** Where to see it in the lab. */
  href: string;
  /** The folder in the kit, e.g. `src/components/burst`. */
  folder: string;
  /** Uses WebGL (has a fallback without it). */
  webgl: boolean;
  /** Reading of a name from a reel, not confirmed from the video. */
  needsCheck: boolean;
  /** npm packages its code imports. */
  npm: string[];
  /** Text files: the component's folder and every file it imports from outside it. */
  code: KitFile[];
  /** The lab's demo page, for reference (it imports lab-only layouts and data). */
  example?: KitFile;
  /** Files from public/ it needs (videos, baked images). */
  assets: KitFile[];
  /** Sound ids (`group/name`) its code plays, each a file in public/sound/lib. */
  sounds: string[];
  /** Anything a prompt should say about it. */
  note?: string;
}

const IMPORT =
  /(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|new URL\(\s*['"]([^'"]+)['"]/g;
const CODE = /\.(ts|tsx|js|mjs|astro|css)$/;

function resolve(from: string, spec: string): string | null {
  const target = path.normalize(path.join(path.dirname(from), spec.split('?')[0]));
  for (const c of [target, `${target}.ts`, `${target}.tsx`, `${target}.js`, `${target}.mjs`, `${target}/index.ts`]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : [p];
  });
}

/** Every file reachable from `entries` by relative imports, and the npm packages on the way. */
export function closure(entries: string[]) {
  const files = new Set<string>();
  const npm = new Set<string>();
  const missing: string[] = [];
  const stack = [...entries];
  while (stack.length) {
    const f = stack.pop()!;
    if (files.has(f)) continue;
    files.add(f);
    if (!CODE.test(f)) continue;
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(IMPORT)) {
      const spec = m[1] ?? m[2] ?? m[3] ?? m[4];
      if (spec.startsWith('.')) {
        const r = resolve(f, spec);
        if (r) stack.push(r);
        else missing.push(`${rel(f)} → ${spec}`);
      } else if (!spec.startsWith('/')) {
        const parts = spec.split('/');
        npm.add(spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]);
      }
    }
  }
  return { files: [...files].map(rel).sort(), npm: [...npm].sort(), missing };
}

const fileOf = (p: string): KitFile => ({ path: p, bytes: fs.statSync(abs(p)).size });

/** Every sound file in the lab, as `group/name`. */
function allSounds(): Set<string> {
  const lib = abs('public/sound/lib');
  return new Set(
    fs.readdirSync(lib).flatMap((g) =>
      fs
        .readdirSync(path.join(lib, g))
        .filter((f) => f.endsWith('.mp3'))
        .map((f) => `${g}/${f.slice(0, -4)}`),
    ),
  );
}

/** Sound ids named in some code: quoted ids, and numbered families built in a template (`swish-${n}`). */
function soundsIn(text: string, known: Set<string>): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/['"`]([a-z0-9-]+\/[a-z0-9-]+)['"`]/g)) if (known.has(m[1])) found.add(m[1]);
  for (const m of text.matchAll(/`([a-z0-9-]+\/[a-z0-9-]+-)\$\{/g)) {
    for (const id of known) if (id.startsWith(m[1]) && /^(\d+|[a-z])$/.test(id.slice(m[1].length))) found.add(id);
  }
  return [...found].sort();
}

/** Files under public/ named in some code or a demo page (`/media/…`), except the sound library. */
function assetsIn(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/['"`](\/(?:media|backgrounds|images)\/[^'"`$\s]+\.[a-z0-9]+)['"`]/g)) {
    if (fs.existsSync(abs(`public${m[1]}`))) found.add(`public${m[1]}`);
  }
  return [...found].sort();
}

const NOTES: Record<string, string> = {
  'rift-transition':
    "Its page-to-page tear needs Astro's ClientRouter and View Transitions; outside Astro, use its in-page panels only.",
  'shape-transition':
    "Its page-to-page mode needs Astro's ClientRouter (`enableShapePageTransitions()`); the cards, menu and theme switch work anywhere.",
  'video-ribbon': 'It plays the lab’s own video from `public/media/video-ribbon/`; swap in a video of your own.',
};

const BACKDROP_NOTE =
  'All 22 backgrounds are one component, `Backdrop`, with a `kind`. Filters (halftone, ASCII, fluted glass and the like) need pictures: pass your own as `pictures={{ name: url }}`.';

let cache: KitItem[] | null = null;

/** Every effect a kit can hold, in the lab's order. */
export function kitItems(): KitItem[] {
  if (cache) return cache;
  const known = allSounds();

  const backdropDir = abs('src/components/backdrop');
  const backdrop = closure(walk(backdropDir));
  // Each background's own sounds, read from its entry in the Backdrop's sound table.
  const backdropSounds = (kind: string) => {
    const spec = SOUNDS[kind];
    const ids = new Set<string>();
    for (const v of spec?.voices ?? []) if ('file' in v.src) ids.add(v.src.file);
    for (const shot of [spec?.tap, spec?.ticks]) shot?.files.forEach((f) => ids.add(`backgrounds/${f}`));
    return [...ids].filter((id) => known.has(id)).sort();
  };

  cache = components
    .filter((c) => c.status === 'built')
    .sort((a, b) => a.number - b.number)
    .map((c) => {
      if (c.set === 3) {
        const baked = [`public/backgrounds/${c.slug}.webp`];
        if (c.slug === 'blurred-photo') baked.push(...walk(abs('public/backgrounds/blur')).map(rel));
        return {
          id: c.slug,
          number: c.number,
          name: c.name,
          summary: c.summary,
          set: c.set,
          href: `/backgrounds/${c.slug}`,
          folder: 'src/components/backdrop',
          webgl: backdrop.files.some((f) => f.startsWith('src/lib/gl/')),
          needsCheck: c.needsCheck,
          npm: backdrop.npm,
          code: backdrop.files.map(fileOf),
          assets: baked.filter((p) => fs.existsSync(abs(p))).map(fileOf),
          sounds: backdropSounds(c.slug),
          note: BACKDROP_NOTE,
        };
      }
      const folder = `src/components/${c.slug}`;
      const own = walk(abs(folder));
      const { files, npm } = closure(own);
      const examplePath = `src/pages/c/${c.slug}.astro`;
      const example = fs.existsSync(abs(examplePath)) ? fileOf(examplePath) : undefined;
      const text = files.map((f) => fs.readFileSync(abs(f), 'utf8')).join('\n');
      const exampleText = example ? fs.readFileSync(abs(example.path), 'utf8') : '';
      return {
        id: c.slug,
        number: c.number,
        name: c.name,
        summary: c.summary,
        set: c.set,
        href: `/c/${c.slug}`,
        folder,
        webgl: files.some((f) => f.startsWith('src/lib/gl/')),
        needsCheck: c.needsCheck,
        npm,
        code: files.map(fileOf),
        example,
        assets: assetsIn(text + exampleText).map(fileOf),
        sounds: soundsIn(
          files
            .filter((f) => f.startsWith(folder + '/'))
            .map((f) => fs.readFileSync(abs(f), 'utf8'))
            .join('\n'),
          known,
        ),
        note: NOTES[c.slug],
      };
    });
  return cache;
}

/**
 * Files every kit carries whatever was picked: the helpers the base layout starts (smooth scroll,
 * revealing content when a script fails), the lab's global CSS and its base layout for reference.
 */
export function kitBase() {
  const { files, npm } = closure([abs('src/lib/scroll.ts'), abs('src/lib/pending.ts')]);
  return {
    code: [...files, 'src/styles/global.css', 'src/layouts/Base.astro'].map(fileOf),
    npm,
    soundKit: fileOf('public/sound/kit.js'),
  };
}

/** Versions to install, from the lab's package.json. */
export function kitVersions(): Record<string, string> {
  const pkg = JSON.parse(fs.readFileSync(abs('package.json'), 'utf8'));
  return { ...pkg.dependencies, ...pkg.devDependencies };
}

/** Every text file any kit can hold: these are served at /kit/files/<path>.txt. */
export function kitTextFiles(): string[] {
  const all = new Set<string>();
  for (const item of kitItems()) {
    for (const f of item.code) all.add(f.path);
    if (item.example) all.add(item.example.path);
  }
  for (const f of kitBase().code) all.add(f.path);
  return [...all].sort();
}

/** The sound files a list of ids comes to, with their sizes. */
export function soundFiles(ids: string[]): KitFile[] {
  return ids.map((id) => fileOf(`public/sound/lib/${id}.mp3`));
}
