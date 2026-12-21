/**
 * The prompt builder's logic, with no DOM: the choices, the prompt they make, what goes in the kit
 * and the kit's README. The page (PromptBuilder.tsx) and the tests both use it.
 */

/** One effect, as the page gets it from src/data/kit.ts. */
export interface PickItem {
  id: string;
  number: number;
  name: string;
  summary: string;
  set: 1 | 2 | 3 | 6 | 7;
  href: string;
  folder: string;
  webgl: boolean;
  needsCheck: boolean;
  npm: string[];
  /** Key into `KitData.groups`: the list of code files. Backgrounds share one. */
  code: string;
  example?: string;
  assets: string[];
  sounds: string[];
  note?: string;
}

export interface KitData {
  items: PickItem[];
  /** Code file lists, by key. */
  groups: Record<string, string[]>;
  /** Bytes of every file a kit can hold: repo paths, and `sound/<id>` for sounds. */
  sizes: Record<string, number>;
  /** Files every kit carries. */
  base: string[];
  baseNpm: string[];
  /** Versions from the lab's package.json. */
  versions: Record<string, string>;
  laws: { number: number; slug: string; name: string }[];
}

export type Target = 'new' | 'existing' | 'html';
export type App = 'code' | 'app';

export interface Choices {
  /** Effect ids, in the order they were picked. */
  effects: string[];
  /** What the site or page is for. */
  what: string;
  target: Target;
  /** For an existing project: what it's built with, if known. */
  stack: string;
  /** Follow the design-laws skill. */
  skill: boolean;
  /** Laws to lean on (slugs); empty means all equally. */
  focus: string[];
  sound: boolean;
  app: App;
}

export const DEFAULTS: Choices = {
  effects: [],
  what: '',
  target: 'new',
  stack: '',
  skill: true,
  focus: [],
  sound: true,
  app: 'code',
};

export const SET_NAMES: Record<PickItem['set'], string> = {
  1: 'Set 1 · the ten from the first reel',
  2: 'Set 2 · from live sites',
  3: 'Set 3 · backgrounds',
  6: 'Set 6 · website effects',
  7: 'Set 7 · motion design',
};

export const ZIP_NAME = 'lab-kit.zip';
/** Every prompt ends with this, so Claude asks what to put in before it builds. */
export const FINAL_LINE = 'Ask me what you need to put for each prompt and kit.';
export const SKILL_ZIP_PATH = '.claude/skills/design-laws/SKILL.md';

// ---- The choices in the address, so a link brings them back --------------------------------------

export function toHash(c: Choices): string {
  const p = new URLSearchParams();
  if (c.effects.length) p.set('e', c.effects.join(','));
  if (c.what) p.set('what', c.what);
  if (c.target !== DEFAULTS.target) p.set('for', c.target);
  if (c.stack && c.target === 'existing') p.set('stack', c.stack);
  if (!c.skill) p.set('skill', '0');
  if (c.skill && c.focus.length) p.set('laws', c.focus.join(','));
  if (!c.sound) p.set('sound', '0');
  if (c.app !== DEFAULTS.app) p.set('in', c.app);
  const s = p.toString();
  return s ? `#${s}` : '';
}

export function fromHash(hash: string, data: KitData): Choices {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const ids = new Set(data.items.map((i) => i.id));
  const slugs = new Set(data.laws.map((l) => l.slug));
  const list = (key: string, ok: Set<string>) => [
    ...new Set(
      (p.get(key) ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => ok.has(s)),
    ),
  ];
  const target = p.get('for');
  return {
    effects: list('e', ids),
    what: (p.get('what') ?? '').slice(0, 2000),
    target: target === 'existing' || target === 'html' ? target : 'new',
    stack: (p.get('stack') ?? '').slice(0, 200),
    skill: p.get('skill') !== '0',
    focus: list('laws', slugs),
    sound: p.get('sound') !== '0',
    app: p.get('in') === 'app' ? 'app' : 'code',
  };
}

// ---- What goes in the kit ---------------------------------------------------------------------

export interface KitFetch {
  /** Path inside the zip. */
  zip: string;
  /** Where the page fetches it from. */
  url: string;
  bytes: number;
}

export interface KitPlan {
  picked: PickItem[];
  fetches: KitFetch[];
  /** npm packages to install (no React for plain HTML). */
  npm: string[];
  sounds: string[];
  webgl: boolean;
  bytes: number;
}

const textUrl = (repoPath: string) => `/kit/files/${repoPath}.txt`;
const publicUrl = (repoPath: string) => repoPath.replace(/^public/, '');

