import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { onFrame } from '../../lib/loop';
import { onInView } from '../../lib/in-view';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import './kinetic-typography.css';

gsap.registerPlugin(ScrollTrigger, SplitText);

/** What a word does. Each one acts out its own name. */
export const ACTS = ['stretch', 'fall', 'spin', 'heavy', 'float', 'split', 'shake', 'wave'] as const;
export type Act = (typeof ACTS)[number];

/**
 * - `scroll`: a manifesto; each line performs as it scrolls in, scrubbed by the scroll (back up undoes it).
 * - `sequence`: a looping title sequence, one phrase at a time, like a film opener, with play/pause.
 * - `hover`: words that act when you point at them, tap them or tab to them.
 * - `marquee`: a big marquee that runs faster with the scroll, its letters stretching with the speed.
 */
export type KineticMode = 'scroll' | 'sequence' | 'hover' | 'marquee';

export interface KineticOptions {
  mode: KineticMode;
  /** How big every act is (0.3–1.5). */
  strength: number;
  /** `scroll`: seconds the words take to catch up with the scroll. 0 ties them to it exactly. */
  scrub: number;
  /** `sequence`: seconds each phrase stays on screen once it has played in. */
  hold: number;
  /** `sequence`: start playing the first time it comes into view. */
  autoplay: boolean;
  /** `marquee`: pixels per second it runs with no scrolling (0: only scrolling moves it). */
  drift: number;
  /** `marquee`: how far the letters stretch at full scroll speed (0–1.5). */
  stretch: number;
  /** `marquee`: scroll speed, in pixels per second, that gives the full stretch. */
  maxSpeed: number;
}

export const defaults: KineticOptions = {
  mode: 'scroll',
  strength: 1,
  scrub: 0.6,
  hold: 1.1,
  autoplay: true,
  drift: 40,
  stretch: 0.6,
  maxSpeed: 3000,
};

export interface KineticInstance {
  /** `sequence` and `marquee`: start or stop. */
  play(): void;
  pause(): void;
  destroy(): void;
}

interface Line {
  el: HTMLElement;
  act: Act;
  text: HTMLElement;
  sr: HTMLElement;
  split: SplitText;
  actor: HTMLElement;
  /** The actor's letters. */
  chars: HTMLElement[];
  /** The words outside the actor. */
  others: HTMLElement[];
  /** `split`: the top and bottom halves of the actor, drawn over it. */
  halves: HTMLElement[];
  /** `stretch`: each letter's width, measured lazily. */
  widths: number[] | null;
  tl: gsap.core.Timeline | null;
  lastPlay: number;
}

const isAct = (value: string | undefined): value is Act => !!value && (ACTS as readonly string[]).includes(value);

/** Stable pseudo-random 0–1 per index, so a line acts the same way every time. */
function rand(i: number, salt = 0) {
  let h = Math.imul(i * 374761393 + salt * 668265263, 1274126177);
  h ^= h >>> 15;
  return ((Math.imul(h, 2246822519) ^ (h >>> 13)) >>> 0) / 4294967296;
}

/**
 * Expects `.kt-line` elements (each with `data-act` and a `.kt-text` holding a `.kt-actor`) inside `el`,
 * or for the marquee a `.kt-mq-track` with one `.kt-mq-group`. The wrapper renders that markup.
 */
