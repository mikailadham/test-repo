/** Two replies from Claude to the same request. */
import { el, stage } from './scenes.js';

export function reply(parts) {
  return el(
    '.claude',
    ...parts.map((p) =>
      typeof p === 'string' ? el('p', p) : el(p.steps ? 'ol' : 'ul', ...(p.steps ?? p.list).map((t) => el('li', t))),
    ),
  );
}

export async function drawTalk(host, style, parts) {
  host.dataset.kind = 'talk';
  const { root, show } = await stage(host, 'talk', style);
  root.append(reply(parts));
  show();
  return root;
}
