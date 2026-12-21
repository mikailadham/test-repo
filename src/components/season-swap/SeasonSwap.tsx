import { useEffect, useId, useRef, type CSSProperties } from 'react';
import type { SeasonSwapInstance, SeasonSwapOptions } from './season-swap';
import { DEFAULT_CAPTIONS, SEASONS, SEASON_NAMES, groundY, paletteCss, type Season } from './seasons';
import './season-swap.css';

export type { Season } from './seasons';

export interface SeasonCardLine {
  /** The big line: a temperature, a date… */
  big: string;
  small: string;
}

export interface SeasonSwapProps extends Partial<Omit<SeasonSwapOptions, 'mode'>> {
  /**
   * `tabs`: the scene with a row of season tabs. `scroll`: a tall section, the year passes as you
   * scroll. `card`: a small widget that moves to the next season on hover or tap.
   */
  mode?: 'tabs' | 'scroll' | 'card';
  /** One line per season (tabs: under the scene; scroll: the chapters that pass over it). */
  captions?: Record<Season, string>;
  /** Card mode: a title and a line for each season. */
  card?: { title: string; lines: Record<Season, SeasonCardLine> };
  /** Accessible description of the picture. */
  alt?: string;
  className?: string;
  style?: CSSProperties;
}

/** A small seeded random, so the server and the browser draw the same scene. */
function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const v = (name: string) => `var(--ss-${name})`;

function wave(points: (x: number) => number, bottom = 500) {
  let d = `M0,${bottom} L0,${points(0).toFixed(1)}`;
  for (let x = 20; x <= 800; x += 20) d += ` L${x},${points(x).toFixed(1)}`;
  return `${d} L800,${bottom} Z`;
}

function line(points: (x: number) => number, from = 0, to = 800) {
  let d = `M${from},${points(from).toFixed(1)}`;
  for (let x = from + 20; x <= to; x += 20) d += ` L${x},${points(x).toFixed(1)}`;
  return d;
}

const farHills = (x: number) => 292 + 22 * Math.sin(x / 95) + 10 * Math.sin(x / 37 + 1);
const midHills = (x: number) => 344 + 16 * Math.sin((x + 60) / 120) + 5 * Math.sin(x / 41);

