import { onFrame } from '../../lib/loop';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import './follow-eyes.css';

export interface FollowEyesOptions {
  /** Seconds with nothing happening before they doze off. 0 = never. */
  dozeAfter: number;
  /** Average seconds between one creature's blinks. 0 = never. */
  blinkEvery: number;
  /** Squint when the pointer comes within this many eye-widths of an eye. 0 = never. */
  squint: number;
  /** Degrees the body leans toward what it's looking at. */
  lean: number;
  /** What makes them jump: a click anywhere on the page, only on this element, or nothing. */
  surprise: 'page' | 'self' | 'none';
  /** Look at whatever gets keyboard focus (and the caret, in a text field). */
  watchFocus: boolean;
  /** While focus is inside an element matching this, creatures with paws cover their eyes. */
  cover: string;
}

export const defaults: FollowEyesOptions = {
  dozeAfter: 14,
  blinkEvery: 4.5,
  squint: 1.6,
  lean: 4,
  surprise: 'page',
  watchFocus: true,
  cover: '[data-fe-cover]',
};

export interface FollowEyesInstance {
  destroy(): void;
}

interface Eye {
  g: SVGGElement;
  pupil: SVGGElement;
  top: SVGElement;
  bottom: SVGElement;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  px: number;
  py: number;
  /** Where it is on screen this frame, in CSS px. */
  sx: number;
  sy: number;
  lid: number;
  low: number;
  written: string;
}

interface Paw {
  g: SVGGElement;
  rest: [number, number];
  cover: [number, number];
  t: number;
  written: string;
}

