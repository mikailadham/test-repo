import { useEffect, useId, useRef, type CSSProperties } from 'react';
import type { LiquidMenuInstance, LiquidMenuOptions } from './liquid-menu';
import './liquid-transition.css';

export interface LiquidMenuLink {
  href: string;
  label: string;
  /** A short line under the link. */
  note?: string;
}

export interface LiquidMenuProps extends Partial<Omit<LiquidMenuOptions, 'onToggle'>> {
  links: LiquidMenuLink[];
  /** Text on the button that opens it. */
  buttonLabel?: string;
  /** Accessible name of the menu. */
  label?: string;
  /** A small line at the top of the menu. */
  title?: string;
  /** A line at the bottom of the menu. */
  footer?: string;
  /** The colour that pours in, and the text on it. */
  color?: string;
  textColor?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * A menu button that pours colour across the screen and opens a full-screen menu.
 *
 *   <LiquidMenu client:visible links={links} color="#ff5c39" />
 */
export default function LiquidMenu({
  links,
  buttonLabel = 'Menu',
  label = 'Menu',
  title,
  footer,
  color,
  textColor,
  className = '',
  style,
  ...options
}: LiquidMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    let cancelled = false;
    let instance: LiquidMenuInstance | null = null;
    import('./liquid-menu')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  const vars = {
    ...(color ? { '--lqm-bg': color } : {}),
    ...(textColor ? { '--lqm-fg': textColor } : {}),
    ...style,
  } as CSSProperties;

  return (
    <div ref={ref} className={`lqm ${className}`} style={vars}>
      {/* Disabled until the script is ready; without JS the menu shows as a plain list. */}
      <button type="button" className="btn lqm-open" aria-expanded="false" aria-controls={id} disabled>
        <span className="lqm-burger" aria-hidden="true" />
        {buttonLabel}
      </button>
      <div className="lqm-menu" id={id} role="dialog" aria-modal="true" aria-label={label}>
        <div className="lqm-inner">
          <div className="lqm-top">
            {title && <p className="lqm-title label">{title}</p>}
            <button type="button" className="btn lqm-close">
              Close
            </button>
          </div>
          <nav aria-label={label}>
            <ul className="lqm-links">
              {links.map((link, i) => (
                <li key={i}>
                  <a href={link.href}>
                    <span className="lqm-num" aria-hidden="true">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="lqm-label serif">{link.label}</span>
                    {link.note && <span className="lqm-note">{link.note}</span>}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          {footer && <p className="lqm-foot">{footer}</p>}
        </div>
      </div>
    </div>
  );
}
