import { useEffect, useRef, type CSSProperties, type ElementType } from 'react';
import { revealPending } from '../../lib/pending';
import type { FloralScrambleInstance, FloralScrambleOptions } from './floral-scramble';

type Tag = 'h1' | 'h2' | 'h3' | 'h4' | 'p' | 'span';

export interface FloralScrambleProps extends Partial<FloralScrambleOptions> {
  text: string;
  as?: Tag;
  className?: string;
  style?: CSSProperties;
}

/**
 * Text that blooms through flowers before settling into the real words.
 * Options are read once on mount.
 *
 *   <FloralScramble client:visible as="h2" text="Selected work" colors={['#ff5c39', '#ffd166']} />
 */
export default function FloralScramble({ text, as = 'span', className, style, ...options }: FloralScrambleProps) {
  const El = as as ElementType;
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    let instance: FloralScrambleInstance | undefined;
    let cancelled = false;
    import('./floral-scramble')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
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

  const pending = options.trigger !== 'manual' ? { 'data-motion-pending': '' } : {};

  return (
    <El ref={ref} className={className} style={style} {...pending}>
      {text}
    </El>
  );
}
