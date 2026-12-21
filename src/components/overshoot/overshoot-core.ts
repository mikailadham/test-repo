import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope, type SoundScope } from '../../lib/sound';
import { describe, graphData, gx, gy, position, type GraphData } from './graph';
import { Spring, criticalDamping, dampingRatio, drive, type SpringConfig } from './spring';
import './overshoot.css';

export type OvershootKind = 'toggle' | 'tabs' | 'drawer' | 'drag' | 'graph';

export interface OvershootOptions {
  /** Spring stiffness: higher is faster. */
  stiffness: number;
  /** Spring damping: lower overshoots more. Critical damping (no overshoot) is 2√stiffness. */
  damping: number;
}

export const defaults: OvershootOptions = { stiffness: 380, damping: 17 };

export interface OvershootInstance {
  destroy(): void;
}

/** Reduced motion: critically damped and quick, so nothing goes past where it's heading. */
const QUICK: SpringConfig = { stiffness: 900, damping: criticalDamping(900) };

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/** Calls `onPeak` each time a spring turns round past its target (how far past, in the spring's units). */
function peakWatch(onPeak: (amount: number) => void) {
  let last = 0;
  return (s: Spring) => {
    const v = s.velocity;
    if (v !== 0 && last !== 0 && Math.sign(v) !== Math.sign(last)) onPeak(Math.abs(s.value - s.target));
    last = v;
  };
}

type Mounter = (el: HTMLElement, cfg: SpringConfig, sound: SoundScope, reduced: boolean) => () => void;

// ---- toggle switches: the knob runs past the end and springs back, squashing as it goes ----

const toggle: Mounter = (el, cfg, sound) => {
  const items = [...el.querySelectorAll<HTMLButtonElement>('.os-switch')].map((btn) => {
    const knob = btn.querySelector<HTMLElement>('.os-knob')!;
    const track = btn.querySelector<HTMLElement>('.os-track')!;
    const on = btn.getAttribute('aria-checked') === 'true';
    const spring = new Spring(on ? 1 : 0, cfg, 0.0005);
    const watch = peakWatch((amount) => {
      if (amount > 0.02)
        sound.play('ai-studio/boing', {
          gain: Math.min(0.22, amount * 1.6),
          rate: 2.1,
          vary: 0.05,
          duration: 0.25,
          fadeOut: 0.1,
        });
    });
    return { btn, knob, track, spring, watch, travel: 0 };
  });
  type Item = (typeof items)[number];

  function measure(it: Item) {
    it.travel = it.track.clientWidth - it.knob.offsetWidth - 2 * it.knob.offsetLeft;
  }

  function render(it: Item) {
    const px = it.spring.value * it.travel;
    const speed = Math.abs(it.spring.velocity * it.travel);
    const stretch = Math.min(0.32, speed / 2600);
    it.knob.style.transform = `translateX(${px.toFixed(2)}px) scale(${(1 + stretch).toFixed(3)}, ${(1 - stretch * 0.55).toFixed(3)})`;
    it.btn.style.setProperty('--os-p', clamp(it.spring.value).toFixed(3));
  }

  const run = drive((dt) => {
    let moving = false;
    for (const it of items) {
      if (it.spring.step(dt)) moving = true;
      it.watch(it.spring);
      render(it);
    }
    return moving;
  });

  const onClick = (e: MouseEvent) => {
    const it = items.find((i) => i.btn === (e.target as Element).closest('.os-switch'));
    if (!it) return;
    const on = it.btn.getAttribute('aria-checked') !== 'true';
    it.btn.setAttribute('aria-checked', String(on));
    it.spring.target = on ? 1 : 0;
    sound.play('anatomy/switch-on', { gain: 0.3, rate: on ? 1.1 : 0.95, vary: 0.03 });
    run.wake();
  };

  const ro = new ResizeObserver(() => items.forEach((it) => (measure(it), render(it))));
  items.forEach((it) => {
    measure(it);
    render(it);
    ro.observe(it.track);
  });
  el.addEventListener('click', onClick);
  return () => {
    run.stop();
    ro.disconnect();
    el.removeEventListener('click', onClick);
    items.forEach((it) => {
      it.knob.style.removeProperty('transform');
      it.btn.style.removeProperty('--os-p');
    });
  };
};

