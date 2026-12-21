import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { BurstInstance, BurstOptions } from './burst-core';
import './burst.css';

/**
 * Mount the burst engine on an element once it's in the browser. Returns a ref to the instance
 * (null until it has loaded, or if it couldn't).
 */
export function useBurst(ref: RefObject<HTMLElement | null>, options: Partial<BurstOptions>) {
  const instance = useRef<BurstInstance | null>(null);
  useEffect(() => {
    let cancelled = false;
    import('./burst-core')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance.current = mount(ref.current, options);
      })
      // Everything still works without it, just with no particles.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance.current?.destroy();
      instance.current = null;
    };
  }, []);
  return instance;
}

export interface BurstProps extends Partial<BurstOptions> {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * A click or tap anywhere inside sends a burst of sparks and shapes out from where you pressed.
 * A button inside marked `data-burst-random` bursts from a random spot (for keyboard users).
 *
 *   <Burst client:visible clip glow shapes={['spark', 'dot']}>
 *     <div class="night-sky">…<button data-burst-random>Launch one</button></div>
 *   </Burst>
 */
export default function Burst({ children, className = '', style, ...options }: BurstProps) {
  const ref = useRef<HTMLDivElement>(null);
  useBurst(ref, options);
  return (
    <div ref={ref} className={`bu ${className}`} style={style}>
      {children}
    </div>
  );
}
