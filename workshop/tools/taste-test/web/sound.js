/** Two short loops, made from scratch and played only after a tap. Both last as long as a clip. */
export const LOOP = (60 / 140) * 16;

const RATE = 44100;
const note = (n) => 440 * 2 ** ((n - 69) / 12);

function kit(ctx) {
  const noise = ctx.createBuffer(1, RATE, RATE);
  const data = noise.getChannelData(0);
  let seed = 7;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 16807) % 2147483647;
    data[i] = (seed / 2147483647) * 2 - 1;
  }
  const out = ctx.createDynamicsCompressor();
  out.threshold.value = -14;
  out.ratio.value = 5;
  const master = ctx.createGain();
  out.connect(master).connect(ctx.destination);
  const env = (at, peak, attack, hold, to = out) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + hold);
    g.connect(to);
    return g;
  };
  const tone = (type, freq, at, long, to, detune = 0) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    o.detune.value = detune;
    o.connect(to);
    o.start(at);
    o.stop(at + long);
    return o;
  };
  const hiss = (at, long, type, freq, q, to) => {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    s.connect(f).connect(to);
    s.start(at, 0, long);
  };
  return { out, master, env, tone, hiss };
}

/** 140 beats a minute: heavy kick, growling bass and a metal bell line. */
function hard(ctx) {
  const { out, master, env, tone, hiss } = kit(ctx);
  master.gain.value = 0.8;
  const beat = 60 / 140;
  const crush = ctx.createWaveShaper();
  crush.curve = Float32Array.from({ length: 512 }, (_, i) => Math.tanh((i / 256 - 1) * 5));
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = 620;
  crush.connect(low).connect(out);
  const bass = [33, 33, 36, 31];
  const bells = [57, 0, 57, 60, 0, 57, 64, 0, 62, 0, 60, 57, 0, 55, 57, 0];
  for (let b = 0; b < 16; b++) {
    const at = b * beat;
    const kick = tone('sine', 150, at, 0.32, env(at, 1, 0.003, 0.28));
    kick.frequency.exponentialRampToValueAtTime(42, at + 0.11);
    hiss(at, 0.02, 'highpass', 2500, 0.7, env(at, 0.3, 0.001, 0.02));
    if (b % 2) {
      hiss(at, 0.16, 'bandpass', 1700, 0.8, env(at, 0.55, 0.002, 0.13));
      hiss(at + 0.012, 0.12, 'highpass', 3200, 0.7, env(at + 0.012, 0.25, 0.001, 0.09));
    }
    for (const half of [0, 0.5])
      hiss(at + half * beat, 0.05, 'highpass', 8200, 0.7, env(at + half * beat, half ? 0.24 : 0.12, 0.001, 0.045));
    for (const half of [0, 0.5]) {
      const f = note(bass[Math.floor(b / 4)]);
      tone(
        'sawtooth',
        f,
        at + half * beat,
        beat * 0.46,
        env(at + half * beat, half ? 0.4 : 0.22, 0.01, beat * 0.4, crush),
      );
    }
  }
  for (let i = 0; i < 32; i++) {
    const n = bells[i % 16];
    if (!n) continue;
    const at = (i * beat) / 2;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = note(n + 12) * 1.4;
    band.Q.value = 1.4;
    const g = env(at, 0.5, 0.002, 0.2);
    band.connect(g);
    tone('square', note(n + 12), at, 0.24, band);
    tone('square', note(n + 12) * 1.48, at, 0.24, band);
  }
}

/** 70 beats a minute: wide, soft chords with a slow plucked line over them. */
function dreamy(ctx) {
  const { out, master, env, tone, hiss } = kit(ctx);
  master.gain.value = 0.85;
  const beat = 60 / 70;
  const soft = ctx.createBiquadFilter();
  soft.type = 'lowpass';
  soft.frequency.setValueAtTime(700, 0);
  soft.frequency.linearRampToValueAtTime(1500, LOOP / 2);
  soft.frequency.linearRampToValueAtTime(700, LOOP);
  soft.connect(out);
  const echo = ctx.createDelay(2);
  echo.delayTime.value = beat * 0.75;
  const back = ctx.createGain();
  back.gain.value = 0.42;
  echo.connect(back).connect(echo);
  echo.connect(out);
  const chords = [
    [45, 57, 60, 64, 71],
    [41, 57, 60, 65, 72],
  ];
  // Each chord is also played a loop early, so its tail is already there when the loop starts again.
  for (const [i, chord] of chords.entries())
    for (const early of [0, -LOOP]) {
      const at = i * beat * 4 + early;
      const from = Math.max(0, at);
      const end = at + beat * 5.2;
      if (end <= 0.05) continue;
      const g = ctx.createGain();
      const level = (t) => 0.075 * Math.min(1, Math.max(0, (t - at) / 1.1)) * Math.min(1, Math.max(0, (end - t) / 1.4));
      for (let t = from; t <= Math.min(end, LOOP); t += 0.05) g.gain.setValueAtTime(level(t), t);
      g.connect(soft);
      for (const n of chord) for (const d of [-9, 0, 8]) tone('sawtooth', note(n), from, end - from, g, d);
      tone('sine', note(chord[0]), from, end - from, g);
    }
  const line = [76, 72, 69, 71, 77, 72, 69, 64];
  line.forEach((n, i) => {
    const at = i * beat;
    const g = env(at, 0.16, 0.012, 1.1);
    g.connect(echo);
    tone('sine', note(n), at, 1.3, g);
    tone('triangle', note(n + 12), at, 0.6, env(at, 0.03, 0.005, 0.4));
  });
  for (const b of [0, 4]) {
    const kick = tone('sine', 90, b * beat, 0.6, env(b * beat, 0.5, 0.01, 0.5));
    kick.frequency.exponentialRampToValueAtTime(40, b * beat + 0.2);
  }
  for (let b = 0; b < 8; b++) hiss(b * beat, 0.3, 'highpass', 6500, 0.5, env(b * beat, 0.02, 0.05, 0.22));
}

/** How loud each loop looks at a moment, for the little meter. Goes from 0 to 1. */
export function level(kind, t) {
  if (kind === 'hard') {
    const beat = (t * 140) / 60;
    const f = beat % 1;
    const h = (beat * 2) % 1;
    return Math.min(1, 0.95 * Math.exp(-f * 5) + 0.45 * Math.exp(-h * 7) + 0.12);
  }
  return 0.42 + 0.28 * Math.sin((t / LOOP) * Math.PI * 4) + 0.08 * Math.sin(t * 5);
}

let ctx = null;
const loops = {};
let now = null;

/** Starts a loop and says when, or stops whatever is playing. Call it from a tap. */
export async function play(kind) {
  stop();
  ctx ??= new AudioContext();
  const mine = (now = { stop() {} });
  await ctx.resume();
  loops[kind] ??= (async () => {
    const off = new OfflineAudioContext(2, Math.round(LOOP * RATE), RATE);
    ({ hard, dreamy })[kind](off);
    return off.startRendering();
  })();
  const buffer = await loops[kind];
  if (now !== mine) return false; // Something else was tapped while this was being made.
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const g = ctx.createGain();
  g.gain.value = 0.7;
  source.connect(g).connect(ctx.destination);
  source.start();
  now = {
    stop() {
      g.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
      source.stop(ctx.currentTime + 0.12);
    },
  };
  return true;
}
export function stop() {
  now?.stop();
  now = null;
}