interface Face {
  svg: SVGSVGElement;
  rig: SVGGElement | null;
  eyes: Eye[];
  paws: Paw[];
  /** Screen px per SVG unit. */
  scale: number;
  wide: number;
  wideV: number;
  lean: number;
  blinkAt: number;
  mood: string;
  rigWritten: string;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (dt: number, tau: number) => 1 - Math.exp(-dt / Math.max(1e-3, tau));
const BLINK = 0.17; // seconds, closed and open again

/** The blink: closes fast, opens a little slower. */
function blinkCurve(t: number) {
  if (t < 0 || t > BLINK) return 0;
  const k = t / BLINK;
  return k < 0.4 ? k / 0.4 : 1 - (k - 0.4) / 0.6;
}

/**
 * Expects (as FollowEyes.tsx renders it):
 *   <div class="fe">                                  ← el
 *     <svg class="fe-creature"><g class="fe-rig">
 *       <g class="fe-eye" data-cx data-cy data-rx data-ry data-pr>
 *         … <g class="fe-pupil"> … <ellipse class="fe-lid-top"> <ellipse class="fe-lid-bottom">
 *       <g class="fe-paw" data-rest="x y" data-cover="x y">   (optional)
 *     …anything else, e.g. a form with <div data-fe-cover> round its password field
 */
export function mount(el: HTMLElement, options: Partial<FollowEyesOptions> = {}): FollowEyesInstance {
  const opts: FollowEyesOptions = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  if (reduced) el.dataset.motion = 'reduced';

  const faces: Face[] = [...el.querySelectorAll<SVGSVGElement>('svg.fe-creature')].map((svg) => ({
    svg,
    rig: svg.querySelector<SVGGElement>('.fe-rig'),
    eyes: [...svg.querySelectorAll<SVGGElement>('.fe-eye')].map((g) => {
      const n = (k: string) => parseFloat(g.dataset[k] ?? '0');
      return {
        g,
        pupil: g.querySelector<SVGGElement>('.fe-pupil')!,
        top: g.querySelector<SVGElement>('.fe-lid-top')!,
        bottom: g.querySelector<SVGElement>('.fe-lid-bottom')!,
        cx: n('cx'),
        cy: n('cy'),
        rx: n('rx'),
        ry: n('ry'),
        px: 0,
        py: 0,
        sx: 0,
        sy: 0,
        lid: 0.04,
        low: 0,
        written: '',
      };
    }),
    paws: [...svg.querySelectorAll<SVGGElement>('.fe-paw')].map((g) => {
      const pair = (s: string | undefined) => (s ?? '0 0').split(' ').map(Number) as [number, number];
      return { g, rest: pair(g.dataset.rest), cover: pair(g.dataset.cover), t: 0, written: '' };
    }),
    scale: 1,
    wide: 0,
    wideV: 0,
    lean: 0,
    blinkAt: -1,
    mood: 'awake',
    rigWritten: '',
  }));

  // ---- What they look at --------------------------------------------------------------------
  const pointer = { x: 0, y: 0, at: -1, touch: false, down: false };
  let focusEl: HTMLElement | null = null;
  let focusAt = -1;
  /** Counts input events, so the most recent of pointer and focus wins. */
  let seq = 0;
  let clock = 0;
  let wideUntil = -1;
  let lastActivity = performance.now();
  let dozing = false;
  let covering = false;
  let peeking = false;
  let visible = false;

  const measure = document.createElement('canvas').getContext('2d');

  /** The caret in a text field, or the middle of anything else. */
  function focusPoint(target: HTMLElement): { x: number; y: number } {
    const rect = target.getBoundingClientRect();
    const field =
      target instanceof HTMLInputElement && /^(text|email|search|password|tel|url)$/.test(target.type) ? target : null;
    if (!field || !measure) return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    const cs = getComputedStyle(field);
    measure.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const pos = field.selectionStart ?? field.value.length;
    let text = field.value.slice(0, pos);
    if (field.type === 'password') text = '•'.repeat(text.length);
    const left = rect.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
    const x = Math.min(left + measure.measureText(text).width - field.scrollLeft, rect.right - 8);
    return { x, y: rect.top + rect.height / 2 };
  }

  function secretField(group: Element | null) {
    return group?.querySelector<HTMLInputElement>('input[data-fe-secret]') ?? null;
  }

  /** Where everyone looks now: a point on screen, or null to look ahead. */
  function gaze(): { x: number; y: number } | null {
    if (peeking) {
      const field = secretField(document.activeElement?.closest(opts.cover) ?? null);
      if (field) return focusPoint(field);
    }
    const usePointer = pointer.at >= 0 && (!pointer.touch || pointer.down);
    if (focusEl && focusAt > pointer.at && document.contains(focusEl)) return focusPoint(focusEl);
    if (usePointer) return pointer;
    return null;
  }

  // ---- Sound ------------------------------------------------------------------------------
  const sound = soundScope();
  let snoreTimer = 0;
  function snoreCycle() {
    window.clearTimeout(snoreTimer);
    if (!dozing || !visible) return;
    sound.play('follow-eyes/breath', { gain: 0.12, rate: 0.92, vary: 0.04 });
    snoreTimer = window.setTimeout(() => {
      if (!dozing || !visible) return;
      sound.play('follow-eyes/snore', {
        gain: 0.16,
        rate: 0.85,
        vary: 0.05,
        filter: { type: 'lowpass', freq: 1500 },
      });
      snoreTimer = window.setTimeout(snoreCycle, 2400);
    }, 1500);
  }

  // ---- Moods ------------------------------------------------------------------------------
  function setMood(face: Face, mood: string) {
    if (face.mood === mood) return;
    face.mood = mood;
    face.svg.dataset.mood = mood;
  }

  function activity() {
    lastActivity = performance.now();
    if (!dozeTimer) armDoze();
    if (dozing) {
      dozing = false;
      el.removeAttribute('data-dozing');
      window.clearTimeout(snoreTimer);
      wideUntil = clock + 0.35; // a little start
      sound.play('follow-eyes/hm', { gain: 0.2, vary: 0.08 });
    }
  }

  let dozeTimer = 0;
  function armDoze() {
    window.clearTimeout(dozeTimer);
    if (!opts.dozeAfter) return;
    const left = opts.dozeAfter * 1000 - (performance.now() - lastActivity);
    dozeTimer = window.setTimeout(
      () => {
        dozeTimer = 0;
        if (performance.now() - lastActivity < opts.dozeAfter * 1000 - 50) return armDoze();
        if (!visible || covering) return armDoze();
        dozing = true;
        el.dataset.dozing = '';
        snoreCycle();
        kick();
      },
      Math.max(50, left),
    );
  }

  let blinkTimer = 0;
  function armBlink() {
    window.clearTimeout(blinkTimer);
    if (reduced || !opts.blinkEvery || !faces.length) return;
    const delay = (opts.blinkEvery * (0.35 + Math.random() * 1.3) * 1000) / Math.sqrt(faces.length * 2);
    blinkTimer = window.setTimeout(() => {
      if (visible && !dozing) {
        const face = faces[Math.floor(Math.random() * faces.length)];
        blink(face);
        // Now and then, a double blink.
        if (Math.random() < 0.2) window.setTimeout(() => blink(face), 260);
      }
      armBlink();
    }, delay);
  }

  function blink(face: Face) {
    if (dozing || covering) return;
    face.blinkAt = clock;
    const size = face.svg.getBoundingClientRect().width;
    sound.play('anima/tick', {
      gain: 0.12 * Math.min(1, Math.max(0.5, size / 260)),
      rate: 1.5,
      vary: 0.12,
      throttle: 90,
    });
    kick();
  }

  function updateCover() {
    const group = document.activeElement?.closest(opts.cover) ?? null;
    const hasPaws = faces.some((f) => f.paws.length);
    const nextCover = !!group && hasPaws;
    const field = secretField(group);
    const nextPeek = nextCover && !!field && field.type !== 'password';
    if (nextCover !== covering) {
      sound.play(nextCover ? 'components/petal-1' : 'components/petal-2', { gain: 0.25, vary: 0.06 });
    } else if (nextPeek && !peeking) {
      sound.play('anima/bind', { gain: 0.18, rate: 1.3 });
    }
    covering = nextCover;
    peeking = nextPeek;
    el.toggleAttribute('data-covering', covering);
    el.toggleAttribute('data-peeking', peeking);
    kick();
  }

  // ---- The loop: runs while something is moving, then stops -------------------------------
  let stopLoop: (() => void) | null = null;
  let quiet = 0;

  function kick() {
    quiet = 0;
    if (!stopLoop && visible) stopLoop = onFrame(tick);
  }

  function tick(_t: number, deltaMs: number) {
    const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
    clock += dt;
    if (frame(dt)) quiet = 0;
    else if (++quiet > 3) {
      stopLoop?.();
      stopLoop = null;
    }
  }

  function frame(dt: number): boolean {
    let busy = false;
    const target = gaze();
    const surprised = clock < wideUntil;
    if (surprised) busy = true;

    // Read every position first, then write.
    for (const face of faces) {
      const rect = face.svg.getBoundingClientRect();
      face.scale = rect.width / 200;
      for (const eye of face.eyes) {
        eye.sx = rect.left + eye.cx * face.scale;
        eye.sy = rect.top + eye.cy * face.scale;
      }
    }

    for (const face of faces) {
      const mood = dozing ? 'dozing' : surprised ? 'surprised' : covering ? 'covering' : 'awake';
      setMood(face, mood);

      // Wide eyes: a springy pop (a plain step with reduced motion).
      const wideTarget = surprised ? 1 : 0;
      if (reduced) face.wide = wideTarget;
      else {
        face.wideV += ((wideTarget - face.wide) * 320 - face.wideV * 16) * dt;
        face.wide += face.wideV * dt;
      }
      if (Math.abs(face.wide - wideTarget) > 0.002 || Math.abs(face.wideV) > 0.01) busy = true;

      // How close the pointer is, for the squint.
      let near = Infinity;
      if (target && pointer.at >= 0 && target === pointer) {
        for (const eye of face.eyes) {
          near = Math.min(near, Math.hypot(target.x - eye.sx, target.y - eye.sy) / (eye.rx * 2 * face.scale));
        }
      }
      const squinting = !dozing && !surprised && opts.squint > 0 && near < opts.squint;

      // Lean toward what it's looking at.
      const cx = face.eyes.length ? face.eyes.reduce((s, e) => s + e.sx, 0) / face.eyes.length : 0;
      const leanTarget =
        reduced || !target || dozing ? 0 : Math.max(-1, Math.min(1, (target.x - cx) / 500)) * opts.lean;
      face.lean += (leanTarget - face.lean) * ease(dt, 0.25);
      if (Math.abs(face.lean - leanTarget) > 0.01) busy = true;

      const blinkT = face.blinkAt >= 0 ? clock - face.blinkAt : -1;
      if (blinkT > BLINK) face.blinkAt = -1;
      const blinking = blinkCurve(blinkT);
      if (face.blinkAt >= 0) busy = true;

      // Paws: up over the eyes while covering; one comes down a little to peek.
      face.paws.forEach((paw, i) => {
        const to = covering ? (peeking && i === face.paws.length - 1 ? 0.45 : 1) : 0;
        paw.t = reduced ? to : paw.t + (to - paw.t) * ease(dt, to > paw.t ? 0.12 : 0.18);
        if (Math.abs(paw.t - to) > 0.002) busy = true;
        else paw.t = to;
        const x = lerp(paw.rest[0], paw.cover[0], paw.t);
        const y = lerp(paw.rest[1], paw.cover[1], paw.t);
        const tr = `translate(${x.toFixed(2)} ${y.toFixed(2)})`;
        if (tr !== paw.written) paw.g.setAttribute('transform', (paw.written = tr));
      });

      face.eyes.forEach((eye, i) => {
        // Pupils: toward the target, further the further away it is, inside the white.
        let tx = 0;
        let ty = dozing ? 0.55 : 0.08;
        if (target && !dozing) {
          const dx = target.x - eye.sx;
          const dy = target.y - eye.sy;
          const dist = Math.hypot(dx, dy);
          const reach = 1 - Math.exp(-dist / (60 + eye.rx * face.scale * 2));
          if (dist > 0.5) {
            tx = (dx / dist) * reach;
            ty = (dy / dist) * reach;
          }
        }
        const pr = parseFloat(eye.g.dataset.pr ?? '0');
        const maxX = Math.max(0, eye.rx - pr * 1.05);
        const maxY = Math.max(0, eye.ry - pr * 1.05);
        const k = reduced ? 1 : ease(dt, dozing ? 0.8 : 0.05);
        eye.px += (tx * maxX - eye.px) * k;
        eye.py += (ty * maxY - eye.py) * k;
        if (Math.abs(tx * maxX - eye.px) + Math.abs(ty * maxY - eye.py) > 0.02) busy = true;

        // Lids.
        const peekEye = peeking && face.paws.length > 0 && i === face.eyes.length - 1;
        let lidTo = 0.04;
        let lowTo = 0;
        if (dozing) {
          // Shut, with the lids meeting in a sleepy line.
          lidTo = 0.93;
          lowTo = 0.1;
        } else if (covering && !peekEye) lidTo = 0.9;
        else if (peekEye) {
          lidTo = 0.3;
          lowTo = 0.2;
        } else if (surprised) lidTo = -0.15;
        else if (squinting) {
          lidTo = 0.42;
          lowTo = 0.34;
        }
        const lk = reduced ? 1 : ease(dt, dozing ? 1.1 : 0.06);
        eye.lid += (lidTo - eye.lid) * lk;
        eye.low += (lowTo - eye.low) * lk;
        if (Math.abs(eye.lid - lidTo) + Math.abs(eye.low - lowTo) > 0.003) busy = true;
        const closed = Math.max(eye.lid, blinking * 1.05);

        const s = 1 + face.wide * 0.14;
        const ps = 1 - face.wide * 0.3;
        const parts = [
          `translate(${eye.cx} ${eye.cy}) scale(${s.toFixed(3)}) translate(${-eye.cx} ${-eye.cy})`,
          `translate(${(eye.cx + eye.px).toFixed(2)} ${(eye.cy + eye.py).toFixed(2)}) scale(${ps.toFixed(3)})`,
          `translate(0 ${(closed * eye.ry * 2.1).toFixed(2)})`,
          `translate(0 ${(-eye.low * eye.ry * 1.05).toFixed(2)})`,
        ];
        const key = parts.join('|');
        if (key !== eye.written) {
          eye.written = key;
          eye.g.setAttribute('transform', parts[0]);
          eye.pupil.setAttribute('transform', parts[1]);
          eye.top.setAttribute('transform', parts[2]);
          eye.bottom.setAttribute('transform', parts[3]);
        }
      });

      const rig = `rotate(${face.lean.toFixed(2)} 100 196)`;
      if (face.rig && rig !== face.rigWritten) face.rig.setAttribute('transform', (face.rigWritten = rig));
    }
    return busy;
  }

  // ---- Input ------------------------------------------------------------------------------
  const onMove = (e: PointerEvent) => {
    const touch = e.pointerType === 'touch';
    if (touch && !pointer.down) return;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.touch = touch;
    pointer.at = ++seq;
    activity();
    kick();
  };
  const onDown = (e: PointerEvent) => {
    pointer.down = true;
    pointer.touch = e.pointerType === 'touch';
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.at = ++seq;
    activity();
    const inside = el.contains(e.target as Node);
    if (visible && (opts.surprise === 'page' || (opts.surprise === 'self' && inside))) {
      wideUntil = clock + 0.7;
      sound.play('ai-studio/boing', {
        gain: 0.16,
        rate: 1.35,
        vary: 0.08,
        duration: 0.6,
        fadeOut: 0.25,
        throttle: 180,
      });
    }
    kick();
  };
  const onUp = (e: PointerEvent) => {
    pointer.down = false;
    if (e.pointerType === 'touch') kick(); // look ahead again
  };
  const onLeaveWindow = (e: PointerEvent) => {
    if (e.relatedTarget === null && e.pointerType !== 'touch') {
      pointer.at = -1;
      kick();
    }
  };
  const onFocusIn = (e: FocusEvent) => {
    activity();
    if (opts.watchFocus && e.target instanceof HTMLElement) {
      focusEl = e.target;
      focusAt = ++seq;
    }
    updateCover();
  };
  const onFocusOut = () => {
    window.setTimeout(() => {
      if (!document.activeElement || document.activeElement === document.body) focusEl = null;
      updateCover();
    }, 0);
  };
  const onTyping = () => {
    activity();
    if (focusEl) focusAt = ++seq;
    kick();
  };
  const onScroll = () => {
    activity();
    kick();
  };

  // "Show password": a checkbox marked data-fe-show switches the field and the creature peeks.
  const shows = [...el.querySelectorAll<HTMLInputElement>('input[type="checkbox"][data-fe-show]')];
  const onShow = (e: Event) => {
    const box = e.currentTarget as HTMLInputElement;
    const field = secretField(box.closest(opts.cover));
    if (field) field.type = box.checked ? 'text' : 'password';
    updateCover();
  };
  shows.forEach((box) => {
    box.addEventListener('change', onShow);
    const field = secretField(box.closest(opts.cover));
    if (field) field.type = box.checked ? 'text' : 'password';
  });

  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', onDown, { passive: true });
  window.addEventListener('pointerup', onUp, { passive: true });
  window.addEventListener('pointercancel', onUp, { passive: true });
  document.addEventListener('pointerout', onLeaveWindow, { passive: true });
  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('focusout', onFocusOut);
  document.addEventListener('input', onTyping);
  document.addEventListener('keyup', onTyping);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });

  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) {
      kick();
      armBlink();
    } else {
      window.clearTimeout(blinkTimer);
      window.clearTimeout(snoreTimer);
    }
  });
  io.observe(el);
  armDoze();
  updateCover();
  el.dataset.mounted = '';

  return {
    destroy() {
      stopLoop?.();
      stopLoop = null;
      io.disconnect();
      window.clearTimeout(dozeTimer);
      window.clearTimeout(blinkTimer);
      window.clearTimeout(snoreTimer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.removeEventListener('pointerout', onLeaveWindow);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('input', onTyping);
      document.removeEventListener('keyup', onTyping);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      shows.forEach((box) => box.removeEventListener('change', onShow));
      sound.dispose();
      for (const face of faces) {
        face.svg.dataset.mood = 'awake';
        face.rig?.removeAttribute('transform');
        for (const eye of face.eyes) {
          eye.g.removeAttribute('transform');
          eye.pupil.setAttribute('transform', `translate(${eye.cx} ${eye.cy})`);
          eye.top.removeAttribute('transform');
          eye.bottom.removeAttribute('transform');
        }
        for (const paw of face.paws) paw.g.setAttribute('transform', `translate(${paw.rest[0]} ${paw.rest[1]})`);
      }
      for (const a of ['data-dozing', 'data-covering', 'data-peeking', 'data-motion', 'data-mounted'])
        el.removeAttribute(a);
    },
  };
}
