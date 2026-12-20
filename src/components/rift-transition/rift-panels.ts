import { gsap } from 'gsap';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { bottomPolygon, lineExtent, makeRiftLine, topPolygon, type RiftLineOptions } from './rift-line';
import { soundScope } from '../../lib/sound';
import './rift-transition.css';

export interface RiftPanelsOptions {
  /** Seconds for one tear. */
  duration: number;
  /** After the last panel comes the first again (and before the first, the last). */
  loop: boolean;
  /** Shape of the tear. */
  line: Partial<RiftLineOptions>;
  /** Called with the new index when a panel change starts. */
  onChange?: (index: number) => void;
}

export const defaults: RiftPanelsOptions = {
  duration: 1.2,
  loop: true,
  line: {},
};

export interface RiftPanelsInstance {
  next(): void;
  prev(): void;
  go(index: number): void;
  readonly index: number;
  destroy(): void;
}

const SVG = 'http://www.w3.org/2000/svg';

/**
 * Expects `<div><div class="rp-stage"><article class="rp-panel">…</article>…</div></div>`,
 * optionally with `.rp-prev`, `.rp-next` buttons and a `.rp-status` element.
 *
 * Going forward, the current panel tears along a new jagged line every time and its two
 * halves pull apart to show the next one. Going back runs the same thing in reverse:
 * the halves of the previous panel come together over the current one.
 */
