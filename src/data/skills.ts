import fs from 'node:fs';
import path from 'node:path';
import downloads from './skill-downloads.json';

/**
 * Claude skills, each tried on five prompts. Every demo is made twice from the same prompt: by plain
 * Claude, then by Claude following the skill. The demo files live in public/skills/<skill>/<nn>-<slug>/
 * (without/, with/ and demo.json).
 *
 * Set 4: the five skills from the reel "5 Claude skills" (@felix.about.ai).
 * Set 5: six more skills from a second reel.
 *
 * Every skill page also has a "Use this skill" box. The zips in it are packed by
 * scripts/package-skills.mjs from the author's repository, at the commit the demos were made with
 * (listed in skill-downloads.json).
 */

export interface InstallInfo {
  /** Zips packed here (names in skill-downloads.json), for the Claude app or to unzip for Claude Code. */
  zips?: string[];
  /** When it can't be hosted here: where the author offers it, and why. */
  external?: { href: string; label: string; why: string; zipName?: string };
  /** The author's own way to install it in Claude Code: typed in Claude Code, or run in a terminal. */
  code?: { in: 'claude' | 'terminal'; lines: string[] };
  /** Commands to run once after installing: in the skill's folder, or in your project. */
  setup?: { in: 'skill' | 'project'; lines: string[]; why?: string };
  /** What it needs on your computer, from the author's README. */
  needs?: string;
  /** About the Claude app, when the author says something about it. */
  app?: string;
  /** Anything else to know. */
  note?: string;
}

export interface SkillInfo {
  /** 4 or 5. */
  set: number;
  /** Its place in its reel. */
  rank: number;
  slug: string;
  name: string;
  by?: string;
  /** owner/repo on GitHub, or the address of its own page. */
  repo: string;
  /** The page to link to, when it isn't on GitHub. */
  home?: string;
  /** The commit the demos were made with, or another way to say which version. */
  commit: string;
  /** Stars and first-published date, where the reel showed them. */
  stars?: string;
  published?: string;
  licence: string;
  summary: string;
  how: string;
  install: InstallInfo;
}

