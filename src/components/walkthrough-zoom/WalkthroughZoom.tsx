import { useEffect, useRef, type CSSProperties } from 'react';
import type { WalkthroughZoomInstance, WalkthroughZoomOptions } from './walkthrough-zoom';
import { sceneLook, windowOffset, windowScale, zoomDefaults, zoomFrame, type Point } from './zoom-math';
import './walkthrough-zoom.css';

export interface WalkthroughScene {
  title: string;
  /** Small label above the title, e.g. "Room one". */
  kicker?: string;
  text?: string;
  image: { src: string; alt: string; width: number; height: number };
  /** A link shown on the scene. */
  href?: string;
  linkText?: string;
  /**
   * Where the next scene's window sits in this one: its centre, in % of the width and
   * height from the top left. Default `[50, 50]`. Keep it clear of the text (bottom left).
   */
  zoomAt?: [number, number];
}

export interface WalkthroughZoomProps extends Partial<Omit<WalkthroughZoomOptions, 'onChange'>> {
  scenes: WalkthroughScene[];
  /** Name of the walkthrough for screen readers. */
  label?: string;
  /** Heading level of the scene titles. */
  headingLevel?: 2 | 3 | 4;
  /** Text in the corner before you start scrolling. */
  hint?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * Scenes inside scenes: each one holds a small window with the next in it, and scrolling
 * zooms through the window until the next scene fills the screen.
 *
 *   <WalkthroughZoom client:visible scenes={rooms} label="Studio tour" />
 */
export default function WalkthroughZoom({
  scenes,
  label = 'Walkthrough',
  headingLevel = 2,
  hint = 'Scroll to walk in',
  className = '',
  style,
  ...options
}: WalkthroughZoomProps) {
  const ref = useRef<HTMLElement>(null);
  const instance = useRef<WalkthroughZoomInstance | null>(null);

  useEffect(() => {
    let cancelled = false;
    import('./walkthrough-zoom')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance.current = mount(ref.current, options);
      })
      .catch((err) => {
        console.error(err);
        // Without the script the zoom can't move, so show the plain list instead.
        if (ref.current) ref.current.dataset.static = '';
      });
    return () => {
      cancelled = true;
      instance.current?.destroy();
      instance.current = null;
    };
  }, []);

  // The first frame, rendered on the server so the page doesn't change when the script starts.
  const size = windowScale(options.windowSize ?? zoomDefaults.windowSize);
  const at: Point[] = scenes.map((scene) => windowOffset(scene.zoomAt, size));
  const frame = scenes.length > 1 ? zoomFrame(0, at, size) : null;
  const Heading = `h${headingLevel}` as 'h2';
  const pad = Math.max(2, String(scenes.length).length);

  return (
    <section
      ref={ref}
      className={`wz ${className}`}
      style={{ '--wz-count': scenes.length, ...style } as CSSProperties}
      aria-label={label}
    >
      <div className="wz-stage">
        <ol className="wz-scenes">
          {scenes.map((scene, i) => {
            const look = frame && sceneLook(frame, i, size, options.radius ?? zoomDefaults.radius);
            const vars = look
              ? ({
                  '--wz-t': look.transform,
                  '--wz-o': look.opacity,
                  '--wz-r': `${look.radius.toFixed(2)}px`,
                  '--wz-sh': look.shadow,
                  '--wz-co': look.copy,
                } as CSSProperties)
              : undefined;
            return (
              <li
                key={i}
                className="wz-scene"
                style={vars}
                data-zoom-at={scene.zoomAt?.join(' ')}
                data-current={i === 0 ? '' : undefined}
              >
                <img
                  className="wz-image"
                  src={scene.image.src}
                  alt={scene.image.alt}
                  width={scene.image.width}
                  height={scene.image.height}
                  loading={i < 3 ? 'eager' : 'lazy'}
                  decoding="async"
                  draggable={false}
                />
                <div className="wz-copy">
                  {scene.kicker && <p className="wz-kicker label">{scene.kicker}</p>}
                  <Heading className="wz-title serif">{scene.title}</Heading>
                  {scene.text && <p className="wz-text">{scene.text}</p>}
                  {scene.href && (
                    <a className="btn" href={scene.href}>
                      {scene.linkText ?? 'Open'}
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        <div className="wz-hud" aria-hidden="true">
          <span className="wz-bar">
            <span className="wz-fill"></span>
          </span>
          <span className="wz-hud-row">
            <span className="wz-hint label">{hint}</span>
            <span className="wz-count label">
              {`${'1'.padStart(pad, '0')} / ${String(scenes.length).padStart(pad, '0')}`}
            </span>
          </span>
        </div>
      </div>
    </section>
  );
}
