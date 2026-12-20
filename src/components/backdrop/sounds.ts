/**
 * Sound for the backgrounds, on top of the site's sound kit (src/lib/sound.ts, /sound/kit.js).
 *
 * Each kind has a quiet bed that fits it and, where it answers the pointer, a layer that follows how fast
 * the pointer moves: water swishes, paper rustles, a pencil scratches across the blueprint. Sound is off
 * until the visitor taps the site's speaker button; nothing loads or plays before that.
 *
 *   const sound = backdropSound(root, { kind: 'water-ripples', options, mode: 'on' });
 *   sound.update(options); // rain, wind, drift… change what you hear
 *   sound.setActive(true); // previews: the hovered card
 *   sound.destroy();
 *
 * `on` plays while the backdrop is on screen. `preview` plays at half the level and only while it's active
 * (the hovered or focused card) or, on touch screens, while it's the card nearest the middle of the screen.
 * Layers marked `live` play only while the background really moves (`data-mode="live"`), so a still
 * (reduced motion, no WebGL) makes no pointer sounds it isn't showing.
 */
import { onFrame } from '../../lib/loop';
import { onSoundChange, soundOn, soundScope, type FilterOpts, type SoundHandle } from '../../lib/sound';
import type { Options } from './types';

type Source = { file: string } | { noise: 'white' | 'pink' | 'brown' } | { tone: number; wave?: OscillatorType };

/** One layer that plays as long as the backdrop does. */
export interface Voice {
  src: Source;
  /** Level, or a level worked out from the options (0 mutes it). */
  gain: number | ((o: Options) => number);
  filter?: FilterOpts;
  /** 0: a steady bed. 1: silent until the pointer moves, loudest when it moves fast. In between: a bed that swells. */
  follow?: number;
  /** Playback rate with the pointer still, and at full speed. */
  rate?: [number, number];
  /** Filter frequency with the pointer still, and at full speed (a low-pass unless `filter` says otherwise). */
  sweep?: [number, number];
  /** A slow drift of the level, like gusts: 0–1. */
  sway?: number;
  pan?: number;
  /** Only while the background is moving and answering the pointer. */
  live?: boolean;
  /** Only with these options. */
  when?(o: Options): boolean;
}

/** One-shots: a take picked at random from `files`. */
export interface Shot {
  files: string[];
  gain: number;
  vary?: number;
  /** Least ms between two (default 45). */
  throttle?: number;
  live?: boolean;
  when?(o: Options): boolean;
}

export interface KindSound {
  /** What you hear, in a sentence. */
  note: string;
  voices: Voice[];
  /** On pointer down. */
  tap?: Shot;
  /** One every `every` pixels the pointer travels: tiles splitting, squares growing, pen dots. */
  ticks?: Shot & { every: number };
}

const lib = (name: string) => ({ file: `backgrounds/${name}` });
const on = (key: string) => (o: Options) => !!o[key];
const num = (o: Options, key: string) => Number(o[key]) || 0;

/** The pointer layer for kinds that redraw a picture (filters): a soft digital chatter that follows it. */
const chatter = (key: string, gain = 0.22): Voice => ({
  src: lib('data-chatter'),
  gain,
  follow: 1,
  rate: [0.85, 1.15],
  sweep: [1400, 5200],
  live: true,
  when: on(key),
});

/** A quiet room: the soft wind recording with everything above a low murmur taken off. */
const roomTone = (gain = 0.2): Voice => ({
  src: lib('wind'),
  gain,
  rate: [0.8, 0.8],
  filter: { type: 'lowpass', freq: 320 },
});

