import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { revealPending } from '../../lib/pending';
import type { AgenticBuildInstance, AgenticBuildOptions, BuildState } from './agentic-build';
import './agentic-build.css';

export interface AgenticBuildProps extends Partial<Omit<AgenticBuildOptions, 'onProgress' | 'onState'>> {
  /** The page to build. Write it as normal HTML: it's all there, and readable, before anything moves. */
  children: ReactNode;
  /** Show the status bar with Skip and Build again. */
  controls?: boolean;
  className?: string;
  style?: CSSProperties;
}

/**
 * A swarm of cursors builds the page in front of you: boxes, typing, guides.
 *
 *   <AgenticBuild client:visible cursors={12}>
 *     <header>…</header>
 *     <section>…</section>
 *   </AgenticBuild>
 */
export default function AgenticBuild({
  children,
  controls = true,
  className = '',
  style,
  ...options
}: AgenticBuildProps) {
  const ref = useRef<HTMLDivElement>(null);
  const instance = useRef<AgenticBuildInstance | null>(null);
  const [state, setState] = useState<BuildState | 'loading'>('loading');
  const [count, setCount] = useState({ done: 0, total: 0 });

  useEffect(() => {
    let cancelled = false;
    import('./agentic-build')
      .then(({ mount }) => {
        if (cancelled || !ref.current) return;
        instance.current = mount(ref.current, {
          ...options,
          onState: setState,
          onProgress: (done, total) => setCount({ done, total }),
        });
      })
      .catch((err) => {
        console.error(err);
        revealPending(ref.current);
      });
    return () => {
      cancelled = true;
      instance.current?.destroy();
      instance.current = null;
    };
  }, []);

  const agents = options.cursors ?? 12;
  const status =
    state === 'gathering'
      ? `${agents} agents gathering`
      : state === 'building'
        ? `${agents} agents · ${count.done} of ${count.total} parts built`
        : `Built ${count.total} parts`;

  return (
    <div className="ab-wrap">
      <div ref={ref} className={`ab ${className}`} style={style} data-motion-pending="">
        {children}
      </div>
      {controls && state !== 'static' && state !== 'loading' && (
        <div className="ab-bar">
          <span className="ab-status label">{status}</span>
          {state === 'done' ? (
            <button type="button" className="btn" onClick={() => instance.current?.replay()}>
              Build again
            </button>
          ) : (
            <button type="button" className="btn" onClick={() => instance.current?.skip()}>
              Skip
            </button>
          )}
        </div>
      )}
    </div>
  );
}
