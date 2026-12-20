/**
 * Sound for the site's own components, on top of the kit at /sound/kit.js (loaded by Base.astro).
 *
 *   const s = soundScope();
 *   s.play('components/page-turn', { gain: 0.6, vary: 0.05 });
 *   const hum = s.loop('components/tunnel-hum', { gain: 0 });
 *   hum.set({ gain: speed * 0.5 });
 *   // in the component's cleanup:
 *   s.dispose();
 *
 * Sound is off until the visitor taps the speaker button, which shows while a scope is alive.
 * Every call is safe while sound is off: loops wait, one-shots are skipped.
 */

export interface FilterOpts {
  type?: BiquadFilterType;
  freq?: number;
  q?: number;
}

export interface VoiceOpts {
  gain?: number;
  rate?: number;
  pan?: number;
  filter?: FilterOpts;
  randomStart?: boolean;
}

export interface PlayOpts {
  gain?: number;
  rate?: number;
  pan?: number;
  detune?: number;
  /** Random rate change, e.g. 0.05 for ±5%. */
  vary?: number;
  /** Random gain change, e.g. 0.2 for ±20%. */
  varyGain?: number;
  /** Minimum ms between two plays of the same sound. */
  throttle?: number;
  delay?: number;
  offset?: number;
  duration?: number;
  fadeOut?: number;
  filter?: FilterOpts;
}

export interface SoundHandle {
  set(
    o: { gain?: number; rate?: number; pan?: number; freq?: number; filter?: FilterOpts },
    ramp?: number,
  ): SoundHandle;
  stop(fade?: number): void;
}

export interface EngineSample {
  name: string;
  /** The rpm the recording was made at. */
  rpm: number;
  gain?: number;
}

export interface EngineOpts {
  samples: EngineSample[];
  rpm?: number;
  load?: number;
  gain?: number;
  minRate?: number;
  maxRate?: number;
  loadFilter?: number;
}

export interface EngineHandle {
  set(o: { rpm?: number; load?: number; gain?: number }, ramp?: number): EngineHandle;
  stop(fade?: number): void;
}

export interface SoundScope {
  loop(name: string, opts?: VoiceOpts): SoundHandle;
  noise(opts?: VoiceOpts & { color?: 'white' | 'pink' | 'brown' }): SoundHandle;
  tone(opts?: VoiceOpts & { freq?: number; type?: OscillatorType }): SoundHandle;
  play(name: string | string[], opts?: PlayOpts): SoundHandle;
  engine(opts: EngineOpts): EngineHandle;
  preload(names: string | string[]): void;
  dispose(): void;
}

interface LabSoundApi {
  readonly on: boolean;
  isOn(): boolean;
  setOn(on: boolean): void;
  toggle(): void;
  onChange(fn: (on: boolean) => void): () => void;
  scope(): SoundScope;
}

declare global {
  interface Window {
    LabSound?: LabSoundApi;
  }
}

const quiet: SoundHandle = {
  set() {
    return quiet;
  },
  stop() {},
};
const quietEngine: EngineHandle = {
  set() {
    return quietEngine;
  },
  stop() {},
};

/** A scope that does nothing, for pages where the kit isn't loaded (tests, prerender). */
const stub: SoundScope = {
  loop: () => quiet,
  noise: () => quiet,
  tone: () => quiet,
  play: () => quiet,
  engine: () => quietEngine,
  preload() {},
  dispose() {},
};

export function soundScope(): SoundScope {
  return typeof window !== 'undefined' && window.LabSound ? window.LabSound.scope() : stub;
}

export function soundOn(): boolean {
  return typeof window !== 'undefined' && !!window.LabSound?.on;
}

export function onSoundChange(fn: (on: boolean) => void): () => void {
  return typeof window !== 'undefined' && window.LabSound ? window.LabSound.onChange(fn) : () => {};
}