export const SOUNDS: Record<string, KindSound> = {
  'felt-texture': {
    note: 'A quiet room, and soft fabric brushing as the pointer moves over the felt.',
    voices: [roomTone()],
    ticks: { files: ['felt-1', 'felt-2', 'felt-3'], gain: 0.5, every: 90, vary: 0.1, throttle: 110 },
  },
  'fluted-glass': {
    note: 'A faint glassy ring; it brightens and swells as the pointer bends the ribs.',
    voices: [
      { src: lib('glass-ring'), gain: 0.16, sway: 0.3, filter: { type: 'lowpass', freq: 2600 } },
      {
        src: lib('glass-ring'),
        gain: 0.32,
        follow: 1,
        rate: [1.5, 1.62],
        sweep: [1800, 6000],
        live: true,
        when: on('pointer'),
      },
    ],
  },
  'thermal-gradients': {
    note: 'A low warm hum; moving the pointer adds heat with a soft crackle.',
    voices: [
      { src: lib('warm-hum'), gain: 0.3, sway: 0.2, filter: { type: 'lowpass', freq: 700 } },
      {
        src: lib('warm-hum'),
        gain: 0.18,
        follow: 1,
        rate: [1, 1.12],
        sweep: [500, 1600],
        live: true,
        when: on('pointer'),
      },
      { src: lib('fire-crackle'), gain: 0.4, follow: 1, sweep: [1200, 5000], live: true, when: on('pointer') },
    ],
  },
  'water-ripples': {
    note: 'Gentle lapping water; it swishes as the pointer drags through, a drip lands where you tap, and rain falls when it rains.',
    voices: [
      { src: lib('water-lap'), gain: (o) => 0.24 + 0.2 * num(o, 'drift'), sway: 0.2 },
      { src: lib('water-swish'), gain: 0.42, follow: 1, rate: [0.9, 1.15], sweep: [900, 4200], live: true },
      { src: lib('rain'), gain: 0.32, when: on('rain') },
    ],
    tap: { files: ['drip-1', 'drip-2', 'drip-3'], gain: 0.55, vary: 0.12, live: true },
  },
  'speckled-graphite': {
    note: 'A quiet room, and a graphite pencil grazing the surface as the pointer moves.',
    voices: [roomTone(0.16), { src: lib('pencil'), gain: 0.32, follow: 1, rate: [0.85, 1.1], sweep: [1200, 4800] }],
  },
  'single-hue-landscape': {
    note: 'Wind over the hills, with birds far off.',
    voices: [
      { src: lib('wind'), gain: 0.3, sway: 0.5, filter: { type: 'lowpass', freq: 1400 } },
      { src: lib('birds'), gain: 0.14, sway: 0.4 },
    ],
  },
  'blueprint-grid': {
    note: 'A quiet drawing office, and a pencil on paper as the pointer moves.',
    voices: [roomTone(0.16), { src: lib('pencil'), gain: 0.42, follow: 1, rate: [0.9, 1.12], sweep: [1600, 6000] }],
  },
  halftone: {
    note: 'A soft printing-press hum; with the pointer option on, small ticks as the dots grow under it.',
    voices: [{ src: lib('press-hum'), gain: 0.2, sway: 0.15, filter: { type: 'lowpass', freq: 1800 } }],
    ticks: {
      files: ['tick-1', 'tick-2', 'tick-3'],
      gain: 0.16,
      every: 26,
      vary: 0.15,
      live: true,
      when: on('pointer'),
    },
  },
  'grainy-gradient': {
    note: 'A soft film-grain hiss with the odd crackle, a little livelier when it drifts.',
    voices: [{ src: lib('film-grain'), gain: (o) => (0.1 + 0.3 * num(o, 'grain')) * (o.drift ? 1.25 : 1), sway: 0.15 }],
  },
  'grass-texture': {
    note: 'Crickets and a light breeze, stronger when the wind is on; the grass rustles where the pointer brushes it.',
    voices: [
      { src: lib('crickets'), gain: 0.16 },
      { src: lib('wind'), gain: (o) => (o.wind ? 0.3 : 0.12), sway: 0.6, filter: { type: 'lowpass', freq: 1100 } },
      { src: lib('grass-rustle'), gain: 0.5, follow: 1, rate: [0.9, 1.1], sweep: [1200, 6000] },
    ],
  },
  'dithered-image': {
    note: 'A very soft digital texture; it chatters as the pointer moves.',
    voices: [
      { src: lib('data-chatter'), gain: 0.1, filter: { type: 'lowpass', freq: 1500 } },
      { src: lib('data-chatter'), gain: 0.22, follow: 1, rate: [0.8, 1.05], sweep: [1500, 5000] },
    ],
  },
  'paper-texture': {
    note: 'A quiet room, and a sheet of paper rustling as the pointer moves.',
    voices: [roomTone()],
    ticks: { files: ['paper-1', 'paper-2', 'paper-3'], gain: 0.55, every: 120, vary: 0.08, throttle: 140 },
  },
  'contour-lines': {
    note: 'A quiet room with a breath of wind, and a pencil tracing lines as the pointer moves.',
    voices: [
      roomTone(0.16),
      {
        src: lib('wind'),
        gain: (o) => 0.06 + 0.12 * num(o, 'drift'),
        sway: 0.5,
        filter: { type: 'lowpass', freq: 900 },
      },
      { src: lib('pencil'), gain: 0.38, follow: 1, rate: [0.85, 1.05], sweep: [1400, 5200] },
    ],
  },
  'cloud-sky': {
    note: 'High wind, more of it with more cloud and drift; birds by day, crickets at dusk.',
    voices: [
      {
        src: lib('wind'),
        gain: (o) => 0.16 + 0.14 * num(o, 'cover') + 0.14 * num(o, 'drift'),
        sway: 0.6,
        filter: { type: 'lowpass', freq: 2200 },
      },
      { src: lib('birds'), gain: (o) => ({ day: 0.12, golden: 0.08 })[String(o.time)] ?? 0, sway: 0.4 },
      { src: lib('crickets'), gain: (o) => (String(o.time) === 'dusk' ? 0.12 : 0) },
    ],
  },
  'pixel-mosaic': {
    note: 'A very soft digital texture, and tiny clicks as tiles split under the pointer.',
    voices: [{ src: lib('data-chatter'), gain: 0.1, filter: { type: 'lowpass', freq: 1400 } }],
    ticks: { files: ['tick-1', 'tick-2', 'tick-3'], gain: 0.2, every: 30, vary: 0.2, live: true, when: on('pointer') },
  },
  'lens-distortion': {
    note: 'A faint glassy ring that rises and brightens as the lens follows the pointer.',
    voices: [
      { src: lib('glass-ring'), gain: 0.16, sway: 0.3, filter: { type: 'lowpass', freq: 2400 } },
      {
        src: lib('glass-ring'),
        gain: 0.34,
        follow: 1,
        rate: [1.18, 1.42],
        sweep: [1600, 6500],
        live: true,
        when: on('follow'),
      },
    ],
  },
  'stippled-gradient': {
    note: 'A quiet room, and the tap of a pen dotting the page as the pointer moves.',
    voices: [roomTone(0.16)],
    ticks: { files: ['pen-dot-1', 'pen-dot-2', 'pen-dot-3'], gain: 0.9, every: 22, vary: 0.12 },
  },
  'square-dot-grid': {
    note: 'A quiet room; with the pointer option on, soft ticks as the squares grow under it.',
    voices: [roomTone(0.16)],
    ticks: {
      files: ['tick-1', 'tick-2', 'tick-3'],
      gain: 0.18,
      every: 24,
      vary: 0.15,
      live: true,
      when: on('pointer'),
    },
  },
  'blurred-photo': {
    note: 'The out-of-focus place, softly: wind and birds, a far-off city, the sea, desert wind, or a shimmer for the mesh.',
    voices: [
      {
        src: lib('wind'),
        gain: (o) => ({ landscape: 0.2, dunes: 0.3 })[String(o.picture)] ?? 0,
        sway: 0.5,
        filter: { type: 'lowpass', freq: 1200 },
      },
      { src: lib('birds'), gain: (o) => (String(o.picture) === 'landscape' ? 0.1 : 0) },
      // A far-off city: a low rumble of air and a hum under it.
      {
        src: lib('wind'),
        gain: (o) => (String(o.picture) === 'city' ? 0.3 : 0),
        rate: [0.7, 0.7],
        filter: { type: 'lowpass', freq: 500 },
      },
      {
        src: lib('warm-hum'),
        gain: (o) => (String(o.picture) === 'city' ? 0.14 : 0),
        rate: [0.8, 0.8],
        filter: { type: 'lowpass', freq: 400 },
      },
      // The sea, far off: the stream slowed and darkened, rising and falling like swell.
      {
        src: lib('water-lap'),
        gain: (o) => (String(o.picture) === 'ocean' ? 0.4 : 0),
        rate: [0.6, 0.6],
        sway: 0.7,
        filter: { type: 'lowpass', freq: 900 },
      },
      { src: lib('shimmer'), gain: (o) => (String(o.picture) === 'mesh' ? 0.16 : 0), sway: 0.3 },
    ],
  },
  'iridescent-shapes': {
    note: 'A soft shimmer over a low glassy ring, livelier as the shapes turn faster.',
    voices: [
      { src: lib('shimmer'), gain: (o) => 0.1 + 0.2 * num(o, 'film') * Math.min(1, 0.4 + num(o, 'speed')), sway: 0.35 },
      { src: lib('glass-ring'), gain: 0.1, rate: [0.75, 0.75], filter: { type: 'lowpass', freq: 1600 }, sway: 0.25 },
    ],
  },
  'impressionist-painting': {
    note: 'A quiet studio, and a brush on canvas as the pointer moves.',
    voices: [roomTone(0.16), { src: lib('brush'), gain: 0.42, follow: 1, rate: [0.85, 1.1], sweep: [1000, 4600] }],
  },
  'ascii-art': {
    note: 'A faint terminal hum that flickers with the shimmer, and digital chatter where the pointer reveals the picture.',
    voices: [
      { src: lib('data-chatter'), gain: (o) => (o.shimmer ? 0.12 : 0.06), filter: { type: 'lowpass', freq: 1800 } },
      chatter('pointer', 0.24),
    ],
  },
};

