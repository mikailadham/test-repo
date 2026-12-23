import fs from 'node:fs';
import path from 'node:path';

/** One recording in /sound/lib, credited in public/sound/credits/<group>.json. */
export interface SoundCredit {
  /** Path under /sound/lib, e.g. "teardown/kapcai-idle.mp3". */
  file: string;
  /** A plain description, with no brand names. */
  what: string;
  author: string;
  /** The page it came from; empty for sounds made in code. */
  source: string;
  license: string;
  licenseUrl: string;
  /** What was done to it: cut, looped, levelled. */
  changes: string;
  /** Pages that use it. */
  usedIn: string[];
  bytes: number;
}

export interface SoundGroup {
  group: string;
  credits: SoundCredit[];
}

const creditsDir = path.join(process.cwd(), 'public', 'sound', 'credits');

/** Group names as people read them. */
const groupNames: Record<string, string> = {
  components: 'Components (sets 1 and 2)',
  backgrounds: 'Backgrounds (set 3)',
  tools: 'Set 5 libraries',
  'ai-studio': 'AI Studio',
  antialgorithm: 'Antialgorithm',
  visualize: 'Visualize',
  'sprite-stacking': 'Sprite stacking',
  teardown: 'Teardown',
  anatomy: 'Anatomy',
  factory: 'Factory',
  tinycharts: 'TinyCharts',
  seecode: 'SeeCode',
  anima: 'Anima',
  'follow-eyes': 'Eyes that follow you (set 6)',
  'liquid-transition': 'Liquid transition (set 7)',
  glitch: 'Glitch (set 7)',
  burst: 'Burst (set 7)',
  'shape-transition': 'Shape transition (set 7)',
  physics: 'Physics',
};

export function groupName(group: string): string {
  return groupNames[group] ?? group;
}

/** Every credited sound, grouped by the part of the site that uses it. */
export function soundGroups(): SoundGroup[] {
  if (!fs.existsSync(creditsDir)) return [];
  return fs
    .readdirSync(creditsDir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => ({
      group: f.replace(/\.json$/, ''),
      credits: JSON.parse(fs.readFileSync(path.join(creditsDir, f), 'utf8')) as SoundCredit[],
    }))
    .filter((g) => g.credits.length > 0);
}