// ---- tabs: the underline runs past the tab and springs back, its leading edge first ----

const tabs: Mounter = (el, cfg, sound, reduced) => {
  const list = el.querySelector<HTMLElement>('[role="tablist"]')!;
  const tabEls = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const panels = tabEls.map((t) => el.querySelector<HTMLElement>(`#${t.getAttribute('aria-controls')}`));
  const ink = el.querySelector<HTMLElement>('.os-ink')!;
  let current = Math.max(
    0,
    tabEls.findIndex((t) => t.getAttribute('aria-selected') === 'true'),
  );
  // The trailing edge is a softer spring with the same bounce, so the underline stretches as it goes.
  const soft: SpringConfig = reduced
    ? cfg
    : { stiffness: cfg.stiffness * 0.45, damping: cfg.damping * Math.sqrt(0.45) };
  const left = new Spring(0, cfg, 0.05);
  const right = new Spring(0, cfg, 0.05);
  const slide = new Spring(0, cfg, 0.05);
  const watch = peakWatch((amount) => {
    if (amount > 3) sound.play('tinycharts/ui-tab', { gain: Math.min(0.16, amount / 120), rate: 1.6, vary: 0.05 });
  });

  function render() {
    ink.style.transform = `translateX(${left.value.toFixed(2)}px)`;
    ink.style.width = `${Math.max(6, right.value - left.value).toFixed(2)}px`;
    const p = panels[current];
    if (p) {
      p.style.transform = slide.value ? `translateX(${slide.value.toFixed(2)}px)` : '';
      p.style.opacity = String(clamp(1 - Math.abs(slide.value) / 60, 0.35, 1));
    }
  }

  function place(jump: boolean) {
    const t = tabEls[current];
    const l = t.offsetLeft;
    const r = l + t.offsetWidth;
    if (jump) {
      left.jump(l);
      right.jump(r);
      return;
    }
    const goingRight = l > left.target;
    (goingRight ? right : left).config = cfg;
    (goingRight ? left : right).config = soft;
    left.target = l;
    right.target = r;
  }

  const run = drive((dt) => {
    const a = left.step(dt);
    const b = right.step(dt);
    const c = slide.step(dt);
    watch(Math.abs(left.target - left.value) > Math.abs(right.target - right.value) ? left : right);
    render();
    return a || b || c;
  });

  function select(i: number, focus = false) {
    if (focus) tabEls[i].focus();
    if (i === current) return;
    const dir = Math.sign(i - current);
    if (panels[current]) panels[current]!.style.cssText = '';
    current = i;
    tabEls.forEach((t, k) => {
      t.setAttribute('aria-selected', String(k === i));
      t.tabIndex = k === i ? 0 : -1;
    });
    panels.forEach((p, k) => p && (p.hidden = k !== i));
    slide.value = dir * 32;
    slide.velocity = 0;
    slide.target = 0;
    place(false);
    sound.play('tinycharts/ui-tap', { gain: 0.3, rate: 1.05, vary: 0.04 });
    run.wake();
  }

  const onClick = (e: MouseEvent) => {
    const i = tabEls.indexOf((e.target as Element).closest('[role="tab"]') as HTMLButtonElement);
    if (i > -1) select(i);
  };
  const onKey = (e: KeyboardEvent) => {
    const n = tabEls.length;
    const next =
      e.key === 'ArrowRight'
        ? (current + 1) % n
        : e.key === 'ArrowLeft'
          ? (current - 1 + n) % n
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? n - 1
              : -1;
    if (next < 0) return;
    e.preventDefault();
    select(next, true);
  };

  // Start: one panel showing, the others hidden (without JS they all show, stacked).
  tabEls.forEach((t, k) => (t.tabIndex = k === current ? 0 : -1));
  panels.forEach((p, k) => p && (p.hidden = k !== current));
  place(true);
  render();
  const ro = new ResizeObserver(() => {
    place(true);
    render();
  });
  ro.observe(list);
  list.addEventListener('click', onClick);
  list.addEventListener('keydown', onKey);
  return () => {
    run.stop();
    ro.disconnect();
    list.removeEventListener('click', onClick);
    list.removeEventListener('keydown', onKey);
    ink.style.cssText = '';
    panels.forEach((p) => {
      if (!p) return;
      p.style.cssText = '';
      p.hidden = false;
    });
    tabEls.forEach((t) => t.removeAttribute('tabindex'));
  };
};

