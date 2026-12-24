/**
 * What things sound like when they hit. Soft and hard hits are different recordings, not the same one louder.
 * Sound is off until the speaker button is tapped, like on the rest of the site.
 */
import { Vector3, type PerspectiveCamera } from 'three';
import { soundScope, type PlayOpts, type SoundHandle, type SoundScope, type VoiceOpts } from '../../lib/sound';
import { clamp } from './noise';

/** How many takes there are of each sound that has more than one. */
const TAKES: Record<string, number> = {
  'hit-soft': 3,
  'hit-mid': 3,
  'hit-hard': 4,
  creak: 3,
  land: 2,
  glass: 3,
  'panel-drop': 2,
  drum: 3,
  brick: 3,
  wood: 3,
  cone: 2,
  pin: 3,
  backfire: 3,
  'racket-soft': 3,
  'racket-hard': 3,
  'shot-smash': 3,
  'shot-clear': 3,
  'shot-drop': 3,
  'shot-drive': 3,
  'shot-lift': 3,
  'shot-net': 3,
  shoe: 3,
  swing: 2,
  'shuttle-floor': 2,
  'ball-floor': 2,
};

/** Everything here is recorded with room to spare. This brings it up to where you hear it on small speakers. */
const LOUD = 1.7;

const to = new Vector3();
const right = new Vector3();

export interface At extends PlayOpts {
  /** Where it happens. Left out: right here. */
  at?: Vector3;
  /** The distance at which it has halved. Default 14 m. */
  reach?: number;
}

export class Sounds {
  readonly scope: SoundScope = soundScope();
  private ear: PerspectiveCamera | null = null;
  private last = new Map<string, number>();

  /** Everything is heard from the camera. */
  listen(camera: PerspectiveCamera) {
    this.ear = camera;
  }

  /** How loud and how far to the side something at `at` is. */
  place(at: Vector3 | undefined, reach = 14) {
    if (!at || !this.ear) return { gain: 1, pan: 0 };
    to.copy(at).sub(this.ear.position);
    const far = to.length();
    right.setFromMatrixColumn(this.ear.matrixWorld, 0);
    return { gain: 1 / (1 + (far / reach) ** 1.4), pan: clamp(to.dot(right) / Math.max(far, 4), -1, 1) * 0.7 };
  }

  play(name: string, { at, reach, ...o }: At = {}) {
    const n = TAKES[name];
    let file = `physics/${name}`;
    if (n) {
      // Never the same take twice in a row.
      const was = this.last.get(name) ?? -1;
      const take = (was + 1 + Math.floor(Math.random() * (n - 1))) % n;
      this.last.set(name, take);
      file += `-${take + 1}`;
    }
    const p = this.place(at, reach);
    const gain = (o.gain ?? 1) * p.gain;
    if (gain < 0.012) return;
    this.scope.play(name.includes('/') ? name : file, { vary: 0.05, ...o, gain: gain * LOUD, pan: o.pan ?? p.pan });
  }

  /** A hit from 0 (a nudge) to 1 (as hard as it gets), with a soft, a middle and a hard recording. */
  hit(strength: number, at?: Vector3, family: [string, string, string] = ['hit-soft', 'hit-mid', 'hit-hard']) {
    const s = clamp(strength);
    const pick = s < 0.22 ? 0 : s < 0.55 ? 1 : 2;
    const name = family[pick];
    this.play(name, {
      at,
      gain: [0.25 + s * 2.2, 0.4 + s * 0.8, 0.5 + s * 0.55][pick],
      throttle: 60,
      reach: 10 + s * 22,
    });
  }

  loop(name: string, opts?: VoiceOpts): SoundHandle {
    const up = <T extends { gain?: number }>(o: T): T => (o.gain === undefined ? o : { ...o, gain: o.gain * LOUD });
    const h = this.scope.loop(name.includes('/') ? name : `physics/${name}`, opts && up(opts));
    const louder: SoundHandle = {
      set(o, ramp) {
        h.set(up(o), ramp);
        return louder;
      },
      stop: (fade) => h.stop(fade),
    };
    return louder;
  }

  dispose() {
    this.scope.dispose();
  }
}