export const skills: SkillInfo[] = [
  {
    set: 4,
    rank: 1,
    slug: 'antialgorithm',
    name: 'Antialgorithm',
    repo: 'mankidev/antialgorithm',
    commit: 'c40b602',
    stars: '1,377',
    published: '14 Nov',
    licence: 'MIT',
    summary:
      'For creative choices: posters, names, story, game ideas, UI. Claude names its first, most average idea, then moves away from it for a reason taken from the project.',
    how: 'A short method in SKILL.md, plus scripts that roll a starting point, log the moves already used, rough up machine-straight SVG lines and check the result.',
    install: {
      zips: ['antialgorithm'],
      code: {
        in: 'claude',
        lines: ['/plugin marketplace add mankidev/antialgorithm', '/plugin install antialgorithm@antialgorithm'],
      },
      needs:
        'Nothing for the method itself. Its helper scripts need Python 3; check.py also needs numpy, Pillow and rsvg-convert (or the cairosvg package).',
    },
  },
  {
    set: 4,
    rank: 2,
    slug: 'ai-studio',
    name: 'AI Studio',
    by: 'Scrolltide',
    repo: 'scrolltide/ai-studio-skill',
    commit: 'c8f31ea',
    stars: '1,326',
    published: '23 Nov',
    licence: 'MIT, with Scrolltide’s own terms for its library of builds',
    summary:
      'Landing pages with one moment the scroll performs: a camera that moves, a scene that parts, a route that draws itself.',
    how: 'Starts from the full source of a real, shipped Scrolltide build, restyles it in a house style measured from 317 builds, then screenshots the whole scroll on desktop and phone and fixes what it finds.',
    install: {
      external: {
        href: 'https://github.com/scrolltide/ai-studio-skill/releases/latest/download/scrolltide-ai-studio.zip',
        label: 'scrolltide-ai-studio.zip from Scrolltide',
        why: 'Scrolltide’s licence doesn’t let others re-share its library of builds, so this page links to their own download instead of hosting a copy.',
      },
      code: {
        in: 'claude',
        lines: ['/plugin marketplace add scrolltide/ai-studio-skill', '/plugin install ai-studio@scrolltide'],
      },
      setup: {
        in: 'project',
        lines: ['npm i -D playwright', 'npx playwright install chromium'],
        why: 'For its screenshots, once per project',
      },
      app: 'Scrolltide supports the Claude app: upload their zip.',
    },
  },
  {
    set: 4,
    rank: 3,
    slug: 'visualize',
    name: 'Visualize',
    repo: 'Aaryan1524/Visualize',
    commit: 'b4811cf',
    stars: '1,955',
    published: '11 Nov',
    licence: 'MIT',
    summary:
      'Interactive lessons in one offline file: a 3D cutaway for machines, or a tactile diagram for systems, with guided steps and a narrated play-through.',
    how: 'A rig and compiler for WebGL cutaways and diagrams, an evidence drawer for every claim, offline narration (Kokoro TTS) and its own checks.',
    install: {
      zips: ['visualize'],
      code: {
        in: 'terminal',
        lines: ['git clone https://github.com/Aaryan1524/Visualize.git $HOME/.claude/skills/visualize'],
      },
      setup: { in: 'skill', lines: ['npm install'] },
      needs: 'Node.js 24 or newer, and Chrome or Chromium for its browser checks.',
      app: 'Its author makes it for coding agents (Claude Code, Codex, Antigravity). It needs Node 24 and npm packages, so in the Claude app it may only partly work.',
    },
  },
  {
    set: 4,
    rank: 4,
    slug: 'claude-shorts',
    name: 'Claude Shorts',
    repo: 'fahniazz/claude-shorts-skills',
    commit: 'e744eb1',
    stars: '694',
    published: '18 Nov',
    licence: 'MIT',
    summary:
      'Vertical short videos made on your own computer: cartoon story shorts with 2D characters in a 3D world, word-synced captions and proven story formulas.',
    how: 'Script formulas, voice-over, a shot plan, camera and acting presets, a sound mix and review steps, rendered frame by frame with three.js inside Remotion. Here: 30-second cuts, the Minecraft parts left out.',
    install: {
      zips: ['cartoon-3d-short', 'captions'],
      needs: 'Node.js 20 or newer, Remotion with @remotion/three, Python 3 and ffmpeg.',
      app: 'It renders video with Remotion and ffmpeg on your computer, so use it in Claude Code.',
      note: 'The repository holds four skills. These are the two the demos used; its two Minecraft skills are on GitHub.',
    },
  },
  {
    set: 4,
    rank: 5,
    slug: 'sprite-stacking',
    name: 'Sprite Stacking',
    repo: 'danielwh2/sprite-stacking',
    commit: 'd375859',
    stars: '2,344',
    published: '20 Nov',
    licence: 'MIT',
    summary: 'Fake-3D pixel art: stacked, shaded and outlined slices drawn on a plain 2D canvas, with no WebGL.',
    how: 'The ply2d engine (models from .glb, .obj, .vox, .aseprite or PNG slices) and an agent skill with a viewer, a rig viewer and helpers for slicing, rigging and effects.',
    install: {
      zips: ['sprite-stacking'],
      code: { in: 'terminal', lines: ['npx skills add danielwh2/ply2d'] },
      needs: 'Python 3 with Pillow and NumPy for its 4-view slicer.',
    },
  },
  {
    set: 5,
    rank: 1,
    slug: 'teardown',
    name: 'Teardown',
    repo: 'elvarofficial/teardown',
    commit: 'a91262a',
    licence: 'MIT',
    summary:
      'An interactive 3D simulator of a real machine in one offline page: take it apart, run each part, cut it open, or let it tour itself. It can also film the tour as a 60 fps video with its own score.',
    how: 'One model with real dimensions drives the parts, the gauges and the film, so nothing on screen disagrees with the motion. A three.js stage and a console kit; esbuild bundles each machine into one file and Playwright checks and records it.',
    install: {
      zips: ['teardown'],
      code: { in: 'terminal', lines: ['npx skills add elvarofficial/teardown -g -a claude-code'] },
      setup: { in: 'skill', lines: ['npm install', 'npx playwright install chromium'] },
      needs: 'Node.js 20 or newer. For the video, ffmpeg; for its sound, Python 3.',
      app: 'It builds and checks pages with Node and Chromium, so it works best in Claude Code.',
    },
  },
  {
    set: 5,
    rank: 2,
    slug: 'anatomy',
    name: 'Anatomy',
    repo: 'wheresryan22/anatomy',
    commit: '1482e84',
    licence: 'MIT',
    summary:
      'Detailed isometric figures that explain a technical idea as a real object, built from many small solid parts with calm motion; every number on the card comes from the model that moves the parts.',
    how: 'A drawing kit that writes SVG in plain Node (solids, lathed parts, tubes), an audit that proves nothing passes through anything, and browser checks. It can add WebGL light, water or fire inside the drawing.',
    install: {
      zips: ['anatomy'],
      code: { in: 'terminal', lines: ['npx skills add wheresryan22/anatomy -g -a claude-code'] },
      needs: 'Node.js 20.10 or newer, with nothing to npm install; Chrome or Chromium for its checks.',
    },
  },
  {
    set: 5,
    rank: 3,
    slug: 'factory',
    name: 'Factory',
    repo: 'AirsupHQ/factory-skill',
    commit: '9fde755',
    licence: 'MIT',
    summary:
      'A one-line description of a factory becomes a live 3D miniature of it, run by a real simulation of stations, buffers, shifts and breakdowns. Click a station, add a machine, and watch the bottleneck move.',
    how: 'Claude writes a short spec of the line; the skill’s discrete-event simulation runs it, three.js draws it as a tilt-shift model, and its scripts check the spec and build one self-contained page.',
    install: {
      zips: ['factory'],
      code: { in: 'terminal', lines: ['npx skills add AirsupHQ/factory-skill -g -a claude-code'] },
      needs: 'Node.js 20 or newer to check and build the page; nothing to npm install.',
      app: 'Its author says you can upload it to the Claude app as a zip.',
    },
  },
  {
    set: 5,
    rank: 4,
    slug: 'tinycharts',
    name: 'TinyCharts',
    by: 'April Zhu',
    repo: 'april-zhu.com/tinycharts',
    home: 'https://april-zhu.com/tinycharts',
    commit: 'the free version, downloaded 20 Dec 2026',
    licence: 'Free for personal, non-commercial use',
    summary:
      'Hand-drawn charts you can play. Each one has a real statechart behind it, so every button follows the rules of the thing it shows.',
    how: 'Nine kinds of sheet (comic strip, annotated scene, flowchart, timeline, game board and more) drawn in marker and pencil, each with a statechart behind it. Its checker walks every state the sheet can reach and breaks each rule on purpose to prove the page enforces it.',
    install: {
      external: {
        href: 'https://april-zhu.com/tinycharts',
        label: 'TinyCharts from April Zhu',
        why: 'TinyCharts isn’t open source: the free version is for personal, non-commercial use, and there’s a paid Pro version for commercial work. So this page links to April Zhu’s site instead of hosting a copy. Her tinycharts.zip is laid out ready to upload or unzip.',
        zipName: 'tinycharts',
      },
      needs: 'Python 3 to build a sheet; its flow-chart view also uses the pele package from npm.',
    },
  },
  {
    set: 5,
    rank: 5,
    slug: 'seecode',
    name: 'SeeCode',
    repo: 'Aryanutkarsh/SeeCode',
    commit: '99252b4',
    licence: 'MIT',
    summary:
      'Animated diagrams you can explore, in 45 types: architecture, sequence, timeline, floor plan, exploded view and more, each as one standalone page.',
    how: 'Claude writes a short JSON spec; the skill’s scripts do the layout, styling, motion and checks, and the page has its own export menu (PNG, SVG, GIF, MP4).',
    install: {
      zips: ['seecode'],
      code: {
        in: 'claude',
        lines: ['/plugin marketplace add Aryanutkarsh/seecode', '/plugin install seecode@seecode'],
      },
      needs:
        'Nothing for the diagrams. Exporting from the command line uses Node and the Chrome or Edge you already have.',
      app: 'Its author says everything works in the Claude app; pictures and videos come from the diagram’s own Export menu.',
    },
  },
  {
    set: 5,
    rank: 6,
    slug: 'anima',
    name: 'Anima',
    repo: 'Garinmckayl/anima',
    commit: '688e6b6',
    licence: 'MIT',
    summary:
      'Accurate, interactive figures of anatomy, cells, drugs and molecules, with sourced numbers, a live readout and motion that respects reduced-motion settings.',
    how: 'An isometric drawing kit with parts for biology (membranes, branching cells, chemical structures, protein shapes from the PDB), an audit, and reference notes on neuroscience, pharmacology and molecular biology.',
    install: {
      zips: ['anima'],
      code: { in: 'terminal', lines: ['npx skills add Garinmckayl/anima -g -a claude-code'] },
      needs: 'Node.js 20.10 or newer; Chrome or Chromium only for its capture and check scripts.',
    },
  },
];

