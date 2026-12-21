import { gsap } from 'gsap';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope, type SoundHandle } from '../../lib/sound';
import { drive, springEase } from '../overshoot/spring';
import { formatCount, readFormat, scaled, type CountFormat } from './format';
import './count-up.css';

export interface CountUpOptions {
  /** Seconds for one count. */
  duration: number;
  /** A GSAP ease for the count: fast then slowing to land is `expo.out`. */
  ease: string;
  /** Seconds between counters that start together. */
  stagger: number;
  /** `scroll`: count when they come into view. `manual`: when `play()` is called. */
  trigger: 'scroll' | 'manual';
  /** `roll`: the number counts up. `odometer`: each digit is a wheel that spins into place. */
  digits: 'roll' | 'odometer';
  /** Share of a counter that must be on screen before it starts. */
  threshold: number;
}

export const defaults: CountUpOptions = {
  duration: 2.2,
  ease: 'expo.out',
  stagger: 0.15,
  trigger: 'scroll',
  digits: 'roll',
  threshold: 0.6,
};

export interface CountUpInstance {
  /** Count every counter that hasn't counted yet. */
  play(): void;
  /** Count them all again from the start. */
  replay(): void;
  destroy(): void;
}

/** Line height of an odometer digit, in em (the CSS uses the same). */
const LH = 1.15;

interface Column {
  el: HTMLElement;
  strip: HTMLElement;
  /** Place: 0 for the last digit, 1 for the one before… */
  place: number;
  /** Continuous position in digits; the wheel shows pos mod 10. */
  pos: number;
  tween: gsap.core.Tween | null;
}

interface Counter {
  el: HTMLElement;
  stat: HTMLElement;
  final: HTMLSpanElement | null;
  visual: HTMLSpanElement | null;
  ring: SVGElement | null;
  format: CountFormat;
  from: number;
  to: number;
  max: number | null;
  shown: number;
  cols: Column[] | null;
  /** The formatted text the odometer was built for, with digits as 0, to know when to rebuild. */
  shape: string;
  live: { every: [number, number]; by: [number, number] } | null;
  state: 'waiting' | 'counting' | 'done';
  tween: gsap.core.Tween | null;
  liveCall: gsap.core.Tween | null;
  visible: boolean;
}

function pair(s: string | undefined, fallback: [number, number]): [number, number] {
  if (!s) return fallback;
  const [a, b] = s.split(',').map(Number);
  return [a, Number.isFinite(b) ? b : a];
}

const rand = ([a, b]: [number, number]) => a + Math.random() * (b - a);

/** The integer the odometer wheels show: the written number without its point. */
function wheelNumber(value: number, f: CountFormat): number {
  const { n, decimals } = scaled(value, f);
  return Math.round(Math.abs(n) * Math.pow(10, decimals));
}

/**
 * Counts every `[data-count]` inside `el` from `data-from` (default 0) up to `data-count`. The
 * element's own text is the final value, written by the server with `formatCount`, so it is what
 * screen readers and visitors without JS get. The counting is drawn in an `aria-hidden` copy on top.
 */
