import { useEffect, useRef, type CSSProperties } from 'react';
import type { ShapeCardsInstance, ShapeCardsOptions } from './shape-transition';
import type { ShapeKind } from './shapes';
import './shape-transition.css';

export interface ShapeCard {
  title: string;
  /** A short line under the title on the card. */
  meta?: string;
  /** The shape of the card's picture, which grows into the detail view. Default circle. */
  shape?: ShapeKind;
  image: { src: string; alt: string; width: number; height: number };
  /** The detail view's colour (the shape grows in this colour), and its text colour. */
  color: string;
  ink?: string;
  /** Detail view: a small line above the title, a paragraph and a few short facts. */
  kicker?: string;
  text?: string;
  facts?: string[];
}

export interface ShapeTransitionProps extends Partial<Omit<ShapeCardsOptions, 'onOpen'>> {
  cards: ShapeCard[];
  /** Name of the set for screen readers. */
  label?: string;
  /** Prefix for the detail views' ids (they're link targets), unique on the page. */
  idPrefix?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * A grid of cards. Tapping one grows its shape out of the card until it fills the grid and
 * becomes the detail view; Back or Escape shrinks it back into the card.
 *
 *   <ShapeTransition client:visible cards={projects} idPrefix="work" />
 */
export default function ShapeTransition({
  cards,
  label = 'Cards',
  idPrefix = 'sx',
  className = '',
  style,
  ...options
}: ShapeTransitionProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let instance: ShapeCardsInstance | null = null;
    import('./shape-transition')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      // Without the script the cards are links to the detail views below them.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  return (
    <div ref={ref} className={`sx ${className}`} style={style} role="region" aria-label={label}>
      <div className="sx-stage">
        <ul className="sx-grid">
          {cards.map((card, i) => (
            <li key={i}>
              <a
                className="sx-card"
                href={`#${idPrefix}-${i + 1}`}
                data-shape={card.shape ?? 'circle'}
                style={{ '--sx-color': card.color } as CSSProperties}
              >
                <span className="sx-thumb" data-shape={card.shape ?? 'circle'}>
                  <img
                    src={card.image.src}
                    alt=""
                    width={card.image.width}
                    height={card.image.height}
                    loading="lazy"
                    decoding="async"
                  />
                </span>
                <span className="sx-name">{card.title}</span>
                {card.meta && <span className="sx-meta label">{card.meta}</span>}
              </a>
            </li>
          ))}
        </ul>
        {cards.map((card, i) => (
          <article
            key={i}
            className="sx-detail"
            id={`${idPrefix}-${i + 1}`}
            aria-labelledby={`${idPrefix}-${i + 1}-title`}
            style={{ '--sx-color': card.color, '--sx-ink': card.ink ?? '#fff' } as CSSProperties}
          >
            <div className="sx-detail-media" data-shape={card.shape ?? 'circle'}>
              <img
                src={card.image.src}
                alt={card.image.alt}
                width={card.image.width}
                height={card.image.height}
                loading="lazy"
                decoding="async"
              />
            </div>
            <div className="sx-detail-body">
              <button type="button" className="btn sx-back">
                ← Back
              </button>
              {card.kicker && <p className="sx-kicker label">{card.kicker}</p>}
              <h3 className="sx-title serif" id={`${idPrefix}-${i + 1}-title`}>
                {card.title}
              </h3>
              {card.text && <p className="sx-text">{card.text}</p>}
              {card.facts && card.facts.length > 0 && (
                <ul className="sx-facts">
                  {card.facts.map((fact, k) => (
                    <li key={k}>{fact}</li>
                  ))}
                </ul>
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