export const sets = [
  {
    set: 4,
    title: 'Set 4',
    source: '“5 Claude skills” (@felix.about.ai)',
  },
  {
    set: 5,
    title: 'Set 5',
    source: 'a second reel of six skills',
  },
] as const;

export const skillsInSet = (set: number) => skills.filter((s) => s.set === set);

export interface Download {
  slug: string;
  name: string;
  file: string;
  bytes: number;
  files: number;
  sha256: string;
  repo: string;
  dir: string;
  commit: string;
  leftOut: number;
}

/** The packed zips of a skill, in the order its install info lists them. */
export function downloadsFor(skill: SkillInfo): Download[] {
  return (skill.install.zips ?? []).map((name) => {
    const d = (downloads as Download[]).find((x) => x.name === name);
    if (!d) throw new Error(`No packed zip called ${name}: run node scripts/package-skills.mjs`);
    return d;
  });
}

export const repoHref = (s: SkillInfo) => s.home ?? `https://github.com/${s.repo}`;

export type DemoKind = 'html' | 'video' | 'image' | 'text';

export interface DemoSide {
  file: string;
  thumb?: string | null;
  note?: string;
}

export interface Demo {
  skill: string;
  id: string;
  title: string;
  kind: DemoKind;
  aspect?: string;
  prompt: string;
  without: DemoSide;
  with: DemoSide;
  difference?: string;
  interaction?: string;
  credits?: { what: string; source: string; license: string }[];
  /** Sound added afterwards by the lab, the same on both sides: what you hear, and the files from /sound/lib. */
  sound?: { note: string; files?: string[] };
  /** Filled in here: the public URL of the demo folder, and the text for text demos. */
  base: string;
  text?: { without?: string; with?: string };
}