export function mount(el: HTMLElement, options: Partial<KineticOptions> = {}): KineticInstance {
  const opts = { ...defaults, ...options };
  const S = gsap.utils.clamp(0.2, 2, opts.strength);
  const cleanups: (() => void)[] = [];
  let playing = false;
  let play = () => {};
  let pause = () => {};

  el.dataset.mounted = '';
  if (prefersReducedMotion()) {
    // Still, readable text: nothing is split and nothing moves.
    el.dataset.state = 'still';
    return {
      play() {},
      pause() {},
      destroy() {
        delete el.dataset.state;
        delete el.dataset.mounted;
      },
    };
  }

  el.dataset.live = '';
  const sound = soundScope();
  cleanups.push(() => sound.dispose());

  /** True while the page scrolls back up in `scroll` mode: the lines undo themselves without sound. */
  let backwards = false;

  /** A sound for each act, at the moment it lands. */
  function hit(act: Act, i = 0) {
    if (backwards) return;
    switch (act) {
      case 'stretch':
        sound.play('components/swish-2', { gain: 0.32, rate: 0.62, vary: 0.04, throttle: 150 });
        break;
      case 'fall':
        sound.play(['components/impact-1', 'components/impact-2', 'components/impact-3'], {
          gain: 0.2,
          rate: 1.25 + i * 0.05,
          varyGain: 0.2,
          throttle: 35,
        });
        break;
      case 'spin':
        sound.play(['components/whoosh-1', 'components/whoosh-2'], { gain: 0.36, vary: 0.06, throttle: 150 });
        break;
      case 'heavy':
        sound.play('teardown/buffer-thud', { gain: 0.8, vary: 0.04, throttle: 150 });
        break;
      case 'float':
        sound.play('ai-studio/whoosh', { gain: 0.26, rate: 0.78, throttle: 300 });
        break;
      case 'split':
        sound.play(['components/tear-1', 'components/tear-2'], {
          gain: 0.24,
          rate: 1.45,
          duration: 0.32,
          fadeOut: 0.12,
          throttle: 150,
        });
        break;
      case 'shake':
        sound.play('components/knock', { gain: 0.22, rate: 1.5, vary: 0.08, throttle: 70 });
        break;
      case 'wave':
        sound.play(['components/petal-1', 'components/petal-2', 'components/petal-3'], {
          gain: 0.3,
          rate: 1.2,
          vary: 0.1,
          throttle: 120,
        });
        break;
    }
  }

  // ---- Splitting ------------------------------------------------------------------------------

  const lines: Line[] = [];

  function prepare(lineEl: HTMLElement): Line | null {
    const text = lineEl.querySelector<HTMLElement>('.kt-text');
    const act = lineEl.dataset.act;
    if (!text || !isAct(act)) return null;
    // Screen readers get the whole line as plain text; the split letters are hidden from them.
    const sr = document.createElement('span');
    sr.className = 'visually-hidden kt-sr';
    sr.textContent = (text.textContent ?? '').replace(/\s+/g, ' ').trim();
    lineEl.prepend(sr);
    text.setAttribute('aria-hidden', 'true');

    const split = SplitText.create(text, {
      type: 'words,chars',
      tag: 'span',
      wordsClass: 'kt-w',
      charsClass: 'kt-c',
      aria: 'none',
    });
    const actor = text.querySelector<HTMLElement>('.kt-actor') ?? text;
    const chars = (split.chars as HTMLElement[]).filter((c) => actor.contains(c));
    const others = (split.words as HTMLElement[]).filter((w) => !actor.contains(w));

    const halves: HTMLElement[] = [];
    if (act === 'split') {
      const word = actor.textContent;
      for (const side of ['top', 'bottom']) {
        const half = document.createElement('span');
        half.className = `kt-half kt-half--${side}`;
        half.setAttribute('aria-hidden', 'true');
        half.textContent = word;
        actor.append(half);
        halves.push(half);
      }
      actor.dataset.halves = '';
    }
    if (act === 'heavy') {
      // The word changes weight as it lands. A hidden copy at full weight keeps its place in the line,
      // so the words around it don't shuffle while it gets heavier; the moving letters sit on top of it.
      const ghost = document.createElement('span');
      ghost.className = 'kt-ghost';
      ghost.setAttribute('aria-hidden', 'true');
      ghost.textContent = actor.textContent;
      const live = document.createElement('span');
      live.className = 'kt-live';
      live.append(...actor.childNodes);
      actor.append(ghost, live);
    }
    const line: Line = {
      el: lineEl,
      act,
      text,
      sr,
      split,
      actor,
      chars,
      others,
      halves,
      widths: null,
      tl: null,
      lastPlay: -1,
    };
    lines.push(line);
    return line;
  }

  function unprepare(line: Line) {
    line.tl?.kill();
    gsap.killTweensOf([line.el, line.actor, ...line.chars, ...line.others, ...line.halves]);
    line.halves.forEach((h) => h.remove());
    delete line.actor.dataset.halves;
    line.split.revert();
    line.sr.remove();
    line.text.removeAttribute('aria-hidden');
    gsap.set(line.el, { clearProps: 'all' });
  }
  cleanups.push(() => lines.splice(0).forEach(unprepare));

  // Letter widths change when the web font arrives or the text resizes: measure again then.
  const invalidate = () => lines.forEach((l) => (l.widths = null));
  document.fonts?.ready.then(invalidate);
  const ro = new ResizeObserver(invalidate);
  ro.observe(el);
  cleanups.push(() => ro.disconnect());

  // ---- Acts -----------------------------------------------------------------------------------

  /**
   * Stretch the actor like taffy: `k` > 0 widens the letters (most in the middle) and pushes them
   * apart from the centre, `k` < 0 squeezes them together. Transforms only, so nothing reflows.
   */
  function stretchTo(line: Line, k: number) {
    const { chars } = line;
    const n = chars.length;
    if (!n) return;
    if (!line.widths) {
      // Measure at rest: clear the transforms for a moment.
      chars.forEach((c) => (c.style.transform = ''));
      line.widths = chars.map((c) => c.offsetWidth);
    }
    const w = line.widths;
    const scales = w.map((_, i) => Math.max(0.2, 1 + k * (0.35 + 0.65 * Math.sin((Math.PI * (i + 0.5)) / n))));
    const total = w.reduce((a, b) => a + b, 0);
    const stretched = w.reduce((a, b, i) => a + b * scales[i], 0);
    let at = -(stretched - total) / 2; // grow from the middle
    let was = 0;
    for (let i = 0; i < n; i++) {
      const x = at + (w[i] * scales[i]) / 2 - (was + w[i] / 2);
      chars[i].style.transform =
        Math.abs(k) < 1e-4 ? '' : `translateX(${x.toFixed(2)}px) scaleX(${scales[i].toFixed(3)})`;
      at += w[i] * scales[i];
      was += w[i];
    }
  }

  const fontSize = (line: Line) => parseFloat(getComputedStyle(line.actor).fontSize) || 16;

  /** A quick back-and-forth on one axis: each value in turn, evenly spaced over `total` seconds. */
  function jitter(
    tl: gsap.core.Timeline,
    target: HTMLElement,
    prop: 'x' | 'y',
    values: number[],
    at: number,
    total: number,
    unit: (v: number) => () => number,
  ) {
    const step = total / values.length;
    values.forEach((v, k) => tl.to(target, { [prop]: unit(v), duration: step, ease: 'sine.inOut' }, at + k * step));
  }

  /** The actor plays in from nothing to its resting place. */
  function actEnter(line: Line): gsap.core.Timeline {
    const tl = gsap.timeline();
    const { actor, chars, halves } = line;
    // Offsets in ems of the text, worked out when the tween starts (so they follow the font size).
    const emv = (v: number) => v * S * fontSize(line);
    const em = (v: number) => () => emv(v);
    switch (line.act) {
      case 'stretch': {
        const p = { k: -0.6 * S };
        const apply = () => stretchTo(line, p.k);
        tl.fromTo(actor, { opacity: 0 }, { opacity: 1, duration: 0.2 }, 0);
        tl.fromTo(p, { k: -0.6 * S }, { k: 0.85 * S, duration: 0.5, ease: 'power2.inOut', onUpdate: apply }, 0);
        tl.call(() => hit('stretch'), [], 0.12);
        tl.fromTo(
          p,
          { k: 0.85 * S },
          { k: 0, duration: 0.7, ease: 'elastic.out(1, 0.4)', onUpdate: apply, immediateRender: false },
          0.5,
        );
        apply();
        break;
      }
      case 'fall': {
        const each = 0.08;
        tl.fromTo(chars, { opacity: 0 }, { opacity: 1, duration: 0.15, stagger: each }, 0);
        tl.fromTo(
          chars,
          { y: em(-1.4), rotation: (i: number) => (rand(i, 1) - 0.5) * 50 * S },
          { y: 0, rotation: 0, duration: 0.7, ease: 'bounce.out', stagger: each },
          0,
        );
        chars.forEach((_, i) => tl.call(() => hit('fall', i), [], i * each + 0.7 * 0.364));
        break;
      }
      case 'spin':
        tl.fromTo(
          actor,
          { rotation: -360 * Math.min(S, 1.5), scale: 0.3, opacity: 0 },
          { rotation: 0, scale: 1, opacity: 1, duration: 0.9, ease: 'back.out(1.4)', transformOrigin: '50% 55%' },
          0,
        );
        tl.call(() => hit('spin'), [], 0.05);
        break;
      case 'heavy':
        tl.fromTo(
          actor,
          { y: em(-0.8), scale: 1 + 0.45 * S, opacity: 0, fontWeight: 250 },
          {
            y: 0,
            scale: 1,
            opacity: 1,
            fontWeight: 900,
            duration: 0.45,
            ease: 'power3.in',
            transformOrigin: '50% 100%',
          },
          0,
        );
        tl.call(() => hit('heavy'), [], 0.45);
        tl.to(actor, { scaleY: 1 - 0.2 * S, scaleX: 1 + 0.12 * S, duration: 0.07, ease: 'power2.out' }, 0.45);
        tl.to(actor, { scaleY: 1, scaleX: 1, duration: 0.6, ease: 'elastic.out(1, 0.35)' }, 0.52);
        // The whole line takes the blow.
        jitter(tl, line.el, 'y', [0.09, -0.03, 0], 0.45, 0.35, em);
        break;
      case 'float':
        tl.fromTo(
          chars,
          {
            y: (i: number) => emv(0.8 + rand(i, 2) * 0.7),
            x: (i: number) => emv((rand(i, 3) - 0.5) * 0.3),
            rotation: (i: number) => (rand(i, 4) - 0.5) * 36 * S,
            opacity: 0,
          },
          {
            y: 0,
            x: 0,
            rotation: 0,
            opacity: 1,
            duration: 1.3,
            ease: 'sine.inOut',
            stagger: { each: 0.07, from: 'random' },
          },
          0,
        );
        tl.call(() => hit('float'), [], 0.05);
        break;
      case 'split':
        tl.fromTo(actor, { opacity: 0, y: em(0.25) }, { opacity: 1, y: 0, duration: 0.3, ease: 'power2.out' }, 0);
        tl.fromTo(halves[0], { x: 0, y: 0 }, { x: em(-0.13), y: em(-0.03), duration: 0.5, ease: 'power3.out' }, 0.35);
        tl.fromTo(halves[1], { x: 0, y: 0 }, { x: em(0.13), y: em(0.03), duration: 0.5, ease: 'power3.out' }, 0.35);
        tl.call(() => hit('split'), [], 0.35);
        break;
      case 'shake':
        tl.fromTo(actor, { opacity: 0 }, { opacity: 1, duration: 0.2 }, 0);
        jitter(tl, actor, 'x', [-0.07, 0.06, -0.05, 0.04, -0.02, 0], 0.2, 0.5, em);
        [0.2, 0.3, 0.4].forEach((t) => tl.call(() => hit('shake'), [], t));
        break;
      case 'wave':
        tl.fromTo(
          chars,
          { y: em(0.7), opacity: 0 },
          { y: 0, opacity: 1, duration: 0.5, ease: 'back.out(3)', stagger: 0.05 },
          0,
        );
        tl.call(() => hit('wave'), [], 0.05);
        break;
    }
    return tl;
  }

  /** The whole line in: the plain words rise into place and the actor does its act. */
  function lineEnter(line: Line): gsap.core.Timeline {
    const tl = gsap.timeline();
    if (line.others.length) {
      tl.fromTo(
        line.others,
        { opacity: 0.12, y: () => 0.3 * fontSize(line) },
        { opacity: 1, y: 0, duration: 0.5, stagger: 0.04, ease: 'power2.out' },
        0,
      );
    }
    tl.add(actEnter(line), line.others.length ? 0.15 : 0);
    return tl;
  }

  /** From rest, the actor does its act once and comes back to rest. For hover and tap. */
  function actPerform(line: Line, shake: HTMLElement): gsap.core.Timeline {
    const tl = gsap.timeline();
    const { actor, chars, halves } = line;
    // Offsets in ems of the text, worked out when the tween starts (so they follow the font size).
    const emv = (v: number) => v * S * fontSize(line);
    const em = (v: number) => () => emv(v);
    switch (line.act) {
      case 'stretch': {
        const p = { k: 0 };
        const apply = () => stretchTo(line, p.k);
        tl.to(p, { k: 0.7 * S, duration: 0.3, ease: 'power2.out', onUpdate: apply }, 0);
        tl.to(p, { k: 0, duration: 0.9, ease: 'elastic.out(1, 0.3)', onUpdate: apply }, 0.3);
        tl.call(() => hit('stretch'), [], 0);
        break;
      }
      case 'fall': {
        const each = 0.05;
        tl.to(chars, {
          y: em(1.1),
          rotation: (i: number) => (rand(i, 5) - 0.5) * 60,
          opacity: 0,
          duration: 0.35,
          ease: 'power2.in',
          stagger: each,
        });
        tl.set(chars, { y: em(-1.2), rotation: 0 });
        tl.to(chars, { y: 0, opacity: 1, duration: 0.6, ease: 'bounce.out', stagger: each });
        const land = tl.duration() - 0.6 - each * (chars.length - 1) + 0.6 * 0.364;
        chars.forEach((_, i) => tl.call(() => hit('fall', i), [], land + i * each));
        break;
      }
      case 'spin':
        tl.fromTo(
          actor,
          { rotation: 0 },
          { rotation: 360, duration: 0.85, ease: 'back.inOut(1.3)', transformOrigin: '50% 55%' },
        );
        tl.set(actor, { rotation: 0 });
        tl.call(() => hit('spin'), [], 0.1);
        break;
      case 'heavy':
        tl.to(actor, {
          y: em(-0.3),
          scale: 1.12,
          fontWeight: 300,
          duration: 0.3,
          ease: 'power2.out',
          transformOrigin: '50% 100%',
        });
        tl.to(actor, { y: 0, scale: 1, fontWeight: 900, duration: 0.16, ease: 'power4.in' });
        tl.call(() => hit('heavy'));
        tl.to(actor, { scaleY: 1 - 0.2 * S, scaleX: 1 + 0.12 * S, duration: 0.07, ease: 'power2.out' });
        tl.to(actor, { scaleY: 1, scaleX: 1, duration: 0.6, ease: 'elastic.out(1, 0.35)' });
        tl.fromTo(shake, { y: 0 }, { keyframes: { y: [6 * S, -2 * S, 0] }, duration: 0.35, ease: 'power2.out' }, 0.46);
        break;
      case 'float':
        tl.to(chars, {
          y: (i: number) => emv(-0.25 - rand(i, 6) * 0.2),
          rotation: (i: number) => (rand(i, 7) - 0.5) * 14,
          duration: 0.7,
          ease: 'sine.inOut',
          stagger: 0.06,
          yoyo: true,
          repeat: 1,
        });
        tl.call(() => hit('float'), [], 0);
        break;
      case 'split':
        tl.to(halves[0], { x: em(-0.28), y: em(-0.05), duration: 0.3, ease: 'power3.out' }, 0);
        tl.to(halves[1], { x: em(0.28), y: em(0.05), duration: 0.3, ease: 'power3.out' }, 0);
        tl.to(halves, { x: 0, y: 0, duration: 0.7, ease: 'elastic.out(1, 0.45)' }, 0.45);
        tl.call(() => hit('split'), [], 0);
        break;
      case 'shake':
        jitter(tl, actor, 'x', [-0.06, 0.06, -0.05, 0.05, -0.03, 0.02, 0], 0, 0.5, em);
        [0, 0.12, 0.24].forEach((t) => tl.call(() => hit('shake'), [], t));
        break;
      case 'wave':
        tl.to(chars, { y: em(-0.4), duration: 0.22, ease: 'power2.out', stagger: 0.05, yoyo: true, repeat: 1 });
        tl.call(() => hit('wave'), [], 0);
        break;
    }
    return tl;
  }

  /** Put a line back exactly at rest (after a perform was cut short). */
  function rest(line: Line) {
    line.tl?.kill();
    line.tl = null;
    const targets = [line.actor, ...line.chars, ...line.halves];
    gsap.killTweensOf(targets);
    gsap.set(targets, { clearProps: 'transform,opacity,fontWeight' });
  }

  // ---- Modes ----------------------------------------------------------------------------------

  const lineEls = [...el.querySelectorAll<HTMLElement>('.kt-line')];

  if (opts.mode === 'scroll') {
    for (const lineEl of lineEls) {
      const line = prepare(lineEl);
      if (!line) continue;
      const tl = lineEnter(line).pause();
      const trigger = ScrollTrigger.create({
        trigger: lineEl,
        start: 'top 92%',
        end: 'top 48%',
        scrub: opts.scrub > 0 ? opts.scrub : true,
        animation: tl,
        invalidateOnRefresh: true,
        onUpdate: (self) => {
          lineEl.dataset.progress = self.progress.toFixed(2);
        },
      });
      line.tl = tl;
      cleanups.push(() => {
        trigger.kill();
        delete lineEl.dataset.progress;
      });
    }
    // Scrolling back up undoes the lines, silently.
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (y !== lastY) backwards = y < lastY;
      lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    cleanups.push(() => window.removeEventListener('scroll', onScroll));
  }

  if (opts.mode === 'sequence') {
    const prepared = lineEls.map(prepare).filter((l): l is Line => !!l);
    const master = gsap.timeline({ paused: true, repeat: -1, repeatDelay: 0.5 });
    gsap.set(
      prepared.map((l) => l.el),
      { opacity: 0 },
    );
    for (const line of prepared) {
      const start = master.duration();
      master.set(line.el, { opacity: 1, y: 0 }, start);
      master.add(lineEnter(line), start);
      master.to(
        line.el,
        { opacity: 0, y: () => -0.25 * fontSize(line), duration: 0.45, ease: 'power2.in' },
        `+=${opts.hold}`,
      );
    }
    // Which phrase is showing, for tests and styling.
    master.eventCallback('onUpdate', () => {
      const t = master.time();
      let index = 0;
      prepared.forEach((l, i) => {
        if (Number(gsap.getProperty(l.el, 'opacity')) > 0.01 && t >= 0) index = i;
      });
      el.dataset.phrase = String(index);
    });
    const button = el.querySelector<HTMLButtonElement>('.kt-toggle');
    let wanted = opts.autoplay;
    let visible = false;
    const sync = () => {
      const run = wanted && visible;
      if (run !== playing) {
        playing = run;
        if (run) master.play();
        else master.pause();
      }
      el.dataset.playing = String(wanted);
      if (button) button.textContent = wanted ? 'Pause' : 'Play';
    };
    play = () => {
      wanted = true;
      sync();
    };
    pause = () => {
      wanted = false;
      sync();
    };
    const onToggle = () => (wanted ? pause() : play());
    if (button) {
      button.hidden = false;
      button.addEventListener('click', onToggle);
    }
    const stopView = onInView(el, (v) => {
      visible = v;
      sync();
    });
    sync();
    cleanups.push(() => {
      stopView();
      master.kill();
      if (button) {
        button.removeEventListener('click', onToggle);
        button.hidden = true;
        button.textContent = 'Pause';
      }
      delete el.dataset.playing;
      delete el.dataset.phrase;
    });
  }

  if (opts.mode === 'hover') {
    const shake = el.querySelector<HTMLElement>('.kt-words') ?? el;
    for (const lineEl of lineEls) {
      const line = prepare(lineEl);
      if (!line) continue;
      const go = () => {
        const now = performance.now();
        if (now - line.lastPlay < 180) return; // hover then click, or focus then click: once
        line.lastPlay = now;
        rest(line);
        line.tl = actPerform(line, shake);
        lineEl.dataset.acting = '';
        line.tl.eventCallback('onComplete', () => {
          delete lineEl.dataset.acting;
          gsap.set(shake, { clearProps: 'transform' });
        });
      };
      const onEnter = (e: PointerEvent) => {
        if (e.pointerType !== 'touch') go();
      };
      const onFocus = () => {
        if (lineEl.matches(':focus-visible')) go();
      };
      lineEl.addEventListener('pointerenter', onEnter);
      lineEl.addEventListener('click', go);
      lineEl.addEventListener('focus', onFocus);
      cleanups.push(() => {
        lineEl.removeEventListener('pointerenter', onEnter);
        lineEl.removeEventListener('click', go);
        lineEl.removeEventListener('focus', onFocus);
        delete lineEl.dataset.acting;
      });
    }
    cleanups.push(() => gsap.set(shake, { clearProps: 'transform' }));
  }

  if (opts.mode === 'marquee') {
    const track = el.querySelector<HTMLElement>('.kt-mq-track');
    const skew = el.querySelector<HTMLElement>('.kt-mq-skew');
    const group = track?.querySelector<HTMLElement>('.kt-mq-group');
    if (track && skew && group) {
      const clones: HTMLElement[] = [];
      let groupWidth = 0;
      const fill = () => {
        groupWidth = group.getBoundingClientRect().width;
        const need = Math.max(2, Math.ceil((skew.clientWidth * 1.8) / Math.max(1, groupWidth)) + 1);
        while (clones.length + 1 < need) {
          const clone = group.cloneNode(true) as HTMLElement;
          clone.setAttribute('aria-hidden', 'true');
          clone.classList.add('kt-mq-clone');
          track.append(clone);
          clones.push(clone);
        }
      };
      fill();
      const mro = new ResizeObserver(fill);
      mro.observe(skew);
      mro.observe(group);

      const air = sound.loop('components/air-loop', { gain: 0, filter: { type: 'lowpass', freq: 500, q: 1 } });
      let x = 0;
      let dir = 1;
      let speed = 0; // smoothed scroll speed, 0–1
      let lastY = window.scrollY;
      let visible = false;
      let wanted = true;
      let stopFrame: (() => void) | null = null;
      const button = el.querySelector<HTMLButtonElement>('.kt-toggle');

      const frame = (_t: number, deltaMs: number) => {
        const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
        const y = window.scrollY;
        const v = (y - lastY) / dt;
        lastY = y;
        if (Math.abs(v) > 30) dir = v > 0 ? 1 : -1;
        const target = Math.min(1, Math.abs(v) / opts.maxSpeed);
        speed += (target - speed) * (1 - Math.exp(-dt * (target > speed ? 10 : 3)));
        if (speed < 1e-3) speed = 0;
        const pxPerSec = (wanted ? opts.drift : 0) + speed * opts.maxSpeed * 0.5;
        x -= pxPerSec * dir * dt;
        if (groupWidth > 0) x = ((x % groupWidth) - groupWidth) % groupWidth;
        track.style.transform = `translate3d(${x.toFixed(2)}px,0,0)`;
        const sx = 1 + opts.stretch * speed;
        skew.style.transform =
          speed === 0
            ? ''
            : `scale(${sx.toFixed(3)}, ${(1 / Math.sqrt(sx)).toFixed(3)}) skewX(${(-dir * speed * 14).toFixed(2)}deg)`;
        el.style.setProperty('--kt-speed', speed.toFixed(3));
        air.set({
          gain: speed < 0.02 ? 0 : speed * 0.5,
          rate: 0.85 + speed * 0.4,
          filter: { freq: 500 + speed * 3000 },
        });
        // Idle: nothing to move, so stop the loop until the next scroll.
        if (pxPerSec === 0 && speed === 0) stop();
      };
      const start = () => {
        if (stopFrame || !visible) return;
        lastY = window.scrollY;
        stopFrame = onFrame(frame);
      };
      const stop = () => {
        stopFrame?.();
        stopFrame = null;
        air.set({ gain: 0 });
      };
      const onScroll = () => start();
      window.addEventListener('scroll', onScroll, { passive: true });
      const stopView = onInView(el, (v) => {
        visible = v;
        if (v) return start();
        stop();
        // Off screen it comes to rest, so it doesn't come back stretched.
        speed = 0;
        skew.style.transform = '';
        el.style.setProperty('--kt-speed', '0');
      });
      const sync = () => {
        el.dataset.playing = String(wanted);
        if (button) button.textContent = wanted ? 'Pause' : 'Play';
        if (wanted) start();
      };
      play = () => {
        wanted = true;
        sync();
      };
      pause = () => {
        wanted = false;
        sync();
      };
      const onToggle = () => (wanted ? pause() : play());
      if (button) {
        button.hidden = false;
        button.addEventListener('click', onToggle);
      }
      sync();
      cleanups.push(() => {
        stop();
        stopView();
        mro.disconnect();
        window.removeEventListener('scroll', onScroll);
        clones.forEach((c) => c.remove());
        track.style.transform = '';
        skew.style.transform = '';
        el.style.removeProperty('--kt-speed');
        if (button) {
          button.removeEventListener('click', onToggle);
          button.hidden = true;
          button.textContent = 'Pause';
        }
        delete el.dataset.playing;
      });
    }
  }

  return {
    play: () => play(),
    pause: () => pause(),
    destroy() {
      cleanups
        .splice(0)
        .reverse()
        .forEach((fn) => fn());
      delete el.dataset.live;
      delete el.dataset.direction;
      delete el.dataset.mounted;
    },
  };
}
