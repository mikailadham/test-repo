import { useEffect, useRef, type CSSProperties } from 'react';
import { revealPending } from '../../lib/pending';
import type { RiftPanelsInstance, RiftPanelsOptions } from './rift-panels';
import './rift-transition.css';

export interface RiftPanel {
  title: string;
  /** Small label above the title, e.g. "Chapter one". */
  kicker?: string;
  text?: string;
  image?: { src: string; alt: string; width: number; height: number };
  /** A link shown on the panel. */
  href?: string;
  linkText?: string;
}

export interface RiftPanelsProps extends Partial<Omit<RiftPanelsOptions, 'onChange'>> {
  panels: RiftPanel[];
  /** Name of the set of panels for screen readers. */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * Full-width panels you step through. Each step tears the current panel along a new
 * jagged line and pulls the halves apart to show the next; going back seals it again.
 *
 *   <RiftPanels client:visible panels={chapters} label="Case study" />
 */
export default function RiftPanels({ panels, label = 'Panels', className = '', style, ...options }: RiftPanelsProps) {
  const ref = useRef<HTMLDivElement>(null);
  const instance = useRef<RiftPanelsInstance | null>(null);

  useEffect(() => {
    let cancelled = false;
    import('./rift-panels')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance.current = mount(ref.current, options);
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

  return (
    <div
      ref={ref}
      className={`rp ${className}`}
      style={style}
      role="region"
      aria-roledescription="carousel"
      aria-label={label}
    >
      <div className="rp-stage">
        {panels.map((panel, i) => (
          <article
            key={i}
            className="rp-panel"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${panels.length}: ${panel.title}`}
          >
            {panel.image && (
              <img
                className="rp-image"
                src={panel.image.src}
                alt={panel.image.alt}
                width={panel.image.width}
                height={panel.image.height}
                loading={i === 0 ? 'eager' : 'lazy'}
                decoding="async"
              />
            )}
            <div className="rp-body">
              {panel.kicker && <p className="rp-kicker label">{panel.kicker}</p>}
              <h3 className="rp-title serif">{panel.title}</h3>
              {panel.text && <p className="rp-text">{panel.text}</p>}
              {panel.href && (
                <a className="btn" href={panel.href}>
                  {panel.linkText ?? 'Open'}
                </a>
              )}
            </div>
          </article>
        ))}
      </div>
      <div className="rp-controls">
        {/* Disabled until the script is ready, so an early click isn't lost. */}
        <button type="button" className="btn rp-prev" disabled>
          ← Previous
        </button>
        <p className="rp-status label" aria-live="polite">
          1 / {panels.length}: {panels[0]?.title}
        </p>
        <button type="button" className="btn rp-next" disabled>
          Next →
        </button>
      </div>
    </div>
  );
}
