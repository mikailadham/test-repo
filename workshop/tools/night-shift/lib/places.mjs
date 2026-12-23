/** Finds the person's projects, and lets them look through their folders to choose one. */
import fs from 'node:fs';
import path from 'node:path';

const HIDE =
  /^([.$~]|node_modules$|appdata$|application data$|program files|programdata$|windows$|recovery$|perflogs$)/i;
const MARKS = ['.git', 'package.json', 'index.html', 'astro.config.mjs', 'pyproject.toml'];

const isProject = (dir) => MARKS.some((m) => fs.existsSync(path.join(dir, m)));
function folders(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !HIDE.test(d.name))
      .map((d) => ({ name: d.name, folder: path.join(dir, d.name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return []; // Not allowed to look in there.
  }
}

/** Projects a couple of folders down from home, newest first. Stops early on a very full PC. */
export function findProjects(home, { limit = 24 } = {}) {
  const found = [];
  let looked = 0;
  const walk = (dir, depth) => {
    for (const f of folders(dir)) {
      if (++looked > 1500) return;
      if (isProject(f.folder)) {
        const stat = fs.statSync(f.folder, { throwIfNoEntry: false });
        found.push({ ...f, when: stat?.mtimeMs ?? 0 });
      } else if (depth > 1) walk(f.folder, depth - 1);
    }
  };
  walk(home, 3);
  return found
    .sort((a, b) => b.when - a.when)
    .slice(0, limit)
    .map(({ name, folder }) => ({
      name,
      folder,
      where: path.relative(home, path.dirname(folder)) || 'Your home folder',
    }));
}

function drives() {
  if (process.platform !== 'win32') return [];
  return [...'CDEFGHIJKLMNOPQRSTUVWXYZ'].map((d) => `${d}:\\`).filter((d) => fs.existsSync(d));
}

/** What's in a folder, for choosing one. Names only, and only folders. */
export function browse(at, home) {
  const dir = typeof at === 'string' && path.isAbsolute(at) && !/^[\\/]{2}/.test(at) ? path.resolve(at) : home;
  const up = path.dirname(dir);
  return {
    folder: dir,
    name: path.basename(dir) || dir,
    up: up === dir ? null : up,
    project: isProject(dir),
    drives: drives(),
    folders: folders(dir)
      .slice(0, 400)
      .map((f) => ({ ...f, project: isProject(f.folder) })),
  };
}
