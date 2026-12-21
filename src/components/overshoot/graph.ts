import { critical, dampingRatio, peakOvershoot, settleTime, solve, type SpringConfig } from './spring';

/** The spring graph's drawing box, in SVG units. */
export const GRAPH = { w: 600, h: 300, left: 44, right: 16, top: 18, bottom: 34 };

export interface GraphData {
  /** Seconds shown along the bottom. */
  span: number;
  /** Highest position shown (1 is the target). */
  top: number;
  spring: string;
  critical: string;
  /** y of the target line. */
  target: number;
  ticks: { x: number; label: string }[];
  zeta: number;
  overshoot: number;
  settle: number;
  criticalSettle: number;
  criticalDamping: number;
}

export const gx = (t: number, span: number) => GRAPH.left + (t / span) * (GRAPH.w - GRAPH.left - GRAPH.right);
export const gy = (v: number, top: number) => GRAPH.top + (1 - v / top) * (GRAPH.h - GRAPH.top - GRAPH.bottom);

/** Position (0 start, 1 target) of a spring going from 0 to 1, after t seconds. */
export const position = (cfg: SpringConfig, t: number) => 1 + solve(cfg, -1, 0, t).x;

function path(cfg: SpringConfig, span: number, top: number): string {
  const n = 180;
  let d = '';
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * span;
    d += `${i ? 'L' : 'M'}${gx(t, span).toFixed(1)} ${gy(position(cfg, t), top).toFixed(1)}`;
  }
  return d;
}

/** Everything the graph shows for one spring, and the same spring without overshoot. */
export function graphData(cfg: SpringConfig): GraphData {
  const crit = critical(cfg);
  const settle = settleTime(cfg);
  const criticalSettle = settleTime(crit);
  const span = Math.min(3, Math.max(0.6, Math.max(settle, criticalSettle) * 1.08));
  const overshoot = peakOvershoot(cfg);
  const top = Math.max(1.25, 1 + overshoot + 0.08);
  const step = span > 2 ? 0.5 : span > 1 ? 0.25 : 0.1;
  const ticks = [];
  for (let t = 0; t <= span + 1e-6; t += step) ticks.push({ x: gx(t, span), label: `${+t.toFixed(2)} s` });
  return {
    span,
    top,
    spring: path(cfg, span, top),
    critical: path(crit, span, top),
    target: gy(1, top),
    ticks,
    zeta: dampingRatio(cfg),
    overshoot,
    settle,
    criticalSettle,
    criticalDamping: crit.damping,
  };
}

/** The sentence under the graph. */
export function describe(d: GraphData): string {
  const z = d.zeta.toFixed(2);
  if (d.zeta >= 0.999)
    return `Damping ratio ${z}: no overshoot. Settles in ${d.settle.toFixed(2)} s${d.zeta > 1.05 ? ', slower than it needs to' : ''}.`;
  return `Damping ratio ${z}: goes ${Math.round(d.overshoot * 100)}% past and settles in ${d.settle.toFixed(2)} s. With no overshoot (damping ${d.criticalDamping.toFixed(1)}): ${d.criticalSettle.toFixed(2)} s.`;
}
