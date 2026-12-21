/**
 * Number formatting for count-up, the same on the server (the final value in the HTML) and in
 * the browser (every step of the count), so they always match. No locale lookup, on purpose:
 * the separators are whatever you pass.
 */
export interface CountFormat {
  /** Digits after the point. Default 0 (1 for compact). */
  decimals?: number;
  /** `compact` writes 12,400 as 12.4k and 3,200,000 as 3.2M. `percent` adds a % sign. */
  style?: 'plain' | 'compact' | 'percent';
  /** After the number, e.g. ' km'. */
  unit?: string;
  /** Before the number, e.g. '+'. */
  prefix?: string;
  /** Thousands separator. Default ','. */
  separator?: string;
  /** Decimal point. Default '.'. */
  point?: string;
  /** Minimum digits before the point, filled with zeros (for odometers). */
  pad?: number;
}

const TIERS = ['', 'k', 'M', 'B', 'T'];

/** Which compact tier a value is in: 0 for under 1,000, 1 for thousands (k), 2 for millions (M)… */
export function compactTier(value: number): number {
  let tier = 0;
  let v = Math.abs(value);
  while (v >= 999.95 && tier < TIERS.length - 1) {
    v /= 1000;
    tier++;
  }
  return tier;
}

/** The number part as it will be written, before separators: the value, scaled for compact. */
export function scaled(value: number, f: CountFormat = {}): { n: number; decimals: number; suffix: string } {
  if (f.style === 'compact') {
    const tier = compactTier(value);
    return {
      n: value / Math.pow(1000, tier),
      decimals: tier === 0 ? 0 : (f.decimals ?? 1),
      suffix: TIERS[tier],
    };
  }
  return { n: value, decimals: f.decimals ?? 0, suffix: '' };
}

export function formatCount(value: number, f: CountFormat = {}): string {
  const { n, decimals, suffix } = scaled(value, f);
  const sep = f.separator ?? ',';
  const point = f.point ?? '.';
  const fixed = Math.abs(n).toFixed(decimals);
  let [int, frac] = fixed.split('.');
  if (f.pad && int.length < f.pad) int = int.padStart(f.pad, '0');
  int = int.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  const sign = n < 0 && Number(fixed) !== 0 ? '−' : '';
  const unit = f.style === 'percent' ? (f.unit ?? '%') : (f.unit ?? '');
  return `${f.prefix ?? ''}${sign}${int}${frac ? point + frac : ''}${suffix}${unit}`;
}

/** The data attributes that carry a format to the browser. */
export function formatAttrs(f: CountFormat): Record<string, string> {
  const attrs: Record<string, string> = {};
  if (f.decimals != null) attrs['data-decimals'] = String(f.decimals);
  if (f.style) attrs['data-style'] = f.style;
  if (f.unit != null) attrs['data-unit'] = f.unit;
  if (f.prefix != null) attrs['data-prefix'] = f.prefix;
  if (f.separator != null) attrs['data-separator'] = f.separator;
  if (f.point != null) attrs['data-point'] = f.point;
  if (f.pad != null) attrs['data-pad'] = String(f.pad);
  return attrs;
}

/** Read a format back from an element's data attributes. */
export function readFormat(el: HTMLElement): CountFormat {
  const d = el.dataset;
  return {
    decimals: d.decimals != null ? Number(d.decimals) : undefined,
    style: d.style as CountFormat['style'],
    unit: d.unit,
    prefix: d.prefix,
    separator: d.separator,
    point: d.point,
    pad: d.pad != null ? Number(d.pad) : undefined,
  };
}
