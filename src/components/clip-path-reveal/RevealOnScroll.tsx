import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { revealPending } from '../../lib/pending';
import type { RevealOnScrollInstance, RevealOnScrollOptions } from './reveal-on-scroll';
import './clip-path-reveal.css';

export interface RevealOnScrollProps extends Partial<RevealOnScrollOptions> {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * Wipes each child marked `data-reveal` into view the first time it scrolls in.
 *
 *   <RevealOnScroll client:visible direction="up">
 *     <figure data-reveal><img … /></figure>
 *     <figure data-reveal="right"><img … /></figure>
 *   </RevealOnScroll>
 */
export default function RevealOnScroll({ children, className = '', style, ...options }: RevealOnScrollProps) {
  const ref = useRef<HTMLDivElement>(null);
  const instance = useRef<RevealOnScrollInstance | null>(null);

  useEffect(() => {
    let cancelled = false;
    import('./reveal-on-scroll')
      .then(({ mount }) => {
        if (cancelled || !ref.current) return;
        instance.current = mount(ref.current, options);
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
    <div ref={ref} className={`cr-scroll ${className}`} style={style} data-motion-pending="">
      {children}
    </div>
  );
}