export function mount(el: HTMLElement, options: Partial<RiftPanelsOptions> = {}): RiftPanelsInstance {
  const opts = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const stage = el.querySelector<HTMLElement>('.rp-stage')!;
  const panels = [...stage.querySelectorAll<HTMLElement>(':scope > .rp-panel')];
  const prevBtn = el.querySelector<HTMLButtonElement>('.rp-prev');
  const nextBtn = el.querySelector<HTMLButtonElement>('.rp-next');
  const status = el.querySelector<HTMLElement>('.rp-status');
  const count = panels.length;
  let index = 0;
  let current: gsap.core.Timeline | null = null;
  let finishCurrent: (() => void) | null = null;

  // Sound: going forward, a rip runs along the line and the halves rush apart; going back,
  // they rush together and seal with a soft thud. Reduced motion crossfades: just a light swish.
  const sound = soundScope();
  function tearSound(direction: 1 | -1) {
    const d = opts.duration;
    if (reduced) {
      sound.play(['components/swish-1', 'components/swish-2'], { gain: 0.08, rate: 1.2, vary: 0.05 });
    } else if (direction === 1) {
      sound.play(['components/tear-1', 'components/tear-2'], { gain: 0.42, vary: 0.06, varyGain: 0.15 });
      sound.play(['components/whoosh-1', 'components/whoosh-2'], {
        gain: 0.22,
        rate: 0.85,
        vary: 0.05,
        delay: d * 0.28,
      });
    } else {
      sound.play(['components/whoosh-1', 'components/whoosh-2'], { gain: 0.2, rate: 0.95, vary: 0.05 });
      sound.play('components/seal', { gain: 0.4, vary: 0.05, delay: d * 0.74 });
    }
  }

  function show(i: number) {
    panels.forEach((panel, k) => {
      const on = k === i;
      panel.toggleAttribute('data-current', on);
      panel.inert = !on;
    });
  }

  function updateControls() {
    if (prevBtn) prevBtn.disabled = !opts.loop && index === 0;
    if (nextBtn) nextBtn.disabled = !opts.loop && index === count - 1;
    if (status) {
      const title = panels[index].querySelector('h2, h3')?.textContent?.trim();
      status.textContent = `${index + 1} / ${count}${title ? `: ${title}` : ''}`;
    }
  }

  /** Two copies of `panel`, cut along a fresh line, plus the glowing rip between them. */
  function makeHalves(panel: HTMLElement) {
    const line = makeRiftLine(opts.line);
    const { min, max } = lineExtent(line);
    const halves = (['top', 'bottom'] as const).map((side) => {
      const wrap = document.createElement('div');
      wrap.className = `rp-half rp-half--${side}`;
      wrap.setAttribute('aria-hidden', 'true');
      wrap.inert = true;
      const copy = panel.cloneNode(true) as HTMLElement;
      copy.removeAttribute('data-current');
      copy.classList.add('rp-copy');
      copy.style.clipPath = side === 'top' ? topPolygon(line) : bottomPolygon(line);
      wrap.append(copy);
      stage.append(wrap);
      return wrap;
    });

    // Drawn in real pixels, so the stroke isn't stretched and the dash trick
    // (pathLength 1, offset from 1 to 0) draws it in one sweep.
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'rp-rip');
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.setAttribute('aria-hidden', 'true');
    const rip = document.createElementNS(SVG, 'polyline');
    rip.setAttribute('points', line.map(([x, y]) => `${(x * w) / 100},${(y * h) / 100}`).join(' '));
    rip.setAttribute('pathLength', '1');
    svg.append(rip);
    stage.append(svg);

    return { top: halves[0], bottom: halves[1], svg, rip, min, max };
  }

  /** The tear from `outgoing` to `incoming`, paused at the start. */
  function tearTimeline(outgoing: HTMLElement, incoming: HTMLElement) {
    const { top, bottom, svg, rip, min, max } = makeHalves(outgoing);
    const d = opts.duration;
    const tilt = gsap.utils.random(2, 4.5);
    const pull = d * 0.7;
    const tl = gsap.timeline({ paused: true });
    tl.fromTo(rip, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: d * 0.28, ease: 'power2.in' }, 0)
      .fromTo(
        top,
        { yPercent: 0, rotation: 0 },
        // Far enough that the lowest point of the top half leaves the frame.
        { yPercent: -(max + 6), rotation: -tilt, duration: pull, ease: 'power3.in' },
        d * 0.22,
      )
      .fromTo(
        bottom,
        { yPercent: 0, rotation: 0 },
        { yPercent: 100 - min + 6, rotation: tilt * 0.8, duration: pull, ease: 'power3.in' },
        d * 0.22,
      )
      .fromTo(svg, { opacity: 1 }, { opacity: 0, duration: d * 0.2, ease: 'none' }, d * 0.36)
      .fromTo(
        incoming,
        { scale: 1.1, filter: 'brightness(0.45)' },
        { scale: 1, filter: 'brightness(1)', duration: d * 0.78, ease: 'power3.out' },
        d * 0.22,
      );
    const cleanup = () => {
      top.remove();
      bottom.remove();
      svg.remove();
      gsap.set(incoming, { clearProps: 'transform,filter' });
      gsap.set(outgoing, { clearProps: 'transform,filter' });
    };
    return { tl, cleanup };
  }

  function go(target: number, direction?: 1 | -1) {
    if (count < 2) return;
    const to = opts.loop ? ((target % count) + count) % count : gsap.utils.clamp(0, count - 1, target);
    if (to === index) return;
    finishCurrent?.(); // a click mid-tear finishes the current tear at once, then starts the next
    const dir = direction ?? (to > index ? 1 : -1);
    const from = index;
    index = to;
    updateControls();
    opts.onChange?.(to);
    el.dataset.animating = '';
    tearSound(dir);

    const done = () => {
      show(to);
      current = null;
      finishCurrent = null;
      delete el.dataset.animating;
    };

    if (reduced) {
      // A short crossfade instead of the tear.
      panels[to].toggleAttribute('data-current', true);
      const tween = gsap.fromTo(panels[to], { opacity: 0 }, { opacity: 1, duration: 0.3, onComplete: finish });
      function finish() {
        tween.kill();
        gsap.set(panels[to], { clearProps: 'opacity' });
        done();
      }
      finishCurrent = finish;
      return;
    }

    if (dir === 1) {
      // Forward: the current panel tears open over the next one.
      const { tl, cleanup } = tearTimeline(panels[from], panels[to]);
      panels[to].toggleAttribute('data-current', true);
      panels[from].toggleAttribute('data-current', false);
      const finish = () => {
        tl.kill();
        cleanup();
        done();
      };
      tl.eventCallback('onComplete', finish);
      current = tl.play();
      finishCurrent = finish;
    } else {
      // Back: the halves of the earlier panel close over the current one.
      const { tl, cleanup } = tearTimeline(panels[to], panels[from]);
      const finish = () => {
        tl.kill();
        cleanup();
        done();
      };
      tl.progress(1);
      tl.eventCallback('onReverseComplete', finish);
      current = tl.reverse();
      finishCurrent = finish;
    }
  }

  const next = () => go(index + 1, 1);
  const prev = () => go(index - 1, -1);

  // Keys, when focus is anywhere in the component.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'PageDown') next();
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') prev();
    else return;
    e.preventDefault();
  };

  // Horizontal swipe (vertical swipes still scroll the page).
  let startX = 0;
  let startY = 0;
  let tracking = false;
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    tracking = true;
    startX = e.clientX;
    startY = e.clientY;
  };
  const onUp = (e: PointerEvent) => {
    if (!tracking) return;
    tracking = false;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0) next();
      else prev();
    }
  };
  const onCancel = () => (tracking = false);

  el.addEventListener('keydown', onKey);
  stage.addEventListener('pointerdown', onDown);
  stage.addEventListener('pointerup', onUp);
  stage.addEventListener('pointercancel', onCancel);
  prevBtn?.addEventListener('click', prev);
  nextBtn?.addEventListener('click', next);

  show(0);
  updateControls();
  el.classList.add('rp--ready');
  el.dataset.mounted = '';

  return {
    next,
    prev,
    go: (i: number) => go(i),
    get index() {
      return index;
    },
    destroy() {
      finishCurrent?.();
      current?.kill();
      el.removeEventListener('keydown', onKey);
      stage.removeEventListener('pointerdown', onDown);
      stage.removeEventListener('pointerup', onUp);
      stage.removeEventListener('pointercancel', onCancel);
      prevBtn?.removeEventListener('click', prev);
      nextBtn?.removeEventListener('click', next);
      sound.dispose();
      panels.forEach((panel) => {
        panel.inert = false;
        panel.removeAttribute('data-current');
      });
      el.classList.remove('rp--ready');
      delete el.dataset.animating;
      delete el.dataset.mounted;
    },
  };
}
