import { useEffect, useRef, type CSSProperties, type JSX } from 'react';
import { GRAPH, graphData, describe, gy } from './graph';
import type { OvershootInstance, OvershootKind, OvershootOptions } from './overshoot-core';
import './overshoot.css';

export interface ToggleItem {
  label: string;
  note?: string;
  on?: boolean;
}

export interface TabItem {
  label: string;
  title: string;
  text: string;
}

export interface DragCard {
  title: string;
  note: string;
  stiffness: number;
  damping: number;
  color: string;
}

export interface OvershootProps extends Partial<OvershootOptions> {
  kind: OvershootKind;
  /** Makes the ids inside unique on the page (tabs and drawer). */
  name: string;
  /** Accessible name for the group. */
  label?: string;
  toggles?: ToggleItem[];
  tabs?: TabItem[];
  /** Drawer: the app's name, its menu, and what the screen lists. */
  app?: string;
  menu?: string[];
  rows?: { title: string; meta: string; progress: number }[];
  cards?: DragCard[];
  className?: string;
  style?: CSSProperties;
}

function Toggles({ name, toggles = [] }: OvershootProps) {
  return (
    <ul className="os-settings">
      {toggles.map((t, i) => (
        <li className="os-row" key={i}>
          <span className="os-row-text">
            <span className="os-row-label" id={`${name}-${i}`}>
              {t.label}
            </span>
            {t.note && <span className="os-row-note">{t.note}</span>}
          </span>
          <button
            type="button"
            className="os-switch"
            role="switch"
            aria-checked={!!t.on}
            aria-labelledby={`${name}-${i}`}
          >
            <span className="os-track">
              <span className="os-knob" />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Tabs({ name, label, tabs = [] }: OvershootProps) {
  return (
    <>
      <div className="os-tablist" role="tablist" aria-label={label}>
        {tabs.map((t, i) => (
          <button
            key={i}
            type="button"
            role="tab"
            id={`${name}-tab-${i}`}
            aria-selected={i === 0}
            aria-controls={`${name}-panel-${i}`}
          >
            {t.label}
          </button>
        ))}
        <span className="os-ink" aria-hidden="true" />
      </div>
      {tabs.map((t, i) => (
        <div
          key={i}
          className="os-panel"
          role="tabpanel"
          id={`${name}-panel-${i}`}
          aria-labelledby={`${name}-tab-${i}`}
          tabIndex={0}
        >
          <p className="os-panel-title">{t.title}</p>
          <p className="os-panel-text">{t.text}</p>
        </div>
      ))}
    </>
  );
}

function Drawer({ name, app = 'App', menu = [], rows = [] }: OvershootProps) {
  return (
    <>
      <div className="os-bar">
        <button type="button" className="os-menu" aria-expanded="false" aria-controls={`${name}-menu`}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
          <span className="visually-hidden">Menu</span>
        </button>
        <p className="os-screen-title">{menu[0]}</p>
      </div>
      <ul className="os-screen">
        {rows.map((r, i) => (
          <li key={i} className="os-book">
            <span className="os-cover" aria-hidden="true" style={{ '--h': `${(i * 67) % 360}` } as CSSProperties} />
            <span className="os-book-text">
              <span className="os-book-title">{r.title}</span>
              <span className="os-book-meta">{r.meta}</span>
              <span className="os-progress" aria-hidden="true">
                <span style={{ width: `${r.progress}%` }} />
              </span>
            </span>
          </li>
        ))}
      </ul>
      <div className="os-scrim" aria-hidden="true" />
      <nav className="os-drawer" id={`${name}-menu`} aria-label={`${app} menu`}>
        <div className="os-drawer-head">
          <p className="os-app">{app}</p>
          <button type="button" className="os-close" aria-label="Close menu">
            ×
          </button>
        </div>
        <ul>
          {menu.map((m, i) => (
            <li key={i}>
              <a href={`#${name}`} aria-current={i === 0 ? 'page' : undefined}>
                {m}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}

function Cards({ name, cards = [] }: OvershootProps) {
  return (
    <ul className="os-cards">
      {cards.map((c, i) => (
        <li className="os-slot" key={i}>
          <div
            className="os-card"
            tabIndex={0}
            role="button"
            aria-roledescription="draggable card"
            aria-describedby={`${name}-hint`}
            data-stiffness={c.stiffness}
            data-damping={c.damping}
            style={{ '--c': c.color } as CSSProperties}
          >
            <p className="os-card-title">{c.title}</p>
            <p className="os-card-note">{c.note}</p>
          </div>
        </li>
      ))}
      <li className="visually-hidden" id={`${name}-hint`}>
        Drag it and let go, or press an arrow key to throw it. It springs back to its place.
      </li>
    </ul>
  );
}

function Graph({ name, stiffness = 180, damping = 9 }: OvershootProps) {
  const data = graphData({ stiffness, damping });
  const zero = gy(0, data.top);
  return (
    <>
      <svg className="os-graph" viewBox={`0 0 ${GRAPH.w} ${GRAPH.h}`} role="img" aria-labelledby={`${name}-desc`}>
        <line className="os-zero" x1={GRAPH.left} x2={GRAPH.w - GRAPH.right} y1={zero} y2={zero} />
        <line className="os-target" x1={GRAPH.left} x2={GRAPH.w - GRAPH.right} y1={data.target} y2={data.target} />
        <text className="os-axis-label os-target-label" x={GRAPH.left - 8} y={data.target + 4}>
          1
        </text>
        <text className="os-axis-label os-zero-label" x={GRAPH.left - 8} y={zero + 4}>
          0
        </text>
        <path className="os-curve-critical" d={data.critical} />
        <path className="os-curve-spring" d={data.spring} />
        <g className="os-ticks">
          {data.ticks.map((t, i) => (
            <text key={i} x={t.x} y={292}>
              {t.label}
            </text>
          ))}
        </g>
        <line className="os-playhead" x1={GRAPH.w - GRAPH.right} x2={GRAPH.w - GRAPH.right} y1={GRAPH.top} y2={zero} />
        <circle className="os-dot-critical" r={5} cx={GRAPH.w - GRAPH.right} cy={data.target} />
        <circle className="os-dot-spring" r={6} cx={GRAPH.w - GRAPH.right} cy={data.target} />
      </svg>
      <div className="os-lanes" aria-hidden="true">
        <div className="os-lane" data-curve="spring" style={{ '--x': 1 } as CSSProperties}>
          <span className="os-lane-label">With overshoot</span>
          <span className="os-ball" />
        </div>
        <div className="os-lane" data-curve="critical" style={{ '--x': 1 } as CSSProperties}>
          <span className="os-lane-label">No overshoot</span>
          <span className="os-ball" />
        </div>
      </div>
      <div className="os-controls">
        <label className="os-slider">
          <span>Stiffness</span>
          <input
            id={`${name}-stiffness`}
            type="range"
            name="stiffness"
            min={40}
            max={800}
            step={10}
            defaultValue={stiffness}
          />
          <output htmlFor={`${name}-stiffness`}>{stiffness}</output>
        </label>
        <label className="os-slider">
          <span>Damping</span>
          <input id={`${name}-damping`} type="range" name="damping" min={4} max={80} step={1} defaultValue={damping} />
          <output htmlFor={`${name}-damping`}>{damping}</output>
        </label>
        <div className="os-buttons">
          <button type="button" className="btn os-play">
            Play
          </button>
          <button type="button" className="btn os-nobounce">
            No overshoot
          </button>
        </div>
      </div>
      <p className="os-describe" id={`${name}-desc`} aria-live="polite">
        {describe(data)}
      </p>
    </>
  );
}

const PARTS: Record<OvershootKind, (p: OvershootProps) => JSX.Element> = {
  toggle: Toggles,
  tabs: Tabs,
  drawer: Drawer,
  drag: Cards,
  graph: Graph,
};

/**
 * Overshoot: things go a little past where they're heading and spring back.
 *
 *   <Overshoot client:visible kind="toggle" name="settings" toggles={[{ label: 'Dark mode' }]} />
 *   <Overshoot client:visible kind="graph" name="lab" stiffness={180} damping={9} />
 */
export default function Overshoot(props: OvershootProps) {
  const { kind, className = '', style, stiffness, damping } = props;
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let instance: OvershootInstance | null = null;
    const options: Partial<OvershootOptions> = {};
    if (stiffness != null) options.stiffness = stiffness;
    if (damping != null) options.damping = damping;
    import('./overshoot-core')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      // Everything is plain HTML until then (switches stay put, all tabs show), so nothing is lost.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  const Part = PARTS[kind];
  return (
    <div
      ref={ref}
      className={`os os--${kind} ${className}`}
      style={style}
      data-kind={kind}
      id={kind === 'drawer' || kind === 'drag' ? props.name : undefined}
      role={kind === 'toggle' ? 'group' : undefined}
      aria-label={kind === 'toggle' ? props.label : undefined}
    >
      <Part {...props} />
    </div>
  );
}
