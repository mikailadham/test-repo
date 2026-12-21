import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { ShapeThemeInstance, ShapeThemeOptions, Theme } from './shape-theme';
import './shape-transition.css';

export interface ShapeThemeProps extends Partial<Omit<ShapeThemeOptions, 'onChange'>> {
  /** The panel's content. Its colours follow `--sxt-*` custom properties (see the README). */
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
 * A panel with a light/dark switch: the new theme grows out of the switch as a circle (or
 * another shape), and switching back shrinks it into the switch again.
 *
 *   <ShapeTheme client:visible title="Night sky"><article>…</article></ShapeTheme>
 */
export default function ShapeTheme({
  children,
  title,
  switchLabel = 'Dark mode',
  initial = 'light',
  className = '',
  style,
  ...options
}: ShapeThemeProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let instance: ShapeThemeInstance | null = null;
    import('./shape-theme')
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
    <div ref={ref} className={`sxt ${className}`} style={style} data-theme={initial}>
      <div className="sxt-panel">
        <div className="sxt-bar">
          {title && <p className="sxt-name">{title}</p>}
          {/* Disabled until the script is ready. */}
          <button type="button" role="switch" className="sxt-switch" aria-checked={initial === 'dark'} disabled>
            <span className="sxt-track" aria-hidden="true">
              <span className="sxt-thumb" />
            </span>
            <span>{switchLabel}</span>
          </button>
        </div>
        <div className="sxt-content">{children}</div>
      </div>
    </div>
  );
}
