import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { ProductFlipInstance, ProductFlipOptions } from './flip';
import type { Flavour } from './label';
import './product-flip.css';

export type { Flavour } from './label';
export type { Keyframe } from './flip';

export interface ProductFlipProps extends Partial<Omit<ProductFlipOptions, 'onFlavour' | 'flavours'>> {
  flavours: Flavour[];
  /**
   * The steps of the story: each one an element with class `pc-step` (Astro hands an island
   * its children as one piece of HTML, so the class has to be on them already).
   */
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * A 3D can that turns over and swaps sides as the story scrolls past it. The arrows spin it
 * to the next flavour, and the page takes on its colours.
 *
 *   <ProductFlip client:visible flavours={flavours}>
 *     <div class="pc-step"><div><h2>…</h2></div></div>
 *   </ProductFlip>
 */
export default function ProductFlip({ flavours, children, className = '', style, ...options }: ProductFlipProps) {
  const ref = useRef<HTMLElement>(null);
  const first = flavours[0];

  useEffect(() => {
    let cancelled = false;
    let instance: ProductFlipInstance | null = null;
    import('./flip')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, { ...options, flavours });
      })
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  const colours = first
    ? ({ '--pc-bg': first.background, '--pc-ink': first.ink, '--pc-accent': first.color } as CSSProperties)
    : {};

  return (
    <section ref={ref} className={`pc ${className}`} style={{ ...colours, ...style }}>
      <div className="pc-stage">
        <div className="pc-flavours" role="group" aria-label="Flavour">
          <button type="button" className="pc-prev" aria-label="Previous flavour">
            ←
          </button>
          <span className="pc-name label" aria-live="polite">
            {first?.name}
          </span>
          <button type="button" className="pc-next" aria-label="Next flavour">
            →
          </button>
        </div>
      </div>
      <div className="pc-steps">{children}</div>
    </section>
  );
}
