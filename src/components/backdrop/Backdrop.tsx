import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { BackdropInstance } from './mount';
import type { BackdropSound } from './sounds';
import { bakedUrl, getKind, needsScript, withDefaults } from './kinds';
import type { Options } from './types';
import './backdrop.css';

export interface BackdropProps {
  /** Which background, e.g. `felt-texture` (see `kinds.ts`). */
  kind: string;
  /** Options on top of the kind's defaults. */
  options?: Options;
  /** Same seed, same picture. */
  seed?: number;
  /**
   * `still` draws one frame even for kinds that move. `none` draws nothing and shows the
   * fallback image (or the CSS look): no script at all, for long pages of previews.
   */
  motion?: 'auto' | 'still' | 'none';
  /** URLs for the named pictures that filters can use (`picture:<name>`). */
  pictures?: Record<string, string>;
  /**
   * Image shown before the background is drawn, and if it can't be (no WebGL, no JavaScript).
   * Defaults to the baked image when the options and seed are the defaults; `false` for none.
   */
  fallback?: string | false;
  as?: 'div' | 'section' | 'header' | 'footer' | 'aside';
  /**
   * Its sound (off until the visitor taps the site's speaker button, see `sounds.ts`): `on` plays while it's
   * on screen; `preview` plays quieter and only while `soundActive` (a hovered card); `off` for none.
   */
  sound?: 'on' | 'preview' | 'off';
  /** With `sound="preview"`: this one is being looked at. */
  soundActive?: boolean;
  label?: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

/**
 * A background behind its children.
 *
 *   <Backdrop client:visible kind="felt-texture" options={{ color: '#2f5d50' }}>…</Backdrop>
 *
 * CSS kinds (blueprint grids, grainy gradients, square dots, blurred photos, landscapes)
 * need no client directive at all: their look is rendered on the server.
 */
export default function Backdrop({
  kind: id,
  options,
  seed = 1,
  motion = 'auto',
  pictures,
  fallback,
  as: Tag = 'div',
  sound = 'on',
  soundActive = false,
  label,
  className = '',
  style,
  children,
}: BackdropProps) {
  const ref = useRef<HTMLElement>(null);
  const instance = useRef<BackdropInstance | null>(null);
  const kind = getKind(id);
  const o = withDefaults(kind, options);
  const look = kind.css?.(o, seed);
  const optionsKey = JSON.stringify(o);
  const script = motion !== 'none' && needsScript(kind, o);
  // The latest values, for a mount that finishes after they changed.
  const latest = useRef({ o, seed });
  latest.current = { o, seed };

  useEffect(() => {
    if (!script || !ref.current) return;
    let cancelled = false;
    import('./mount')
      .then(({ mount }) => {
        if (!cancelled && ref.current)
          instance.current = mount(ref.current, {
            kind: id,
            options: latest.current.o,
            seed: latest.current.seed,
            motion,
            pictures,
          });
      })
      .catch((err) => {
        console.error(err);
        if (ref.current) ref.current.dataset.state = 'failed';
      });
    return () => {
      cancelled = true;
      instance.current?.destroy();
      instance.current = null;
    };
    // Options and seed are applied in place by the effect below.
  }, [id, motion, script]);

  useEffect(() => {
    instance.current?.update(o, seed);
  }, [optionsKey, seed]);

  // Sound runs for every kind, CSS ones too: it needs the element, not the drawing.
  const sounding = useRef<BackdropSound | null>(null);
  const latestActive = useRef(soundActive);
  latestActive.current = soundActive;
  useEffect(() => {
    if (sound === 'off' || !ref.current) return;
    let cancelled = false;
    import('./sounds')
      .then(({ backdropSound }) => {
        if (cancelled || !ref.current) return;
        sounding.current = backdropSound(ref.current, { kind: id, options: latest.current.o, mode: sound });
        sounding.current.setActive(latestActive.current);
      })
      .catch((err) => console.warn('Backdrop: no sound', err));
    return () => {
      cancelled = true;
      sounding.current?.destroy();
      sounding.current = null;
    };
  }, [id, sound]);

  useEffect(() => {
    sounding.current?.update(o);
  }, [optionsKey]);

  useEffect(() => {
    sounding.current?.setActive(soundActive);
  }, [soundActive]);

  const isDefault = seed === 1 && Object.entries(o).every(([k, v]) => kind.defaults[k] === v);
  const fallbackUrl =
    fallback === false ? null : (fallback ?? (kind.tier !== 'css' && isDefault ? bakedUrl(id) : null));
  const tile = kind.tiled ? `${Number(o.tile)}px ${Number(o.tile)}px` : null;

  const rootStyle = {
    backgroundColor: kind.base(o),
    ...look?.root,
    ...(fallbackUrl && {
      '--bd-fallback': `url("${fallbackUrl}")`,
      ...(tile && { '--bd-fallback-size': tile, '--bd-fallback-repeat': 'repeat' }),
    }),
    ...style,
  } as CSSProperties;

  return (
    <Tag
      ref={ref as never}
      className={`bd bd--${id} ${className}`}
      style={rootStyle}
      data-kind={id}
      data-tier={kind.tier}
      data-state={script ? 'idle' : 'ready'}
      data-mode={script ? undefined : kind.tier === 'css' ? 'css' : 'fallback'}
      data-grain={look?.layer?.['--bd-grain-opacity'] ? '' : undefined}
      data-drift={id === 'grainy-gradient' && o.drift ? '' : undefined}
      aria-label={label}
    >
      <div
        className="bd-layer"
        aria-hidden="true"
        style={look?.layer as CSSProperties}
        dangerouslySetInnerHTML={look?.html ? { __html: look.html } : undefined}
      />
      <div className="bd-draw" aria-hidden="true" />
      {children !== undefined && <div className="bd-content">{children}</div>}
    </Tag>
  );
}
