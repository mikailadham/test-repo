import { useEffect, useRef, type CSSProperties } from 'react';
import type { LiquidSlidesInstance, LiquidSlidesOptions } from './liquid-transition';
import './liquid-transition.css';

export interface LiquidScreen {
  title: string;
  /** Small label above the title. */
  kicker?: string;
  text?: string;
  /** The artwork filling the screen. The liquid is made of it. */
  image?: { src: string; alt: string; width: number; height: number };
  /** The screen's colour when there's no picture; the liquid is this colour. */
  color?: string;
  /** Text colour on the screen (default white). */
  ink?: string;
  /** A link shown on the screen. */
  href?: string;
  linkText?: string;
}

export interface LiquidTransitionProps extends Partial<Omit<LiquidSlidesOptions, 'onChange'>> {
  screens: LiquidScreen[];
  /** Name of the set for screen readers. */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * Screens you step through, where each new one floods in as a wave of liquid and settles;
 * going back drains it out again. Buttons, arrow keys or a swipe.
 *
 *   <LiquidTransition client:visible screens={artworks} label="Artworks" />
 */
export default function LiquidTransition({
  screens,
  label = 'Screens',
  className = '',
  style,
  ...options
}: LiquidTransitionProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let instance: LiquidSlidesInstance | null = null;
    import('./liquid-transition')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      // The first screen is showing and the others are plain HTML, so a failure only loses the effect.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  return (
    <div
      ref={ref}
      className={`lq ${className}`}
      style={style}
      role="region"
      aria-roledescription="carousel"
      aria-label={label}
    >
      <div className="lq-stage">
        {screens.map((screen, i) => (
          <article
            key={i}
            className={`lq-screen${screen.image ? ' lq-screen--media' : ''}`}
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${screens.length}: ${screen.title}`}
            data-color={screen.color}
            style={
              {
                ...(screen.color && !screen.image ? { background: screen.color } : {}),
                ...(screen.ink ? { '--lq-ink': screen.ink } : {}),
              } as CSSProperties
            }
          >
            {screen.image && (
              <img
                className="lq-media"
                src={screen.image.src}
                alt={screen.image.alt}
                width={screen.image.width}
                height={screen.image.height}
                loading={i === 0 ? 'eager' : 'lazy'}
                decoding="async"
              />
            )}
            <div className="lq-body">
              {screen.kicker && <p className="lq-kicker label">{screen.kicker}</p>}
              <h3 className="lq-title serif">{screen.title}</h3>
              {screen.text && <p className="lq-text">{screen.text}</p>}
              {screen.href && (
                <a className="btn" href={screen.href}>
                  {screen.linkText ?? 'Open'}
                </a>
              )}
            </div>
          </article>
        ))}
      </div>
      <div className="lq-controls">
        {/* Disabled until the script is ready, so an early click isn't lost. */}
        <button type="button" className="btn lq-prev" disabled>
          ← Previous
        </button>
        <p className="lq-status label" aria-live="polite">
          1 / {screens.length}: {screens[0]?.title}
        </p>
        <button type="button" className="btn lq-next" disabled>
          Next →
        </button>
      </div>
    </div>
  );
}