/** The scene: a small house, a tree, hills and sky, coloured entirely by CSS variables. */
function Scene({ uid, alt }: { uid: string; alt: string }) {
  const rand = random(7);
  const houseY = Math.round(groundY(545));
  const treeY = Math.round(groundY(255));
  const stars = Array.from({ length: 34 }, () => [rand() * 800, rand() * 230, 0.6 + rand() * 1.3]);
  const canopy: [number, number, number, string][] = [
    [205, 232, 46, 'leaf-b'],
    [305, 230, 44, 'leaf-b'],
    [255, 246, 50, 'leaf-a'],
    [188, 200, 32, 'leaf-a'],
    [322, 198, 32, 'leaf-a'],
    [225, 186, 44, 'leaf-c'],
    [287, 184, 42, 'leaf-a'],
    [255, 160, 46, 'leaf-c'],
  ];
  const blossoms = Array.from({ length: 46 }, () => {
    const [cx, cy, r] = canopy[Math.floor(rand() * canopy.length)];
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * r * 0.85;
    return [cx + Math.cos(a) * d, cy + Math.sin(a) * d, 2.4 + rand() * 2.4, rand() < 0.5 ? '#f6b3c8' : '#ffd9e4'];
  });
  const flowerColours = ['#ff6b6b', '#ffd166', '#ffffff', '#c084fc', '#ff9ec7'];
  const flowers = Array.from({ length: 34 }, () => {
    const x = 20 + rand() * 430;
    const y = groundY(x) + 10 + rand() * 80;
    return [x, y, 2.2 + rand() * 1.8, flowerColours[Math.floor(rand() * flowerColours.length)]] as const;
  }).filter(([x, y]) => !(x > 225 && x < 285 && y < treeY + 14));
  const fallen = Array.from({ length: 26 }, () => {
    const x = 150 + rand() * 230;
    return [
      x,
      groundY(x) + 4 + rand() * 26,
      rand() * 180,
      rand() < 0.5 ? 'leaf-a' : rand() < 0.5 ? 'leaf-b' : 'leaf-c',
    ] as const;
  });
  const posts = [330, 352, 374, 396, 418, 440];
  const roof = 'M452,300 L545,226 L638,300';

  return (
    <svg className="ss-scene" viewBox="0 0 800 500" preserveAspectRatio="xMidYMid slice" role="img" aria-label={alt}>
      <defs>
        <linearGradient id={`${uid}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: v('sky-top') }} />
          <stop offset="1" style={{ stopColor: v('sky-bottom') }} />
        </linearGradient>
        <linearGradient id={`${uid}-haze`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffb36b" stopOpacity="0" />
          <stop offset="0.55" stopColor="#ffc27a" stopOpacity="0.55" />
          <stop offset="1" stopColor="#ff9f6b" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`${uid}-glow`}>
          <stop offset="0" stopColor="#ffd27a" stopOpacity="0.85" />
          <stop offset="1" stopColor="#ffd27a" stopOpacity="0" />
        </radialGradient>
        <mask id={`${uid}-moon`}>
          <rect x="-40" y="-40" width="80" height="80" fill="#fff" />
          <circle cx="11" cy="-7" r="21" fill="#000" />
        </mask>
      </defs>

      <rect width="800" height="500" fill={`url(#${uid}-sky)`} />
      <g style={{ opacity: v('stars') }} fill="#f4f6ff">
        {stars.map(([x, y, r], i) => (
          <circle key={i} cx={x.toFixed(1)} cy={y.toFixed(1)} r={r.toFixed(2)} />
        ))}
      </g>
      <g
        className="ss-sun"
        style={{
          opacity: v('sun-o'),
          transform: `translate(calc(${v('sun-x')} * 1px), calc(${v('sun-y')} * 1px))`,
        }}
      >
        <circle r="74" style={{ fill: v('sun') }} opacity="0.16" />
        <circle r="48" style={{ fill: v('sun') }} opacity="0.26" />
        <circle r="32" style={{ fill: v('sun') }} />
      </g>
      <g transform="translate(110 82)" style={{ opacity: v('moon-o') }}>
        <circle r="44" fill="#e8eefc" opacity="0.1" />
        <circle r="24" fill="#f3f5fb" mask={`url(#${uid}-moon)`} />
      </g>
      <g style={{ opacity: v('cloud-o'), fill: v('cloud') }}>
        <g className="ss-cloud" transform="translate(140 118)">
          <ellipse rx="44" ry="13" />
          <ellipse cx="-14" cy="-9" rx="22" ry="15" />
          <ellipse cx="14" cy="-12" rx="25" ry="18" />
        </g>
        <g className="ss-cloud ss-cloud--slow" transform="translate(430 66)">
          <ellipse rx="56" ry="14" />
          <ellipse cx="-20" cy="-10" rx="26" ry="16" />
          <ellipse cx="16" cy="-14" rx="30" ry="20" />
        </g>
        <g className="ss-cloud" transform="translate(720 156)">
          <ellipse rx="38" ry="11" />
          <ellipse cx="8" cy="-10" rx="22" ry="14" />
        </g>
      </g>
      <g className="ss-birds" style={{ opacity: v('birds') }} stroke="#2f3b4a" strokeWidth="2" fill="none">
        <path d="M150,132 q6,-6 12,0 q6,-6 12,0" />
        <path d="M184,116 q5,-5 10,0 q5,-5 10,0" />
        <path d="M206,138 q4,-4 8,0 q4,-4 8,0" />
      </g>

      <path d={wave(farHills)} style={{ fill: v('hill-far') }} />
      <path d={wave(farHills)} fill="#f2f6fb" style={{ opacity: `calc(${v('snow')} * 0.9)` }} />
      <rect
        y="230"
        width="800"
        height="200"
        fill={`url(#${uid}-haze)`}
        style={{ opacity: `calc(${v('haze')} * 0.5)` }}
      />
      <path d={wave(midHills)} style={{ fill: v('hill-mid') }} />
      <path d={wave(midHills)} fill="#eef3f8" style={{ opacity: v('snow') }} />
      <path d={wave(groundY)} style={{ fill: v('ground') }} />
      <path d={wave(groundY)} fill="#f6f8fb" style={{ opacity: v('snow') }} />
      <path
        d={line(groundY)}
        fill="none"
        stroke="#ffffff"
        style={{ strokeWidth: `calc(${v('snow')} * 9px)`, opacity: `calc(${v('snow')} * 3)` }}
      />
      <path
        d={`M532,${houseY} L560,${houseY} L600,500 L470,500 Z`}
        style={{ fill: v('path'), opacity: `calc(1 - ${v('snow')} * 0.75)` }}
      />

      {/* Spring and summer flowers; autumn leaves on the ground */}
      <g style={{ opacity: v('flowers') }}>
        {flowers.map(([x, y, r, c], i) => (
          <circle key={i} cx={x.toFixed(1)} cy={y.toFixed(1)} r={r.toFixed(2)} fill={c} />
        ))}
      </g>
      <g style={{ opacity: v('leafpile') }}>
        <ellipse cx="232" cy={treeY + 6} rx="34" ry="7" style={{ fill: v('leaf-a') }} />
        <ellipse cx="286" cy={treeY + 8} rx="26" ry="6" style={{ fill: v('leaf-b') }} />
        {fallen.map(([x, y, a, c], i) => (
          <ellipse
            key={i}
            cx={x.toFixed(1)}
            cy={y.toFixed(1)}
            rx="5"
            ry="2.4"
            transform={`rotate(${a.toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})`}
            style={{ fill: v(c) }}
          />
        ))}
        <g transform={`translate(592 ${houseY - 8})`}>
          <ellipse rx="11" ry="9" fill="#e8822f" />
          <ellipse rx="5" ry="9" fill="#d0701f" />
          <path d="M0,-8 q2,-6 5,-7" stroke="#5f6b2f" strokeWidth="2.5" fill="none" />
        </g>
      </g>

      {/* Fence */}
      <g style={{ fill: v('fence') }}>
        {posts.map((x) => (
          <rect key={x} x={x - 3} y={groundY(x) - 34} width="6" height="36" rx="1.5" />
        ))}
        <path
          d={`${line((x) => groundY(x) - 26, 330, 440)} ${line((x) => groundY(x) - 13, 330, 440)}`}
          fill="none"
          style={{ stroke: v('fence') }}
          strokeWidth="4"
        />
      </g>
      <g fill="#ffffff" style={{ opacity: `calc(${v('snow')} * 2)` }}>
        {posts.map((x) => (
          <ellipse key={x} cx={x} cy={groundY(x) - 35} rx="5" ry="3" />
        ))}
      </g>

      {/* Snowman, once the snow is deep enough */}
      <g
        transform={`translate(392 ${Math.round(groundY(392))})`}
        style={{ opacity: `calc((${v('snow')} - 0.6) * 2.5)` }}
      >
        <circle cy="-14" r="16" fill="#fbfcfe" />
        <circle cy="-38" r="11" fill="#fbfcfe" />
        <circle cy="-54" r="8" fill="#fbfcfe" />
        <circle cx="-3" cy="-56" r="1.4" fill="#2a2d38" />
        <circle cx="3" cy="-56" r="1.4" fill="#2a2d38" />
        <path d="M0,-53 l9,2 l-9,2 z" fill="#f08a3c" />
        <path d="M-9,-46 q9,4 18,0" stroke="#c0392b" strokeWidth="3" fill="none" />
      </g>

      {/* Tree */}
      <g>
        <path
          d={`M243,${treeY} C246,${treeY - 60} 249,290 250,250 L262,250 C263,290 266,${treeY - 60} 269,${treeY} Z`}
          style={{ fill: v('trunk') }}
        />
        <g fill="none" style={{ stroke: v('trunk') }} strokeLinecap="round">
          <path d="M254,300 C238,280 222,262 204,238" strokeWidth="7" />
          <path d="M257,284 C276,262 292,246 310,226" strokeWidth="7" />
          <path d="M255,258 C250,236 244,218 236,196" strokeWidth="5" />
          <path d="M258,262 C266,240 276,222 286,200" strokeWidth="5" />
          <path d="M256,250 L256,170" strokeWidth="5" />
          <path d="M214,250 C202,246 190,244 180,232" strokeWidth="3.5" />
          <path d="M300,236 C312,236 322,232 330,222" strokeWidth="3.5" />
        </g>
        <g fill="none" stroke="#ffffff" strokeLinecap="round" strokeWidth="3" style={{ opacity: v('snow') }}>
          <path d="M240,275 C228,262 218,250 206,234" />
          <path d="M270,268 C284,252 296,240 308,224" />
          <path d="M252,226 C248,214 242,204 236,194" />
        </g>
        <g className="ss-canopy" style={{ opacity: v('canopy'), transform: `scale(${v('canopy-s')})` }}>
          {canopy.map(([x, y, r, c], i) => (
            <circle key={i} cx={x} cy={y} r={r} style={{ fill: v(c) }} />
          ))}
        </g>
        <g style={{ opacity: v('blossom') }}>
          {blossoms.map(([x, y, r, c], i) => (
            <circle
              key={i}
              cx={(x as number).toFixed(1)}
              cy={(y as number).toFixed(1)}
              r={(r as number).toFixed(2)}
              fill={c as string}
            />
          ))}
        </g>
      </g>

      {/* House */}
      <g>
        <rect x="592" y="232" width="20" height="50" style={{ fill: v('roof-shade') }} />
        <path
          d={`M${598},230 l8,0`}
          stroke="#ffffff"
          strokeLinecap="round"
          style={{ strokeWidth: `calc(${v('snow')} * 9px)`, opacity: `calc(${v('snow')} * 3)` }}
        />
        <g className="ss-smoke" style={{ opacity: v('smoke') }} fill="#e9ecf1">
          <circle cx="602" cy="216" r="7" />
          <circle cx="608" cy="200" r="9" />
          <circle cx="600" cy="182" r="11" />
        </g>
        <rect x="468" y="294" width="154" height={houseY - 294} style={{ fill: v('wall') }} />
        <rect x="468" y="294" width="154" height="10" style={{ fill: v('wall-shade') }} />
        <path d="M452,300 L545,226 L638,300 Z" style={{ fill: v('roof') }} />
        <path d="M545,226 L638,300 L545,300 Z" style={{ fill: v('roof-shade') }} />
        <path
          d={roof}
          fill="none"
          stroke="#ffffff"
          strokeLinejoin="round"
          strokeLinecap="round"
          style={{ strokeWidth: `calc(${v('snow')} * 13px)`, opacity: `calc(${v('snow')} * 3)` }}
        />
        <g style={{ opacity: `calc(${v('lit')} * 0.75)` }}>
          <circle cx="500" cy="327" r="40" fill={`url(#${uid}-glow)`} />
          <circle cx="594" cy="327" r="38" fill={`url(#${uid}-glow)`} />
        </g>
        {[
          [484, 312, 32, 30],
          [580, 312, 28, 30],
        ].map(([x, y, w, h]) => (
          <g key={x}>
            <rect x={x} y={y} width={w} height={h} rx="2" style={{ fill: v('window') }} />
            <path
              d={`M${x + w / 2},${y} L${x + w / 2},${y + h} M${x},${y + h / 2} L${x + w},${y + h / 2}`}
              stroke="#f7f1e6"
              strokeWidth="2.5"
            />
            <rect x={x} y={y} width={w} height={h} rx="2" fill="none" stroke="#f7f1e6" strokeWidth="3" />
            <path
              d={`M${x - 3},${y + h + 2} l${w + 6},0`}
              stroke="#ffffff"
              strokeLinecap="round"
              style={{ strokeWidth: `calc(${v('snow')} * 6px)`, opacity: `calc(${v('snow')} * 3)` }}
            />
          </g>
        ))}
        <rect x="531" y={houseY - 58} width="30" height="58" rx="2" style={{ fill: v('door') }} />
        <circle cx="554" cy={houseY - 28} r="2.2" fill="#e9c46a" />
      </g>
      {/* Bushes by the house */}
      {[
        [462, 18, 12],
        [636, 22, 14],
      ].map(([x, rx, ry]) => (
        <g key={x}>
          <ellipse cx={x} cy={groundY(x) - ry + 3} rx={rx} ry={ry} style={{ fill: v('bush') }} />
          <ellipse
            cx={x}
            cy={groundY(x) - ry * 1.6 + 3}
            rx={rx * 0.8}
            ry={ry * 0.45}
            fill="#ffffff"
            style={{ opacity: v('snow') }}
          />
        </g>
      ))}
    </svg>
  );
}

/**
 * One illustrated scene through the year. Pick a season (or scroll through the year, or hover a
 * card) and the colours, the tree and the sky change over, with the season's particles.
 *
 *   <SeasonSwap client:visible />
 *   <SeasonSwap client:visible mode="scroll" />
 *   <SeasonSwap client:visible mode="card" card={{ title, lines }} />
 */
export default function SeasonSwap({
  mode = 'tabs',
  captions = DEFAULT_CAPTIONS,
  card,
  alt = 'A small house with a red roof beside a tree, on rolling hills under an open sky',
  className = '',
  style,
  ...options
}: SeasonSwapProps) {
  const ref = useRef<HTMLDivElement>(null);
  const uid = `ss${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const start: Season = options.start ?? 'spring';

  useEffect(() => {
    let cancelled = false;
    let instance: SeasonSwapInstance | null = null;
    import('./season-swap')
      .then(({ mount }) => {
        if (!cancelled && ref.current) instance = mount(ref.current, { ...options, mode });
      })
      // The scene shows its first season without it; only the changes are lost.
      .catch((err) => console.error(err));
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, []);

  const css = <style dangerouslySetInnerHTML={{ __html: paletteCss() }} />;
  const scene = <Scene uid={uid} alt={alt} />;

  if (mode === 'card' && card) {
    return (
      <div ref={ref} className={`ss ss--card ${className}`} style={style} data-season={start} data-mode="card">
        {css}
        <button className="ss-card" type="button">
          <span className="ss-stage">{scene}</span>
          <span className="ss-card-body">
            <span className="ss-card-title label">{card.title}</span>
            {SEASONS.map((s) => (
              <span className="ss-card-line ss-for" data-for={s} key={s}>
                <span className="ss-card-big">{card.lines[s].big}</span>
                <span className="ss-card-small">
                  {SEASON_NAMES[s]} · {card.lines[s].small}
                </span>
              </span>
            ))}
            <span className="visually-hidden">. Show the next season</span>
          </span>
        </button>
      </div>
    );
  }

  if (mode === 'scroll') {
    return (
      <div ref={ref} className={`ss ss--scroll ${className}`} style={style} data-season={start} data-mode="scroll">
        {css}
        <div className="ss-track">
          <div className="ss-sticky">
            <div className="ss-stage">{scene}</div>
            <div className="ss-hud" aria-hidden="true">
              <span className="ss-month">March</span>
              <span className="ss-year">
                <span className="ss-year-fill" />
              </span>
            </div>
          </div>
          <ol className="ss-chapters">
            {SEASONS.map((s) => (
              <li className="ss-chapter" key={s} data-for={s}>
                <h3 className="serif">{SEASON_NAMES[s]}</h3>
                <p>{captions[s].replace(/^[A-Z][a-z]+\.\s*/, '')}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    );
  }

  return (
    <div ref={ref} className={`ss ss--tabs ${className}`} style={style} data-season={start} data-mode="tabs">
      {css}
      <div className="ss-stage">{scene}</div>
      <fieldset className="ss-tabs">
        <legend className="visually-hidden">Season</legend>
        {SEASONS.map((s) => (
          <label className="ss-tab" key={s}>
            <input type="radio" name={uid} value={s} defaultChecked={s === start} />
            <span>{SEASON_NAMES[s]}</span>
          </label>
        ))}
      </fieldset>
      <div className="ss-captions" aria-live="polite">
        {SEASONS.map((s) => (
          <p className="ss-caption ss-for" data-for={s} key={s}>
            {captions[s]}
          </p>
        ))}
      </div>
    </div>
  );
}
