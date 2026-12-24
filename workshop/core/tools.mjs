/** Finds the tools in `tools/` and starts each one. A tool that breaks doesn't take the others down. */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeStore } from './store.mjs';

/** Every tool on the desk, in order. One whose folder isn't there yet shows as coming soon. */
export const DESK = [
  { id: 'taste-test', name: 'Taste test', object: 'swatches' },
  { id: 'my-skill', name: 'Your Claude skill', object: 'robot' },
  { id: 'roast', name: 'Roast my site', object: 'magnifier' },
  { id: 'bug-button', name: 'Bug button', object: 'button' },
  { id: 'reels', name: 'Reel catcher', object: 'phone' },
  { id: 'ramble', name: 'Rambling to prompt', object: 'notebook' },
  { id: 'night-shift', name: 'Night shift', object: 'lamp' },
  { id: 'skill-pack', name: 'Skill pack', object: 'parcel' },
  { id: 'bloat', name: 'Bloat finder', object: 'bin' },
];

export async function loadTools({ folder, data, shared, log }) {
  const tools = new Map();
  for (const { id, name, object } of DESK) {
    const dir = path.join(folder, id);
    const entry = path.join(dir, 'tool.mjs');
    const tool = {
      id,
      name,
      object,
      blurb: '',
      folder: dir,
      data: path.join(data, id),
      phone: [],
      routes: {},
      api: null,
    };
    tools.set(id, { ...tool, ready: false, stop() {} });
    if (!fs.existsSync(entry)) continue;
    try {
      const def = (await import(pathToFileURL(entry).href)).default;
      if (def.id !== id) throw new Error(`tools/${id} says its id is ${def.id}`);
      const store = makeStore(data, id);
      fs.mkdirSync(path.join(store.dir, 'files'), { recursive: true });
      const ctx = { ...shared(id), store, tool: (other) => tools.get(other)?.api ?? null };
      const made = (await def.setup(ctx)) ?? {};
      const unknown = (def.phone ?? []).filter((r) => r !== 'GET /files' && !made.routes?.[r]);
      if (unknown.length)
        throw new Error(`tools/${id} opens routes to phones that it doesn't have: ${unknown.join(', ')}`);
      tools.set(id, {
        ...tool,
        blurb: def.blurb ?? '',
        phone: def.phone ?? [],
        phonePage: fs.existsSync(path.join(dir, 'web', 'phone.js')),
        routes: made.routes ?? {},
        api: made.api ?? {},
        ready: true,
        stop: made.stop ?? (() => {}),
      });
    } catch (err) {
      log(`tool ${id} didn't start`, err);
      tools.set(id, { ...tool, ready: false, broken: true, stop() {} });
    }
  }
  return tools;
}
