import fs from 'node:fs';
import path from 'node:path';

/**
 * Set 4: five Claude skills from the reel "5 Claude skills" (@felix.about.ai), five demos each.
 * Every demo is made twice from the same prompt: by plain Claude, then by Claude following the skill.
 * The demo files live in public/skills/<skill>/<nn>-<slug>/ (without/, with/ and demo.json).
 */

export interface SkillInfo {
  /** Its place in the reel (1-5). */
  rank: number;
  slug: string;
  name: string;
  by?: string;
  repo: string;
  /** The commit the demos were made with. */
  commit: string;
  /** Stars and first-published date as shown in the reel. */
  stars: string;
  published: string;
  summary: string;
  how: string;
}

export const skills: SkillInfo[] = [
  {
    rank: 1,
    slug: 'antialgorithm',
    name: 'Antialgorithm',
    repo: 'mankidev/antialgorithm',
    commit: 'c40b602',
    stars: '1,377',
    published: '14 Nov',
    summary:
      'For creative choices: posters, names, story, game ideas, UI. Claude names its first, most average idea, then moves away from it for a reason taken from the project.',
    how: 'A short method in SKILL.md, plus scripts that roll a starting point, log the moves already used, rough up machine-straight SVG lines and check the result.',
  },
  {
    rank: 2,
    slug: 'ai-studio',
    name: 'AI Studio',
    by: 'Scrolltide',
    repo: 'scrolltide/ai-studio-skill',
    commit: 'c8f31ea',
    stars: '1,326',
    published: '23 Nov',
    summary:
      'Landing pages with one moment the scroll performs: a camera that moves, a scene that parts, a route that draws itself.',
    how: 'Starts from the full source of a real, shipped Scrolltide build, restyles it in a house style measured from 317 builds, then screenshots the whole scroll on desktop and phone and fixes what it finds.',
  },
  {
    rank: 3,
    slug: 'visualize',
    name: 'Visualize',
    repo: 'Aaryan1524/Visualize',
    commit: 'b4811cf',
    stars: '1,955',
    published: '11 Nov',
    summary:
      'Interactive lessons in one offline file: a 3D cutaway for machines, or a tactile diagram for systems, with guided steps and a narrated play-through.',
    how: 'A rig and compiler for WebGL cutaways and diagrams, an evidence drawer for every claim, offline narration (Kokoro TTS) and its own checks.',
  },
  {
    rank: 4,
    slug: 'claude-shorts',
    name: 'Claude Shorts',
    repo: 'fahniazz/claude-shorts-skills',
    commit: 'e744eb1',
    stars: '694',
    published: '18 Nov',
    summary:
      'Vertical short videos made on your own computer: cartoon story shorts with 2D characters in a 3D world, word-synced captions and proven story formulas.',
    how: 'Script formulas, voice-over, a shot plan, camera and acting presets, a sound mix and review steps, rendered frame by frame with three.js inside Remotion. Here: 30-second cuts, the Minecraft parts left out.',
  },
  {
    rank: 5,
    slug: 'sprite-stacking',
    name: 'Sprite Stacking',
    repo: 'danielwh2/sprite-stacking',
    commit: 'd375859',
    stars: '2,344',
    published: '20 Nov',
    summary: 'Fake-3D pixel art: stacked, shaded and outlined slices drawn on a plain 2D canvas, with no WebGL.',
    how: 'The ply2d engine (models from .glb, .obj, .vox, .aseprite or PNG slices) and an agent skill with a viewer, a rig viewer and helpers for slicing, rigging and effects.',
  },
];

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