// ---- drawer: slides in past its resting place and settles; its items follow one by one ----

const drawer: Mounter = (el, cfg, sound) => {
  const button = el.querySelector<HTMLButtonElement>('.os-menu')!;
  const panel = el.querySelector<HTMLElement>('.os-drawer')!;
  const scrim = el.querySelector<HTMLElement>('.os-scrim');
  const title = el.querySelector<HTMLElement>('.os-screen-title');
  const items = [...panel.querySelectorAll<HTMLElement>('li')];
  const p = new Spring(0, cfg, 0.0005);
  const itemSprings = items.map(() => new Spring(0, cfg, 0.002));
  let open = false;
  let since = 0;
  let returnFocus = false;
  const watch = peakWatch((amount) => {
    if (amount > 0.015)
      sound.play('anatomy/canister-seat', { gain: Math.min(0.35, amount * 3), rate: 1.4, vary: 0.05 });
  });

  function render() {
    const w = panel.offsetWidth;
    panel.style.transform = `translateX(${((p.value - 1) * w).toFixed(2)}px)`;
    items.forEach((li, i) => {
      const q = itemSprings[i].value;
      li.style.transform = `translateX(${((q - 1) * 40).toFixed(2)}px)`;
      li.style.opacity = String(clamp(q * 1.4));
    });
    if (scrim) scrim.style.opacity = String(clamp(p.value));
  }

  const run = drive((dt) => {
    since += dt;
    let moving = p.step(dt);
    if (open) watch(p);
    itemSprings.forEach((s, i) => {
      // Opening, each item starts a beat after the one above it.
      if (open && s.target === 0 && since > 0.06 + i * 0.045) s.target = 1;
      if (s.step(dt) || (open && s.target === 0)) moving = true;
    });
    render();
    if (!moving && !open) {
      panel.hidden = true;
      if (scrim) scrim.hidden = true;
    }
    return moving;
  });

  function setOpen(next: boolean) {
    if (next === open) return;
    open = next;
    since = 0;
    button.setAttribute('aria-expanded', String(open));
    if (open) {
      panel.hidden = false;
      panel.inert = false;
      if (scrim) scrim.hidden = false;
      p.target = 1;
      itemSprings.forEach((s) => {
        s.target = 0;
        s.jump(0);
      });
      render();
      sound.play('seecode/ui-open', { gain: 0.3, rate: 1, vary: 0.04 });
      (panel.querySelector('a, button') as HTMLElement | null)?.focus({ preventScroll: true });
    } else {
      returnFocus = panel.contains(document.activeElement);
      panel.inert = true;
      p.target = 0;
      itemSprings.forEach((s) => (s.target = 0));
      sound.play('seecode/ui-close', { gain: 0.25, rate: 1.05, vary: 0.04 });
      if (returnFocus) button.focus({ preventScroll: true });
    }
    run.wake();
  }

  const onButton = () => setOpen(!open);
  const onScrim = () => setOpen(false);
  const onPanelClick = (e: MouseEvent) => {
    const target = e.target as Element;
    if (target.closest('.os-close')) return setOpen(false);
    const link = target.closest('a');
    if (!link) return;
    // A real app would go there; here it just becomes the current screen.
    e.preventDefault();
    panel.querySelectorAll('a').forEach((a) => a.removeAttribute('aria-current'));
    link.setAttribute('aria-current', 'page');
    if (title) title.textContent = link.textContent;
    setOpen(false);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      setOpen(false);
    }
  };

  panel.hidden = true;
  panel.inert = true;
  if (scrim) scrim.hidden = true;
  render();
  button.addEventListener('click', onButton);
  scrim?.addEventListener('click', onScrim);
  panel.addEventListener('click', onPanelClick);
  el.addEventListener('keydown', onKey);
  return () => {
    run.stop();
    button.removeEventListener('click', onButton);
    scrim?.removeEventListener('click', onScrim);
    panel.removeEventListener('click', onPanelClick);
    el.removeEventListener('keydown', onKey);
    panel.hidden = false;
    panel.inert = false;
    panel.style.cssText = '';
    items.forEach((li) => (li.style.cssText = ''));
    if (scrim) {
      scrim.hidden = false;
      scrim.style.cssText = '';
    }
    button.setAttribute('aria-expanded', 'false');
  };
};

