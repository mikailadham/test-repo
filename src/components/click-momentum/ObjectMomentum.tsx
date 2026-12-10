import { useEffect, useRef, type CSSProperties } from 'react';
import type { MomentumInstance, MomentumOptions } from './momentum';
import './click-momentum.css';

export interface ObjectMomentumProps extends Partial<Omit<MomentumOptions, 'onPalette'>> {
  /** What it is, for screen readers. */
  label?: string;
  /** Text on the button that knocks them from the keyboard. */
  buttonLabel?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * A box of glossy objects that act like real things: the cursor pushes them, a click knocks
 * them flying and changes their colours, and they settle back together.
 *
 *   <ObjectMomentum client:visible />
 *   <ObjectMomentum client:visible gravity="down" shapes={['jack']} count={40} />
 */
export default function ObjectMomentum({
  label = 'A cluster of glossy 3D objects that move when you push or click them.',
  buttonLabel = 'Knock them about',
  className = '',
  style,
  ...options
}: ObjectMomentumProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let instance: MomentumInstance | null = null;
    import('./momentum')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  return (
    <div ref={ref} className={`om ${className}`} style={style}>
      <p className="visually-hidden">{label}</p>
      <button type="button" className="om-knock label">
        {buttonLabel}
      </button>
    </div>
  );
}
