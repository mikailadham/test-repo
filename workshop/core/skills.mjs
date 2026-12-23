/** The Claude skills installed on this PC. Read only. */
import fs from 'node:fs';
import path from 'node:path';

export const skillsFolder = (home) => path.join(home, '.claude', 'skills');

/** `name` and `description` from the top of a SKILL.md, including descriptions that run over lines. */
export function frontMatter(text) {
  const block = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1];
  if (!block) return {};
  const out = {};
  let key = null;
  for (const line of block.split(/\r?\n/)) {
    const start = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (start) {
      key = start[1];
      out[key] = /^[|>][+-]?$/.test(start[2]) ? '' : start[2];
    } else if (key && /^\s+\S/.test(line)) out[key] = `${out[key]} ${line.trim()}`.trim();
  }
  for (const k of Object.keys(out)) out[k] = out[k].trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
  return out;
}

export function listSkills(home) {
  const root = skillsFolder(home);
  let names;
  try {
    names = fs.readdirSync(root);
  } catch {
    return [];
  }
  return names
    .flatMap((id) => {
      const folder = path.join(root, id);
      try {
        const info = frontMatter(fs.readFileSync(path.join(folder, 'SKILL.md'), 'utf8'));
        return [{ id, folder, name: info.name || id, description: info.description ?? '' }];
      } catch {
        return []; // Not a skill, or one that can't be read.
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