// ---- drag: pull a card away and let go; it springs back past its spot ----

const drag: Mounter = (el, cfg, sound, reduced) => {
  const cards = [...el.querySelectorAll<HTMLElement>('.os-card')].map((card) => {
    const d = card.dataset;
    const own: SpringConfig = reduced
      ? QUICK
      : { stiffness: Number(d.stiffness ?? cfg.stiffness), damping: Number(d.damping ?? cfg.damping) };
    const x = new Spring(0, own, 0.1);
    const y = new Spring(0, own, 0.1);
    let lastPeak = 0;
    const watch = peakWatch((amount) => {
      const now = performance.now();
      if (amount > 6 && now - lastPeak > 60) {
        lastPeak = now;
        sound.play('tinycharts/ui-tab', { gain: Math.min(0.2, amount / 260), rate: 1.3, vary: 0.06 });
      }
    });
    return {
      card,
      cfg: own,
      x,
      y,
      watch,
      held: null as null | { id: number; dx: number; dy: number; trail: { t: number; x: number; y: number }[] },
    };
  });
  type Card = (typeof cards)[number];

  function render(c: Card) {
    const tilt = clamp(c.x.value * 0.05 + c.x.velocity * 0.004, -14, 14);
    const lift = c.held ? 1.04 : 1;
    c.card.style.transform = `translate(${c.x.value.toFixed(2)}px, ${c.y.value.toFixed(2)}px) rotate(${tilt.toFixed(2)}deg) scale(${lift})`;
  }

  const run = drive((dt) => {
    let moving = false;
    for (const c of cards) {
      if (c.held) continue;
      const a = c.x.step(dt);
      const b = c.y.step(dt);
      // Turnarounds along whichever axis it's mostly moving on.
      c.watch(Math.abs(c.x.value) >= Math.abs(c.y.value) ? c.x : c.y);
      render(c);
      moving ||= a || b;
    }
    return moving;
  });

  function release(c: Card, vx: number, vy: number) {
    c.x.velocity = vx;
    c.y.velocity = vy;
    c.x.target = 0;
    c.y.target = 0;
    const dist = Math.hypot(c.x.value, c.y.value) + Math.hypot(vx, vy) * 0.15;
    if (dampingRatio(c.cfg) < 0.98) {
      // Stiffer springs sound higher.
      const rate = clamp(0.55 + Math.sqrt(c.cfg.stiffness) / 28, 0.6, 1.8);
      sound.play('ai-studio/boing', { gain: clamp(dist / 500, 0.08, 0.42), rate, vary: 0.04 });
    } else {
      sound.play('components/card-slide-1', { gain: clamp(dist / 600, 0.06, 0.3), rate: 1.2, vary: 0.05 });
    }
    run.wake();
  }

  const find = (e: Event) => cards.find((c) => c.card === (e.target as Element).closest('.os-card'));

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const c = find(e);
    if (!c) return;
    e.preventDefault();
    c.card.setPointerCapture(e.pointerId);
    c.held = { id: e.pointerId, dx: e.clientX - c.x.value, dy: e.clientY - c.y.value, trail: [] };
    c.card.dataset.held = '';
    sound.play('components/card-slide-2', { gain: 0.12, rate: 1.4, vary: 0.05 });
    render(c);
  };
  const onMove = (e: PointerEvent) => {
    const c = find(e);
    if (!c?.held || c.held.id !== e.pointerId) return;
    const x = e.clientX - c.held.dx;
    const y = e.clientY - c.held.dy;
    // A little resistance the further it's pulled, like a rubber band.
    const pull = (v: number) => Math.sign(v) * 260 * (1 - Math.exp(-Math.abs(v) / 260));
    c.x.jump(pull(x));
    c.y.jump(pull(y));
    const t = performance.now();
    c.held.trail.push({ t, x: c.x.value, y: c.y.value });
    while (c.held.trail.length > 2 && t - c.held.trail[0].t > 90) c.held.trail.shift();
    render(c);
  };
  const onUp = (e: PointerEvent) => {
    const c = find(e);
    if (!c?.held || c.held.id !== e.pointerId) return;
    const trail = c.held.trail;
    let vx = 0;
    let vy = 0;
    if (trail.length > 1) {
      const a = trail[0];
      const b = trail[trail.length - 1];
      const dt = Math.max(16, b.t - a.t) / 1000;
      vx = clamp((b.x - a.x) / dt, -3000, 3000);
      vy = clamp((b.y - a.y) / dt, -3000, 3000);
    }
    c.held = null;
    delete c.card.dataset.held;
    release(c, vx, vy);
  };
  const onKey = (e: KeyboardEvent) => {
    const c = find(e);
    if (!c) return;
    const v = e.shiftKey ? 2600 : 1500;
    const dirs: Record<string, [number, number]> = {
      ArrowLeft: [-v, 0],
      ArrowRight: [v, 0],
      ArrowUp: [0, -v],
      ArrowDown: [0, v],
    };
    const d = e.key === 'Enter' || e.key === ' ' ? [0, -v] : dirs[e.key];
    if (!d) return;
    e.preventDefault();
    release(c, c.x.velocity + d[0], c.y.velocity + d[1]);
  };

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  el.addEventListener('keydown', onKey);
  return () => {
    run.stop();
    el.removeEventListener('pointerdown', onDown);
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerup', onUp);
    el.removeEventListener('pointercancel', onUp);
    el.removeEventListener('keydown', onKey);
    cards.forEach((c) => {
      c.card.style.removeProperty('transform');
      delete c.card.dataset.held;
    });
  };
};

