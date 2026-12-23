/** Small JSON files on disk, one folder per tool. */
import fs from 'node:fs';
import path from 'node:path';

const NAME = /^[a-z0-9][a-z0-9-]{0,60}$/;

/** Windows can refuse a rename for a moment while a virus scanner has the file open, so try again. */
function replace(from, to) {
  for (let i = 0; ; i++) {
    try {
      return fs.renameSync(from, to);
    } catch (err) {
      if (i >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * (i + 1));
    }
  }
}

/** `path` if it is `dir` or inside it once links are followed, else null. */
export function inside(dir, target) {
  const base = path.resolve(dir);
  const full = path.resolve(base, target);
  const within = (root, p) => p === root || p.startsWith(root + path.sep);
  if (!within(base, full)) return null;
  try {
    return within(fs.realpathSync(base), fs.realpathSync(full)) ? full : null;
  } catch (err) {
    if (err.code === 'ENOENT') return full;
    throw err;
  }
}

export function makeStore(root, id) {
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  const file = (name) => {
    if (!NAME.test(name)) throw new Error(`Bad store name: ${name}`);
    return path.join(dir, `${name}.json`);
  };
  return {
    dir,
    read(name, fallback = null) {
      let text;
      try {
        text = fs.readFileSync(file(name), 'utf8');
      } catch (err) {
        if (err.code === 'ENOENT') return structuredClone(fallback);
        throw err;
      }
      try {
        return JSON.parse(text);
      } catch {
        // Keep the damaged file so nothing is lost, and carry on.
        replace(file(name), `${file(name)}.broken-${Date.now()}`);
        return structuredClone(fallback);
      }
    },
    write(name, value) {
      const temp = `${file(name)}.${process.pid}.tmp`;
      fs.writeFileSync(temp, JSON.stringify(value, null, 2));
      replace(temp, file(name));
      return value;
    },
  };
}
