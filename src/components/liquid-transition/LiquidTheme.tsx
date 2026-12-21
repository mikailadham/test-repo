import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { LiquidThemeInstance, LiquidThemeOptions, Theme } from './liquid-theme';
import './liquid-transition.css';

export interface LiquidThemeProps extends Partial<Omit<LiquidThemeOptions, 'onChange'>> {
  /** The panel's content. Its colours follow `--lqt-*` custom properties (see the README). */
  children?: ReactNode;
  /** A name shown in the panel's top bar. */
  title?: string;
  /** The switch's label. */
  switchLabel?: string;
  /** The theme it starts in. */
  initial?: Theme;
  className?: string;
  style?: CSSProperties;
}

/**
 * A panel with a light/dark switch. The new theme pours down the panel as liquid; switching
 * back drains it away.
 *
 *   <LiquidTheme client:visible title="Field notes"><article>…</article></LiquidTheme>
 */
export default function LiquidTheme({
  children,
  title,
  switchLabel = 'Dark mode',
  initial = 'light',
  className = '',
  style,
  ...options
}: LiquidThemeProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let instance: LiquidThemeInstance | null = null;
    import('./liquid-theme')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  return (
    <div ref={ref} className={`lqt ${className}`} style={style} data-theme={initial}>
      <div className="lqt-panel">
        <div className="lqt-bar">
          {title && <p className="lqt-name">{title}</p>}
          {/* Disabled until the script is ready. */}
          <button type="button" role="switch" className="lqt-switch" aria-checked={initial === 'dark'} disabled>
            <span className="lqt-track" aria-hidden="true">
              <span className="lqt-thumb" />
            </span>
            <span>{switchLabel}</span>
          </button>
        </div>
        <div className="lqt-content">{children}</div>
      </div>
    </div>
  );
}
