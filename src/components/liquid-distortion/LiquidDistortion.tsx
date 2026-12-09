import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { LiquidDistortionInstance, LiquidDistortionOptions } from './liquid-distortion';
import './liquid-distortion.css';

export interface LiquidDistortionProps extends Partial<LiquidDistortionOptions> {
  image: { src: string; alt: string; width: number; height: number };
  className?: string;
  style?: CSSProperties;
  /** Needed for images on another domain (a CDN): the server must also send CORS headers. */
  crossOrigin?: 'anonymous' | 'use-credentials';
  loading?: 'lazy' | 'eager';
  /** Shown on top of the effect, e.g. a caption. */
  children?: ReactNode;
}

/**
 * An image that ripples like liquid under the cursor and settles back when it stops.
 * The plain <img> is always in the page; the effect draws over it.
 *
 *   <LiquidDistortion client:visible image={hero} />
 *   <LiquidDistortion client:visible image={cover} trigger="scroll" rgbSplit={1} />
 */
export default function LiquidDistortion({
  image,
  className = '',
  style,
  crossOrigin,
  loading = 'lazy',
  children,
  ...options
}: LiquidDistortionProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let instance: LiquidDistortionInstance | null = null;
    import('./liquid-distortion')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      // The image is visible from the start, so a failure only means no effect.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  return (
    <div ref={ref} className={`ld ${className}`} style={style}>
      <img
        src={image.src}
        alt={image.alt}
        width={image.width}
        height={image.height}
        loading={loading}
        decoding="async"
        crossOrigin={crossOrigin}
      />
      {children && <div className="ld-overlay">{children}</div>}
    </div>
  );
}
