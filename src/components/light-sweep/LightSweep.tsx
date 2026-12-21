import { useEffect, useRef, type CSSProperties, type ElementType, type RefObject } from 'react';
import { revealPending } from '../../lib/pending';
import type { LightSweepInstance, LightSweepOptions } from './light-sweep';
import './light-sweep.css';

export interface SweepTicket {
  kicker: string;
  title: string;
  rows: [label: string, value: string][];
  number: string;
}

export interface SweepStory {
  title: string;
  meta: string;
  text: string;
  image: { src: string; alt: string; width: number; height: number };
}

export interface LightSweepProps extends Partial<LightSweepOptions> {
  /** `button` and `heading`: the words. */
  text?: string;
  /** `heading`: the tag. */
  as?: 'h1' | 'h2' | 'h3' | 'p';
  /** `button`: a link instead of a button. */
  href?: string;
  /** `card`: what's on the ticket. */
  ticket?: SweepTicket;
  /** `skeleton`: the content that loads. */
  stories?: SweepStory[];
  /** `plaque`: three lines, small, big, small. */
  plaque?: [kicker: string, title: string, sub: string];
  className?: string;
  style?: CSSProperties;
}

/**
 * A band of light sweeps across a surface, like a sheen on glass or metal.
 *
 *   <LightSweep client:visible kind="button" text="Book a visit" href="#visit" interval={4} />
 *   <LightSweep client:visible kind="heading" as="h2" text="Light catches the edges" />
 *   <LightSweep client:visible kind="card" ticket={ticket} />
 *   <LightSweep client:visible kind="skeleton" stories={stories} />
 *   <LightSweep client:visible kind="plaque" plaque={['Hall B', 'The Northlight Room', 'Opened in 2019']} />
 */
export default function LightSweep({
  text = '',
  as = 'h2',
  href,
  ticket,
  stories = [],
  plaque,
  className = '',
  style,
  ...options
}: LightSweepProps) {
  const ref = useRef<HTMLElement>(null);
  const kind = options.kind ?? 'button';

  useEffect(() => {
    let cancelled = false;
    let instance: LightSweepInstance | null = null;
    import('./light-sweep')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      .catch((err) => {
        console.error(err);
        // Never leave the skeleton covering the content.
        ref.current?.removeAttribute('data-loading');
        revealPending(ref.current);
      });
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  const cls = `ls ls--${kind} ${className}`;
  const divRef = ref as RefObject<HTMLDivElement>;

  if (kind === 'button') {
    const Tag = (href ? 'a' : 'button') as ElementType;
    return (
      <Tag ref={ref} className={cls} style={style} {...(href ? { href } : { type: 'button' })}>
        {text}
      </Tag>
    );
  }

  if (kind === 'heading') {
    const Tag = as as ElementType;
    return (
      <Tag ref={ref} className={cls} style={style}>
        {text}
      </Tag>
    );
  }

  if (kind === 'card' && ticket) {
    return (
      <div ref={divRef} className={cls} style={style}>
        <article className="ls-tilt">
          <div className="ls-face">
            <p className="ls-kicker">{ticket.kicker}</p>
            <h3 className="ls-title">{ticket.title}</h3>
            <dl className="ls-rows">
              {ticket.rows.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <div className="ls-stub">
              <span>{ticket.number}</span>
              <span className="ls-bars" aria-hidden="true"></span>
            </div>
          </div>
          <span className="ls-holo" aria-hidden="true"></span>
          <span className="ls-glare" aria-hidden="true"></span>
        </article>
      </div>
    );
  }

  if (kind === 'plaque' && plaque) {
    return (
      <div ref={divRef} className={cls} style={style}>
        <div className="ls-plate">
          <span className="ls-screw" aria-hidden="true"></span>
          <span className="ls-screw" aria-hidden="true"></span>
          <span className="ls-screw" aria-hidden="true"></span>
          <span className="ls-screw" aria-hidden="true"></span>
          <p className="ls-plaque-kicker">{plaque[0]}</p>
          <p className="ls-plaque-title">{plaque[1]}</p>
          <p className="ls-plaque-sub">{plaque[2]}</p>
          <span className="ls-sheen" aria-hidden="true"></span>
        </div>
      </div>
    );
  }

  // Skeleton. It starts out loading (the script finishes the load); without JavaScript the CSS shows the content.
  return (
    <div ref={divRef} className={cls} style={style} data-loading="">
      <ul className="ls-feed">
        {stories.map((s, i) => (
          <li key={i} className="ls-item">
            <img
              src={s.image.src}
              alt={s.image.alt}
              width={s.image.width}
              height={s.image.height}
              loading="lazy"
              decoding="async"
            />
            <p className="ls-item-meta label">{s.meta}</p>
            <h3>{s.title}</h3>
            <p>{s.text}</p>
          </li>
        ))}
      </ul>
      <div className="ls-skel" aria-hidden="true">
        {stories.map((_, i) => (
          <div key={i} className="ls-bones">
            <span className="ls-bone ls-bone--img"></span>
            <span className="ls-bone ls-bone--meta"></span>
            <span className="ls-bone ls-bone--title"></span>
            <span className="ls-bone"></span>
            <span className="ls-bone ls-bone--short"></span>
          </div>
        ))}
      </div>
      <p className="ls-status visually-hidden" role="status"></p>
      <button type="button" className="btn ls-reload" hidden>
        Load again
      </button>
    </div>
  );
}
