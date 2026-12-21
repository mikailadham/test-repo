import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react';
import type { FollowEyesInstance, FollowEyesOptions } from './follow-eyes';
import { describe, geometry, shade, type Body, type CreatureSpec } from './creatures';
import './follow-eyes.css';

export type { CreatureSpec } from './creatures';

export interface FollowEyesProps extends Partial<FollowEyesOptions> {
  creatures: CreatureSpec[];
  /**
   * For a group: one description for all of them (each creature is then hidden from screen
   * readers). Leave it out to describe each creature on its own.
   */
  label?: string;
  className?: string;
  style?: CSSProperties;
  /** Anything that goes with them: a 404 message, a sign-in form… */
  children?: ReactNode;
}

const INK = '#231c33';

const HIGHLIGHT: Record<Body, [number, number]> = {
  blob: [64, 80],
  bean: [70, 62],
  ghost: [68, 74],
  box: [58, 82],
  pear: [82, 68],
  drop: [82, 94],
};

const BELLY: Record<Body, [number, number, number, number]> = {
  blob: [100, 164, 50, 26],
  bean: [100, 164, 36, 24],
  ghost: [100, 152, 40, 22],
  box: [100, 166, 44, 22],
  pear: [100, 168, 52, 20],
  drop: [100, 166, 44, 22],
};