// ---- graph: the spring's curve, live, with the same spring without overshoot beside it ----

const graph: Mounter = (el, _cfg, sound, reduced) => {
  const q = <T extends Element>(s: string) => el.querySelector<T>(s);
  const stiffness = q<HTMLInputElement>('input[name="stiffness"]')!;
  const damping = q<HTMLInputElement>('input[name="damping"]')!;
  const outStiffness = q<HTMLOutputElement>('output[for$="stiffness"]');
  const outDamping = q<HTMLOutputElement>('output[for$="damping"]');
  const curveSpring = q<SVGPathElement>('.os-curve-spring')!;
  const curveCritical = q<SVGPathElement>('.os-curve-critical')!;
  const target = q<SVGLineElement>('.os-target')!;
  const ticks = q<SVGGElement>('.os-ticks')!;
  const head = q<SVGLineElement>('.os-playhead')!;
  const zeroLine = q<SVGLineElement>('.os-zero');
  const targetLabel = q<SVGTextElement>('.os-target-label');
  const zeroLabel = q<SVGTextElement>('.os-zero-label');
  const dotSpring = q<SVGCircleElement>('.os-dot-spring')!;
  const dotCritical = q<SVGCircleElement>('.os-dot-critical')!;
  const text = q<HTMLElement>('.os-describe');
  const play = q<HTMLButtonElement>('.os-play');
  const noBounce = q<HTMLButtonElement>('.os-nobounce');
  const balls = [...el.querySelectorAll<HTMLElement>('.os-lane')];
  let cfg: SpringConfig = { stiffness: 0, damping: 0 };
  let crit: SpringConfig = cfg;
  let data: GraphData;
  let t = 0;
  let lastV = 0;

  function read() {
    cfg = { stiffness: Number(stiffness.value), damping: Number(damping.value) };
    crit = { ...cfg, damping: criticalDamping(cfg.stiffness) };
    data = graphData(cfg);
    curveSpring.setAttribute('d', data.spring);
    curveCritical.setAttribute('d', data.critical);
    target.setAttribute('y1', data.target.toFixed(1));
    target.setAttribute('y2', data.target.toFixed(1));
    const zero = gy(0, data.top).toFixed(1);
    zeroLine?.setAttribute('y1', zero);
    zeroLine?.setAttribute('y2', zero);
    head.setAttribute('y2', zero);
    targetLabel?.setAttribute('y', (data.target + 4).toFixed(1));
    zeroLabel?.setAttribute('y', (+zero + 4).toFixed(1));
    ticks.replaceChildren(
      ...data.ticks.map(({ x, label }) => {
        const g = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        g.setAttribute('x', x.toFixed(1));
        g.setAttribute('y', '292');
        g.textContent = label;
        return g;
      }),
    );
    if (outStiffness) outStiffness.textContent = stiffness.value;
    if (outDamping) outDamping.textContent = damping.value;
    if (text) text.textContent = describe(data);
    el.style.setProperty('--os-zeta', data.zeta.toFixed(3));
  }

  function draw() {
    const a = position(cfg, t);
    const b = position(crit, t);
    const x = gx(Math.min(t, data.span), data.span).toFixed(1);
    head.setAttribute('x1', x);
    head.setAttribute('x2', x);
    dotSpring.setAttribute('cx', x);
    dotSpring.setAttribute('cy', gy(a, data.top).toFixed(1));
    dotCritical.setAttribute('cx', x);
    dotCritical.setAttribute('cy', gy(b, data.top).toFixed(1));
    for (const lane of balls) lane.style.setProperty('--x', (lane.dataset.curve === 'critical' ? b : a).toFixed(4));
  }

  const run = drive((dt) => {
    t += dt;
    const v = position(cfg, t + 0.001) - position(cfg, t);
    if (lastV && v && Math.sign(v) !== Math.sign(lastV)) {
      const amount = Math.abs(position(cfg, t) - 1);
      if (amount > 0.01) sound.play('tinycharts/ui-tab', { gain: Math.min(0.2, amount * 0.8), rate: 1.4, vary: 0.04 });
    }
    lastV = v;
    draw();
    return t < data.span;
  });

  function start() {
    run.stop();
    lastV = 0;
    if (reduced) {
      t = data.span;
      draw();
      return;
    }
    t = 0;
    const w0 = Math.sqrt(cfg.stiffness);
    if (data.zeta < 0.98)
      sound.play('ai-studio/boing', { gain: 0.3, rate: clamp(0.45 + w0 / 30, 0.5, 1.9), vary: 0.02 });
    else sound.play('components/swish-1', { gain: 0.15, rate: 1.2 });
    draw();
    run.wake();
  }

  const onInput = () => {
    read();
    if (!run.running) {
      t = data.span;
      draw();
    }
  };
  const onChange = () => {
    read();
    start();
  };
  const onNoBounce = () => {
    damping.value = String(Math.min(Number(damping.max), Math.round(criticalDamping(Number(stiffness.value)))));
    onChange();
  };

  read();
  t = data!.span;
  draw();
  stiffness.addEventListener('input', onInput);
  damping.addEventListener('input', onInput);
  stiffness.addEventListener('change', onChange);
  damping.addEventListener('change', onChange);
  play?.addEventListener('click', start);
  noBounce?.addEventListener('click', onNoBounce);
  return () => {
    run.stop();
    stiffness.removeEventListener('input', onInput);
    damping.removeEventListener('input', onInput);
    stiffness.removeEventListener('change', onChange);
    damping.removeEventListener('change', onChange);
    play?.removeEventListener('click', start);
    noBounce?.removeEventListener('click', onNoBounce);
    el.style.removeProperty('--os-zeta');
  };
};

const MOUNTERS: Record<OvershootKind, Mounter> = { toggle, tabs, drawer, drag, graph };

/**
 * Overshoot, for whatever `el.dataset.kind` says: `toggle` switches, `tabs` with a springy
 * underline, a `drawer` menu, `drag` cards that spring back, or the spring `graph`. Each runs its
 * springs on the shared frame loop only while something moves.
 */
export function mount(el: HTMLElement, options: Partial<OvershootOptions> = {}): OvershootInstance {
  const opts = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const cfg = reduced ? QUICK : { stiffness: opts.stiffness, damping: opts.damping };
  const sound = soundScope();
  const kind = el.dataset.kind as OvershootKind;
  const cleanup = MOUNTERS[kind]?.(el, cfg, sound, reduced) ?? (() => {});
  el.dataset.mounted = '';
  if (reduced) el.dataset.reduced = '';
  return {
    destroy() {
      cleanup();
      sound.dispose();
      delete el.dataset.reduced;
      delete el.dataset.mounted;
    },
  };
}
