import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { DisintegrateInstance, DisintegrateOptions } from './particle-disintegration';
import './particle-disintegration.css';

export interface DisintegrateProps extends Partial<DisintegrateOptions> {
  /**
   * The steps of text that scroll past the object: each one an element with class `pd-step`.
   * Each gets about a screen of scrolling. (Astro hands an island its children as one piece of
   * HTML, so the wrapper can't add the class for you.)
   */
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * A 3D object that crumbles into glowing dust as you scroll, and (optionally) re-forms as
 * another one. Scroll back and it all goes back together, exactly.
 *
 *   <Disintegrate client:visible shape="knot" next="sphere">
 *     <div class="pd-step"><div><h2>…</h2><p>…</p></div></div>
 *     <div class="pd-step">…</div>
 *   </Disintegrate>
 */
export default function Disintegrate({ children, className = '', style, ...options }: DisintegrateProps) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    let cancelled = false;
    let instance: DisintegrateInstance | null = null;
    import('./particle-disintegration')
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
    <section ref={ref} className={`pd ${className}`} style={style}>
      <div className="pd-stage" aria-hidden="true" />
      <div className="pd-steps">{children}</div>
    </section>
  );
}
