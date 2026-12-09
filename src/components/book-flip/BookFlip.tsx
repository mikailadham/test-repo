import { useEffect, useRef } from 'react';
import { revealPending } from '../../lib/pending';
import type { BookFlipInstance, BookFlipOptions } from './book-flip';
import './book-flip.css';

export type BookPage =
  | { type: 'cover'; kicker?: string; title: string; body?: string; image?: { src: string; alt: string } }
  | { type: 'text'; kicker?: string; heading?: string; body: string[] }
  | { type: 'image'; image: { src: string; alt: string }; caption?: string }
  | { type: 'end'; heading: string; body?: string; link?: { href: string; label: string } };

export interface BookFlipProps extends Partial<Omit<BookFlipOptions, 'onChange'>> {
  pages: BookPage[];
  /** Name of the book for screen readers, e.g. "Northbound case study". */
  label: string;
  className?: string;
}

function Page({ page, number }: { page: BookPage; number: number }) {
  switch (page.type) {
    case 'cover':
      return (
        <article className="bf-page bf-page--cover">
          <div className="bf-content">
            {page.kicker && <p className="bf-kicker">{page.kicker}</p>}
            <h3 className="bf-title">{page.title}</h3>
            {page.body && <p className="bf-body">{page.body}</p>}
            {page.image && <img className="bf-cover-img" src={page.image.src} alt={page.image.alt} draggable={false} />}
          </div>
        </article>
      );
    case 'text':
      return (
        <article className="bf-page bf-page--text">
          <div className="bf-content">
            {page.kicker && <p className="bf-kicker">{page.kicker}</p>}
            {page.heading && <h4 className="bf-heading">{page.heading}</h4>}
            {page.body.map((p, i) => (
              <p className="bf-body" key={i}>
                {p}
              </p>
            ))}
            <span className="bf-folio">{number}</span>
          </div>
        </article>
      );
    case 'image':
      return (
        <article className="bf-page bf-page--image">
          <img src={page.image.src} alt={page.image.alt} loading="lazy" draggable={false} />
          {page.caption && <p className="bf-caption">{page.caption}</p>}
        </article>
      );
    case 'end':
      return (
        <article className="bf-page bf-page--end">
          <div className="bf-content">
            <h4 className="bf-heading">{page.heading}</h4>
            {page.body && <p className="bf-body">{page.body}</p>}
            {page.link && (
              <p className="bf-body">
                <a href={page.link.href}>{page.link.label}</a>
              </p>
            )}
          </div>
        </article>
      );
  }
}

/**
 * A case study as a book. Drag a page, tap either side, use the buttons or the arrow keys.
 *
 *   <BookFlip client:visible label="Northbound case study" pages={pages} />
 */
export default function BookFlip({ pages, label, className = '', ...options }: BookFlipProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let instance: BookFlipInstance | undefined;
    let cancelled = false;
    import('./book-flip')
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

  return (
    <div
      ref={ref}
      className={`bf ${className}`}
      role="region"
      aria-roledescription="book"
      aria-label={label}
      tabIndex={0}
    >
      <div className="bf-book">
        {pages.map((page, i) => (
          <Page page={page} number={i + 1} key={i} />
        ))}
      </div>
      <div className="bf-controls">
        <button type="button" className="btn bf-prev" aria-label="Previous page" disabled>
          ←
        </button>
        <span className="bf-status label" aria-live="polite">
          Page 1 of {pages.length}
        </span>
        <button type="button" className="btn bf-next" aria-label="Next page">
          →
        </button>
      </div>
    </div>
  );
}
