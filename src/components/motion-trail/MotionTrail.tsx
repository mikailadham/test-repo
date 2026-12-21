import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { MotionTrailInstance, MotionTrailOptions } from './motion-trail';
import './motion-trail.css';

export interface MotionTrailProps extends Partial<MotionTrailOptions> {
  /** Big text shown in the stage, behind the moving object. Real text, there without JS. */
  title?: string;
  /** A hint for mouse users… */
  hint?: string;
  /** …and the same for touch screens. */
  touchHint?: string;
  /** Text on the replay button (comet and paint). */
  playLabel?: string;
  /** Accessible name for the moving object's button (onion and echo). */
  objectLabel?: string;
  /** Echo mode: the thing that gets dragged and copied, e.g. an SVG logo. */
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

const PLAY: Record<string, string> = { comet: 'Fly a loop', paint: 'Paint a loop' };
const OBJECT: Record<string, string> = {
  onion: 'Ball. Press Enter to throw it up, or an arrow key to throw it left, right or up.',
  echo: 'Draggable mark. Arrow keys push it, Enter tosses it, Home brings it back.',
};

/**
 * Something moving that leaves fading copies of itself, so you see its path and speed.
 *
 *   <MotionTrail client:visible mode="comet" title="Follow the light" />
 *   <MotionTrail client:visible mode="onion" copies={8} spacing={60} />
 *   <MotionTrail client:visible mode="echo" blend="screen"><svg>…</svg></MotionTrail>
 *   <MotionTrail client:visible mode="paint" color="rainbow" />
 */
export default function MotionTrail({
  mode = 'comet',
  title,
  hint,
  touchHint,
  playLabel,
  objectLabel,
  children,
  className = '',
  style,
  ...options
}: MotionTrailProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let instance: MotionTrailInstance | null = null;
    import('./motion-trail')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, { ...options, mode });
      })
      // Without it the object just sits there, and the text still reads.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  const color = options.color && options.color !== 'rainbow' ? options.color : undefined;
  const vars = { ...(color ? { '--mt-color': color } : {}), ...style } as CSSProperties;

  return (
    <div ref={ref} className={`mt mt--${mode} ${className}`} style={vars} data-mode={mode}>
      <div className="mt-stage">
        {(title || hint) && (
          <div className="mt-copy">
            {title && <p className="mt-title serif">{title}</p>}
            {hint && (
              <p className="mt-hint label">
                <span className="mt-hint-hover">{hint}</span>
                <span className="mt-hint-touch">{touchHint ?? hint}</span>
              </p>
            )}
          </div>
        )}
        {mode === 'onion' && (
          <button className="mt-ball" type="button" aria-label={objectLabel ?? OBJECT.onion}>
            <span className="mt-ball-face" aria-hidden="true" />
          </button>
        )}
        {mode === 'echo' && (
          <>
            <div className="mt-echoes" aria-hidden="true" />
            <button className="mt-thing" type="button" aria-label={objectLabel ?? OBJECT.echo}>
              {children}
            </button>
          </>
        )}
      </div>
      {(mode === 'comet' || mode === 'paint') && (
        <div className="mt-bar">
          <button className="btn mt-play" type="button">
            {playLabel ?? PLAY[mode]}
          </button>
        </div>
      )}
      {mode === 'echo' && (
        <div className="mt-bar">
          <button className="btn mt-home" type="button">
            Back to the middle
          </button>
        </div>
      )}
    </div>
  );
}
