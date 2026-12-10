import { useEffect, useRef, type CSSProperties } from 'react';
import type { CylinderInstance, CylinderOptions } from './cylinder';
import './cylinder-carousel.css';

export interface CylinderCard {
  src: string;
  width: number;
  height: number;
  alt: string;
  title: string;
  href: string;
}

export interface CylinderCarouselProps extends Partial<Omit<CylinderOptions, 'onFront'>> {
  cards: CylinderCard[];
  /** Name of the carousel for screen readers. */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * Cards round the inside of a cylinder, as if you're standing in it. It turns on its own;
 * drag, throw or scroll to spin it, click a card to open it.
 *
 *   <CylinderCarousel client:visible cards={projects} />
 */
export default function CylinderCarousel({
  cards,
  label = 'Projects',
  className = '',
  style,
  ...options
}: CylinderCarouselProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let instance: CylinderInstance | null = null;
    import('./cylinder')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      // The row of cards is visible from the start, so a failure only means no cylinder.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  return (
    <div ref={ref} className={`cc ${className}`} style={style} role="region" aria-label={label}>
      <p className="visually-hidden">
        Drag to spin. With a keyboard, Tab through the cards and press Enter to open one.
      </p>
      <ul className="cc-list">
        {cards.map((card, i) => (
          <li key={i}>
            <a className="cc-link" href={card.href} data-title={card.title}>
              <img
                src={card.src}
                alt={card.alt}
                width={card.width}
                height={card.height}
                loading="lazy"
                decoding="async"
                draggable={false}
              />
              <span className="visually-hidden">{card.title}</span>
            </a>
          </li>
        ))}
      </ul>
      <p className="cc-now label" aria-hidden="true" />
    </div>
  );
}