/** Not real packages: Astro's own modules and Node's. */
const VIRTUAL = /^(astro:|node:)/;

export function kitPlan(c: Choices, data: KitData): KitPlan {
  const byId = new Map(data.items.map((i) => [i.id, i]));
  const picked = c.effects.map((id) => byId.get(id)).filter((i): i is PickItem => !!i);
  const fetches = new Map<string, KitFetch>();
  const add = (zip: string, url: string, sizeKey: string) => {
    if (!fetches.has(zip)) fetches.set(zip, { zip, url, bytes: data.sizes[sizeKey] ?? 0 });
  };

  const sounds = new Set<string>();
  const npm = new Set<string>();
  for (const item of picked) {
    for (const f of data.groups[item.code] ?? []) add(`lab-kit/${f}`, textUrl(f), f);
    if (item.example) add(`lab-kit/examples/${item.id}.astro`, textUrl(item.example), item.example);
    for (const a of item.assets) add(`lab-kit/${a}`, publicUrl(a), a);
    if (c.sound) item.sounds.forEach((s) => sounds.add(s));
    item.npm.forEach((n) => npm.add(n));
  }
  if (picked.length) {
    for (const f of data.base) {
      if (f.endsWith('Base.astro')) add('lab-kit/examples/Base.astro', textUrl(f), f);
      else add(`lab-kit/${f}`, textUrl(f), f);
    }
    data.baseNpm.forEach((n) => npm.add(n));
    if (c.sound && sounds.size) add('lab-kit/public/sound/kit.js', '/sound/kit.js', 'public/sound/kit.js');
    for (const s of [...sounds].sort()) add(`lab-kit/public/sound/lib/${s}.mp3`, `/sound/lib/${s}.mp3`, `sound/${s}`);
    if (c.skill) add(SKILL_ZIP_PATH, '/laws/SKILL.md', 'skill');
  }

  const packages = [...npm].filter((n) => !VIRTUAL.test(n) && !(c.target === 'html' && n.startsWith('react')));
  const list = [...fetches.values()];
  return {
    picked,
    fetches: list,
    npm: packages.sort(),
    sounds: [...sounds].sort(),
    webgl: picked.some((i) => i.webgl),
    bytes: list.reduce((s, f) => s + f.bytes, 0),
  };
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** The install command, with the lab's versions. */
export function installLine(plan: KitPlan, data: KitData, target: Target): string {
  const pkgs = plan.npm.filter((n) => !(target === 'new' && /^(react|react-dom)$/.test(n)));
  const pin = (n: string) => (data.versions[n] ? `${n}@${data.versions[n]}` : n);
  const main = pkgs.length ? `npm i ${pkgs.map(pin).join(' ')}` : '';
  const types = plan.npm.includes('three') ? `npm i -D ${pin('@types/three')}` : '';
  return [main, types].filter(Boolean).join(' && ');
}

// ---- The prompt -------------------------------------------------------------------------------

function effectLine(item: PickItem, n: number, target: Target): string {
  const where = item.set === 3 ? `\`lab-kit/${item.folder}/\`, kind \`${item.id}\`` : `\`lab-kit/${item.folder}/\``;
  const notes: string[] = [];
  if (item.webgl) notes.push('Uses WebGL, with a fallback without it.');
  if (item.note && !(target === 'new' && /needs Astro/.test(item.note))) notes.push(item.note);
  return `${n}. **${item.name}** (${item.number}): ${item.summary} Code: ${where}.${notes.length ? ` ${notes.join(' ')}` : ''}`;
}

function setupSection(c: Choices, plan: KitPlan, data: KitData): string {
  const install = installLine(plan, data, c.target);
  const base = `the base-layout pieces from \`lab-kit/README.md\` (smooth scroll, the \`[data-motion-pending]\` rule${
    c.sound && plan.sounds.length ? ', the sound script' : ''
  })`;
  if (c.target === 'new') {
    return [
      '## Set up',
      '',
      '1. Make a new Astro site with React here: `npm create astro@latest . -- --template minimal`, then `npx astro add react`.',
      `2. Install what the effects use: \`${install}\`.`,
      '3. Copy `lab-kit/src/lib/` and the effect folders into `src/`, keeping the same paths, so the imports between them still work.',
      `4. Set up ${base}.`,
      '5. Put the React wrappers in pages with `client:visible`, as the examples do.',
    ].join('\n');
  }
  if (c.target === 'existing') {
    return [
      '## Set up',
      '',
      `Add these effects to this project${c.stack ? ` (${c.stack})` : ''}. First look at how it's built (framework, styling, folder layout, how it loads client-side code) and follow that.`,
      '',
      `- Install what the effects use: \`${install}\`.`,
      "- Copy `lab-kit/src/lib/` and the effect folders into the project's source folder, keeping their relative paths, so their imports still work.",
      '- Every effect has a framework-free core: a `mount(el, options)` function that returns `{ destroy }` (see each README). In a React project use its React wrapper (`*.tsx`); in any other framework call `mount` once the element is in the page and `destroy` when it leaves.',
      `- Add ${base}. If the project already has smooth scrolling, keep one, not two.`,
    ].join('\n');
  }
  return [
    '## Set up',
    '',
    'Make it a plain HTML, CSS and JavaScript site with no framework. Use Vite only as the build tool: `npm create vite@latest . -- --template vanilla-ts`.',
    '',
    `- Install what the effects use: \`${install}\`.`,
    '- Copy `lab-kit/src/lib/` and the effect folders into `src/`, keeping the same paths.',
    "- Use each effect's framework-free core: a `mount(el, options)` function that returns `{ destroy }` (see each README). Write the markup in the HTML and call `mount` from the page's script. The React wrappers (`*.tsx`) show what markup and options each one expects; don't use React itself.",
    `- Add ${base}.`,
  ].join('\n');
}

export function buildPrompt(c: Choices, data: KitData): string {
  const plan = kitPlan(c, data);
  if (!plan.picked.length) return '';
  const what = c.what.trim().replace(/\s+$/, '');
  const app = c.app === 'app';
  const lawNames = c.focus.map((s) => data.laws.find((l) => l.slug === s)?.name).filter(Boolean);
  const sound = c.sound && plan.sounds.length > 0;

  const title =
    c.target === 'existing'
      ? 'Add effects from my components lab to this project'
      : 'Build a site with effects from my components lab';
  const lines: string[] = [`# ${title}`, ''];
  lines.push(
    what ? `What it's for: ${what}` : "What it's for: ask me before you start if it isn't clear from the project.",
  );
  lines.push('');

  lines.push('## The kit', '');
  lines.push(
    app
      ? `I've attached \`${ZIP_NAME}\`, a kit from my components lab. Unzip it and work from it:`
      : `I've unzipped \`${ZIP_NAME}\`, a kit from my components lab, into this folder:`,
  );
  lines.push('');
  lines.push(
    '- `lab-kit/src/components/` has working TypeScript code for each effect below. Each folder has a README with its options, how it behaves and its limits: read those first.',
  );
  lines.push('- `lab-kit/src/lib/` has the helpers they share.');
  if (plan.picked.some((i) => i.example))
    lines.push(
      "- `lab-kit/examples/` has the lab's demo page for each effect. They import lab-only layouts and data, so use them to see how an effect is used, not as files to copy.",
    );
  lines.push('- `lab-kit/README.md` says what to install and what the base layout needs.');
  if (sound)
    lines.push(
      '- `lab-kit/public/sound/` has the sound kit and the sounds these effects play, with credits in `CREDITS.md`.',
    );
  if (c.skill) lines.push(`- \`${SKILL_ZIP_PATH}\` is the design-laws skill.`);
  lines.push('');

  lines.push('## Effects to use', '');
  plan.picked.forEach((item, i) => lines.push(effectLine(item, i + 1, c.target)));
  lines.push('');

  lines.push(setupSection(c, plan, data), '');

  lines.push('## How it should look and work', '');
  if (c.skill) {
    lines.push(
      `- Follow the design-laws skill (\`${SKILL_ZIP_PATH}\`) while you plan and lay out each page, and check the result against its checklist before you finish.${
        lawNames.length ? ` Lean hardest on: ${lawNames.join(', ')}.` : ''
      }`,
    );
  }
  lines.push(
    "- Use each effect where it helps what the page is for; don't put every effect on every page.",
    "- Keep what the lab's components already do: they respect reduced motion, work with touch and keyboard, fall back without WebGL or JavaScript, run no animation loop while idle and clean up after themselves. Don't take any of that out.",
  );
  lines.push(
    sound
      ? '- Sound stays off until the visitor taps the speaker button. Keep it that way, and keep the credits.'
      : '- No sound: leave the sound kit out. The components stay silent without it, so their sound calls can stay.',
  );
  lines.push(
    '- Write copy that fits what the site is for. Where it needs pictures, use clearly marked placeholders and list them so I can swap in my own.',
  );
  lines.push('');

  lines.push("## When you're done", '');
  if (app) {
    lines.push(
      "- If you can run it, check every page at phone and desktop sizes with no console errors. If you can't, say so.",
      '- Give me the finished project as a zip to download, and tell me how to run it.',
    );
  } else {
    lines.push('- Run it and check every page at phone and desktop sizes, with no console errors.');
  }
  lines.push("- Tell me what you built, where each effect went, and anything you left out or couldn't do.");
  lines.push('');

  lines.push('## Before you start', '');
  lines.push(
    'Before you write any code, ask me your questions and wait for my answers: what each page should say, which pictures to use, where each effect should go, and anything this prompt or the kit leaves open.',
    '',
    FINAL_LINE,
  );
  return lines.join('\n') + '\n';
}

// ---- The kit's own README ---------------------------------------------------------------------

export function kitReadme(c: Choices, data: KitData, plan: KitPlan, date: Date): string {
  const sound = c.sound && plan.sounds.length > 0;
  const lines = [
    '# Lab kit',
    '',
    `Effects from the portfolio components lab, packed on ${date.toISOString().slice(0, 10)}. \`PROMPT.md\` (next to this folder) is the prompt it was packed with.`,
    '',
    '## Effects',
    '',
    ...plan.picked.map(
      (i) => `- ${i.number} ${i.name}: \`${i.folder}/\`${i.set === 3 ? ` (kind \`${i.id}\`)` : ''}. See its README.md.`,
    ),
    '',
    '## Install',
    '',
    '```sh',
    installLine(plan, data, c.target),
    '```',
    '',
    '`src/styles/global.css` is the lab’s global stylesheet. The components use its CSS variables (`--fg`, `--muted`, `--line`, `--accent` and so on), the `.btn` and `.label` classes and the `[data-motion-pending]` rules: copy those, or style your own. It also imports `@fontsource-variable/inter`, `@fontsource/instrument-serif` and `lenis/dist/lenis.css`; install those or drop the lines.',
    '',
    '## The base layout',
    '',
    'Every page needs these, once:',
    '',
  ];
  if (sound) {
    lines.push(
      '1. The sound kit, in the head. It adds the speaker button; sound stays off until it is tapped:',
      '   `<script src="/sound/kit.js" data-site data-button="auto-bl"></script>`',
      '   Copy `public/sound/` to your site’s public folder.',
    );
  }
  const n = sound ? 2 : 1;
  lines.push(
    `${n}. Content that animates in starts hidden with \`data-motion-pending\`. Keep the \`[data-motion-pending]\` rules from \`global.css\`, and show it when scripts are off: \`<noscript><style>[data-motion-pending]{visibility:visible}</style></noscript>\`.`,
    `${n + 1}. Smooth scroll, started once: \`import { startScroll } from './lib/scroll'; startScroll();\``,
    `${n + 2}. If a component fails to start, show its content anyway: \`revealPending(el)\` from \`src/lib/pending.ts\` (in Astro, on \`astro:hydration-error\`).`,
    '',
    '`examples/Base.astro` is the lab’s own base layout, with all of this in place (it also loads the rift transition, which you may not have).',
    '',
  );
  if (sound) {
    lines.push(
      '## Sound',
      '',
      `${plan.sounds.length} sounds, in \`public/sound/lib/\`. Who made each one, where it came from and its licence are in \`public/sound/CREDITS.md\`. CC BY sounds need that credit kept somewhere on the site.`,
      '',
    );
  }
  lines.push(
    '## Libraries',
    '',
    'GSAP (free for any use, its own licence), Lenis (MIT), three.js (MIT), React (MIT).',
    '',
  );
  return lines.join('\n');
}

export interface Credit {
  file: string;
  what: string;
  author?: string;
  source?: string;
  license: string;
  licenseUrl?: string;
  changes?: string;
}

export function creditsMarkdown(credits: Credit[]): string {
  const lines = ['# Sound credits', '', 'Every sound in `lib/`, who made it, where it came from and its licence.', ''];
  for (const c of credits) {
    lines.push(`- \`lib/${c.file}\`: ${c.what}.`);
    const by = [c.author && `By ${c.author}`, c.source && `from ${c.source}`].filter(Boolean).join(', ');
    lines.push(
      `  ${by ? `${by}. ` : ''}${c.license}${c.licenseUrl ? ` (${c.licenseUrl})` : ''}.${c.changes ? ` Changes: ${c.changes}.` : ''}`,
    );
  }
  return lines.join('\n') + '\n';
}
