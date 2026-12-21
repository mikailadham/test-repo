import { gsap } from 'gsap';
import { onFrame } from '../../lib/loop';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import { PALETTES, SEASONS, groundY, type Palette, type Season } from './seasons';
import './season-swap.css';

export interface SeasonSwapOptions {
  /** `tabs`, `scroll` (the year passes as you scroll the section) or `card` (hover or tap for the next). */
  mode: 'tabs' | 'scroll' | 'card';
  /** The season it opens on (tabs and card). */
  start: Season;
  /** Seconds for one season to change into the next. */
  duration: number;
  /** How many petals, leaves and flakes: 1 = normal, 0 = none. */
  particles: number;
  /** Seconds the falling snow takes to settle fully on the roof and the ground. */
  settle: number;
}

export const defaults: SeasonSwapOptions = {
  mode: 'tabs',
  start: 'spring',
  duration: 1.6,
  particles: 1,
  settle: 5,
};

export interface SeasonSwapInstance {
  readonly season: Season;
  /** Change to a season (tabs and card). */
  set(season: Season): void;
  destroy(): void;
}

// ---- Values: every palette entry as numbers, so any two can be blended ----------------------

const KEYS = Object.keys(PALETTES.spring);
const COLOUR = KEYS.map((k) => typeof PALETTES.spring[k] === 'string');
type Values = number[][];

function hex(h: string) {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toValues = (p: Palette): Values =>
  KEYS.map((k) => (typeof p[k] === 'string' ? hex(p[k] as string) : [p[k] as number]));
const SEASON_VALUES = SEASONS.map((s) => toValues(PALETTES[s]));
const blend = (a: Values, b: Values, t: number): Values => a.map((va, i) => va.map((x, j) => x + (b[i][j] - x) * t));
const W = SEASONS.map((s) => KEYS.indexOf(`w-${s}`));
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---- Particles ------------------------------------------------------------------------------

const Kind = { Petal: 0, Leaf: 1, Snow: 2, Firefly: 3, Mote: 4 } as const;
type Kind = (typeof Kind)[keyof typeof Kind];

interface Particle {
  kind: Kind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  size: number;
  phase: number;
  age: number;
  /** Where it comes to rest (an offset below the ground line), and for how long it has. */
  land: number;
  landed: number;
  /** 0–1: out of season, it fades away wherever it is. */
  gone: number;
  color: string;
}

/** The season each kind belongs to. */
const SEASON_OF = [0, 2, 3, 1, 1];

const PETALS = ['#f6b3c8', '#ffd9e4', '#f9c5d5'];
const LEAVES = ['#e2792f', '#c64a2a', '#f2b53e', '#d9a23a'];

function glowSprite() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,200,1)');
    grad.addColorStop(0.15, 'rgba(230,255,120,0.9)');
    grad.addColorStop(0.45, 'rgba(200,255,90,0.25)');
    grad.addColorStop(1, 'rgba(200,255,90,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  return c;
}

/**
 * Expects (as SeasonSwap.tsx renders it):
 *   <div class="ss" data-mode="tabs|scroll|card" data-season="spring">   ← el
 *     … <div class="ss-stage"><svg class="ss-scene">…</svg></div>
 *     tabs:   <fieldset class="ss-tabs"> radios with value="spring" …
 *     scroll: <div class="ss-track"><div class="ss-sticky">… <span class="ss-month"> <span class="ss-year-fill">
 *     card:   <button class="ss-card">
 * Everything in the scene is coloured by CSS variables; this sets them.
 */
