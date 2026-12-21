import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react';
import type { ImpactKind, ImpactShakeInstance, ImpactShakeOptions } from './impact-shake';
import { DROPS, STAMPS } from './art';
import './impact-shake.css';

export interface ImpactShakeProps extends Partial<Omit<ImpactShakeOptions, 'kind'>> {
  kind?: ImpactKind;
  /** stamp: the page being stamped. hit: the panel that gets hit. */
  children?: ReactNode;
  /** stamp: a mark already on the page (index into the designs, and where it sits, in %). */
  firstMark?: { design: number; x: number; y: number; rotate: number };
  /** error: the line under the field telling people the demo code. */
  hint?: string;
  /** Accessible name for the shaking area. */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * Something lands hard and what it hits shakes, decaying quickly, so it has weight.
 *
 *   <ImpactShake client:visible kind="stamp"><div>…the page…</div></ImpactShake>
 *   <ImpactShake client:visible kind="drop" />
 *   <ImpactShake client:visible kind="error" code="482913" />
 *   <ImpactShake client:visible kind="hit"><div>…the panel…</div></ImpactShake>
 */
export default function ImpactShake({
  kind = 'stamp',
  children,
  firstMark,
  hint,
  label,
  className = '',
  style,
  ...options
}: ImpactShakeProps) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');

