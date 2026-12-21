import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { onFrame } from '../../lib/loop';
import { onInView } from '../../lib/in-view';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope, type SoundScope } from '../../lib/sound';
import './parallax.css';

gsap.registerPlugin(ScrollTrigger);

export type ParallaxKind = 'scroll' | 'pointer' | 'speeds' | 'strip';

export interface ParallaxOptions {
  kind: ParallaxKind;
  /**
   * How far a depth-1 layer moves. scroll: a share of the stage height over the whole scroll.
   * strip: a share of the stage width. pointer: pixels each way. speeds: a multiplier on every data-speed.
   */
  strength: number;
  /** pointer: how far the card tilts at its edge, in degrees. */
  tilt: number;
}

export const defaults: Record<ParallaxKind, ParallaxOptions> = {
  scroll: { kind: 'scroll', strength: 0.6, tilt: 0 },
  strip: { kind: 'strip', strength: 0.5, tilt: 0 },
  pointer: { kind: 'pointer', strength: 22, tilt: 9 },
  speeds: { kind: 'speeds', strength: 1, tilt: 0 },
};

export interface ParallaxInstance {
  readonly kind: ParallaxKind;
  destroy(): void;
}

interface Layer {
  node: HTMLElement;
  depth: number;
  drift: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function readLayers(root: Element): Layer[] {
  return [...root.querySelectorAll<HTMLElement>('.px-layer')].map((node) => ({
    node,
    depth: parseFloat(node.dataset.depth ?? '0') || 0,
    drift: parseFloat(node.dataset.drift ?? '0') || 0,
  }));
}

/**
 * Wakes a frame callback while something changes, and lets it sleep once things have been
 * still for a moment, so nothing runs while the page is idle.
 */
function wakeLoop(tick: (dt: number) => boolean) {
  let stop: (() => void) | null = null;
  let still = 0;
  const sleep = () => {
    stop?.();
    stop = null;
  };
  const wake = () => {
    still = 0;
    if (stop) return;
    stop = onFrame((_t, deltaMs) => {
      const dt = clamp(deltaMs, 1, 64) / 1000;
      if (tick(dt)) still = 0;
      else if ((still += dt) > 0.5) sleep();
    });
  };
  return { wake, sleep };
}

/**
 * Expects (the React wrapper renders it):
 *   scroll:  <section class="px px--scroll">  <div class="px-stage"> .px-layer[data-depth]…  (tall, sticky stage)
 *   strip:   <div class="px px--strip">       <div class="px-stage"> .px-layer[data-depth]…
 *   pointer: <div class="px px--pointer">     <div class="px-card" tabindex="0"> .px-layer[data-depth]… .px-glare
 *   speeds:  <div class="px px--speeds">      any elements with data-speed (and data-drift)
 */
export function mount(el: HTMLElement, options: Partial<ParallaxOptions> = {}): ParallaxInstance {
  const kind: ParallaxKind = options.kind && defaults[options.kind] ? options.kind : 'scroll';
  const opts: ParallaxOptions = { ...defaults[kind], ...strip(options), kind };
  const reduced = prefersReducedMotion();
  const sound = soundScope();
  el.dataset.tier = reduced ? 'static' : 'live';

  const run = { scroll: scrollLayers, strip: scrollLayers, pointer: pointerTilt, speeds: speeds }[kind];
  const cleanup = run(el, opts, reduced, sound);
  el.dataset.mounted = '';

  return {
    kind,
    destroy() {
      cleanup();
      sound.dispose();
      delete el.dataset.tier;
      delete el.dataset.mounted;
    },
  };
}

function strip<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

// ---- scroll (tall sticky hero) and strip (sideways as it passes) ------------------------------

function scrollLayers(el: HTMLElement, opts: ParallaxOptions, reduced: boolean, sound: SoundScope): () => void {
  const stage = el.querySelector<HTMLElement>('.px-stage') ?? el;
  const layers = readLayers(stage);
  const wings = [...stage.querySelectorAll<SVGPathElement>('.px-wing')].map((node) => ({
    node,
    offset: parseFloat(node.dataset.flap ?? '0') || 0,
  }));
  const sideways = opts.kind === 'strip';
  let w = stage.clientWidth;
  let h = stage.clientHeight;
  let drawn = NaN;
  let visible = false;
  let speed = 0; // smoothed, 0–1

  // Sound. The hero: birds near the top that fade as you go down into the valley, and wind
  // that grows darker and stronger. The strip: rushing air with the scroll speed and a swish
  // each time a pole goes past.
  const birds = sideways ? null : sound.loop('backgrounds/birds', { gain: 0 });
  const wind = sideways
    ? sound.loop('components/air-loop', { gain: 0, filter: { type: 'lowpass', freq: 600, q: 0.7 } })
    : sound.loop('backgrounds/wind', { gain: 0, filter: { type: 'lowpass', freq: 2400, q: 0.5 } });
  const beatLayer = layers.find((l) => l.node.dataset.beat);
  let lastBeat = NaN;

  function setSound(p: number) {
    if (!visible) {
      birds?.set({ gain: 0 }, 0.3);
      wind.set({ gain: 0 }, 0.3);
      return;
    }
    if (sideways) {
      wind.set({ gain: 0.1 + 0.8 * speed, rate: 0.85 + 0.5 * speed, filter: { freq: 700 + 2600 * speed } }, 0.08);
    } else {
      birds?.set({ gain: 0.34 * Math.pow(1 - p, 1.6), rate: 1 }, 0.15);
      wind.set(
        {
          gain: 0.12 + 0.2 * p + 0.3 * speed,
          rate: 0.92 + 0.15 * speed,
          filter: { freq: 2600 - 1900 * p + 1800 * speed },
        },
        0.12,
      );
    }
  }

  function beatSound(p: number) {
    if (!beatLayer || reduced) return;
    // Where the poles are, in units of the gap between two of them.
    const svg = beatLayer.node.querySelector('svg');
    const vb = svg?.viewBox.baseVal;
    if (!svg || !vb || !vb.width) return;
    const scale = Math.max(svg.clientWidth / vb.width, svg.clientHeight / vb.height);
    const gap = parseFloat(beatLayer.node.dataset.beat!) * scale;
    const shift = p * w * opts.strength * beatLayer.depth;
    const beat = Math.floor((shift + w / 2) / gap);
    if (!Number.isNaN(lastBeat) && beat !== lastBeat && speed > 0.04)
      sound.play(['components/swish-1', 'components/swish-2', 'components/swish-3'], {
        gain: 0.08 + 0.4 * speed,
        rate: 0.8 + 0.4 * speed,
        vary: 0.06,
        throttle: 70,
      });
    lastBeat = beat;
  }

  function apply(p: number) {
    drawn = p;
    if (reduced) return;
    const travel = (sideways ? w : h) * opts.strength;
    for (const l of layers) {
      const move = -p * travel * l.depth;
      const x = sideways ? move : p * w * l.drift;
      const y = sideways ? 0 : move;
      l.node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
    // Birds flap as you scroll.
    for (const wing of wings) wing.node.style.transform = `scaleY(${Math.cos(p * 70 + wing.offset).toFixed(3)})`;
  }

  const loop = wakeLoop((dt) => {
    const p = trigger.progress;
    const v = clamp(Math.abs(trigger.getVelocity()) / 2600, 0, 1);
    speed += (v - speed) * (1 - Math.exp(-dt * (v > speed ? 10 : 3)));
    const changed = p !== drawn;
    if (changed) apply(p);
    beatSound(p);
    setSound(p);
    el.dataset.progress = p.toFixed(3);
    return changed || speed > 0.01;
  });

  const trigger = ScrollTrigger.create({
    trigger: el,
    start: sideways ? 'top bottom' : 'top top',
    end: sideways ? 'bottom top' : 'bottom bottom',
    onUpdate: () => loop.wake(),
    onRefresh: () => {
      w = stage.clientWidth;
      h = stage.clientHeight;
      drawn = NaN;
      loop.wake();
    },
  });

  const ro = new ResizeObserver(() => {
    w = stage.clientWidth;
    h = stage.clientHeight;
    drawn = NaN;
    loop.wake();
  });
  ro.observe(stage);
  const stopView = onInView(
    el,
    (v) => {
      visible = v;
      setSound(trigger.progress);
      if (v) loop.wake();
    },
    { rootMargin: '10% 0px' },
  );
  apply(trigger.progress);

  return () => {
    trigger.kill();
    loop.sleep();
    ro.disconnect();
    stopView();
    for (const l of layers) l.node.style.removeProperty('transform');
    for (const wing of wings) wing.node.style.removeProperty('transform');
    delete el.dataset.progress;
  };
}

// ---- pointer: a card that tilts, its layers sliding by depth -----------------------------------

function pointerTilt(el: HTMLElement, opts: ParallaxOptions, reduced: boolean, sound: SoundScope): () => void {
  const card = el.querySelector<HTMLElement>('.px-card') ?? el;
  const layers = readLayers(card);
  const glare = card.querySelector<HTMLElement>('.px-glare');
  const cur = { x: 0, y: 0 };
  const target = { x: 0, y: 0 };
  let hovering = false;
  let touchId: number | null = null;

  // Sound: crickets by the lake while you're looking at it, panned with the tilt, and a breath
  // of wind when it turns quickly.
  const crickets = sound.loop('backgrounds/crickets', { gain: 0, filter: { type: 'highpass', freq: 1500, q: 0.5 } });
  const breeze = sound.loop('backgrounds/wind', { gain: 0, filter: { type: 'lowpass', freq: 900, q: 0.5 } });
  let visible = false;

  function apply() {
    // Reduced motion: the card and its layers stay still.
    if (reduced) {
      el.dataset.tilt = '0.00 0.00';
      return;
    }
    card.style.transform = `rotateX(${(-cur.y * opts.tilt).toFixed(2)}deg) rotateY(${(cur.x * opts.tilt).toFixed(2)}deg)`;
    for (const l of layers) {
      const k = -opts.strength * l.depth;
      l.node.style.transform = `translate3d(${(cur.x * k).toFixed(2)}px, ${(cur.y * k).toFixed(2)}px, 0)`;
    }
    if (glare) glare.style.transform = `translate3d(${(cur.x * 30).toFixed(1)}%, ${(cur.y * 30).toFixed(1)}%, 0)`;
    el.dataset.tilt = `${cur.x.toFixed(2)} ${cur.y.toFixed(2)}`;
  }

  const loop = wakeLoop((dt) => {
    const px = cur.x;
    const py = cur.y;
    const k = 1 - Math.exp(-dt * 7);
    cur.x += (target.x - cur.x) * k;
    cur.y += (target.y - cur.y) * k;
    if (Math.abs(target.x - cur.x) < 0.0005 && Math.abs(target.y - cur.y) < 0.0005) {
      cur.x = target.x;
      cur.y = target.y;
    }
    apply();
    const turn = clamp(Math.hypot(cur.x - px, cur.y - py) / dt / 3, 0, 1);
    const near = visible ? 1 : 0;
    crickets.set({ gain: near * (hovering || touchId !== null ? 0.2 : 0.08), pan: cur.x * 0.7 }, 0.25);
    breeze.set({ gain: near * turn * 0.3, pan: cur.x * 0.5 }, 0.08);
    return cur.x !== target.x || cur.y !== target.y || turn > 0.01;
  });

  function aim(e: PointerEvent) {
    if (reduced) return;
    const r = card.getBoundingClientRect();
    target.x = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
    target.y = clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1, 1);
    loop.wake();
  }
  function release() {
    target.x = 0;
    target.y = 0;
    loop.wake();
  }

  const onEnter = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    hovering = true;
    aim(e);
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' || e.pointerId === touchId) aim(e);
  };
  const onLeave = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    hovering = false;
    release();
  };
  // Touch: press and drag to look around. Sideways drags stay with the card; up and down still scroll.
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' || !e.isPrimary) return;
    touchId = e.pointerId;
    aim(e);
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerId !== touchId) return;
    touchId = null;
    release();
  };
  const onKey = (e: KeyboardEvent) => {
    const step = 0.34;
    const keys: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (keys[e.key] && !reduced) {
      e.preventDefault();
      target.x = clamp(target.x + keys[e.key][0], -1, 1);
      target.y = clamp(target.y + keys[e.key][1], -1, 1);
      loop.wake();
    } else if (e.key === 'Escape' || e.key === 'Home') {
      release();
    }
  };
  const onBlur = () => release();

  card.addEventListener('pointerenter', onEnter);
  card.addEventListener('pointermove', onMove);
  card.addEventListener('pointerleave', onLeave);
  card.addEventListener('pointerdown', onDown);
  card.addEventListener('pointerup', onUp);
  card.addEventListener('pointercancel', onUp);
  card.addEventListener('keydown', onKey);
  card.addEventListener('blur', onBlur);
  const stopView = onInView(el, (v) => {
    visible = v;
    if (!v) {
      crickets.set({ gain: 0 }, 0.3);
      breeze.set({ gain: 0 }, 0.3);
    } else {
      crickets.set({ gain: 0.08 }, 0.6);
    }
  });
  apply();

  return () => {
    loop.sleep();
    stopView();
    card.removeEventListener('pointerenter', onEnter);
    card.removeEventListener('pointermove', onMove);
    card.removeEventListener('pointerleave', onLeave);
    card.removeEventListener('pointerdown', onDown);
    card.removeEventListener('pointerup', onUp);
    card.removeEventListener('pointercancel', onUp);
    card.removeEventListener('keydown', onKey);
    card.removeEventListener('blur', onBlur);
    card.style.removeProperty('transform');
    glare?.style.removeProperty('transform');
    for (const l of layers) l.node.style.removeProperty('transform');
    delete el.dataset.tilt;
  };
}

