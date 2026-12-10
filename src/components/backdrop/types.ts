/** A value an option can take. Colours are CSS hex strings. */
export type OptionValue = string | number | boolean;
export type Options = Record<string, OptionValue>;

/** How a kind is shown by default: CSS only, drawn once, or a live canvas. */
export type Tier = 'css' | 'once' | 'live';

/** One control in the playground's options panel. */
export type Control =
  | { key: string; label: string; type: 'color' }
  | { key: string; label: string; type: 'range'; min: number; max: number; step: number }
  | { key: string; label: string; type: 'select'; choices: readonly (readonly [value: string, label: string])[] }
  | { key: string; label: string; type: 'toggle' }
  | { key: string; label: string; type: 'source' };

/** Styles and markup a CSS-tier kind renders on the server, with no JavaScript. */
export interface CssLook {
  /** On the backdrop element itself. */
  root?: Record<string, string>;
  /** On the layer behind the content. */
  layer?: Record<string, string>;
  /** Markup inside the layer (SVG). */
  html?: string;
}

export interface KindDef {
  number: number;
  id: string;
  name: string;
  summary: string;
  /** How it's shown with the default options. */
  tier: Tier;
  /** The still is a seamless tile this many CSS pixels wide (option `tile`), repeated by CSS. */
  tiled?: boolean;
  defaults: Options;
  controls: Control[];
  /** A flat colour close to the average, shown before anything is drawn. */
  base(o: Options): string;
  /** A text colour that reads on it. */
  ink(o: Options): string;
  /** Where text reads best on it (the playground's sample goes there). Default bottom. */
  textAt?: 'top' | 'bottom';
  /** Busy backgrounds put text on a panel. */
  panel?(o: Options): boolean;
  /** CSS tier: what the server renders. */
  css?(o: Options, seed: number): CssLook;
  /** True when these options need a live canvas (motion or the pointer). */
  live?(o: Options): boolean;
  /** True when these options need the script at all (CSS kinds only need it for extras). */
  script?(o: Options): boolean;
  /** Filters: the option that names their source. */
  sourceKey?: string;
}

/** What a kind's code gets to draw with. */
export interface Env {
  /** Box size in CSS pixels. */
  width: number;
  height: number;
  /** Device pixels per CSS pixel to draw at. */
  dpr: number;
  seed: number;
  /** URLs of the named pictures (`picture:<name>` sources). */
  pictures: Record<string, string>;
  /** Draw a source (a picture or another kind) at this size, as a canvas or image. */
  source(spec: string, width: number, height: number): Promise<HTMLCanvasElement | HTMLImageElement>;
  /** For long CPU drawing: resolves on the next idle moment; throws once the backdrop is gone. */
  yield(): Promise<void>;
}

export interface LiveHandle {
  /** New options (same kind). Return false to have the backdrop remount instead. */
  update(o: Options): boolean;
  destroy(): void;
}

export interface LiveContext {
  /** The backdrop element (pointer events land here). */
  root: HTMLElement;
  /** The layer to draw into. */
  layer: HTMLElement;
  env: Env;
  /** Call when the first frame shows, or with an error when it can't. */
  ready(error?: unknown): void;
}

/** A kind's drawing code, loaded on demand. */
export interface KindImpl {
  /** A still: the whole box, or one tile for tiled kinds. */
  still(o: Options, env: Env): Promise<HTMLCanvasElement>;
  /** A live canvas, for options where the def says `live`. */
  live?(o: Options, ctx: LiveContext): LiveHandle;
}