export function mount(el: HTMLElement, options: Partial<SeasonSwapOptions> = {}): SeasonSwapInstance {
  const opts: SeasonSwapOptions = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const mode = opts.mode;
  const stage = el.querySelector<HTMLElement>('.ss-stage');
  if (!stage) throw new Error('season-swap: expected a .ss-stage');
  if (reduced) el.dataset.motion = 'reduced';

  let season: Season = (el.dataset.season as Season) || opts.start;
  if (!SEASONS.includes(season)) season = 'spring';
  let current: Values = SEASON_VALUES[SEASONS.indexOf(season)].map((a) => a.slice());
  let snow = season === 'winter' ? 1 : 0;
  const written: string[] = [];
  let writtenSnow = '';

  /** Write the blended values to the CSS variables the scene is coloured with. */
  function apply() {
    KEYS.forEach((k, i) => {
      const a = current[i];
      const s = COLOUR[i] ? `rgb(${Math.round(a[0])} ${Math.round(a[1])} ${Math.round(a[2])})` : a[0].toFixed(3);
      if (s !== written[i]) {
        written[i] = s;
        el.style.setProperty(`--ss-${k}`, s);
      }
    });
    if (reduced) snow = weight(3);
    const s = snow.toFixed(3);
    if (s !== writtenSnow) {
      writtenSnow = s;
      el.style.setProperty('--ss-snow', s);
    }
  }
  const weight = (i: number) => current[W[i]][0];

  // ---- Sound: an ambience for each season, crossfading with the scene ----------------------
  const sound = soundScope();
  const ambience = [
    [sound.loop('backgrounds/birds', { gain: 0 })],
    [
      sound.loop('visualize/cicadas', { gain: 0, filter: { type: 'lowpass', freq: 5000 } }),
      sound.loop('backgrounds/crickets', { gain: 0 }),
    ],
    [
      sound.loop('backgrounds/wind', { gain: 0 }),
      sound.loop('backgrounds/grass-rustle', { gain: 0, filter: { type: 'highpass', freq: 500 } }),
    ],
    [sound.loop('visualize/wind-loop', { gain: 0, filter: { type: 'lowpass', freq: 520, q: 0.8 } })],
  ];
  const levels = [[0.3], [0.12, 0.2], [0.2, 0.14], [0.34]];
  let audible = 0;
  let audibleTarget = 0;
  function updateSound(dt: number) {
    audible += (audibleTarget - audible) * (1 - Math.exp(-dt / 0.5));
    if (Math.abs(audible - audibleTarget) < 0.01) audible = audibleTarget;
    ambience.forEach((voices, s) => {
      const w = weight(s) * audible;
      voices.forEach((voice, k) => voice.set({ gain: w * levels[s][k] }));
    });
  }
  /** Card: the ambience plays while it's in use. With reduced motion there's no loop to fade it. */
  function setAudible(on: boolean) {
    audibleTarget = on ? 1 : 0;
    if (reduced) {
      audible = audibleTarget;
      updateSound(1);
    }
  }
  const swish = (gain = 0.16) =>
    sound.play(['components/swish-1', 'components/swish-2', 'components/swish-3'], {
      gain,
      rate: 0.8,
      vary: 0.08,
      throttle: 120,
    });

  // ---- Changing season (tabs and card) -----------------------------------------------------
  let tween: gsap.core.Tween | null = null;
  let activeUntil = 0; // card: keep the particles going a while after a change
  let clock = 0;

  function set(next: Season, quiet = false) {
    if (!SEASONS.includes(next) || next === season) return;
    season = next;
    el.dataset.season = next;
    for (const radio of radios) radio.checked = radio.value === next;
    const from = current.map((a) => a.slice());
    const to = SEASON_VALUES[SEASONS.indexOf(next)];
    const state = { p: 0 };
    tween?.kill();
    tween = gsap.to(state, {
      p: 1,
      duration: reduced ? 0.25 : opts.duration,
      ease: reduced ? 'none' : 'power2.inOut',
      onUpdate() {
        current = blend(from, to, state.p);
        apply();
        if (reduced) updateSound(1);
      },
    });
    activeUntil = clock + opts.duration + 4;
    if (!quiet) swish();
    kick();
  }

  // Tabs: the radios (arrow keys move between them natively).
  const radios = [...el.querySelectorAll<HTMLInputElement>('.ss-tabs input[type="radio"]')];
  const onRadio = (e: Event) => {
    if (mode !== 'tabs') return;
    const radio = e.currentTarget as HTMLInputElement;
    if (radio.checked) set(radio.value as Season);
  };
  radios.forEach((r) => {
    r.addEventListener('change', onRadio);
    r.checked = r.value === season;
  });

  // Card: hover (mouse) or tap/click for the next season, arrow keys either way.
  const button = mode === 'card' ? el.querySelector<HTMLButtonElement>('.ss-card') : null;
  let hovering = false;
  let hoveredAt = -Infinity;
  const step = (by: number) => set(SEASONS[(SEASONS.indexOf(season) + by + 4) % 4]);
  const onEnter = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    hovering = true;
    hoveredAt = performance.now();
    setAudible(true);
    step(1);
  };
  const onLeave = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    hovering = false;
    if (reduced) setAudible(false);
    kick();
  };
  const onClick = (e: MouseEvent) => {
    // The hover has just changed it: a click straight after doesn't skip one more.
    if (e.detail > 0 && performance.now() - hoveredAt < 700) return;
    setAudible(true);
    step(1);
  };
  const onKey = (e: KeyboardEvent) => {
    const by =
      e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    setAudible(true);
    step(by);
  };
  if (button) {
    button.addEventListener('pointerenter', onEnter);
    button.addEventListener('pointerleave', onLeave);
    button.addEventListener('click', onClick);
    button.addEventListener('keydown', onKey);
  }

  // Scroll: the year passes as the section scrolls by.
  const track = mode === 'scroll' ? el.querySelector<HTMLElement>('.ss-track') : null;
  const monthEl = el.querySelector<HTMLElement>('.ss-month');
  const fillEl = el.querySelector<HTMLElement>('.ss-year-fill');
  const MONTHS = [
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
    'January',
    'February',
  ];
  let monthWritten = '';
  function scrollProgress() {
    if (!track) return 0;
    const rect = track.getBoundingClientRect();
    const run = Math.max(1, rect.height - window.innerHeight);
    return Math.min(1, Math.max(0, -rect.top / run));
  }
  function followScroll() {
    const p = scrollProgress();
    const pos = Math.min(3, Math.max(0, p * 4 - 0.5));
    const nearest = SEASONS[Math.round(pos)];
    if (reduced) {
      set(nearest, true);
    } else {
      const i = Math.min(2, Math.floor(pos));
      current = blend(SEASON_VALUES[i], SEASON_VALUES[i + 1], smooth(0.15, 0.85, pos - i));
      snow = smooth(0.35, 0.95, weight(3));
      if (nearest !== season) {
        season = nearest;
        el.dataset.season = nearest;
        swish(0.08);
      }
      apply();
    }
    const month = MONTHS[Math.min(11, Math.floor(p * 12))];
    if (monthEl && month !== monthWritten) monthEl.textContent = monthWritten = month;
    fillEl?.style.setProperty('transform', `scaleX(${p.toFixed(4)})`);
  }
  const onScroll = () => followScroll();
  if (track && reduced) window.addEventListener('scroll', onScroll, { passive: true });

  // ---- Particles ---------------------------------------------------------------------------
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let sprite: HTMLCanvasElement | null = null;
  const particles: Particle[] = [];
  const spawnDebt = [0, 0, 0, 0, 0];
  let cw = 0;
  let ch = 0;
  let dpr = 1;
  let density = opts.particles;

  if (!reduced && opts.particles > 0) {
    canvas = document.createElement('canvas');
    canvas.className = 'ss-particles';
    canvas.setAttribute('aria-hidden', 'true');
    stage.append(canvas);
    ctx = canvas.getContext('2d');
    sprite = glowSprite();
  }

  function resize() {
    if (!canvas) return;
    const rect = stage!.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cw = rect.width;
    ch = rect.height;
    canvas.width = Math.max(1, Math.round(cw * dpr));
    canvas.height = Math.max(1, Math.round(ch * dpr));
    // Fewer particles in a small card.
    density = opts.particles * Math.min(1, Math.max(0.3, (cw * ch) / (900 * 560)));
  }
  const ro = new ResizeObserver(() => resize());
  ro.observe(stage);

  const rand = (a: number, b: number) => a + Math.random() * (b - a);

  function spawn(kind: Kind) {
    const p: Particle = {
      kind,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      rot: rand(0, Math.PI * 2),
      vr: rand(-2, 2),
      size: 1,
      phase: rand(0, Math.PI * 2),
      age: 0,
      land: rand(2, 70),
      landed: -1,
      gone: 0,
      color: '#fff',
    };
    if (kind === Kind.Petal || kind === Kind.Leaf) {
      // From the canopy, now and then from off to the left on the breeze.
      const fromTree = Math.random() < 0.8;
      p.x = fromTree ? rand(180, 330) : rand(-30, 120);
      p.y = fromTree ? rand(150, 260) : rand(-10, 120);
      p.vx = rand(8, 26);
      p.vy = kind === Kind.Leaf ? rand(30, 48) : rand(22, 34);
      p.size = kind === Kind.Leaf ? rand(4.5, 7) : rand(2.6, 4);
      p.color =
        kind === Kind.Leaf
          ? LEAVES[Math.floor(Math.random() * LEAVES.length)]
          : PETALS[Math.floor(Math.random() * PETALS.length)];
    } else if (kind === Kind.Snow) {
      p.x = rand(-40, 820);
      p.y = rand(-20, -4);
      p.size = rand(1, 3.2);
      p.vy = 22 + p.size * 10 + rand(-4, 4);
      p.vx = rand(-4, 8);
      p.land = rand(2, 80);
    } else if (kind === Kind.Firefly) {
      p.x = rand(30, 770);
      p.y = rand(300, 470);
      p.vx = rand(-12, 12);
      p.vy = rand(-8, 8);
      p.size = rand(5, 9);
    } else {
      p.x = rand(0, 800);
      p.y = rand(330, 480);
      p.vx = rand(-3, 3);
      p.vy = rand(-10, -4);
      p.size = rand(0.8, 1.6);
    }
    particles.push(p);
  }

  function stepParticles(dt: number) {
    const w = [0, 1, 2, 3].map(weight);
    // [kind, weight, per second, most at once]
    const rates: [Kind, number, number, number][] = [
      [Kind.Petal, w[0], 7, 80],
      [Kind.Leaf, w[2], 6, 70],
      [Kind.Snow, w[3], 55, 520],
      [Kind.Mote, w[1], 4, 40],
    ];
    const spawning = mode !== 'card' || hovering || clock < activeUntil;
    for (const [kind, wt, rate, max] of rates) {
      if (!spawning || wt < 0.05) continue;
      spawnDebt[kind] += rate * wt * density * dt;
      const have = particles.reduce((n, q) => n + (q.kind === kind ? 1 : 0), 0);
      while (spawnDebt[kind] >= 1) {
        spawnDebt[kind] -= 1;
        if (have < max * density + 4) spawn(kind);
      }
    }
    // Fireflies: a steady number at dusk, fading with the season.
    const flies = particles.reduce((n, q) => n + (q.kind === Kind.Firefly ? 1 : 0), 0);
    if (spawning && w[1] > 0.3 && flies < Math.round(24 * density * w[1])) spawn(Kind.Firefly);

    // Snow settles while it falls, and melts away once winter is over.
    if (mode !== 'scroll') {
      if (w[3] > 0.5) snow = Math.min(1, snow + dt / opts.settle);
      else snow = Math.max(0, snow - dt / 2);
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      if (w[SEASON_OF[p.kind]] < 0.2) p.gone = Math.min(1, p.gone + dt / 1.2);
      // A card at rest: whatever is still in the air fades away, so the loop can stop.
      else if (!spawning) p.gone = Math.min(1, p.gone + dt / (p.kind === Kind.Firefly ? 1.5 : 2.5));
      let dead = p.gone >= 1;
      if (p.kind === Kind.Firefly) {
        p.vx += rand(-40, 40) * dt;
        p.vy += rand(-30, 30) * dt;
        p.vx = Math.max(-18, Math.min(18, p.vx));
        p.vy = Math.max(-12, Math.min(12, p.vy));
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.y < 290 || p.y > 480) p.vy *= -1;
        if (p.x < 10 || p.x > 790) p.vx *= -1;
        dead ||= w[1] < 0.02;
      } else if (p.kind === Kind.Mote) {
        p.x += (p.vx + Math.sin(p.phase + p.age) * 4) * dt;
        p.y += p.vy * dt;
        dead ||= p.age > 7 || p.y < 250;
      } else if (p.landed >= 0) {
        p.landed += dt;
        dead ||= p.landed > (p.kind === Kind.Snow ? 0.7 : 2.8);
      } else {
        const sway = p.kind === Kind.Snow ? 10 : p.kind === Kind.Leaf ? 26 : 16;
        p.x += (p.vx + Math.sin(p.phase + p.age * 1.8) * sway) * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        if (p.y >= groundY(p.x) + p.land) p.landed = 0;
        dead ||= p.x > 840 || p.x < -60;
      }
      if (dead) particles.splice(i, 1);
    }
  }

  function draw() {
    if (!ctx || !canvas) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!particles.length) return;
    // Cover the stage the way the SVG does (preserveAspectRatio="xMidYMid slice").
    const s = Math.max(cw / 800, ch / 500);
    const ox = (cw - 800 * s) / 2;
    const oy = (ch - 500 * s) / 2;
    const base = new DOMMatrix([dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oy]);
    for (const p of particles) {
      const fade =
        (p.landed >= 0 ? 1 - p.landed / (p.kind === Kind.Snow ? 0.7 : 2.8) : Math.min(1, p.age * 3)) * (1 - p.gone);
      if (p.kind === Kind.Snow) {
        ctx.setTransform(base);
        ctx.globalAlpha = 0.9 * fade;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === Kind.Firefly) {
        const glow = Math.pow(0.5 + 0.5 * Math.sin(p.phase + p.age * 2.3), 3);
        ctx.setTransform(base);
        ctx.globalAlpha = glow * Math.min(1, p.age) * weight(1) * (1 - p.gone);
        if (sprite) ctx.drawImage(sprite, p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
      } else if (p.kind === Kind.Mote) {
        ctx.setTransform(base);
        ctx.globalAlpha = 0.35 * Math.min(1, p.age) * Math.max(0, 1 - p.age / 7) * weight(1) * (1 - p.gone);
        ctx.fillStyle = '#ffe2a8';
        ctx.fillRect(p.x, p.y, p.size, p.size);
      } else {
        const flip = p.landed >= 0 ? 0.6 : Math.cos(p.phase + p.age * (p.kind === Kind.Leaf ? 3.1 : 2.2));
        ctx.setTransform(
          base
            .translate(p.x, p.y)
            .rotate((p.rot * 180) / Math.PI)
            .scale(1, 0.25 + 0.75 * Math.abs(flip)),
        );
        ctx.globalAlpha = fade;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        if (p.kind === Kind.Leaf) {
          const r = p.size;
          ctx.moveTo(-r, 0);
          ctx.quadraticCurveTo(0, -r * 0.75, r, 0);
          ctx.quadraticCurveTo(0, r * 0.75, -r, 0);
        } else {
          ctx.ellipse(0, 0, p.size * 1.25, p.size * 0.8, 0, 0, Math.PI * 2);
        }
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---- The loop: while on screen (a card only while it's busy) ----------------------------
  let visible = false;
  let stopLoop: (() => void) | null = null;

  function needsLoop() {
    // Fading the ambience in or out (also just after it has gone off screen).
    if (audible !== audibleTarget) return true;
    if (!visible || reduced) return false;
    if (mode === 'card') return hovering || clock < activeUntil || particles.length > 0;
    return true;
  }

  function kick() {
    if (stopLoop || !needsLoop()) return;
    stopLoop = onFrame(tick);
    el.dataset.running = '';
  }

  function tick(_t: number, deltaMs: number) {
    const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
    clock += dt;
    if (mode === 'card' && !hovering && clock > activeUntil) audibleTarget = 0;
    if (visible) {
      if (mode === 'scroll') followScroll();
      if (canvas) {
        stepParticles(dt);
        draw();
      }
    }
    if (mode !== 'scroll') apply();
    updateSound(dt);
    if (!needsLoop()) {
      stopLoop?.();
      stopLoop = null;
      delete el.dataset.running;
      draw();
    }
  }

  const io = new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting;
      if (mode !== 'card') audibleTarget = entry.intersectionRatio >= 0.35 ? 1 : 0;
      else if (!visible) audibleTarget = 0;
      if (reduced) {
        audible = audibleTarget;
        updateSound(1);
      }
      if (visible) {
        resize();
        if (mode === 'scroll') followScroll();
      }
      kick();
    },
    { threshold: [0, 0.35] },
  );
  io.observe(mode === 'scroll' ? (el.querySelector('.ss-sticky') ?? el) : stage);

  apply();
  if (mode === 'scroll') followScroll();
  el.dataset.mounted = '';

  return {
    get season() {
      return season;
    },
    set: (s: Season) => set(s),
    destroy() {
      stopLoop?.();
      stopLoop = null;
      delete el.dataset.running;
      tween?.kill();
      io.disconnect();
      ro.disconnect();
      window.removeEventListener('scroll', onScroll);
      radios.forEach((r) => r.removeEventListener('change', onRadio));
      if (button) {
        button.removeEventListener('pointerenter', onEnter);
        button.removeEventListener('pointerleave', onLeave);
        button.removeEventListener('click', onClick);
        button.removeEventListener('keydown', onKey);
      }
      sound.dispose();
      canvas?.remove();
      particles.length = 0;
      for (const k of KEYS) el.style.removeProperty(`--ss-${k}`);
      el.style.removeProperty('--ss-snow');
      fillEl?.style.removeProperty('transform');
      delete el.dataset.motion;
      delete el.dataset.mounted;
    },
  };
}