  useEffect(() => {
    let cancelled = false;
    let instance: ImpactShakeInstance | null = null;
    import('./impact-shake')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, { ...options, kind });
      })
      // Without it nothing shakes; the content is all there.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  const status = <p className="is-status visually-hidden" aria-live="polite" />;

  if (kind === 'stamp') {
    const design = firstMark ? STAMPS[firstMark.design % STAMPS.length] : null;
    return (
      <div ref={ref} className={`is is--stamp ${className}`} style={style}>
        <div className="is-target is-paper" aria-label={label} role={label ? 'group' : undefined}>
          {children}
          <div className="is-marks">
            {design && firstMark && (
              <div
                className="is-mark"
                style={
                  {
                    left: `${firstMark.x}%`,
                    top: `${firstMark.y}%`,
                    color: design.ink,
                    '--r': `${firstMark.rotate}deg`,
                  } as CSSProperties
                }
              >
                <span dangerouslySetInnerHTML={{ __html: design.svg(`is-ink-${id}`) }} />
                <span className="visually-hidden">Stamped: {design.label}.</span>
              </div>
            )}
          </div>
          <div className="is-fx" aria-hidden="true" />
        </div>
        <div className="is-bar">
          <button className="btn is-go" type="button">
            Stamp it
          </button>
          <button className="btn is-clear" type="button">
            Clear the page
          </button>
        </div>
        {status}
      </div>
    );
  }

  if (kind === 'drop') {
    return (
      <div ref={ref} className={`is is--drop ${className}`} style={style}>
        <div className="is-wall">
          <div className="is-target is-shelf">
            <div className="is-row">
              <div className="is-item is-books" aria-hidden="true">
                <svg viewBox="0 0 96 120">
                  <rect x="2" y="14" width="22" height="106" rx="2" fill="#3f6b5c" />
                  <rect x="6" y="26" width="14" height="3" fill="#c9b37a" />
                  <rect x="26" y="4" width="26" height="116" rx="2" fill="#c2603f" />
                  <rect x="30" y="18" width="18" height="3" fill="#f1d8a8" />
                  <rect x="30" y="100" width="18" height="3" fill="#f1d8a8" />
                  <rect x="54" y="24" width="18" height="96" rx="2" fill="#2e4470" />
                  <rect x="74" y="34" width="20" height="86" rx="2" transform="rotate(-8 84 120)" fill="#d9b25a" />
                </svg>
              </div>
              <div className="is-slot" aria-hidden="true" />
              <div className="is-item is-plant" aria-hidden="true">
                <svg viewBox="0 0 70 110">
                  <path d="M35 64C20 52 8 40 10 22c12 6 22 20 25 42z" fill="#4f8a5b" />
                  <path d="M35 64c6-22 18-38 30-44 2 18-12 34-30 44z" fill="#5e9e69" />
                  <path d="M35 64C30 42 32 20 38 6c8 16 6 38-3 58z" fill="#447a50" />
                  <path d="M14 64h42l-6 44H20z" fill="#c9764f" />
                  <rect x="11" y="60" width="48" height="9" rx="3" fill="#b56540" />
                </svg>
              </div>
              <div className="is-item is-jar" aria-hidden="true">
                <svg viewBox="0 0 46 66">
                  <rect x="8" y="2" width="30" height="10" rx="3" fill="#8f7a5c" />
                  <path
                    d="M4 16a8 8 0 0 1 8-6h22a8 8 0 0 1 8 6v42a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6z"
                    fill="#cfe0df"
                    opacity="0.85"
                  />
                  <rect x="9" y="30" width="28" height="26" rx="3" fill="#e2b04a" />
                </svg>
              </div>
            </div>
            <div className="is-plank" aria-hidden="true">
              <span className="is-bracket" />
              <span className="is-bracket" />
            </div>
            <div className="is-fx" aria-hidden="true" />
          </div>
        </div>
        <div className="is-bar">
          {Object.entries(DROPS).map(([key, item]) => (
            <button key={key} className="btn" type="button" data-drop={key}>
              Drop {item.name}
            </button>
          ))}
        </div>
        {status}
      </div>
    );
  }

  if (kind === 'error') {
    const code = options.code ?? '482913';
    return (
      <div ref={ref} className={`is is--error ${className}`} style={style}>
        <form className="is-form" noValidate>
          <p className="is-form-title">Check your phone</p>
          <p className="is-form-text">We sent a {code.length}-digit sign-in code to the phone ending 42.</p>
          <div className="is-target is-field">
            <label htmlFor={`${id}-code`}>Sign-in code</label>
            <input
              id={`${id}-code`}
              name="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={code.length + 2}
              spellCheck={false}
              aria-describedby={`${id}-msg ${id}-hint`}
            />
          </div>
          <p className="is-msg" id={`${id}-msg`} role="alert" />
          <button className="is-submit" type="submit">
            Sign in
          </button>
          <p className="is-hint" id={`${id}-hint`}>
            {hint ?? `For this demo the code is ${code.replace(/(\d{3})(?=\d)/g, '$1 ')}. Try a wrong one first.`}
          </p>
        </form>
      </div>
    );
  }

  // hit
  const decay = options.decay ?? 0.6;
  const direction = options.direction ?? 'all';
  return (
    <div ref={ref} className={`is is--hit ${className}`} style={style}>
      <div className="is-options">
        <fieldset className="is-seg">
          <legend className="label">Decay</legend>
          {[
            ['0.3', 'Quick'],
            ['0.6', 'Medium'],
            ['1.2', 'Slow'],
          ].map(([v, t]) => (
            <label key={v}>
              <input type="radio" name={`${id}-decay`} value={v} defaultChecked={parseFloat(v) === decay} />
              <span>{t}</span>
            </label>
          ))}
        </fieldset>
        <fieldset className="is-seg">
          <legend className="label">Direction</legend>
          {[
            ['all', 'Every way'],
            ['horizontal', 'Side to side'],
            ['vertical', 'Up and down'],
          ].map(([v, t]) => (
            <label key={v}>
              <input type="radio" name={`${id}-direction`} value={v} defaultChecked={v === direction} />
              <span>{t}</span>
            </label>
          ))}
        </fieldset>
      </div>
      <div className="is-target is-panel" aria-label={label} role={label ? 'group' : undefined}>
        {children}
        <span className="is-flash" aria-hidden="true" />
        <div className="is-fx" aria-hidden="true" />
      </div>
      <div className="is-bar">
        <button className="btn" type="button" data-hit="0.35">
          Light hit
        </button>
        <button className="btn" type="button" data-hit="0.8">
          Hard hit
        </button>
        <button className="btn" type="button" data-hit="1.4">
          Huge hit
        </button>
      </div>
      {status}
    </div>
  );
}