function Creature({ spec, uid, hidden }: { spec: CreatureSpec; uid: string; hidden: boolean }) {
  const g = geometry(spec);
  const lid = shade(spec.color, 0.1);
  const lidEdge = shade(spec.color, 0.34);
  const dark = shade(spec.color, 0.22);
  const belly = spec.belly ?? shade(spec.color, -0.4);
  const accent = spec.accent ?? '#ffd166';
  const top = g.top;
  const my = g.mouthY;
  const [hx, hy] = HIGHLIGHT[spec.body];
  const [bx, by, brx, bry] = BELLY[spec.body];
  const pawRest = (s: number) => [100 + s * 58, g.bottom - 34];

  return (
    <svg
      className="fe-creature"
      viewBox="0 0 200 200"
      role={hidden ? undefined : 'img'}
      aria-label={hidden ? undefined : describe(spec)}
      aria-hidden={hidden || undefined}
      data-mood="awake"
    >
      <g className="fe-rig">
        {/* Behind the body */}
        {spec.top === 'ears' &&
          [-1, 1].map((s) => (
            <g key={s}>
              <circle cx={100 + s * 52} cy={top + 16} r={22} fill={spec.color} />
              <circle cx={100 + s * 52} cy={top + 16} r={11} fill={belly} />
            </g>
          ))}
        {spec.top === 'antennae' &&
          [-1, 1].map((s) => (
            <g key={s}>
              <path
                d={`M${100 + s * 14},${top + 12} Q${100 + s * 20},${top - 12} ${100 + s * 34},${top - 24}`}
                stroke={dark}
                strokeWidth={5}
                strokeLinecap="round"
                fill="none"
              />
              <circle cx={100 + s * 34} cy={top - 24} r={8} fill={accent} />
            </g>
          ))}
        {spec.top === 'horns' &&
          [-1, 1].map((s) => (
            <path
              key={s}
              d={`M${100 + s * 30 - 11},${top + 18} Q${100 + s * 36},${top - 30} ${100 + s * 30 + 11},${top + 18} Z`}
              fill={accent}
            />
          ))}
        {spec.top === 'sprout' && (
          <g>
            <path d={`M100,${top + 8} L100,${top - 16}`} stroke="#4f9d5b" strokeWidth={4} strokeLinecap="round" />
            <ellipse cx={91} cy={top - 18} rx={10} ry={5} transform={`rotate(-30 91 ${top - 18})`} fill="#7bd389" />
            <ellipse cx={109} cy={top - 22} rx={10} ry={5} transform={`rotate(30 109 ${top - 22})`} fill="#7bd389" />
          </g>
        )}
        {spec.feet &&
          [-1, 1].map((s) => <ellipse key={s} cx={100 + s * 30} cy={g.bottom + 1} rx={20} ry={9} fill={dark} />)}

        <path className="fe-body" d={g.body} fill={spec.color} />
        {spec.top === 'tuft' && (
          <path
            d={`M86,${top + 8} Q90,${top - 16} 97,${top + 4} Q102,${top - 24} 107,${top + 4} Q112,${top - 14} 116,${top + 8} Z`}
            fill={spec.color}
          />
        )}
        <ellipse cx={bx} cy={by} rx={brx} ry={bry} fill={belly} />
        <ellipse cx={hx} cy={hy} rx={15} ry={8} transform={`rotate(-35 ${hx} ${hy})`} fill="#fff" opacity={0.22} />
        {spec.spots && (
          <g fill={shade(spec.color, 0.14)}>
            <circle cx={146} cy={g.bottom - 62} r={7} />
            <circle cx={134} cy={g.bottom - 44} r={4.5} />
            <circle cx={60} cy={g.bottom - 74} r={5} />
          </g>
        )}
        {spec.cheeks &&
          [-1, 1].map((s) => (
            <ellipse key={s} cx={100 + s * 47} cy={my - 4} rx={9} ry={5.5} fill="#ff8fa3" opacity={0.5} />
          ))}

        {g.eyes.map((e, i) => {
          const lidRy = e.ry * 1.15;
          const clip = `${uid}-e${i}`;
          return (
            <g key={i} className="fe-eye" data-cx={e.cx} data-cy={e.cy} data-rx={e.rx} data-ry={e.ry} data-pr={e.pr}>
              <clipPath id={clip}>
                <ellipse cx={e.cx} cy={e.cy} rx={e.rx} ry={e.ry} />
              </clipPath>
              <ellipse cx={e.cx} cy={e.cy} rx={e.rx} ry={e.ry} fill="#fffdf8" />
              <g clipPath={`url(#${clip})`}>
                <g className="fe-pupil" transform={`translate(${e.cx} ${e.cy})`}>
                  <circle r={e.pr} fill={INK} />
                  <circle cx={-e.pr * 0.32} cy={-e.pr * 0.34} r={e.pr * 0.3} fill="#fff" />
                  <circle cx={e.pr * 0.3} cy={e.pr * 0.3} r={e.pr * 0.12} fill="#fff" opacity={0.7} />
                </g>
                <ellipse
                  className="fe-lid-top"
                  cx={e.cx}
                  cy={e.cy - e.ry - lidRy}
                  rx={e.rx * 1.3}
                  ry={lidRy}
                  fill={lid}
                  stroke={lidEdge}
                  strokeWidth={3}
                />
                <ellipse
                  className="fe-lid-bottom"
                  cx={e.cx}
                  cy={e.cy + e.ry + lidRy}
                  rx={e.rx * 1.3}
                  ry={lidRy}
                  fill={lid}
                  stroke={lidEdge}
                  strokeWidth={3}
                />
              </g>
              <ellipse cx={e.cx} cy={e.cy} rx={e.rx} ry={e.ry} fill="none" stroke={INK} strokeWidth={3} />
            </g>
          );
        })}

        <g className="fe-mouth">
          <g className="fe-mouth-awake">
            {spec.mouth === 'grin' ? (
              <>
                <path d={`M85,${my - 2} Q100,${my + 22} 115,${my - 2} Z`} fill={INK} />
                <ellipse cx={100} cy={my + 6.5} rx={6} ry={3} fill="#ff7a9a" />
              </>
            ) : (
              <path
                d={`M87,${my} Q100,${my + 11} 113,${my}`}
                stroke={INK}
                strokeWidth={4}
                strokeLinecap="round"
                fill="none"
              />
            )}
            {spec.mouth === 'tooth' && <rect x={96} y={my + 4} width={8} height={7} rx={1.5} fill="#fff" />}
          </g>
          <ellipse className="fe-mouth-o" cx={100} cy={my + 3} rx={6} ry={8} fill={INK} />
          <path
            className="fe-mouth-sleep"
            d={`M93,${my + 3} Q100,${my + 7} 107,${my + 3}`}
            stroke={INK}
            strokeWidth={3.5}
            strokeLinecap="round"
            fill="none"
          />
        </g>

        <g className="fe-zzz">
          <text x={146} y={Math.max(30, top + 6)}>
            z
          </text>
          <text x={160} y={Math.max(18, top - 10)}>
            z
          </text>
          <text x={174} y={Math.max(6, top - 26)}>
            Z
          </text>
        </g>

        {spec.paws &&
          [-1, 1].map((s, i) => {
            const [rx, ry] = pawRest(s);
            const eye = g.eyes[Math.min(i, g.eyes.length - 1)];
            const cover = g.eyes.length === 1 ? [eye.cx + s * 12, eye.cy] : [eye.cx, eye.cy - 2];
            return (
              <g
                key={s}
                className="fe-paw"
                data-rest={`${rx} ${ry}`}
                data-cover={`${cover[0]} ${cover[1]}`}
                transform={`translate(${rx} ${ry})`}
              >
                <ellipse rx={28} ry={26} fill={spec.color} stroke={lidEdge} strokeWidth={3} />
                <path
                  d="M-10,-24 L-10,-13 M0,-26 L0,-14 M10,-24 L10,-13"
                  stroke={lidEdge}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                />
              </g>
            );
          })}
      </g>
    </svg>
  );
}

/**
 * Made-up creatures whose eyes follow the cursor (or your finger, or whatever has keyboard
 * focus), blink, squint, jump when you click and doze off if you leave them alone.
 *
 *   <FollowEyes client:visible creatures={[pim]} />
 *
 * The creatures are plain SVG, drawn on the server: without JavaScript they look straight ahead.
 */
export default function FollowEyes({ creatures, label, className = '', style, children, ...options }: FollowEyesProps) {
  const ref = useRef<HTMLDivElement>(null);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  useEffect(() => {
    let cancelled = false;
    let instance: FollowEyesInstance | null = null;
    import('./follow-eyes')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, options);
      })
      // The creatures are drawn already; a failure only means they stare straight ahead.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  const group = !!label;
  return (
    <div ref={ref} className={`fe ${className}`} style={style}>
      <div className="fe-stage" role={group ? 'img' : undefined} aria-label={label}>
        {creatures.map((spec, i) => (
          <Creature key={i} spec={spec} uid={`fe${uid}c${i}`} hidden={group} />
        ))}
      </div>
      {children}
    </div>
  );
}
