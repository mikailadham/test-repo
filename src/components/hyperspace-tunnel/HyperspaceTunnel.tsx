import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { TunnelInstance, TunnelOptions } from './tunnel';
import './hyperspace-tunnel.css';

export interface TunnelProject {
  src: string;
  width: number;
  height: number;
  alt: string;
  title: string;
  href: string;
}

export interface HyperspaceTunnelProps extends Partial<TunnelOptions> {
  projects: TunnelProject[];
  /** Name of the section for screen readers. */
  label?: string;
  /** Shown at the start of the tunnel. */
  hint?: string;
  /** What's at the end: a heading, a link… */
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * Put it at the bottom of a page. Scrolling flies you down a tunnel lined with the projects,
 * faster and faster, until you come out into the light at the end.
 *
 *   <HyperspaceTunnel client:visible projects={projects}><h2>Say hello</h2></HyperspaceTunnel>
 */
export default function HyperspaceTunnel({
  projects,
  label = 'All projects',
  hint = 'Keep scrolling ↓',
  children,
  className = '',
  style,
  ...options
}: HyperspaceTunnelProps) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    let cancelled = false;
    let instance: TunnelInstance | null = null;
    import('./tunnel')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      // The grid and the end are in the HTML, so a failure only means no tunnel.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  return (
    <section ref={ref} className={`ht ${className}`} style={style} aria-label={label}>
      <div className="ht-stage">
        <div className="ht-light" aria-hidden="true" />
        <ul className="ht-list">
          {projects.map((p, i) => (
            <li key={i}>
              <a className="ht-link" href={p.href}>
                <img src={p.src} alt={p.alt} width={p.width} height={p.height} loading="lazy" decoding="async" />
                <span className="ht-title label">{p.title}</span>
              </a>
            </li>
          ))}
        </ul>
        <p className="ht-hint label" aria-hidden="true">
          {hint}
        </p>
        <div className="ht-end">{children}</div>
      </div>
    </section>
  );
}
