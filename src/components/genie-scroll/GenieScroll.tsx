import { useEffect, useRef, type CSSProperties } from 'react';
import type { GenieInstance, GenieOptions } from './genie';
import './genie-scroll.css';

export interface GenieCard {
  src: string;
  width: number;
  height: number;
  alt: string;
  title: string;
  /** A second line: year, client, discipline… */
  meta?: string;
  href: string;
}

export interface GenieScrollProps extends Partial<GenieOptions> {
  cards: GenieCard[];
  className?: string;
  style?: CSSProperties;
}

/**
 * A column of project cards that squeeze and bow while you scroll fast, like the macOS genie
 * effect, and flatten again when you stop.
 *
 *   <GenieScroll client:visible cards={projects} />
 */
export default function GenieScroll({ cards, className = '', style, ...options }: GenieScrollProps) {
  const ref = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let cancelled = false;
    let instance: GenieInstance | null = null;
    import('./genie')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      // The cards are plain cards until then, so a failure only means no bending.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  return (
    <ul ref={ref} className={`gs ${className}`} style={style}>
      {cards.map((card, i) => (
        <li key={i}>
          <a className="gs-card" href={card.href}>
            <div className="gs-media">
              <img
                src={card.src}
                alt={card.alt}
                width={card.width}
                height={card.height}
                loading="lazy"
                decoding="async"
              />
            </div>
            <div className="gs-caption">
              <span className="gs-title">{card.title}</span>
              {card.meta && <span className="gs-meta label">{card.meta}</span>}
            </div>
          </a>
        </li>
      ))}
    </ul>
  );
}
