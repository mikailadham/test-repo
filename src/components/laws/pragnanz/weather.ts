/** Law 6's forecast data and its two icon sets (SVG markup, drawn here, no artwork files). */

export type Sky = 'rain' | 'showers' | 'wind' | 'sun' | 'suncloud' | 'storm' | 'cloud';

export interface Day {
  key: string;
  short: string;
  name: string;
  sky: Sky;
  /** Chance of rain, %. */
  chance: number;
  /** Rain, mm. */
  mm: number;
  temp: number;
}

export const week: Day[] = [
  { key: 'mon', short: 'Mon', name: 'Monday', sky: 'rain', chance: 70, mm: 6, temp: 13 },
  { key: 'tue', short: 'Tue', name: 'Tuesday', sky: 'showers', chance: 40, mm: 2, temp: 15 },
  { key: 'wed', short: 'Wed', name: 'Wednesday', sky: 'wind', chance: 55, mm: 3, temp: 14 },
  { key: 'thu', short: 'Thu', name: 'Thursday', sky: 'sun', chance: 10, mm: 0.2, temp: 18 },
  { key: 'fri', short: 'Fri', name: 'Friday', sky: 'suncloud', chance: 20, mm: 0.6, temp: 19 },
  { key: 'sat', short: 'Sat', name: 'Saturday', sky: 'storm', chance: 60, mm: 4, temp: 16 },
  { key: 'sun', short: 'Sun', name: 'Sunday', sky: 'cloud', chance: 30, mm: 1, temp: 17 },
];

export const skyWords: Record<Sky, string> = {
  rain: 'Rain',
  showers: 'Showers',
  wind: 'Rain and wind',
  sun: 'Sunny',
  suncloud: 'Sun and cloud',
  storm: 'Thunderstorms',
  cloud: 'Cloudy',
};

const CLOUD = 'M7 18.5a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 9.6a4.4 4.4 0 0 1-.4 8.9z';

/** One plain shape per idea: a sun is a circle, a cloud is a cloud, rain is drops (more drops, more rain). */
export function plainIcon(sky: Sky): string {
  const sun = (cx: number, cy: number, r: number) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#e9a71c"/>`;
  const cloud = (fill = '#8d9aa6') => `<path d="${CLOUD}" fill="${fill}"/>`;
  const drops = (n: number) =>
    Array.from({ length: n }, (_, i) => {
      const x = 12 - (n - 1) * 2.5 + i * 5;
      return `<path d="M${x} 20.5v2.5" stroke="#2f73b5" stroke-width="2" stroke-linecap="round"/>`;
    }).join('');
  const body: Record<Sky, string> = {
    sun: sun(12, 12, 6),
    suncloud: sun(16, 8, 4.5) + cloud('#a3aeb8'),
    cloud: cloud(),
    showers: `<g transform="translate(0 -3)">${cloud()}</g>` + drops(1),
    wind: `<g transform="translate(0 -3)">${cloud()}</g>` + drops(2),
    rain: `<g transform="translate(0 -3)">${cloud()}</g>` + drops(3),
    storm:
      `<g transform="translate(0 -3)">${cloud('#6f7c88')}</g>` +
      `<path d="M12.5 15.5 10 20h3l-1.5 3.5" fill="none" stroke="#e9a71c" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>`,
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${body[sky]}</svg>`;
}

/** The decorated set, as some weather apps draw them: gradients, outlines, rays, sparkles, all overlapping. */
export function decoIcon(sky: Sky, uid: string): string {
  const g = (id: string, a: string, b: string) =>
    `<linearGradient id="${uid}-${id}" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
  const defs = `<defs>${g('sun', '#ffe27a', '#ff8a2a')}${g('cl', '#ffffff', '#b8c6d6')}${g('dk', '#a9b4c4', '#5d6b80')}${g('dr', '#8fd3ff', '#2a6fd6')}</defs>`;
  const rays = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    const x1 = 15 + Math.cos(a) * 7.5;
    const y1 = 10 + Math.sin(a) * 7.5;
    const x2 = 15 + Math.cos(a) * 10.5;
    const y2 = 10 + Math.sin(a) * 10.5;
    return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}" stroke="#ffb02e" stroke-width="1.6" stroke-linecap="round"/>`;
  }).join('');
  const sun = `${rays}<circle cx="15" cy="10" r="6" fill="url(#${uid}-sun)" stroke="#e57a12" stroke-width="0.8"/>`;
  const cloud = (dark = false, dx = 0, dy = 0) =>
    `<path transform="translate(${dx} ${dy}) scale(1.25)" d="${CLOUD}" fill="url(#${uid}-${dark ? 'dk' : 'cl'})" stroke="#5a6b80" stroke-width="0.7"/>` +
    `<path transform="translate(${dx} ${dy}) scale(1.25)" d="M6.5 11.5a3.5 3.5 0 0 1 3-2" stroke="#fff" stroke-width="0.9" fill="none" stroke-linecap="round" opacity=".9"/>`;
  const drop = (x: number, y: number, r = -18) =>
    `<path transform="translate(${x} ${y}) rotate(${r})" d="M0-3.2C1.6-.8 2.2.4 2.2 1.3a2.2 2.2 0 0 1-4.4 0c0-.9.6-2.1 2.2-4.5z" fill="url(#${uid}-dr)" stroke="#1e4f9c" stroke-width="0.5"/>`;
  const wind = `<path d="M2 21c4-2 7 1 11-1s5-3 8-1M4 25c3-1.5 6 .5 9-1" fill="none" stroke="#7d93ab" stroke-width="1.3" stroke-linecap="round"/>`;
  const sparkle = (x: number, y: number) =>
    `<path transform="translate(${x} ${y})" d="M0-2.4.6-.6 2.4 0 .6.6 0 2.4-.6.6-2.4 0-.6-.6z" fill="#fff6c2" stroke="#e8b400" stroke-width="0.3"/>`;
  const bolt = `<path d="M15 19 11.5 25h3.5l-2 5 6-7.5h-3.6l1.8-3.5z" fill="url(#${uid}-sun)" stroke="#c45f00" stroke-width="0.6" stroke-linejoin="round"/>`;
  const body: Record<Sky, string> = {
    sun: sun + cloud(false, 4, 9) + sparkle(6, 6),
    suncloud: sun + cloud(false, 1, 6) + drop(22, 26, -10) + sparkle(27, 4),
    cloud: cloud(true, 5, 0) + cloud(false, -1, 5) + sparkle(25, 5),
    showers: sun + cloud(false, 0, 5) + drop(10, 26) + drop(18, 28),
    wind: cloud(true, 2, 1) + cloud(false, -2, 4) + drop(12, 26) + drop(19, 27) + wind,
    rain: cloud(true, 3, -1) + cloud(false, -1, 3) + drop(8, 25) + drop(14, 28) + drop(20, 25) + drop(25, 28),
    storm: sun + cloud(true, 0, 3) + bolt + drop(8, 27) + drop(24, 27),
  };
  return `<svg viewBox="0 0 32 32" aria-hidden="true">${defs}${body[sky]}</svg>`;
}
