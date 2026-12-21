import type { PlayOpts, SoundScope } from '../../../lib/sound';

/**
 * The small UI sounds laws 11–20 share. All are reused from other groups (credited in their own files in
 * public/sound/credits/). Both sides of a law play the same cue for the same action.
 */
export const CUES = {
  /** A button press. */
  click: { files: ['seecode/ui-click'], opts: { gain: 0.5, vary: 0.05, throttle: 40 } },
  /** Something ticked, picked or checked. */
  tick: { files: ['components/tick-1', 'components/tick-2'], opts: { gain: 0.55, vary: 0.06, throttle: 30 } },
  /** Unticked. */
  untick: { files: ['components/tick-2'], opts: { gain: 0.35, rate: 0.82, throttle: 30 } },
  /** A switch flipped. */
  toggle: { files: ['ai-studio/ui-toggle'], opts: { gain: 0.3, vary: 0.04, throttle: 40 } },
  /** A task finished. */
  confirm: { files: ['visualize/confirm'], opts: { gain: 0.42 } },
  /** A menu, list or panel opening and closing. */
  open: { files: ['seecode/ui-open'], opts: { gain: 0.32, throttle: 80 } },
  close: { files: ['seecode/ui-close'], opts: { gain: 0.28, throttle: 80 } },
  /** Moving to the next or previous screen or step. */
  step: {
    files: ['components/swish-1', 'components/swish-2', 'components/swish-3'],
    opts: { gain: 0.2, vary: 0.05, throttle: 80 },
  },
  /** A key typed into a field. */
  key: {
    files: ['components/key-1', 'components/key-2', 'components/key-3', 'components/key-4', 'components/key-5'],
    opts: { gain: 0.12, vary: 0.08, varyGain: 0.25, throttle: 35 },
  },
  /** Something was missing or wrong. */
  nope: { files: ['tinycharts/ui-narrow'], opts: { gain: 0.32, throttle: 200 } },
  /** A small moment of delight (the warm ending in peak-end). */
  delight: { files: ['tools/swell'], opts: { gain: 0.3 } },
  /** A slider moving through its values. */
  detent: { files: ['seecode/rotary-detent'], opts: { gain: 0.3, vary: 0.05, throttle: 45 } },
} satisfies Record<string, { files: string[]; opts: PlayOpts }>;

export type Cue = keyof typeof CUES;
export type Play = (cue: Cue, opts?: PlayOpts) => void;

export function cuePlayer(sound: SoundScope): Play {
  return (cue, opts) => {
    const c = CUES[cue];
    sound.play(c.files, { ...c.opts, ...opts });
  };
}
