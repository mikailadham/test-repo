import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { LiquidRevealInstance, LiquidRevealOptions } from './liquid-reveal';
import './liquid-cursor-reveal.css';

interface Picture {
  src: string;
  alt: string;
  width: number;
  height: number;
}

export interface LiquidRevealProps extends Partial<Omit<LiquidRevealOptions, 'onSwap'>> {
  /** The picture you see. */
  cover: Picture;
  /** The one the cursor reveals. Same size and framing works best. */
  hidden: Picture;
  /** Text on the swap button, for each state. */
  swapLabels?: [string, string];
  /** A line over the bottom-left corner. */
  caption?: string;
  className?: string;
  style?: CSSProperties;
  loading?: 'lazy' | 'eager';
}

/**
 * Move over the picture and a second one shows through a liquid trail that closes up behind you.
 *
 *   <LiquidReveal client:visible cover={city} hidden={blueprint} />
 */
export default function LiquidReveal({
  cover,
  hidden,
  swapLabels = ['Show the other picture', 'Show the first picture'],
  caption,
  className = '',
  style,
  loading = 'lazy',
  ...options
}: LiquidRevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [swapped, setSwapped] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let instance: LiquidRevealInstance | null = null;
    import('./liquid-reveal')
      .then(({ mount }) => {
        if (cancelled || !ref.current) return;
        instance = mount(ref.current, { ...options, onSwap: setSwapped });
        setReady(true);
      })
      // The first picture is visible from the start, so a failure only means no effect.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  return (
    <div ref={ref} className={`lr ${className}`} style={style}>
      <img
        className="lr-cover"
        src={cover.src}
        alt={cover.alt}
        width={cover.width}
        height={cover.height}
        loading={loading}
        decoding="async"
      />
      <img
        className="lr-hidden"
        src={hidden.src}
        alt={hidden.alt}
        width={hidden.width}
        height={hidden.height}
        loading={loading}
        decoding="async"
      />
      {caption && <p className="lr-caption label">{caption}</p>}
      <button type="button" className="btn lr-swap" aria-pressed={swapped} disabled={!ready}>
        {swapped ? swapLabels[1] : swapLabels[0]}
      </button>
    </div>
  );
}
