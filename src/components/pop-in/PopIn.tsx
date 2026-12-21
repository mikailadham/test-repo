import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { revealPending } from '../../lib/pending';
import type { PopInInstance, PopInOptions, PopOrigin } from './pop-in';
import './pop-in.css';

export interface PopInProps extends Partial<PopInOptions> {
  /** Mark each thing that pops with `data-pop`. */
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  /** Show a Replay button under the items. */
  showReplay?: boolean;
  /** Offer a choice of origins next to the Replay button. */
  origins?: PopOrigin[];
}

const ORIGIN_NAMES: Record<PopOrigin, string> = {
  center: 'Centre',
  top: 'Top',
  bottom: 'Bottom',
  left: 'Left',
  right: 'Right',
  'top-left': 'Top left',
  'top-right': 'Top right',
  'bottom-left': 'Bottom left',
  'bottom-right': 'Bottom right',
  pointer: 'Pointer',
};

/**
 * Things arrive by scaling up from nothing with a little bounce, one after another, as they
 * scroll into view (or when you call play / press Replay).
 *
 *   <PopIn client:visible stagger={0.05} showReplay>
 *     <div class="grid">
 *       <figure data-pop>…</figure>
 *       <figure data-pop>…</figure>
 *     </div>
 *   </PopIn>
 */
export default function PopIn({ children, className = '', style, showReplay, origins, ...options }: PopInProps) {
  const ref = useRef<HTMLDivElement>(null);
  const instance = useRef<PopInInstance | null>(null);
  const [origin, setOrigin] = useState<PopOrigin>(options.origin ?? 'center');

  useEffect(() => {
    let cancelled = false;
    import('./pop-in')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance.current = mount(ref.current, options);
      })
      .catch((err) => {
        console.error(err);
        revealPending(ref.current);
      });
    return () => {
      cancelled = true;
      instance.current?.destroy();
      instance.current = null;
    };
  }, []);

  function pick(next: PopOrigin) {
    setOrigin(next);
    instance.current?.set({ origin: next, replayOnClick: next === 'pointer' || !!options.replayOnClick });
    instance.current?.replay();
  }

  const hasControls = showReplay || (origins && origins.length > 0);

  return (
    <div className={`pi ${className}`} style={style} data-origin={origin}>
      <div className="pi-items" ref={ref} data-motion-pending="">
        {children}
      </div>
      {hasControls && (
        <div className="pi-controls">
          {origins && origins.length > 0 && (
            <div className="pi-origins" role="group" aria-label="Pop from">
              <span className="label">From</span>
              {origins.map((o) => (
                <button key={o} type="button" className="btn" aria-pressed={o === origin} onClick={() => pick(o)}>
                  {ORIGIN_NAMES[o]}
                </button>
              ))}
            </div>
          )}
          {showReplay && (
            <button type="button" className="btn pi-replay" onClick={() => instance.current?.replay()}>
              Replay
            </button>
          )}
        </div>
      )}
    </div>
  );
}
