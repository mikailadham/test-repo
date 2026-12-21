import { useEffect, useRef, type CSSProperties } from 'react';
import type { CountUpInstance, CountUpOptions } from './count-up';
import { formatAttrs, formatCount, type CountFormat } from './format';
import './count-up.css';

export interface CountStat extends CountFormat {
  /** The value it lands on. This, formatted, is what the server writes into the page. */
  value: number;
  label: string;
  /** Where the count starts. Default 0. */
  from?: number;
  /** Rings: the value that fills the ring. */
  max?: number;
  /** A small line under the label. */
  note?: string;
  /** Keep ticking up now and then while on screen: by a random amount in `by`, every `every` seconds. */
  live?: { by: [number, number]; every: [number, number] };
}

export interface CountUpProps extends Partial<CountUpOptions> {
  stats: CountStat[];
  /** `band`: numbers in a row. `ring`: each number in a progress ring that fills as it counts. */
  kind?: 'band' | 'ring';
  /** Show a Replay button. */
  showReplay?: boolean;
  /** Accessible name for the group. */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

function Num({ s }: { s: CountStat }) {
  const attrs: Record<string, string> = {
    'data-count': String(s.value),
    ...formatAttrs(s),
  };
  if (s.from != null) attrs['data-from'] = String(s.from);
  if (s.max != null) attrs['data-max'] = String(s.max);
  if (s.live) {
    attrs['data-live-by'] = s.live.by.join(',');
    attrs['data-live-every'] = s.live.every.join(',');
  }
  return (
    <span className="cu-num" {...attrs}>
      {formatCount(s.value, s)}
    </span>
  );
}

/**
 * Numbers that count up to their value as they come into view. The final value is in the server
 * HTML, so screen readers and visitors without JS get it; the count is drawn on top.
 *
 *   <CountUp client:visible stats={[{ value: 48212, unit: ' km', label: 'Cycled' }]} />
 *   <CountUp client:visible kind="ring" stats={[{ value: 72, max: 100, style: 'percent', label: 'Read' }]} />
 */
export default function CountUp({
  stats,
  kind = 'band',
  showReplay,
  label,
  className = '',
  style,
  ...options
}: CountUpProps) {
  const ref = useRef<HTMLDivElement>(null);
  const instance = useRef<CountUpInstance | null>(null);

  useEffect(() => {
    let cancelled = false;
    import('./count-up')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance.current = mount(ref.current, options);
      })
      // The final numbers are already showing, so a failure only means no counting.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance.current?.destroy();
      instance.current = null;
    };
  }, []);

  const digits = options.digits ?? 'roll';

  return (
    <div ref={ref} className={`cu cu--${kind} cu--${digits} ${className}`} style={style}>
      {kind === 'band' ? (
        <dl className="cu-list" aria-label={label}>
          {stats.map((s, i) => (
            <div className="cu-stat" key={i}>
              <dt className="cu-label">{s.label}</dt>
              <dd className="cu-value">
                <Num s={s} />
              </dd>
              {s.note && <dd className="cu-note">{s.note}</dd>}
            </div>
          ))}
        </dl>
      ) : (
        <ul className="cu-list" aria-label={label}>
          {stats.map((s, i) => {
            const frac = s.max ? Math.min(1, s.value / s.max) : 1;
            return (
              <li className="cu-stat" key={i}>
                <div className="cu-ring">
                  <svg viewBox="0 0 120 120" aria-hidden="true">
                    <circle className="cu-ring-track" cx="60" cy="60" r="52" />
                    <circle
                      className="cu-ring-fill"
                      cx="60"
                      cy="60"
                      r="52"
                      pathLength={1}
                      style={{ strokeDashoffset: 1 - frac }}
                    />
                  </svg>
                  <span className="cu-value">
                    <Num s={s} />
                  </span>
                </div>
                <p className="cu-label">{s.label}</p>
                {s.note && <p className="cu-note">{s.note}</p>}
              </li>
            );
          })}
        </ul>
      )}
      {showReplay && (
        <button type="button" className="btn cu-replay" onClick={() => instance.current?.replay()}>
          Replay
        </button>
      )}
    </div>
  );
}
