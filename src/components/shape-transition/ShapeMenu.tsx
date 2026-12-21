import { useEffect, useId, useRef, type CSSProperties } from 'react';
import type { ShapeMenuInstance, ShapeMenuOptions } from './shape-menu';
import './shape-transition.css';

export interface ShapeMenuLink {
  href: string;
  label: string;
}

export interface ShapeMenuProps extends Partial<Omit<ShapeMenuOptions, 'onToggle'>> {
  links: ShapeMenuLink[];
  /** Text on the button that opens it (also its accessible name). */
  buttonLabel?: string;
  /** Accessible name of the menu. */
  label?: string;
  /** A small line at the top of the menu. */
  title?: string;
  /** A line at the bottom of the menu. */
  footer?: string;
  /** The menu's colour, and the text on it. */
  color?: string;
  textColor?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * A round menu button that grows a shape (a circle by default) into a full-screen menu.
 *
 *   <ShapeMenu client:visible links={links} color="#e9e1ff" textColor="#1c1530" />
 */
export default function ShapeMenu({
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
}: ShapeMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    let cancelled = false;
    let instance: ShapeMenuInstance | null = null;
    import('./shape-menu')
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
    ...(color ? { '--sxm-bg': color } : {}),
    ...(textColor ? { '--sxm-fg': textColor } : {}),
    ...style,
  } as CSSProperties;

  return (
    <div ref={ref} className={`sxm ${className}`} style={vars}>
      {/* Disabled until the script is ready; without JS the menu shows as a plain list. */}
      <button type="button" className="sxm-open" aria-expanded="false" aria-controls={id} disabled>
        <span className="sxm-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span className="visually-hidden">{buttonLabel}</span>
      </button>
      <div className="sxm-menu" id={id} role="dialog" aria-modal="true" aria-label={label}>
        <div className="sxm-inner">
          <div className="sxm-top">
            {title && <p className="sxm-title label">{title}</p>}
            <button type="button" className="btn sxm-close">
              Close
            </button>
          </div>
          <nav aria-label={label}>
            <ul className="sxm-links">
              {links.map((link, i) => (
                <li key={i}>
                  <a href={link.href} className="serif">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          {footer && <p className="sxm-foot">{footer}</p>}
        </div>
      </div>
    </div>
  );
}
