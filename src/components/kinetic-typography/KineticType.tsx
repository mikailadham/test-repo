import { Fragment, useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { Act, KineticInstance, KineticOptions } from './kinetic-typography';
import './kinetic-typography.css';

export interface KineticLine {
  /**
   * The words. Put the word that acts in braces, e.g. `We {stretch} an idea until it holds.`;
   * with no braces the whole line acts.
   */
  text: string;
  act: Act;
}

export interface KineticTypeProps extends Partial<KineticOptions> {
  lines: KineticLine[];
  /** `scroll`: the tag for each line. */
  as?: 'p' | 'h2' | 'h3';
  /** Accessible name for the list (`sequence` and `hover`). */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/** `before {actor} after` → the actor wrapped in `.kt-actor`. */
function renderText(text: string): ReactNode {
  const m = /^(.*?)\{(.+?)\}(.*)$/s.exec(text);
  if (!m) return <span className="kt-actor">{text}</span>;
  return (
    <>
      {m[1]}
      <span className="kt-actor">{m[2]}</span>
      {m[3]}
    </>
  );
}

const plain = (text: string) => text.replace(/[{}]/g, '');

/**
 * Words that move in time and act out what they say: "stretch" stretches, "fall" drops letter by
 * letter, "heavy" lands with weight. The text is real text in the page; the letters are split and
 * animated on top, hidden from screen readers, which read each line whole.
 *
 *   <KineticType client:visible mode="scroll" lines={[{ text: 'We {stretch} an idea.', act: 'stretch' }]} />
 *   <KineticType client:visible mode="sequence" lines={phrases} hold={1.2} />
 *   <KineticType client:visible mode="hover" lines={words} />
 *   <KineticType client:visible mode="marquee" lines={words} drift={40} stretch={0.6} />
 */
export default function KineticType({
  lines,
  as: Tag = 'p',
  label,
  className = '',
  style,
  ...options
}: KineticTypeProps) {
  const ref = useRef<HTMLDivElement>(null);
  const mode = options.mode ?? 'scroll';

  useEffect(() => {
    let cancelled = false;
    let instance: KineticInstance | null = null;
    import('./kinetic-typography')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      // The words are plain text until then, so a failure only means no motion.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  const toggle = (
    <button type="button" className="kt-toggle btn" hidden>
      Pause
    </button>
  );

  return (
    <div ref={ref} className={`kt kt--${mode} ${className}`} style={style}>
      {mode === 'scroll' &&
        lines.map((line, i) => (
          <Tag key={i} className="kt-line" data-act={line.act}>
            <span className="kt-text">{renderText(line.text)}</span>
          </Tag>
        ))}

      {mode === 'sequence' && (
        <>
          <ol className="kt-seq" aria-label={label}>
            {lines.map((line, i) => (
              <li key={i} className="kt-line" data-act={line.act}>
                <span className="kt-text">{renderText(line.text)}</span>
              </li>
            ))}
          </ol>
          {toggle}
        </>
      )}

      {mode === 'hover' && (
        <ul className="kt-words" aria-label={label}>
          {lines.map((line, i) => (
            <li key={i}>
              <button type="button" className="kt-line kt-word" data-act={line.act}>
                <span className="kt-text">{renderText(line.text)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {mode === 'marquee' && (
        <>
          <div className="kt-mq-window">
            <div className="kt-mq-skew">
              <div className="kt-mq-track">
                <p className="kt-mq-group">
                  {lines.map((line, i) => (
                    <Fragment key={i}>
                      <span className="kt-mq-item">{plain(line.text)}</span>{' '}
                      <span className="kt-mq-sep" aria-hidden="true">
                        ✦
                      </span>{' '}
                    </Fragment>
                  ))}
                </p>
              </div>
            </div>
          </div>
          {toggle}
        </>
      )}
    </div>
  );
}
