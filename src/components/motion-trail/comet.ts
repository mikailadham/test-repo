import {
  CANVAS_BLEND,
  clamp,
  frameRunner,
  glowSprite,
  softSprite,
  local,
  stageCanvas,
  type ModeContext,
  type ModeInstance,
} from './shared';
import { onInView } from '../../lib/in-view';

interface Point {
  x: number;
  y: number;
  t: number;
}

/** Hues for the rainbow sprites. */
const HUES = 24;
/** Seconds the intro flight takes. */
const FLIGHT = 2.6;

/**
 * A glowing head follows the pointer (or a finger) on a spring, and leaves a smooth trail:
 * the head's positions over the last copies × spacing ms, stamped as soft glows that shrink
 * and fade with age. A fast flick stretches the trail out; a slow one keeps it short.
 */
export function comet({ el, stage, opts, reduced, sound }: ModeContext): ModeInstance {
  const life = Math.max(50, opts.copies * opts.spacing); // ms
  const view = stageCanvas(stage, () => {
    if (!placed) home();
    draw(performance.now());
  });
  const g = view.ctx;

  const sprites =
    opts.color === 'rainbow'
      ? Array.from({ length: HUES }, (_, i) => softSprite(`hsl(${(i / HUES) * 360} 95% 62%)`))
      : [softSprite(opts.color)];
  const headSprite = glowSprite(opts.color === 'rainbow' ? '#fff3c4' : opts.color, 0.3);

  const head = { x: 0, y: 0, vx: 0, vy: 0 };
  const target = { x: 0, y: 0 };
  let placed = false;
  const points: Point[] = [];
  let lastSample = -Infinity;
  let flight: { start: number } | null = null;
  let flown = false;

  // Sound: air that rises and brightens with the comet's speed.
  const air = sound.loop('components/air-loop', { gain: 0, filter: { type: 'lowpass', freq: 400, q: 0.8 } });
  let fastBefore = false;

  function home() {
    const { w, h } = view.size;
    head.x = target.x = w / 2;
    head.y = target.y = h / 2;
    head.vx = head.vy = 0;
    placed = w > 0;
  }
  home();

  const radius = () => clamp(Math.min(view.size.w, view.size.h) * 0.024, 6, 16);

  function spriteAt(age: number, now: number) {
    if (sprites.length === 1) return sprites[0];
    const hue = ((now / 1000) * 0.11 + age * 0.62) % 1;
    return sprites[Math.floor(hue * HUES) % HUES];
  }

  function draw(now: number) {
    view.clear();
    const r0 = radius();
    if (!reduced && points.length) {
      g.globalCompositeOperation = CANVAS_BLEND[opts.blend];
      // Walk the path from the head back to the oldest point, stamping a glow every few pixels.
      const path: Point[] = [{ x: head.x, y: head.y, t: now }, ...points];
      let carry = 0;
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i];
        const b = path[i + 1];
        const seg = Math.hypot(b.x - a.x, b.y - a.y);
        let d = carry;
        while (d <= seg) {
          const f = seg > 0 ? d / seg : 0;
          const t = a.t + (b.t - a.t) * f;
          const age = clamp((now - t) / life, 0, 1);
          const r = r0 * 2.4 * Math.pow(1 - age, 0.75);
          const alpha = (1 - opts.fade * age) * 0.3;
          if (r < 0.4 || alpha < 0.005) break;
          g.globalAlpha = alpha;
          g.drawImage(spriteAt(age, now), a.x + (b.x - a.x) * f - r, a.y + (b.y - a.y) * f - r, r * 2, r * 2);
          d += Math.max(1, r * 0.2);
        }
        carry = Math.max(0, d - seg);
      }
    }
    // The head: a bright core in a wide halo.
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.9;
    g.drawImage(headSprite, head.x - r0 * 3.2, head.y - r0 * 3.2, r0 * 6.4, r0 * 6.4);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(head.x, head.y, r0 * 0.55, 0, Math.PI * 2);
    g.fill();
  }

  function flightTarget(now: number) {
    if (!flight) return;
    const p = (now - flight.start) / 1000 / FLIGHT;
    const { w, h } = view.size;
    if (p >= 1) {
      flight = null;
      target.x = w / 2;
      target.y = h / 2;
      return;
    }
    // A figure of eight that widens and closes again, ending back in the middle.
    const a = p * Math.PI * 4;
    const swell = Math.sin(p * Math.PI);
    target.x = w / 2 + Math.sin(a) * w * 0.36 * swell;
    target.y = h / 2 + Math.sin(a * 2) * h * 0.26 * swell;
  }

  const runner = frameRunner(el, (dt, now) => {
    flightTarget(now);
    if (reduced) {
      head.x = target.x;
      head.y = target.y;
      head.vx = head.vy = 0;
    } else {
      // A slightly loose spring, so the head swoops round corners instead of snapping.
      // Small steps, so a slow frame still samples a curve rather than a polygon.
      const k = 210;
      const damp = 2 * Math.sqrt(k) * 0.72;
      const steps = Math.min(10, Math.max(1, Math.ceil(dt / 0.005)));
      const sub = dt / steps;
      for (let i = 1; i <= steps; i++) {
        const t = now - dt * 1000 * (1 - i / steps);
        head.vx += ((target.x - head.x) * k - head.vx * damp) * sub;
        head.vy += ((target.y - head.y) * k - head.vy * damp) * sub;
        head.x += head.vx * sub;
        head.y += head.vy * sub;
        const last = points[0];
        const moved = !last || Math.abs(last.x - head.x) + Math.abs(last.y - head.y) > 0.3;
        if (moved && t - lastSample >= Math.min(opts.spacing, 16) - 1) {
          lastSample = t;
          points.unshift({ x: head.x, y: head.y, t });
        }
      }
      while (points.length && now - points[points.length - 1].t > life) points.pop();
    }
    draw(now);

    const speed = Math.hypot(head.vx, head.vy);
    const s = clamp(speed / Math.max(600, view.size.w * 3), 0, 1);
    air.set({ gain: s < 0.03 ? 0 : 0.34 * s, rate: 0.8 + 0.55 * s, filter: { freq: 380 + 3200 * s } }, 0.06);
    const fast = s > 0.55;
    if (fast && !fastBefore)
      sound.play(['components/swish-1', 'components/swish-2'], { gain: 0.12, vary: 0.1, throttle: 260 });
    fastBefore = fast;

    const settled =
      !flight &&
      Math.abs(head.x - target.x) < 0.3 &&
      Math.abs(head.y - target.y) < 0.3 &&
      speed < 1 &&
      points.length === 0;
    if (settled) {
      draw(now);
      air.set({ gain: 0 }, 0.1);
      el.dataset.settled = '';
    } else delete el.dataset.settled;
    return !settled;
  });

  function fly() {
    if (reduced) return;
    flight = { start: performance.now() };
    runner.wake();
  }

  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' && !e.isPrimary) return;
    const p = local(stage, e);
    target.x = p.x;
    target.y = p.y;
    flight = null;
    runner.wake();
  };
  const onDown = (e: PointerEvent) => {
    onMove(e);
    if (e.pointerType !== 'mouse') stage.setPointerCapture?.(e.pointerId);
  };
  const onLeave = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    // The comet glides back to the middle and waits.
    target.x = view.size.w / 2;
    target.y = view.size.h / 2;
    runner.wake();
  };
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerdown', onDown);
  stage.addEventListener('pointerleave', onLeave);

  const button = el.querySelector<HTMLButtonElement>('.mt-play');
  const onPlay = () => fly();
  button?.addEventListener('click', onPlay);

  const stopView = onInView(stage, (visible) => {
    runner.setVisible(visible);
    if (visible && !flown) {
      flown = true;
      fly();
    }
    if (!visible) air.set({ gain: 0 }, 0.1);
  });
  draw(performance.now());

  return {
    destroy() {
      stopView();
      runner.destroy();
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerdown', onDown);
      stage.removeEventListener('pointerleave', onLeave);
      button?.removeEventListener('click', onPlay);
      view.destroy();
      delete el.dataset.settled;
    },
  };
}
