import { useEffect, useRef, type CSSProperties, type ElementType, type ReactNode } from 'react';
import type { GalaxyInstance, GalaxyOptions } from './galaxy-hover-reveal';
import './galaxy-hover-reveal.css';

export interface GalaxyRevealProps extends Partial<GalaxyOptions> {
  /** The element to render: a card link, a heading, a button… Default `div`. */
  as?: 'div' | 'a' | 'button' | 'h1' | 'h2' | 'h3' | 'p' | 'section' | 'article';
  href?: string;
  type?: 'button' | 'submit';
  id?: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

/**
 * A dark card, heading or button that opens onto a live galaxy under the cursor.
 *
 *   <GalaxyReveal client:visible as="a" href="/work/low-orbit" className="card">…</GalaxyReveal>
 *   <GalaxyReveal client:visible as="h2" through="text">Look up</GalaxyReveal>
 *
 * The content is plain HTML, so it reads the same before (and without) JavaScript.
 */
export default function GalaxyReveal({
  as = 'div',
  href,
  type,
  id,
  className = '',
  style,
  children,
  ...options
}: GalaxyRevealProps) {
  const ref = useRef<HTMLElement>(null);
  const Tag = as as ElementType;

  useEffect(() => {
    let cancelled = false;
    let instance: GalaxyInstance | null = null;
    import('./galaxy-hover-reveal')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      // The content is all there already, so a failure only means no galaxy.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  return (
    <Tag
      ref={ref}
      id={id}
      className={`gx ${className}`}
      style={style}
      href={as === 'a' ? href : undefined}
      type={as === 'button' ? (type ?? 'button') : undefined}
      data-through={options.through ?? 'surface'}
    >
      {children}
    </Tag>
  );
}