/** Every file the backgrounds use, for credits and checks. */
export function soundFiles(): string[] {
  const names = new Set<string>();
  for (const s of Object.values(SOUNDS)) {
    for (const v of s.voices) if ('file' in v.src) names.add(v.src.file);
    for (const shot of [s.tap, s.ticks]) shot?.files.forEach((f) => names.add(`backgrounds/${f}`));
  }
  return [...names];
}

export interface BackdropSound {
  update(options: Options): void;
  setActive(active: boolean): void;
  destroy(): void;
}

const quiet: BackdropSound = { update() {}, setActive() {}, destroy() {} };

/** Pointer speed, in CSS px per second, that counts as about two-thirds of full. */
const FAST = 900;

export function backdropSound(
  root: HTMLElement,
  init: { kind: string; options: Options; mode: 'on' | 'preview' },
): BackdropSound {
  const spec = SOUNDS[init.kind];
  if (!spec || typeof window === 'undefined') return quiet;
  const scope = soundScope();
  const level = init.mode === 'preview' ? 0.5 : 1;
  const handles: (SoundHandle | null)[] = spec.voices.map(() => null);
  let opts = init.options;
  let inView = false;
  let active = init.mode === 'on';
  let centered = false;
  let stopFrame: (() => void) | null = null;
  let destroyed = false;
  // Pointer: distance travelled since the last frame, for ticks, and the eased speed.
  let last: { x: number; y: number } | null = null;
  let travel = 0;
  let tickTravel = 0;
  let speed = 0;
  let pan = 0;
  let clock = Math.random() * 100;

  const isLive = () => root.dataset.mode === 'live';
  const allowed = (shot: { live?: boolean; when?(o: Options): boolean }) =>
    (!shot.live || isLive()) && (!shot.when || shot.when(opts));

  const make = (v: Voice): SoundHandle => {
    const filter = v.filter ?? (v.sweep ? { type: 'lowpass' as BiquadFilterType, freq: v.sweep[0] } : undefined);
    const o = { gain: 0, pan: v.pan, filter, rate: v.rate?.[0] };
    if ('file' in v.src) return scope.loop(v.src.file, o);
    if ('noise' in v.src) return scope.noise({ ...o, color: v.src.noise });
    return scope.tone({ ...o, freq: v.src.tone, type: v.src.wave });
  };

  const onMove = (e: PointerEvent) => {
    const rect = root.getBoundingClientRect();
    pan = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1)) * 0.5;
    if (last) {
      const d = Math.hypot(e.clientX - last.x, e.clientY - last.y);
      // A jump (the pointer coming back in somewhere else) isn't movement.
      if (d < 400) {
        travel += d;
        tickTravel += d;
      }
    }
    last = { x: e.clientX, y: e.clientY };
  };
  const onLeave = () => {
    last = null;
  };
  const onDown = (e: PointerEvent) => {
    onMove(e);
    if (spec.tap && allowed(spec.tap))
      scope.play(
        spec.tap.files.map((f) => `backgrounds/${f}`),
        { gain: spec.tap.gain * level, vary: spec.tap.vary, varyGain: 0.2, pan, throttle: spec.tap.throttle ?? 60 },
      );
  };

  const frame = (_time: number, deltaMs: number) => {
    const dt = Math.min(deltaMs, 100) / 1000;
    clock += dt;
    const target = dt > 0 ? travel / dt : 0;
    travel = 0;
    speed += (target - speed) * (1 - Math.exp(-dt * (target > speed ? 12 : 3)));
    const s = 1 - Math.exp(-speed / FAST);
    const live = isLive();

    spec.voices.forEach((v, i) => {
      const allowedNow = (!v.live || live) && (!v.when || v.when(opts));
      const base = allowedNow ? (typeof v.gain === 'function' ? v.gain(opts) : v.gain) : 0;
      let h = handles[i];
      if (base <= 0) {
        if (h) h.stop(0.5);
        handles[i] = null;
        return;
      }
      if (!h) h = handles[i] = make(v);
      const follow = v.follow ?? 0;
      const sway = v.sway
        ? 1 + v.sway * (0.6 * Math.sin(clock * 0.23 + i * 1.7) + 0.4 * Math.sin(clock * 0.61 + i * 2.9))
        : 1;
      const set: Parameters<SoundHandle['set']>[0] = { gain: base * level * (1 - follow + follow * s) * sway };
      if (v.rate) set.rate = v.rate[0] + (v.rate[1] - v.rate[0]) * s;
      if (v.sweep) set.filter = { freq: v.sweep[0] + (v.sweep[1] - v.sweep[0]) * s };
      h.set(set, 0.1);
    });

    const ticks = spec.ticks;
    if (ticks && tickTravel >= ticks.every) {
      tickTravel = Math.min(tickTravel - ticks.every, ticks.every);
      if (allowed(ticks))
        scope.play(
          ticks.files.map((f) => `backgrounds/${f}`),
          {
            gain: ticks.gain * level * (0.6 + 0.4 * s),
            vary: ticks.vary,
            varyGain: 0.25,
            pan,
            throttle: ticks.throttle ?? 45,
          },
        );
    }
  };

  function start() {
    stopFrame = onFrame(frame);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointerleave', onLeave);
    const shots = [spec.tap, spec.ticks].flatMap((s) => s?.files ?? []);
    if (shots.length) scope.preload(shots.map((f) => `backgrounds/${f}`));
  }

  function stop() {
    stopFrame?.();
    stopFrame = null;
    root.removeEventListener('pointermove', onMove);
    root.removeEventListener('pointerdown', onDown);
    root.removeEventListener('pointerleave', onLeave);
    handles.forEach((h, i) => {
      h?.stop(0.5);
      handles[i] = null;
    });
    last = null;
    speed = travel = tickTravel = 0;
  }

  /** Play only while sound is on, the backdrop is on screen and (for previews) it's the one being looked at. */
  function sync() {
    const want = !destroyed && soundOn() && inView && (active || centered);
    if (want && !stopFrame) start();
    else if (!want && stopFrame) stop();
  }

  const seen = new IntersectionObserver(
    ([entry]) => {
      inView = entry.isIntersecting && entry.intersectionRatio >= 0.2;
      sync();
    },
    { threshold: [0, 0.2, 0.5] },
  );
  seen.observe(root);
  const offChange = onSoundChange(sync);
  const preview = init.mode === 'preview' && touchOnly() ? watchCentered(root, (c) => ((centered = c), sync())) : null;

  return {
    update(next) {
      opts = next;
    },
    setActive(next) {
      if (init.mode !== 'preview') return;
      active = next;
      sync();
    },
    destroy() {
      destroyed = true;
      seen.disconnect();
      offChange();
      preview?.();
      stop();
      scope.dispose();
    },
  };
}

