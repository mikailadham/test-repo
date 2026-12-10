import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { FlyLayout, FlyMode, FlythroughInstance, FlythroughOptions } from './flythrough';
import './page-flythrough.css';

export interface PageFlythroughProps extends Partial<Omit<FlythroughOptions, 'onMode' | 'onFocus'>> {
  /** The page. Its `header`, `section` and `footer` elements become the panels. */
  children: ReactNode;
  /** Show the corridor / spiral / stack switch while flying. */
  layoutSwitch?: boolean;
  className?: string;
  style?: CSSProperties;
}

const LAYOUTS: FlyLayout[] = ['corridor', 'spiral', 'stack'];

/**
 * A button in the bottom-left corner folds the page into 3D and flies through its sections.
 *
 *   <PageFlythrough client:visible>
 *     <header>…</header>
 *     <section>…</section>
 *   </PageFlythrough>
 */
export default function PageFlythrough({
  children,
  layoutSwitch = true,
  className = '',
  style,
  ...options
}: PageFlythroughProps) {
  const ref = useRef<HTMLDivElement>(null);
  const instance = useRef<FlythroughInstance | null>(null);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<FlyMode>('flat');
  const [where, setWhere] = useState({ index: 0, total: 0, name: '' });
  const [layout, setLayout] = useState<FlyLayout>(options.layout ?? 'corridor');
  const [inView, setInView] = useState(false);

  useEffect(() => {
    let cancelled = false;
    import('./flythrough')
      .then(({ mount }) => {
        if (cancelled || !ref.current) return;
        instance.current = mount(ref.current, {
          ...options,
          onMode: setMode,
          onFocus: (index, total, name) => setWhere({ index, total, name }),
        });
        setReady(true);
      })
      .catch((err) => console.error(err)); // the page is still a page
    // The button only shows while the page is on screen.
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { rootMargin: '-20% 0px' });
    if (ref.current) io.observe(ref.current);
    return () => {
      cancelled = true;
      io.disconnect();
      instance.current?.destroy();
      instance.current = null;
    };
  }, []);

  const flying = mode !== 'flat';
  const pick = (next: FlyLayout) => {
    setLayout(next);
    instance.current?.setLayout(next);
  };

  return (
    <div ref={ref} className={`pf ${className}`} style={style}>
      <div className="pf-stage">{children}</div>
      <div className="pf-bar" data-show={ready && (inView || flying) ? '' : undefined}>
        <button
          type="button"
          className="btn pf-toggle"
          aria-pressed={flying}
          disabled={!ready}
          onClick={() => instance.current?.toggle()}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path
              d="M10 2 17 6v8l-7 4-7-4V6zM3 6l7 4 7-4M10 10v8"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
          {flying ? 'Back to the page' : 'Fly through'}
        </button>
        {flying && (
          <>
            <button type="button" className="btn" aria-label="Previous part" onClick={() => instance.current?.prev()}>
              ↑
            </button>
            <span className="pf-where label" aria-live="polite">
              {String(where.index + 1).padStart(2, '0')} / {String(where.total).padStart(2, '0')} · {where.name}
            </span>
            <button type="button" className="btn" aria-label="Next part" onClick={() => instance.current?.next()}>
              ↓
            </button>
            {layoutSwitch && (
              <div className="pf-layouts" role="group" aria-label="Layout">
                {LAYOUTS.map((l) => (
                  <button key={l} type="button" className="btn" aria-pressed={layout === l} onClick={() => pick(l)}>
                    {l[0].toUpperCase() + l.slice(1)}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
