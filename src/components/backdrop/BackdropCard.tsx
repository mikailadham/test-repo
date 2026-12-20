import { useState } from 'react';
import Backdrop from './Backdrop';
import { bakedUrl, getKind, isLive } from './kinds';

const TIER = { css: 'CSS only', once: 'Drawn once', live: 'Live' } as const;

/**
 * A preview tile for the overview: the background drawn once, small, going live while
 * hovered or focused. Kinds that need Three.js show their baked image until then. Its sound plays quietly
 * while it's hovered or focused, so only one card on the page is heard.
 */
export default function BackdropCard({ kind: id, pictures }: { kind: string; pictures: Record<string, string> }) {
  const kind = getKind(id);
  const [active, setActive] = useState(false);
  const moves = isLive(kind, kind.defaults);
  const motion = active && moves ? 'auto' : id === 'iridescent-shapes' ? 'none' : 'still';
  return (
    <a
      className="bg-card"
      href={`/backgrounds/${id}`}
      onPointerEnter={() => setActive(true)}
      onPointerLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={() => setActive(false)}
    >
      <Backdrop
        kind={id}
        motion={motion}
        pictures={pictures}
        fallback={kind.tier === 'css' ? false : bakedUrl(id, true)}
        className="bg-card-art"
        sound="preview"
        soundActive={active}
      />
      <span className="bg-card-text">
        <span className="bg-card-num label">{kind.number}</span>
        <span className="bg-card-name">{kind.name}</span>
        <span className="bg-card-tier label">
          {TIER[kind.tier]}
          {moves && kind.tier !== 'live' ? ' · moves' : ''}
          {moves ? ' · hover to play' : ''}
        </span>
      </span>
    </a>
  );
}
