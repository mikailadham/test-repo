import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { revealPending } from '../../lib/pending';
import type { GridCollageInstance, GridCollageOptions } from './grid-collage';
import './grid-collage.css';

export interface CollageImage {
  src: string;
  /** Optional larger file for the full-screen view. */
  full?: string;
  width: number;
  height: number;
  alt: string;
}

export interface GridCollageProps extends Partial<Omit<GridCollageOptions, 'onChange'>> {
  images: CollageImage[];
  /** Columns on desktop and below 700px. */
  cols?: number;
  colsSmall?: number;
  /** Scroll mode: how long the section is, in viewport heights. */
  scrollLength?: number;
  className?: string;
}

/**
 * A messy collage of images that snaps into a clean grid, on scroll or with a toggle.
 *
 *   <GridCollage client:visible images={covers} mode="scroll" />
 */
export default function GridCollage({
  images,
  cols = 4,
  colsSmall = 3,
  scrollLength = 260,
  className = '',
  ...options
}: GridCollageProps) {
  const ref = useRef<HTMLDivElement>(null);
  const instance = useRef<GridCollageInstance | null>(null);
  const mode = options.mode ?? 'scroll';
  const [isGrid, setIsGrid] = useState(mode === 'toggle' && options.start === 'grid');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    import('./grid-collage')
      .then(({ mount }) => {
        if (cancelled || !ref.current) return;
        instance.current = mount(ref.current, { ...options, onChange: setIsGrid });
        setReady(true);
      })
      .catch((err) => {
        console.error(err);
        revealPending(ref.current);
      });
    return () => {
      cancelled = true;
      instance.current?.destroy();
      instance.current = null;
    };
  }, []);

  const style = {
    '--gc-cols': cols,
    '--gc-rows': Math.ceil(images.length / cols),
    '--gc-cols-sm': colsSmall,
    '--gc-rows-sm': Math.ceil(images.length / colsSmall),
    '--gc-scroll': `${scrollLength}vh`,
  } as CSSProperties;

  return (
    <div ref={ref} className={`gc gc--${mode} ${className}`} style={style} data-motion-pending="">
      <div className="gc-stage">
        <ul className="gc-grid">
          {images.map((img, i) => (
            <li className="gc-item" key={i}>
              <button type="button" className="gc-open" aria-label={`Open image: ${img.alt}`}>
                <img
                  src={img.src}
                  data-full={img.full}
                  alt={img.alt}
                  width={img.width}
                  height={img.height}
                  loading="lazy"
                  decoding="async"
                />
              </button>
            </li>
          ))}
        </ul>
        {mode === 'toggle' && (
          <button
            type="button"
            className="btn gc-toggle"
            aria-pressed={isGrid}
            disabled={!ready}
            onClick={() => instance.current?.toggle()}
          >
            {isGrid ? 'Back to collage' : 'Arrange as grid'}
          </button>
        )}
      </div>
    </div>
  );
}
