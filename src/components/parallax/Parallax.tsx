import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { ParallaxInstance, ParallaxKind, ParallaxOptions } from './parallax-core';
import { getScene, type SceneName } from './scenes';
import './parallax.css';

export interface ParallaxProps extends Partial<Omit<ParallaxOptions, 'kind'>> {
  kind?: ParallaxKind;
  /** scroll, strip and pointer: which drawn scene to show. */
  scene?: SceneName;
  /** scroll: how tall the section is, in screens. The scene stays put while you scroll through it. */
  length?: number;
  /** Accessible description of the picture. */
  label?: string;
  /**
   * scroll / pointer / strip: the text that sits in the scene (it moves at its own depth).
   * speeds: the whole content; give elements data-speed (and data-drift) to move them.
   */
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * Layers moving at different speeds, so a flat picture has depth.
 *
 *   <Parallax client:visible kind="scroll" scene="valley"><h2>…</h2></Parallax>
 *   <Parallax client:visible kind="pointer" scene="lake" label="…"><p>…</p></Parallax>
 *   <Parallax client:visible kind="strip" scene="coast" label="…" />
 *   <Parallax client:visible kind="speeds"><span data-speed="0.7">…</span></Parallax>
 */
export default function Parallax({
  kind = 'scroll',
  scene: sceneName = 'valley',
  length = 2.4,
  label,
  children,
  className = '',
  style,
  ...options
}: ParallaxProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let instance: ParallaxInstance | null = null;
    import('./parallax-core')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, { ...options, kind });
      })
      // Without it the scene is a still picture, which is fine.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  if (kind === 'speeds') {
    return (
      <div ref={ref} className={`px px--speeds ${className}`} style={style}>
        {children}
      </div>
    );
  }

  const scene = getScene(sceneName);
  const strength = options.strength;
  const vars = {
    '--px-sky': scene.sky,
    '--px-length': length,
    ...(strength !== undefined && kind !== 'pointer' ? { '--px-strength': strength } : {}),
    ...style,
  } as CSSProperties;

  const layers: ReactNode[] = [];
  scene.layers.forEach((l, i) => {
    layers.push(
      <div
        key={i}
        className={`px-layer ${l.className ?? ''}`}
        data-depth={l.depth}
        data-drift={l.drift}
        data-beat={l.beat}
        aria-hidden="true"
        style={
          {
            '--depth': l.depth,
            ...(l.top !== undefined ? { '--top': l.top, '--h': l.height } : {}),
            ...(l.fill ? { '--fill': l.fill } : {}),
          } as CSSProperties
        }
      >
        <svg
          viewBox={l.viewBox}
          preserveAspectRatio={l.align ?? 'xMidYMid slice'}
          focusable="false"
          dangerouslySetInnerHTML={{ __html: l.body }}
        />
      </div>,
    );
    if (i === scene.textAfter && children) {
      layers.push(
        <div
          key="text"
          className="px-layer px-text"
          data-depth={scene.textDepth}
          style={{ '--depth': scene.textDepth } as CSSProperties}
        >
          {children}
        </div>,
      );
    }
  });

  if (kind === 'pointer') {
    return (
      <div ref={ref} className={`px px--pointer px--${sceneName} ${className}`} style={vars}>
        <div className="px-card" tabIndex={0} role="group" aria-label={label}>
          {layers}
          <div className="px-glare" aria-hidden="true" />
        </div>
      </div>
    );
  }

  if (kind === 'strip') {
    return (
      <div ref={ref} className={`px px--strip px--${sceneName} ${className}`} style={vars}>
        <div className="px-stage" role="img" aria-label={label}>
          {layers}
          <div className="px-window" aria-hidden="true" />
        </div>
      </div>
    );
  }

  return (
    <section ref={ref} className={`px px--scroll px--${sceneName} ${className}`} style={vars} aria-label={label}>
      <div className="px-stage">{layers}</div>
    </section>
  );
}
