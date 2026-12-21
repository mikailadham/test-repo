import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { SeaInstance, SeaOptions } from './pixel-animals';
import './pixel-animals.css';

export interface PixelSeaProps extends Partial<SeaOptions> {
  /** Content shown over the sea: a headline, a footer, a card's text… */
  children?: ReactNode;
  /** Text of the button that drops food (the keyboard way to feed them). */
  feedLabel?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * A sea of little pixel-art creatures: fish that school, scatter from the pointer and race to
 * food you drop with a click or the Feed button, plus jellyfish, a turtle, crabs and a whale.
 *
 *   <PixelSea client:visible creatures={{ darter: 12, stripe: 6, crab: 1 }} />
 */
export default function PixelSea({
  children,
  feedLabel = 'Feed the fish',
  className = '',
  style,
  ...options
}: PixelSeaProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let instance: SeaInstance | null = null;
    import('./pixel-animals')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      // The content is there from the start over plain water, so a failure only means no creatures.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  return (
    <div ref={ref} className={`ps ps--${options.palette ?? 'day'} ${className}`} style={style}>
      {children && <div className="ps-content">{children}</div>}
      <button type="button" className="ps-feed btn" hidden>
        {feedLabel}
      </button>
      <p className="ps-status visually-hidden" aria-live="polite" />
    </div>
  );
}
