import { useEffect, useRef, type CSSProperties } from 'react';
import type { WarpedGridInstance, WarpedGridOptions } from './warped-grid';
import './warped-grid.css';

export interface WarpedGridItem {
  src: string;
  /** Larger file for the full-screen view. */
  full?: string;
  width: number;
  height: number;
  alt: string;
  /** Shown under the full-screen view. Defaults to the alt text. */
  title?: string;
  /** A page to link to (a project). Shown as a button in the full-screen view. */
  href?: string;
}

export interface WarpedGridProps extends Partial<WarpedGridOptions> {
  items: WarpedGridItem[];
  /** Name of the grid for screen readers. */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * An endless grid of images you drag around. The middle bulges like a lens and the
 * grid bends while it moves. Click (or Enter) opens an image full screen.
 *
 *   <WarpedGrid client:visible items={covers} />
 */
export default function WarpedGrid({
  items,
  label = 'Image grid',
  className = '',
  style,
  ...options
}: WarpedGridProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let instance: WarpedGridInstance | null = null;
    import('./warped-grid')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      // The plain list is visible from the start, so a failure only means no effect.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  return (
    <div ref={ref} className={`wg ${className}`} style={style} role="region" aria-label={label} tabIndex={-1}>
      <p className="visually-hidden">
        Drag to move around the grid. With a keyboard, Tab through the images and press Enter to open one.
      </p>
      <ul className="wg-list">
        {items.map((item, i) => (
          <li key={i}>
            <a
              className="wg-link"
              href={item.href ?? item.full ?? item.src}
              data-full={item.full ?? item.src}
              data-title={item.title}
              data-project={item.href ? '' : undefined}
            >
              <img
                src={item.src}
                alt={item.alt}
                width={item.width}
                height={item.height}
                loading="lazy"
                decoding="async"
                draggable={false}
              />
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
