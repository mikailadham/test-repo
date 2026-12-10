import { useEffect, useRef, type CSSProperties } from 'react';
import type { ClipRevealInstance, ClipRevealOptions } from './clip-reveal';
import './clip-path-reveal.css';

export interface ClipRevealProject {
  title: string;
  href: string;
  /** Small line above the big title, e.g. the client or the year. */
  kicker?: string;
  /** One sentence under the big title. */
  text?: string;
  image: { src: string; alt: string; width: number; height: number };
}

export interface ClipRevealProps extends Partial<Omit<ClipRevealOptions, 'onChange'>> {
  projects: ClipRevealProject[];
  /** Shown in the preview area until a project is picked. */
  introTitle?: string;
  introText?: string;
  /** The same hint for touch screens, where there is no pointing. */
  introTouchText?: string;
  /** Accessible name for the list. */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * A list of projects; pointing at one wipes its picture in with a clip-path.
 *
 *   <ClipReveal client:visible projects={projects} direction="left" />
 *
 * The list is plain links, so it works before (and without) JavaScript.
 */
export default function ClipReveal({
  projects,
  introTitle = 'Selected work',
  introText = 'Point at a project to see it.',
  introTouchText = 'Tap a project to see it. Tap again to open it.',
  label = 'Projects',
  className = '',
  style,
  ...options
}: ClipRevealProps) {
  const ref = useRef<HTMLElement>(null);
  const instance = useRef<ClipRevealInstance | null>(null);

  useEffect(() => {
    let cancelled = false;
    import('./clip-reveal')
      .then(({ mount }) => {
        if (cancelled || !ref.current) return;
        instance.current = mount(ref.current, options);
      })
      .catch((err) => console.error(err)); // the links still work without it
    return () => {
      cancelled = true;
      instance.current?.destroy();
      instance.current = null;
    };
  }, []);

  return (
    <section ref={ref} className={`cr ${className}`} style={style} aria-label={label}>
      <div className="cr-bg" aria-hidden="true">
        {projects.map((p, i) => (
          <img
            key={i}
            src={p.image.src}
            alt=""
            width={p.image.width}
            height={p.image.height}
            loading="lazy"
            decoding="async"
          />
        ))}
      </div>

      <div className="cr-media">
        <div className="cr-intro">
          <p className="cr-intro-title serif">{introTitle}</p>
          <p className="cr-intro-text label">
            <span className="cr-hint-hover">{introText}</span>
            <span className="cr-hint-touch">{introTouchText}</span>
          </p>
        </div>
        <div className="cr-previews" aria-hidden="true">
          {projects.map((p, i) => (
            <div className="cr-preview" key={i}>
              <img
                src={p.image.src}
                alt=""
                width={p.image.width}
                height={p.image.height}
                loading="lazy"
                decoding="async"
              />
            </div>
          ))}
        </div>
        <div className="cr-titles" aria-hidden="true">
          {projects.map((p, i) => (
            <div className="cr-title" key={i}>
              {p.kicker && <p className="cr-kicker label">{p.kicker}</p>}
              <p className="cr-big serif">{p.title}</p>
              {p.text && <p className="cr-text">{p.text}</p>}
            </div>
          ))}
        </div>
      </div>

      <ul className="cr-list">
        {projects.map((p, i) => (
          <li key={i}>
            <a className="cr-link" href={p.href}>
              <span className="cr-num label">{String(i + 1).padStart(2, '0')}</span>
              <span className="cr-name">{p.title}</span>
              {p.kicker && <span className="cr-meta label">{p.kicker}</span>}
              <span className="cr-arrow" aria-hidden="true">
                →
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