// ---- touch screens: with no hover, the preview nearest the middle of the screen plays -------------------

const touchOnly = () => typeof matchMedia !== 'undefined' && matchMedia('(hover: none)').matches;

const centeredWatch = new Map<HTMLElement, (centered: boolean) => void>();
let queued = 0;
let current: HTMLElement | null = null;

function pickCentered() {
  queued = 0;
  const mid = innerHeight / 2;
  let best: HTMLElement | null = null;
  let bestDistance = Infinity;
  for (const el of centeredWatch.keys()) {
    const r = el.getBoundingClientRect();
    const shown = (Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / Math.max(1, r.height);
    if (shown < 0.8) continue;
    const d = Math.abs((r.top + r.bottom) / 2 - mid);
    if (d < bestDistance) {
      bestDistance = d;
      best = el;
    }
  }
  if (best === current) return;
  if (current) centeredWatch.get(current)?.(false);
  current = best;
  if (best) centeredWatch.get(best)?.(true);
}

const queuePick = () => {
  if (!queued) queued = requestAnimationFrame(pickCentered);
};

function watchCentered(el: HTMLElement, cb: (centered: boolean) => void) {
  if (centeredWatch.size === 0) {
    addEventListener('scroll', queuePick, { passive: true });
    addEventListener('resize', queuePick);
  }
  centeredWatch.set(el, cb);
  queuePick();
  return () => {
    centeredWatch.delete(el);
    if (current === el) current = null;
    if (centeredWatch.size === 0) {
      removeEventListener('scroll', queuePick);
      removeEventListener('resize', queuePick);
      cancelAnimationFrame(queued);
      queued = 0;
    } else queuePick();
  };
}
