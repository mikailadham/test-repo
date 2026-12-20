import { gsap } from 'gsap';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import { defaultSelectors, HIDDEN_CLIP, measureChars, plan, typedClip, type Job, type Selectors } from './plan';
import './agentic-build.css';

/** `static`: reduced motion, the page just shows. */
export type BuildState = 'gathering' | 'building' | 'done' | 'static';

export interface AgenticBuildOptions extends Selectors {
  /** How many cursors. */
  cursors: number;
  /** 1 is normal; 2 builds twice as fast. */
  speed: number;
  /** Cursor colours, used in turn. */
  colors: string[];
  /** Name tags, used in turn. Defaults to "agent 01", "agent 02"… */
  names: string[] | null;
  /** Gather round the logo (`[data-ab-logo]`, if there is one) before building. */
  intro: boolean;
  /** Design-tool rulers along the top and left while building. */
  rulers: boolean;
  onProgress?: (done: number, total: number) => void;
  onState?: (state: BuildState) => void;
}

export const defaults: AgenticBuildOptions = {
  ...defaultSelectors,
  cursors: 12,
  speed: 1,
  colors: [
    '#ff5c39',
    '#2f6bff',
    '#10b981',
    '#f5a524',
    '#a855f7',
    '#ec4899',
    '#06b6d4',
    '#65a30d',
    '#ef4444',
    '#6366f1',
    '#0d9488',
    '#d97706',
  ],
  names: null,
  intro: true,
  rulers: true,
};

export interface AgenticBuildInstance {
  /** Finish everything now. */
  skip(): void;
  /** Hide the page and build it again. */
  replay(): void;
  readonly state: BuildState;
  destroy(): void;
}

interface Cursor {
  node: HTMLElement;
  tag: HTMLElement;
  color: string;
  busy: boolean;
  wander: gsap.core.Animation | null;
}

const ARROW = 'M2 1.5v13.2l3.4-3.3 2.4 5.3 2.3-1-2.4-5.2h4.9z';
const clamp = gsap.utils.clamp;
const rand = gsap.utils.random;

