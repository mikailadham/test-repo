import { useEffect, useRef, type CSSProperties } from 'react';
import type { ParticleMorphInstance, ParticleMorphOptions } from './particle-morph';
import { shapeLabel, type ShapeSpec } from './shapes';
import './particle-morph.css';

export interface ParticleMorphProps extends Partial<Omit<ParticleMorphOptions, 'shapes' | 'onChange'>> {
  /**
   * Text, an image (brighter areas get more particles) or a 3D shape:
   *   { type: 'text', text: 'Hello' }
   *   { type: 'image', src, label: 'Cover' }
   *   { type: 'model', model: 'torusKnot', label: 'Knot' }
   */
  shapes: ShapeSpec[];
  /** Name of the whole thing for screen readers. */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * Thousands of particles form a shape, fly apart and re-form as the next one.
 *
 *   <ParticleMorph client:visible shapes={[{ type: 'text', text: 'Hello' }, { type: 'model', model: 'torusKnot', label: 'Knot' }]} />
 */
export default function ParticleMorph({
  shapes,
  label = 'Particles',
  className = '',
  style,
  ...options
}: ParticleMorphProps) {
  const ref = useRef<HTMLElement>(null);
  const instance = useRef<ParticleMorphInstance | null>(null);

  useEffect(() => {
    let cancelled = false;
    import('./particle-morph')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance.current = mount(ref.current, { ...options, shapes });
      })
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance.current?.destroy();
      instance.current = null;
    };
  }, []);

  return (
    <figure ref={ref} className={`pm ${className}`} style={style} aria-label={label}>
      <div className="pm-stage" aria-hidden="true"></div>
      <figcaption className="pm-caption">
        <span>
          <span className="label">Now showing </span>
          <span className="pm-current">{shapes[0] ? shapeLabel(shapes[0]) : ''}</span>
        </span>
        <span className="pm-controls" role="group" aria-label="Shapes">
          {shapes.map((shape, i) => (
            // Disabled until the script is ready, so an early click isn't lost.
            <button key={i} type="button" className="btn" data-index={i} aria-pressed={i === 0} disabled>
              {shapeLabel(shape)}
            </button>
          ))}
        </span>
      </figcaption>
    </figure>
  );
}