export function mount(el: HTMLElement, options: Partial<CountUpOptions> = {}): CountUpInstance {
  const opts = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const sound = soundScope();
  const odometer = opts.digits === 'odometer';
  let rolling: SoundHandle | null = null;
  let rollSpeed = 0;
  let level = 0;
  // The wheels' whirr: a fine ticking loop that follows how fast they turn, only while they turn.
  const meter = drive(() => {
    level += (Math.min(1, rollSpeed / 1.2) - level) * 0.25;
    rollSpeed = 0;
    if (level < 0.005) level = 0;
    rolling?.set({ gain: level * 0.35, rate: 0.7 + level * 0.6 });
    return level > 0;
  });
  let destroyed = false;

  const counters: Counter[] = [...el.querySelectorAll<HTMLElement>('[data-count]')].map((node) => {
    const d = node.dataset;
    const stat = (node.closest('.cu-stat') as HTMLElement | null) ?? node;
    return {
      el: node,
      stat,
      final: null,
      visual: null,
      ring: stat.querySelector<SVGElement>('.cu-ring-fill'),
      format: readFormat(node),
      from: Number(d.from ?? 0),
      to: Number(d.count),
      max: d.max != null ? Number(d.max) : null,
      shown: Number(d.count),
      cols: null,
      shape: '',
      live: d.liveBy ? { by: pair(d.liveBy, [1, 1]), every: pair(d.liveEvery, [2, 5]) } : null,
      state: 'waiting',
      tween: null,
      liveCall: null,
      visible: false,
    };
  });

  const text = (c: Counter, v: number) => formatCount(v, c.format);

  function setRing(c: Counter, v: number) {
    if (!c.ring || !c.max) return;
    const frac = Math.min(1, Math.max(0, v / c.max));
    c.ring.style.strokeDashoffset = String(1 - frac);
    // A round cap on an empty ring would still draw a dot.
    c.ring.style.opacity = frac > 0.002 ? '' : '0';
  }

  // ---- odometer wheels ----

  function buildWheels(c: Counter, value: number) {
    if (!c.visual) return;
    const s = text(c, value);
    c.visual.textContent = '';
    c.cols = [];
    c.shape = s.replace(/\d/g, '0');
    const digitsLeft = s.replace(/\D/g, '').length;
    let seen = 0;
    const n = wheelNumber(value, c.format);
    for (const ch of s) {
      if (!/\d/.test(ch)) {
        const span = document.createElement('span');
        span.className = 'cu-char';
        span.textContent = ch;
        c.visual.append(span);
        continue;
      }
      const place = digitsLeft - 1 - seen++;
      const col = document.createElement('span');
      col.className = 'cu-col';
      const strip = document.createElement('span');
      strip.className = 'cu-strip';
      strip.textContent = '01234567890';
      col.append(strip);
      c.visual.append(col);
      const pos = Math.floor(n / Math.pow(10, place)) % 10;
      const column: Column = { el: col, strip, place, pos, tween: null };
      drawColumn(column);
      c.cols.push(column);
    }
  }

  function drawColumn(col: Column) {
    const o = ((col.pos % 10) + 10) % 10;
    col.strip.style.transform = `translateY(${(-o * LH).toFixed(4)}em)`;
  }

  /** Spin each wheel up from zero to its digit: the last digit spins most, and each lands with a small overshoot. */
  function spinUp(c: Counter, delay: number, onDone: () => void) {
    const cols = c.cols ?? [];
    const n = wheelNumber(c.to, c.format);
    let left = cols.length;
    if (!left) return onDone();
    cols.forEach((col, i) => {
      const digit = Math.floor(n / Math.pow(10, col.place)) % 10;
      const turns = Math.max(1, 3 - col.place);
      const travel = turns * 10 + digit;
      // Overshoot by about a third of a digit, whatever the travel.
      const f = 0.35 / travel;
      const l = Math.log(f);
      const zeta = -l / Math.sqrt(Math.PI * Math.PI + l * l);
      const T = opts.duration * (0.55 + (0.45 * (i + 1)) / cols.length);
      const w0 = 4.2 / (zeta * T);
      const { ease, duration } = springEase({ stiffness: w0 * w0, damping: 2 * zeta * w0 });
      col.pos = 0;
      drawColumn(col);
      const proxy = { p: 0 };
      col.tween?.kill();
      col.tween = gsap.to(proxy, {
        p: travel,
        duration,
        ease,
        delay,
        onUpdate: () => {
          rollSpeed += Math.abs(proxy.p - col.pos);
          meter.wake();
          col.pos = proxy.p;
          drawColumn(col);
        },
        onComplete: () => {
          col.pos = digit;
          drawColumn(col);
          sound.play('teardown/needle-1', { gain: 0.09, rate: 1.3 + col.place * 0.05, vary: 0.05, throttle: 30 });
          if (--left === 0) onDone();
        },
      });
    });
  }

  /** Roll each wheel forward by however much its place changed, like a real odometer. */
  function rollTo(c: Counter, from: number, to: number) {
    const s = text(c, to);
    if (!c.cols || s.replace(/\d/g, '0') !== c.shape) {
      buildWheels(c, to);
      return;
    }
    const a = wheelNumber(from, c.format);
    const b = wheelNumber(to, c.format);
    const spring = springEase({ stiffness: 260, damping: 19 });
    for (const col of c.cols) {
      const p = Math.pow(10, col.place);
      const delta = Math.floor(b / p) - Math.floor(a / p);
      if (!delta) continue;
      const start = col.pos;
      const proxy = { p: start };
      col.tween?.kill();
      col.tween = gsap.to(proxy, {
        p: Math.round(start) + delta,
        duration: spring.duration,
        ease: spring.ease,
        onUpdate: () => {
          rollSpeed += Math.abs(proxy.p - col.pos);
          meter.wake();
          col.pos = proxy.p;
          drawColumn(col);
        },
        onComplete: () => {
          col.pos = ((Math.round(proxy.p) % 10) + 10) % 10;
          drawColumn(col);
        },
      });
    }
  }

  // ---- counting ----

  function prepare(c: Counter) {
    // Final text stays in the flow (it sizes the box and is what screen readers read);
    // the visible count is drawn in a copy on top.
    const final = document.createElement('span');
    final.className = 'cu-final';
    final.textContent = c.el.textContent ?? text(c, c.to);
    const visual = document.createElement('span');
    visual.className = 'cu-visual';
    visual.setAttribute('aria-hidden', 'true');
    c.el.textContent = '';
    c.el.append(final, visual);
    c.final = final;
    c.visual = visual;
    c.shown = c.from;
    if (odometer) buildWheels(c, c.to);
    show(c, c.from);
    setRing(c, c.from);
  }

  function show(c: Counter, v: number) {
    c.shown = v;
    if (!c.visual) return;
    if (odometer) {
      // Before the spin, every wheel reads zero.
      if (c.state === 'waiting') c.cols?.forEach((col) => ((col.pos = 0), drawColumn(col)));
      return;
    }
    c.visual.textContent = text(c, v);
  }

  let chimeAt = 0;
  function count(c: Counter, delay: number, last: boolean) {
    c.state = 'counting';
    c.tween?.kill();
    const landed = () => {
      c.state = 'done';
      c.shown = c.to;
      if (c.visual && !odometer) c.visual.textContent = text(c, c.to);
      setRing(c, c.to);
      if (last && performance.now() - chimeAt > 300) {
        chimeAt = performance.now();
        sound.play('antialgorithm/station-chime', { gain: 0.22, rate: 1.25, vary: 0.02, duration: 1.2, fadeOut: 0.5 });
      }
      startLive(c);
    };
    if (odometer) {
      spinUp(c, delay, landed);
      if (c.ring) {
        const proxy = { v: c.from };
        gsap.to(proxy, {
          v: c.to,
          duration: opts.duration,
          delay,
          ease: opts.ease,
          onUpdate: () => setRing(c, proxy.v),
        });
      }
      return;
    }
    const proxy = { v: c.from };
    let lastTick = 0;
    c.tween = gsap.to(proxy, {
      v: c.to,
      duration: opts.duration,
      ease: opts.ease,
      delay,
      onUpdate: () => {
        show(c, proxy.v);
        setRing(c, proxy.v);
        // A tick every twentieth of the way: quick at first, slowing as it lands.
        const step = Math.floor(((proxy.v - c.from) / (c.to - c.from || 1)) * 20);
        if (step > lastTick) {
          lastTick = step;
          sound.play(step % 2 ? 'anatomy/watch-tick' : 'anatomy/watch-tock', {
            gain: 0.2,
            rate: 0.9 + step * 0.02,
            vary: 0.03,
            throttle: 40,
          });
        }
      },
      onComplete: landed,
    });
  }

  function countAll(list: Counter[]) {
    list.forEach((c, i) => count(c, i * opts.stagger, i === list.length - 1));
  }

  // ---- live counters ----

  function startLive(c: Counter) {
    if (!c.live || !c.visible || destroyed) return;
    c.liveCall?.kill();
    c.liveCall = gsap.delayedCall(rand(c.live.every), () => {
      const by = Math.max(1, Math.round(rand(c.live!.by)));
      const before = c.to;
      c.to += by;
      if (c.final) c.final.textContent = text(c, c.to);
      else c.el.textContent = text(c, c.to);
      if (!reduced && c.visual) {
        if (odometer) rollTo(c, before, c.to);
        else {
          const proxy = { v: before };
          gsap.to(proxy, { v: c.to, duration: 0.6, ease: 'power2.out', onUpdate: () => show(c, proxy.v) });
        }
        setRing(c, c.to);
        sound.play('components/tick-2', { gain: 0.12, rate: 1.3, vary: 0.05 });
      }
      startLive(c);
    });
  }

  function stopLive(c: Counter) {
    c.liveCall?.kill();
    c.liveCall = null;
  }

  // ---- start ----

  let io: IntersectionObserver | null = null;
  let seen: IntersectionObserver | null = null;

  if (reduced) {
    // The final values are already there. Live counters still go up, without the roll.
    counters.forEach((c) => (c.state = 'done'));
  } else {
    counters.forEach(prepare);
    if (opts.trigger === 'scroll') {
      io = new IntersectionObserver(
        (entries) => {
          const entering = entries
            .filter((e) => e.isIntersecting)
            .map((e) => counters.find((c) => c.stat === e.target))
            .filter((c): c is Counter => !!c && c.state === 'waiting');
          entering.forEach((c) => io?.unobserve(c.stat));
          countAll(entering);
        },
        { threshold: opts.threshold },
      );
      counters.forEach((c) => io!.observe(c.stat));
    }
    if (odometer) rolling = sound.loop('factory/ticks', { gain: 0 });
  }

  // Live counters only tick while they're on screen.
  if (counters.some((c) => c.live)) {
    seen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const c = counters.find((k) => k.stat === e.target);
        if (!c) continue;
        c.visible = e.isIntersecting;
        if (c.visible && c.state === 'done' && !c.liveCall) startLive(c);
        else if (!c.visible) stopLive(c);
      }
    });
    counters.forEach((c) => c.live && seen!.observe(c.stat));
  }

  el.dataset.mounted = '';
  if (reduced) el.dataset.reduced = '';

  function reset(c: Counter) {
    c.tween?.kill();
    stopLive(c);
    c.cols?.forEach((col) => col.tween?.kill());
    c.state = 'waiting';
    show(c, c.from);
    setRing(c, c.from);
  }

  return {
    play() {
      if (reduced) return;
      countAll(counters.filter((c) => c.state === 'waiting'));
    },
    replay() {
      if (reduced) return;
      io?.disconnect();
      counters.forEach(reset);
      countAll(counters);
    },
    destroy() {
      destroyed = true;
      io?.disconnect();
      seen?.disconnect();
      meter.stop();
      sound.dispose();
      for (const c of counters) {
        c.tween?.kill();
        stopLive(c);
        c.cols?.forEach((col) => col.tween?.kill());
        c.el.textContent = text(c, c.to);
        if (c.ring) {
          c.ring.style.strokeDashoffset = c.max ? String(1 - Math.min(1, c.to / c.max)) : '';
          c.ring.style.opacity = '';
        }
      }
      delete el.dataset.reduced;
      delete el.dataset.mounted;
    },
  };
}
