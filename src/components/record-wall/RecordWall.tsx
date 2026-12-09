import { useEffect, useRef } from 'react';
import { revealPending } from '../../lib/pending';
import type { RecordWallInstance, RecordWallOptions } from './record-wall';
import './record-wall.css';

export interface RecordItem {
  cover: { src: string; width: number; height: number; alt: string };
  title: string;
  subtitle?: string;
  href: string;
}

export interface RecordWallProps extends Partial<RecordWallOptions> {
  records: RecordItem[];
  /** `wall` wraps into rows. `row` is one long draggable shelf. */
  layout?: 'wall' | 'row';
  className?: string;
}

/**
 * A wall of record sleeves, one per project. Hover pulls the vinyl out and spins it.
 *
 *   <RecordWall client:visible records={projects} />
 *   <RecordWall client:visible records={projects} layout="row" draggable />
 */
export default function RecordWall({ records, layout = 'wall', className = '', ...options }: RecordWallProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let instance: RecordWallInstance | undefined;
    let cancelled = false;
    import('./record-wall')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, { draggable: layout === 'row', ...options });
      })
      .catch((err) => {
        console.error(err);
        revealPending(ref.current);
      });
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  return (
    <div ref={ref} className={`rw ${layout === 'row' ? 'rw--row' : ''} ${className}`}>
      <ul className={layout === 'row' ? 'rw-row' : 'rw-grid'}>
        {records.map((r, i) => (
          <li className="rw-item" key={i}>
            <a className="rw-record" href={r.href} aria-label={r.subtitle ? `${r.title}, ${r.subtitle}` : r.title}>
              <span className="rw-slide" aria-hidden="true">
                <span className="rw-disc">
                  <span className="rw-label" style={{ backgroundImage: `url(${r.cover.src})` }} />
                </span>
                <span className="rw-sheen" />
              </span>
              <span className="rw-sleeve">
                <img
                  src={r.cover.src}
                  alt={r.cover.alt}
                  width={r.cover.width}
                  height={r.cover.height}
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                />
              </span>
            </a>
            <p className="rw-meta" aria-hidden="true">
              <span className="rw-title">{r.title}</span>
              {r.subtitle && <span className="rw-sub">{r.subtitle}</span>}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