export function mount(el: HTMLElement, options: Partial<AgenticBuildOptions> = {}): AgenticBuildInstance {
  const opts = { ...defaults, ...options };
  const speed = Math.max(opts.speed, 0.1);
  const sections = plan(el, opts);
  const jobs = sections.flatMap((s) => s.jobs);
  const total = jobs.length;
  const anims = new Set<gsap.core.Animation>();
  const track = <T extends gsap.core.Animation>(a: T): T => (anims.add(a), a);

  let state: BuildState = 'gathering';
  let built = 0;
  const setState = (next: BuildState) => {
    state = next;
    el.dataset.state = next;
    opts.onState?.(next);
  };
  const progress = () => opts.onProgress?.(built, total);

  // ---- Reduced motion: show the page as it is -------------------------------------
  if (prefersReducedMotion()) {
    el.removeAttribute('data-motion-pending');
    el.dataset.mounted = '';
    built = total;
    setState('static');
    progress();
    return {
      skip() {},
      replay() {},
      get state() {
        return state;
      },
      destroy() {
        delete el.dataset.state;
        delete el.dataset.mounted;
      },
    };
  }

  // ---- Sound: keys while text is typed in, mouse clicks as boxes and guides are drawn ----
  const sound = soundScope();
  const KEYS = ['components/key-1', 'components/key-2', 'components/key-3', 'components/key-4', 'components/key-5'];
  let lastKey = 0;
  /** Pan a sound toward where it happens on the page. */
  const panAt = (x: number) => gsap.utils.clamp(-0.6, 0.6, (x / Math.max(1, el.clientWidth)) * 1.2 - 0.6);
  function key(x: number) {
    const now = performance.now();
    // Many cursors type at once: cap it at a fast typist's pace.
    if (now - lastKey < 38) return;
    lastKey = now;
    sound.play(KEYS, { gain: 0.16, vary: 0.06, varyGain: 0.3, pan: panAt(x) });
  }
  const click = (which: 'down' | 'up', x: number, delay = 0) =>
    sound.play(which === 'down' ? 'components/mouse-down' : 'components/mouse-up', {
      gain: 0.22,
      vary: 0.05,
      varyGain: 0.2,
      pan: panAt(x),
      throttle: 25,
      delay,
    });

  // ---- Overlay: cursors, boxes, guides and rulers live here, never in the page ------
  const overlay = document.createElement('div');
  overlay.className = 'ab-overlay';
  overlay.setAttribute('aria-hidden', 'true');
  const guideLayer = document.createElement('div');
  const workLayer = document.createElement('div');
  const cursorLayer = document.createElement('div');
  overlay.append(guideLayer, workLayer, cursorLayer);
  const rulers = opts.rulers ? makeRulers() : null;
  if (rulers) overlay.append(rulers.x, rulers.y);
  el.append(overlay);

  const cursors: Cursor[] = Array.from({ length: Math.max(1, opts.cursors) }, (_, i) => {
    const node = document.createElement('div');
    node.className = 'ab-cursor';
    const color = opts.colors[i % opts.colors.length];
    node.style.setProperty('--c', color);
    node.innerHTML = `<svg viewBox="0 0 18 18" width="18" height="18"><path d="${ARROW}"/></svg>`;
    const tag = document.createElement('span');
    tag.className = 'ab-tag';
    tag.textContent = opts.names?.[i % opts.names.length] ?? `agent ${String(i + 1).padStart(2, '0')}`;
    node.append(tag);
    cursorLayer.append(node);
    return { node, tag, color, busy: false, wander: null };
  });

  // ---- Geometry (overlay coordinates = the element's own box) -----------------------
  const rectOf = (target: Element) => {
    const base = el.getBoundingClientRect();
    const r = target.getBoundingClientRect();
    return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
  };
  /** The part of the element that's on screen, in overlay coordinates. Null when none is. */
  const visible = () => {
    const base = el.getBoundingClientRect();
    const top = Math.max(0, -base.top);
    const bottom = Math.min(base.height, window.innerHeight - base.top);
    const left = Math.max(0, -base.left);
    const right = Math.min(base.width, window.innerWidth - base.left);
    if (bottom - top < 40 || right - left < 40) return null;
    return { x: left, y: top, w: right - left, h: bottom - top };
  };
  const posOf = (c: Cursor) => ({
    x: gsap.getProperty(c.node, 'x') as number,
    y: gsap.getProperty(c.node, 'y') as number,
  });

  /** Fly a cursor to a point inside a timeline. x and y use different eases, so the path curves a little. */
  function fly(tl: gsap.core.Timeline, c: Cursor, x: number, y: number, position?: gsap.Position) {
    const from = posOf(c);
    const duration = clamp(0.3, 0.95, 0.22 + Math.hypot(x - from.x, y - from.y) / 1500) / speed;
    tl.to(c.node, { x, duration, ease: 'power2.inOut' }, position);
    tl.to(c.node, { y, duration, ease: 'power3.inOut' }, '<');
    return tl;
  }

  // ---- Hiding and showing the page --------------------------------------------------
  function hideAll() {
    for (const job of jobs) {
      if (job.kind === 'box') job.el.style.opacity = '0';
      else if (job.kind === 'type') job.el.style.clipPath = HIDDEN_CLIP;
    }
  }
  function reveal(job: Job) {
    if (job.kind === 'box') job.el.style.removeProperty('opacity');
    else if (job.kind === 'type') job.el.style.removeProperty('clip-path');
    if (!job.el.getAttribute('style')) job.el.removeAttribute('style');
  }

  // ---- Jobs -------------------------------------------------------------------------
  const startPoint = (job: Job) => {
    const r = rectOf(job.el);
    return job.kind === 'guide' && job.axis === 'x' ? { x: r.x, y: r.y - 60 } : { x: r.x, y: r.y };
  };

  function box(r: { x: number; y: number; w: number; h: number }, c: Cursor, kind: 'block' | 'text') {
    const node = document.createElement('div');
    node.className = `ab-box ab-box--${kind}`;
    node.style.setProperty('--c', c.color);
    Object.assign(node.style, { left: `${r.x}px`, top: `${r.y}px`, width: '0px', height: '0px' });
    const size = document.createElement('span');
    size.className = 'ab-size';
    node.append(size);
    const setSize = (w: number, h: number) => {
      node.style.width = `${w}px`;
      node.style.height = `${h}px`;
      size.textContent = `${Math.round(w)} × ${Math.round(h)}`;
    };
    const fadeOut = (delay: number) =>
      track(gsap.to(node, { opacity: 0, duration: 0.3 / speed, delay, onComplete: () => node.remove() }));
    return { node, setSize, fadeOut };
  }

  function runBox(job: Job, c: Cursor, tl: gsap.core.Timeline) {
    const r = rectOf(job.el);
    const b = box(r, c, 'block');
    const drag = { w: 0, h: 0 };
    const duration = clamp(0.3, 0.6, 0.2 + (r.w + r.h) / 3000) / speed;
    fly(tl, c, r.x, r.y)
      .add(() => {
        workLayer.append(b.node);
        b.setSize(0, 0);
        click('down', r.x);
      })
      // Drag from the top-left corner to the bottom-right, like drawing a frame in a design tool.
      .to(drag, { w: r.w, h: r.h, duration, ease: 'power2.inOut', onUpdate: () => b.setSize(drag.w, drag.h) })
      .to(c.node, { x: r.x + r.w, y: r.y + r.h, duration, ease: 'power2.inOut' }, '<')
      .add(() => click('up', r.x + r.w))
      .to(job.el, { opacity: 1, duration: 0.35 / speed, ease: 'power1.out', onComplete: () => reveal(job) })
      .add(() => b.fadeOut(0.2 / speed), '<');
  }

  function runType(job: Job, c: Cursor, tl: gsap.core.Timeline) {
    const r = rectOf(job.el);
    const chars = measureChars(job.el);
    if (!chars.length) {
      tl.add(() => reveal(job)).to({}, { duration: 0.01 });
      return;
    }
    const b = box(r, c, 'text');
    const caret = document.createElement('span');
    caret.className = 'ab-caret';
    caret.style.setProperty('--c', c.color);
    const typed = { k: 0 };
    let shown = -1;
    const show = (k: number) => {
      if (k === shown) return;
      if (k > 0) key(r.x + (chars[k - 1]?.right ?? 0));
      shown = k;
      const ch = chars[Math.max(k - 1, 0)];
      job.el.style.clipPath = k === 0 ? HIDDEN_CLIP : typedClip(ch);
      const x = r.x + (k === 0 ? 0 : ch.right);
      Object.assign(caret.style, { left: `${x}px`, top: `${r.y + ch.top}px`, height: `${ch.bottom - ch.top}px` });
      gsap.set(c.node, { x: x + 3, y: r.y + ch.bottom - 4 });
    };
    fly(tl, c, r.x + 3, r.y + chars[0].bottom - 4)
      .add(() => {
        workLayer.append(b.node, caret);
        b.setSize(r.w, r.h);
        show(0);
      })
      .to(typed, {
        k: chars.length,
        duration: clamp(0.3, 1.8, chars.length / 55) / speed,
        ease: 'none',
        onUpdate: () => show(Math.round(typed.k)),
      })
      .add(() => {
        reveal(job);
        caret.remove();
        b.fadeOut(0.15 / speed);
      });
  }

  const guides: { node: HTMLElement; job: Job }[] = [];
  const placeGuide = (node: HTMLElement, job: Job) => {
    const r = rectOf(job.el);
    if (job.axis === 'x') node.style.left = `${Math.round(r.x)}px`;
    else node.style.top = `${Math.round(r.y)}px`;
    return r;
  };

  function runGuide(job: Job, c: Cursor, tl: gsap.core.Timeline) {
    const r = rectOf(job.el);
    const at = job.axis === 'x' ? r.x : r.y;
    // Headings often line up: one guide per edge is enough.
    const side = job.axis === 'x' ? 'left' : 'top';
    if (guides.some((g) => g.job.axis === job.axis && Math.abs(parseFloat(g.node.style[side]) - at) < 3)) {
      tl.to({}, { duration: 0.01 });
      return;
    }
    const node = document.createElement('div');
    node.className = `ab-guide ab-guide--${job.axis}`;
    placeGuide(node, job);
    node.style.transformOrigin = job.axis === 'x' ? `50% ${r.y}px` : `${r.x}px 50%`;
    guides.push({ node, job });
    const grow = job.axis === 'x' ? { scaleY: 1 } : { scaleX: 1 };
    const start = job.axis === 'x' ? { x: r.x, y: r.y - 60 } : { x: r.x - 60, y: r.y };
    fly(tl, c, start.x, start.y)
      .add(() => {
        gsap.set(node, job.axis === 'x' ? { scaleY: 0 } : { scaleX: 0 });
        guideLayer.append(node);
        click('down', start.x);
        click('up', start.x, 0.09);
      })
      .to(node, { ...grow, duration: 0.6 / speed, ease: 'power2.out' })
      .to(
        c.node,
        { ...(job.axis === 'x' ? { y: r.y + 90 } : { x: r.x + 90 }), duration: 0.45 / speed, ease: 'power2.out' },
        '<',
      );
  }

  function run(job: Job, c: Cursor) {
    job.started = true;
    c.busy = true;
    c.wander?.kill();
    c.wander = null;
    c.node.dataset.busy = '';
    const tl = track(gsap.timeline({ onComplete: () => finish(job, c) }));
    if (job.kind === 'box') runBox(job, c, tl);
    else if (job.kind === 'type') runType(job, c, tl);
    else runGuide(job, c, tl);
  }

  function finish(job: Job, c: Cursor) {
    job.done = true;
    built++;
    progress();
    c.busy = false;
    delete c.node.dataset.busy;
    if (built >= total) complete();
    else dispatch();
  }

  /** Hand each ready job, in reading order, to the nearest free cursor. */
  function dispatch() {
    if (state !== 'building') return;
    for (;;) {
      const free = cursors.filter((c) => !c.busy);
      if (!free.length) break;
      const job = jobs.find((j) => !j.started && sectionOf.get(j)!.triggered && (!j.after || j.after.done));
      if (!job) break;
      const p = startPoint(job);
      let best = free[0];
      let bestD = Infinity;
      for (const c of free) {
        const q = posOf(c);
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d < bestD) [best, bestD] = [c, d];
      }
      run(job, best);
    }
    cursors.forEach((c) => !c.busy && !c.wander && wander(c));
  }

  /** Free cursors drift around the part of the page that's on screen. */
  function wander(c: Cursor) {
    if (c.busy || state !== 'building') return;
    const v = visible();
    if (!v) {
      c.wander = track(gsap.delayedCall(1, () => ((c.wander = null), wander(c))));
      return;
    }
    const x = v.x + v.w * rand(0.1, 0.9);
    const y = v.y + v.h * rand(0.1, 0.9);
    const tl = gsap.timeline({ onComplete: () => ((c.wander = null), wander(c)) });
    const duration = rand(1.4, 2.8);
    tl.to(c.node, { x, duration, ease: 'sine.inOut' }).to(c.node, { y, duration, ease: 'sine.inOut' }, '<');
    tl.to({}, { duration: rand(0.1, 0.8) });
    c.wander = track(tl);
  }

  // ---- Sections build as they come into view ----------------------------------------
  const sectionOf = new Map<Job, (typeof sections)[number]>();
  sections.forEach((s) => s.jobs.forEach((j) => sectionOf.set(j, s)));
  const sectionByEl = new Map(sections.map((s) => [s.el, s]));
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const s = sectionByEl.get(entry.target as HTMLElement);
        if (!entry.isIntersecting || !s || s.triggered) continue;
        s.triggered = true;
        observer.unobserve(s.el);
      }
      dispatch();
    },
    { rootMargin: '0px 0px -15% 0px' },
  );

  // ---- Intro: the swarm gathers round the logo --------------------------------------
  function gather() {
    const v = visible() ?? { x: 0, y: 0, w: el.clientWidth, h: Math.min(el.clientHeight, window.innerHeight) };
    const cx = v.x + v.w / 2;
    const cy = v.y + v.h / 2;
    const radius = clamp(70, 150, Math.min(v.w, v.h) * 0.17);
    const slots = cursors.map((_, i) => ({
      a: (i / cursors.length) * Math.PI * 2 + rand(-0.12, 0.12),
      r: radius * rand(0.85, 1.15),
    }));
    const logoSource = el.querySelector('[data-ab-logo]');
    const logo = logoSource ? (logoSource.cloneNode(true) as HTMLElement) : null;
    if (logo) {
      logo.removeAttribute('data-ab-logo');
      logo.classList.add('ab-logo');
      Object.assign(logo.style, { left: `${cx}px`, top: `${cy}px`, opacity: '0' });
      workLayer.append(logo);
    }

    const ring = { turn: 0 };
    const place = () =>
      cursors.forEach((c, i) => {
        const a = slots[i].a + ring.turn;
        gsap.set(c.node, { x: cx + Math.cos(a) * slots[i].r, y: cy + Math.sin(a) * slots[i].r });
      });

    const tl = track(gsap.timeline({ onComplete: startBuilding }));
    sound.play(['components/whoosh-1', 'components/whoosh-2'], { gain: 0.12, rate: 1.1, vary: 0.05 });
    cursors.forEach((c, i) => {
      // Come in from all round the edges of the screen.
      const a = slots[i].a + rand(-0.3, 0.3);
      const far = Math.hypot(v.w, v.h) * 0.6;
      gsap.set(c.node, { x: cx + Math.cos(a) * far, y: cy + Math.sin(a) * far, opacity: 0 });
      tl.to(c.node, { opacity: 1, duration: 0.3 }, i * 0.05);
      tl.to(
        c.node,
        {
          x: cx + Math.cos(slots[i].a) * slots[i].r,
          y: cy + Math.sin(slots[i].a) * slots[i].r,
          duration: 1.1 / speed,
          ease: 'power3.out',
        },
        i * 0.05,
      );
    });
    if (logo) tl.to(logo, { opacity: 1, duration: 0.6 }, 0.3);
    tl.to(ring, { turn: Math.PI * 0.9, duration: 1.6 / speed, ease: 'power1.inOut', onUpdate: place });
    if (logo) tl.to(logo, { opacity: 0, scale: 0.6, duration: 0.35, onComplete: () => logo.remove() }, '-=0.3');
  }

  function startBuilding() {
    setState('building');
    dispatch();
  }

  function start() {
    setState('gathering');
    overlay.hidden = false;
    gsap.set(overlay, { opacity: 1 });
    if (rulers) gsap.fromTo([rulers.x, rulers.y], { opacity: 0 }, { opacity: 1, duration: 0.5 });
    sections.forEach((s) => observer.observe(s.el));
    if (opts.intro) gather();
    else {
      const v = visible() ?? { x: 0, y: 0, w: el.clientWidth, h: 600 };
      cursors.forEach((c) =>
        gsap.set(c.node, { x: v.x + v.w * rand(0.1, 0.9), y: v.y + v.h * rand(0.1, 0.9), opacity: 1 }),
      );
      startBuilding();
    }
  }

  /** Everything is built: the cursors scatter, the guides and rulers fade, the overlay goes. */
  function complete() {
    setState('done');
    sound.play(['components/whoosh-1', 'components/whoosh-2'], { gain: 0.1, rate: 1.2, vary: 0.05 });
    cursors.forEach((c) => {
      c.wander?.kill();
      c.wander = null;
      const p = posOf(c);
      const a = rand(0, Math.PI * 2);
      track(
        gsap.to(c.node, {
          x: p.x + Math.cos(a) * 160,
          y: p.y + Math.sin(a) * 160,
          opacity: 0,
          duration: 0.8,
          ease: 'power2.in',
          delay: rand(0, 0.3),
        }),
      );
    });
    const fading = rulers ? [guideLayer, rulers.x, rulers.y] : [guideLayer];
    track(gsap.to(fading, { opacity: 0, duration: 0.8, delay: 0.6 }));
    track(gsap.delayedCall(1.5, () => (overlay.hidden = true)));
  }

  function stopEverything() {
    anims.forEach((a) => a.kill());
    anims.clear();
    gsap.killTweensOf(jobs.map((j) => j.el));
    cursors.forEach((c) => {
      c.wander = null;
      c.busy = false;
      delete c.node.dataset.busy;
    });
    workLayer.replaceChildren();
    guideLayer.replaceChildren();
    guides.length = 0;
    observer.disconnect();
  }

  function skip() {
    if (state === 'done') return;
    stopEverything();
    jobs.forEach((j) => {
      j.started = j.done = true;
      reveal(j);
    });
    sections.forEach((s) => (s.triggered = true));
    built = total;
    progress();
    setState('done');
    track(gsap.to(overlay, { opacity: 0, duration: 0.3, onComplete: () => (overlay.hidden = true) }));
  }

  function replay() {
    stopEverything();
    jobs.forEach((j) => (j.started = j.done = false));
    sections.forEach((s) => (s.triggered = false));
    built = 0;
    progress();
    gsap.set(guideLayer, { opacity: 1 });
    hideAll();
    start();
  }

  // Guides follow their headings when the layout changes (the rulers' numbers too).
  const resize = new ResizeObserver(() => {
    guides.forEach((g) => placeGuide(g.node, g.job));
    rulers?.update();
  });
  resize.observe(el);

  function makeRulers() {
    const x = document.createElement('div');
    x.className = 'ab-ruler ab-ruler--x';
    const y = document.createElement('div');
    y.className = 'ab-ruler ab-ruler--y';
    const update = () => {
      const marks = (length: number) =>
        Array.from(
          { length: Math.floor(length / 100) },
          (_, i) => `<span style="--at:${(i + 1) * 100}px">${(i + 1) * 100}</span>`,
        ).join('');
      x.innerHTML = marks(el.clientWidth);
      y.innerHTML = marks(el.clientHeight);
    };
    update();
    return { x, y, update };
  }

  hideAll();
  el.removeAttribute('data-motion-pending');
  el.dataset.mounted = '';
  progress();
  start();

  return {
    skip,
    replay,
    get state() {
      return state;
    },
    destroy() {
      stopEverything();
      resize.disconnect();
      jobs.forEach(reveal);
      overlay.remove();
      sound.dispose();
      delete el.dataset.state;
      delete el.dataset.mounted;
    },
  };
}
