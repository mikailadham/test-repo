import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { ToastInstance, ToastMessage, ToastOptions } from './toasts';
import './pop-in.css';

export interface PopToastsProps extends Partial<Omit<ToastOptions, 'messages'>> {
  messages: ToastMessage[];
  /** How many of the messages are already showing in the page. */
  initial?: number;
  /** What sits behind the toasts. */
  children?: ReactNode;
  buttonLabel?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * Notification toasts that pop in at a corner of a panel and pop out again after a few seconds
 * (or when dismissed).
 *
 *   <PopToasts client:visible messages={messages} corner="bottom-right" />
 */
export default function PopToasts({
  messages,
  initial = 1,
  children,
  buttonLabel = 'Send a notification',
  className = '',
  style,
  ...options
}: PopToastsProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let instance: ToastInstance | null = null;
    import('./toasts')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, { ...options, messages });
      })
      // The toasts already shown stay as they are, so a failure only means no new ones.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  const corner = options.corner ?? 'bottom-right';

  return (
    <div ref={ref} className={`pt ${className}`} style={style} data-corner={corner}>
      <div className="pt-stage">
        {children}
        <ol className="pt-stack" aria-live="polite" aria-label="Notifications">
          {messages.slice(0, initial).map((m, i) => (
            <li key={i} className="pt-toast" data-pop="">
              <span className="pt-badge" aria-hidden="true" style={{ background: m.color }}>
                {m.badge}
              </span>
              <div className="pt-body">
                <p className="pt-title">{m.title}</p>
                <p className="pt-text">{m.text}</p>
              </div>
              <button type="button" className="pt-close" aria-label={`Dismiss: ${m.title}`}>
                ×
              </button>
            </li>
          ))}
        </ol>
      </div>
      <div className="pt-controls">
        <button type="button" className="btn pt-notify">
          {buttonLabel}
        </button>
      </div>
    </div>
  );
}