const publicDir = path.join(process.cwd(), 'public');

/** Every finished demo of a skill, in folder order. A folder without a readable demo.json is skipped. */
export function demosFor(skill: string): Demo[] {
  const dir = path.join(publicDir, 'skills', skill);
  if (!fs.existsSync(dir)) return [];
  const demos: Demo[] = [];
  for (const id of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, id, 'demo.json');
    if (!fs.existsSync(file)) continue;
    let data: Omit<Demo, 'base'>;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    const base = `/skills/${skill}/${id}/`;
    const demo: Demo = { ...data, id, skill, base };
    // A thumbnail that isn't there would show as a broken image: drop it.
    for (const side of [demo.without, demo.with]) {
      if (side?.thumb && !fs.existsSync(path.join(dir, id, side.thumb))) side.thumb = null;
    }
    if (demo.kind === 'text') {
      const read = (side: DemoSide) => {
        const p = path.join(dir, id, side.file);
        return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : undefined;
      };
      demo.text = { without: read(demo.without), with: read(demo.with) };
    }
    demos.push(demo);
  }
  return demos;
}

export const skillHref = (s: SkillInfo) => `/skills/${s.slug}`;

/** A small Markdown subset (headings, lists, bold, italic, code, paragraphs) for the text demos. */
export function markdown(src: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s: string) =>
    esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
      .replace(/(^|\W)_([^_\s][^_]*)_(?=\W|$)/g, '$1<em>$2</em>');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
    para = [];
  };
  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (const raw of src.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    const ul = line.match(/^\s*[-*+]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (!line.trim()) {
      flushPara();
      closeList();
    } else if (h) {
      flushPara();
      closeList();
      const level = Math.min(h[1].length + 2, 6);
      out.push(`<h${level}>${inline(h[2])}</h${level}>`);
    } else if (ul || ol) {
      flushPara();
      const kind = ul ? 'ul' : 'ol';
      if (list !== kind) {
        closeList();
        out.push(`<${kind}>`);
        list = kind;
      }
      out.push(`<li>${inline((ul ?? ol)![1])}</li>`);
    } else if (/^\s*(---|\*\*\*)\s*$/.test(line)) {
      flushPara();
      closeList();
    } else {
      closeList();
      para.push(line.trim());
    }
  }
  flushPara();
  closeList();
  return out.join('\n');
}
