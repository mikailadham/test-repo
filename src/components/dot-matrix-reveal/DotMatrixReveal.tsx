import { useEffect, useRef, type CSSProperties } from 'react';
import { revealPending } from '../../lib/pending';
import type { DotMatrixRevealInstance, DotMatrixRevealOptions } from './dot-matrix-reveal';
import './dot-matrix-reveal.css';

interface BaseProps extends Partial<DotMatrixRevealOptions> {
  className?: string;
  style?: CSSProperties;
  /** Show a small button that plays the reveal again. */
  showReplay?: boolean;
}

export type DotMatrixRevealProps = BaseProps &
  (
    | { image: { src: string; alt: string; width: number; height: number }; text?: never; as?: never }
    | { text: string; as?: 'h1' | 'h2' | 'h3' | 'p'; image?: never }
  );

/**
 * An image or headline that appears as a grid of dots growing in a wave, then resolves.
 *
 *   <DotMatrixReveal client:visible image={hero} />
 *   <DotMatrixReveal client:visible text="Hello" as="h2" shape="square" keepDots />
 */
export default function DotMatrixReveal({
  image,
  text,
  as = 'p',
  className = '',
  style,
  showReplay,
  ...options
}: DotMatrixRevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const instance = useRef<DotMatrixRevealInstance | null>(null);

  useEffect(() => {
    let cancelled = false;
    import('./dot-matrix-reveal')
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

  const TextTag = as;
  const pending = options.trigger !== 'manual' ? { 'data-motion-pending': '' } : {};

  return (
    <div ref={ref} className={`dm ${text ? 'dm--text' : 'dm--image'} ${className}`} style={style}>
      {image ? (
        <img src={image.src} alt={image.alt} width={image.width} height={image.height} decoding="async" {...pending} />
      ) : (
        <TextTag className="dm-text" {...pending}>
          {text}
        </TextTag>
      )}
      {showReplay && (
        <button type="button" className="btn dm-replay" onClick={() => instance.current?.play()}>
          Replay
        </button>
      )}
    </div>
  );
}