// ---- speeds: any element moves at its own data-speed as the page scrolls ------------------------

function speeds(el: HTMLElement, opts: ParallaxOptions, reduced: boolean, sound: SoundScope): () => void {
  const items = [...el.querySelectorAll<HTMLElement>('[data-speed], [data-drift]')].map((node) => ({
    node,
    speed: parseFloat(node.dataset.speed ?? '1'),
    drift: parseFloat(node.dataset.drift ?? '0') || 0,
    center: 0,
    /** How far it may move before it would leave the section. */
    min: -Infinity,
    max: Infinity,
    /** Scales its movement down if it hasn't room to move the full amount while on screen. */
    k: 1,
  }));
  let drawnY = NaN;
  let visible = false;
  let speed = 0;
  let lastY = window.scrollY;

  // Sound: a soft rush of air that follows the scroll speed while the words slide past.
  const air = sound.loop('components/air-loop', { gain: 0, filter: { type: 'lowpass', freq: 700, q: 0.6 } });

  function measure() {
    // Where each item sits with no offset, in page coordinates.
    const y = window.scrollY;
    for (const it of items) it.node.style.transform = '';
    const box = el.getBoundingClientRect();
    for (const it of items) {
      const r = it.node.getBoundingClientRect();
      it.center = r.top + y + r.height / 2;
      it.min = Math.min(0, box.top - r.top);
      it.max = Math.max(0, box.bottom - r.bottom);
      // While it's on screen it moves up to half a screen × (speed − 1) either way. If the
      // section hasn't that much room, it moves less, rather than stopping at the edge.
      const need = (window.innerHeight / 2) * Math.abs(it.speed - 1) * opts.strength;
      it.k = need > 0 ? Math.min(1, Math.min(-it.min, it.max) / need) : 1;
    }
    drawnY = NaN;
    apply(window.scrollY);
  }

  function apply(scrollY: number) {
    drawnY = scrollY;
    if (reduced) return;
    const mid = scrollY + window.innerHeight / 2;
    for (const it of items) {
      const d = it.center - mid;
      const y = clamp(d * (it.speed - 1) * opts.strength * it.k, it.min, it.max);
      const x = d * it.drift * opts.strength;
      it.node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
  }

  const loop = wakeLoop((dt) => {
    const y = window.scrollY;
    const v = clamp(Math.abs(y - lastY) / dt / 2600, 0, 1);
    lastY = y;
    speed += (v - speed) * (1 - Math.exp(-dt * (v > speed ? 10 : 3)));
    const changed = y !== drawnY;
    if (changed) apply(y);
    air.set(
      {
        gain: visible && speed > 0.02 ? 0.26 * speed : 0,
        rate: 0.9 + 0.4 * speed,
        filter: { freq: 600 + 2400 * speed },
      },
      0.08,
    );
    return changed || speed > 0.01;
  });

  const trigger = ScrollTrigger.create({
    trigger: el,
    start: 'top bottom',
    end: 'bottom top',
    onUpdate: () => loop.wake(),
    onRefresh: () => measure(),
  });
  const ro = new ResizeObserver(() => measure());
  ro.observe(el);
  const stopView = onInView(
    el,
    (v) => {
      visible = v;
      if (!v) air.set({ gain: 0 }, 0.2);
    },
    { rootMargin: '10% 0px' },
  );
  measure();

  return () => {
    trigger.kill();
    loop.sleep();
    ro.disconnect();
    stopView();
    for (const it of items) it.node.style.removeProperty('transform');
  };
}
