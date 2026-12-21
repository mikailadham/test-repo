import { useEffect, useRef, type CSSProperties, type ElementType, type RefObject } from 'react';
import type { GlitchInstance, GlitchOptions } from './glitch-core';
import './glitch.css';

export interface GlitchProps extends Partial<GlitchOptions> {
  /** `text`: the headline. `button`: its label. `panel`: its heading. */
  text?: string;
  /** `text`: the tag. */
  as?: 'h1' | 'h2' | 'h3' | 'p' | 'span';
  /** `picture`: the image. */
  image?: { src: string; alt: string; width: number; height: number };
  /** `button`: a link instead of a button. */
  href?: string;
  /** `panel`: the small line above the heading, e.g. "Error 404". */
  code?: string;
  /** `panel`: the sentence under the heading. */
  message?: string;
  /** `panel`: a way out. */
  action?: { label: string; href: string };
  className?: string;
  style?: CSSProperties;
}

/**
 * Text and pictures that break into shifted slices with split colour for a moment, then snap back.
 *
 *   <Glitch client:visible kind="text" as="h2" text="Signal and noise" />
 *   <Glitch client:visible kind="picture" image={hero} scroll />
 *   <Glitch client:visible kind="panel" code="Error 404" text="Signal lost" interval={2.6} />
 *   <Glitch client:visible kind="button" text="Enter the archive" href="#archive" />
 */
export default function Glitch({
  text = '',
  as = 'h2',
  image,
  href,
  code,
  message,
  action,
  className = '',
  style,
  ...options
}: GlitchProps) {
  const ref = useRef<HTMLElement>(null);
  const kind = options.kind ?? 'text';

  useEffect(() => {
    let cancelled = false;
    let instance: GlitchInstance | null = null;
    import('./glitch-core')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      // Everything is plain content until then, so a failure only means no glitch.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  const cls = `gl gl--${kind} ${className}`;

  if (kind === 'picture' && image) {
    return (
      <div ref={ref as RefObject<HTMLDivElement>} className={cls} style={style}>
        <img
          src={image.src}
          alt={image.alt}
          width={image.width}
          height={image.height}
          loading="lazy"
          decoding="async"
        />
      </div>
    );
  }

  if (kind === 'button') {
    const Tag = (href ? 'a' : 'button') as ElementType;
    return (
      <Tag ref={ref} className={cls} style={style} {...(href ? { href } : { type: 'button' })}>
        <span className="gl-text">{text}</span>
      </Tag>
    );
  }

  if (kind === 'panel') {
    return (
      <section ref={ref} className={cls} style={style}>
        <div className="gl-screen">
          <div className="gl-screen-content">
            {code && <p className="gl-code">{code}</p>}
            <h2 className="gl-text">{text}</h2>
            {message && <p className="gl-message">{message}</p>}
            <div className="gl-actions">
              {action && (
                <a className="btn" href={action.href}>
                  {action.label}
                </a>
              )}
              <button type="button" className="btn gl-pause" hidden>
                Stop the static
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const Tag = as as ElementType;
  return (
    <Tag ref={ref} className={`${cls} gl-text`} style={style}>
      {text}
    </Tag>
  );
}
