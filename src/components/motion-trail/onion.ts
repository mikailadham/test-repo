import {
  CANVAS_BLEND,
  clamp,
  colorAt,
  frameRunner,
  local,
  stageCanvas,
  type ModeContext,
  type ModeInstance,
} from './shared';
import { onInView } from '../../lib/in-view';

/** Everything needed to draw the ball at one moment. */
interface Pose {
  t: number;
  x: number;
  y: number;
  /** Spin, radians. */
  angle: number;
  /** Squash and stretch: scale along `axis` and across it. */
  along: number;
  across: number;
  axis: number;
}

const BOUNCE = ['components/impact-4', 'components/knock'];

/**
 * A ball bouncing in a box, with onion-skin ghosts: copies of the ball as it was 1, 2, 3 …
 * `spacing` ms ago. Because the ghosts are evenly spaced in time, they bunch up where the
 * ball is slow (the top of an arc, rolling to a stop) and spread out where it's fast.
 * Tap or click to throw it there; drag it and let go to fling it.
 */
export function onion({ el, stage, opts, reduced, sound }: ModeContext): ModeInstance {
  const view = stageCanvas(stage, () => {
    keepInside();
    draw(performance.now());
  });
  const g = view.ctx;
  const handle = el.querySelector<HTMLButtonElement>('.mt-ball');

  const ball = { x: 0, y: 0, vx: 0, vy: 0, angle: 0, spin: 0, squash: 0, squashV: 0, squashAxis: Math.PI / 2 };
  let held = false;
  let history: Pose[] = [];
  let restSince = -Infinity;
  let thrown = false;

  const radius = () => clamp(Math.min(view.size.w, view.size.h) * 0.075, 16, 42);
  const floor = () => view.size.h - clamp(view.size.h * 0.12, 28, 64);
  const gravity = () => clamp(view.size.h, 260, 900) * 4.4;
  const life = opts.copies * opts.spacing;

  function keepInside() {
    const r = radius();
    ball.x = clamp(ball.x || view.size.w * 0.5, r, Math.max(r, view.size.w - r));
    ball.y = Math.min(ball.y || floor() - r, floor() - r);
  }
  keepInside();

  function pose(now: number): Pose {
    // Stretch along the direction of travel in flight; squash against whatever it just hit.
    const speed = Math.hypot(ball.vx, ball.vy);
    if (ball.squash > 0.005 || held) {
      return {
        t: now,
        x: ball.x,
        y: ball.y,
        angle: ball.angle,
        along: 1 - ball.squash,
        across: 1 + ball.squash * 0.7,
        axis: ball.squashAxis,
      };
    }
    const s = reduced ? 0 : Math.min(0.14, speed / 9000);
    return {
      t: now,
      x: ball.x,
      y: ball.y,
      angle: ball.angle,
      along: 1 + s,
      across: 1 - s * 0.55,
      axis: Math.atan2(ball.vy, ball.vx),
    };
  }

  /** The ball as it was at time `t`, interpolated from the history. */
  function poseAt(t: number): Pose | null {
    if (!history.length) return null;
    if (t <= history[0].t) return history[0];
    for (let i = history.length - 1; i > 0; i--) {
      const a = history[i - 1];
      const b = history[i];
      if (t >= a.t && t <= b.t) {
        const f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
        const mix = (u: number, v: number) => u + (v - u) * f;
        return {
          t,
          x: mix(a.x, b.x),
          y: mix(a.y, b.y),
          angle: mix(a.angle, b.angle),
          along: mix(a.along, b.along),
          across: mix(a.across, b.across),
          axis: Math.abs(b.axis - a.axis) > Math.PI ? b.axis : mix(a.axis, b.axis),
        };
      }
    }
    return history[history.length - 1];
  }

  function drawBall(p: Pose, alpha: number, color: string, ghost: boolean) {
    const r = radius();
    g.save();
    g.globalAlpha = alpha;
    g.translate(p.x, p.y);
    g.rotate(p.axis);
    g.scale(p.along, p.across);
    g.rotate(-p.axis + p.angle);
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.fillStyle = color;
    g.fill();
    // A pale band and a dot, so you can see it spin.
    g.save();
    g.clip();
    g.fillStyle = ghost ? 'rgba(255,255,255,0.28)' : '#f6f1e7';
    g.fillRect(-r, -r * 0.2, r * 2, r * 0.4);
    g.beginPath();
    g.arc(0, -r * 0.62, r * 0.16, 0, Math.PI * 2);
    g.fill();
    g.restore();
    if (ghost) {
      g.lineWidth = 1.5;
      g.strokeStyle = color;
      g.stroke();
    }
    g.restore();
  }

  function draw(now: number) {
    view.clear();
    const { w } = view.size;
    const r = radius();
    const fl = floor();
    // Floor line.
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(241,237,230,0.14)';
    g.fillRect(0, fl, w, 1);
    // Shadow, smaller and fainter the higher the ball is.
    const height = clamp((fl - r - ball.y) / Math.max(1, fl), 0, 1);
    g.fillStyle = `rgba(0,0,0,${0.45 * (1 - height * 0.8)})`;
    g.beginPath();
    g.ellipse(ball.x, fl + 3, r * (1 - height * 0.5), r * 0.18 * (1 - height * 0.5), 0, 0, Math.PI * 2);
    g.fill();

    if (!reduced) {
      // Oldest ghost first, so the newer ones sit on top.
      g.globalCompositeOperation = CANVAS_BLEND[opts.blend];
      for (let k = opts.copies; k >= 1; k--) {
        const p = poseAt(now - k * opts.spacing);
        if (!p) continue;
        if (Math.abs(p.x - ball.x) < 0.5 && Math.abs(p.y - ball.y) < 0.5) continue; // hidden under the ball
        const along = k / opts.copies;
        drawBall(p, 0.55 * (1 - opts.fade * along) + 0.04, colorAt(opts, along, now / 1000), true);
      }
    }
    g.globalCompositeOperation = 'source-over';
    const main = opts.color === 'rainbow' ? '#ff5c39' : opts.color;
    drawBall(pose(now), 1, main, false);
    // A soft highlight that doesn't spin.
    const hl = g.createRadialGradient(ball.x - r * 0.35, ball.y - r * 0.4, 0, ball.x, ball.y, r);
    hl.addColorStop(0, 'rgba(255,255,255,0.35)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hl;
    g.beginPath();
    g.arc(ball.x, ball.y, r * 0.98, 0, Math.PI * 2);
    g.fill();

    if (handle) {
      handle.style.width = handle.style.height = `${r * 2}px`;
      handle.style.transform = `translate(${ball.x - r}px, ${ball.y - r}px)`;
    }
  }

  function thud(speed: number, pan: number) {
    const s = clamp(speed / 2200, 0, 1);
    if (s < 0.04) return;
    sound.play(BOUNCE, { gain: 0.08 + 0.5 * s, rate: 1.25 - 0.35 * s, vary: 0.06, varyGain: 0.15, pan, throttle: 45 });
  }

  const air = sound.loop('components/air-loop', { gain: 0, filter: { type: 'bandpass', freq: 900, q: 0.7 } });

  const runner = frameRunner(el, (dt, now) => {
    const r = radius();
    const fl = floor();
    const { w } = view.size;
    if (!held && !reduced) {
      ball.vy += gravity() * dt;
      ball.vx *= Math.exp(-0.15 * dt);
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      ball.angle += ball.spin * dt;
      const pan = clamp((ball.x / Math.max(1, w)) * 2 - 1, -0.8, 0.8);
      if (ball.y >= fl - r) {
        ball.y = fl - r;
        if (ball.vy > 0) {
          const hit = ball.vy;
          if (hit > 140) {
            ball.squash = Math.min(0.34, hit / 5200);
            ball.squashV = 0;
            ball.squashAxis = Math.PI / 2;
            thud(hit, pan);
          }
          ball.vy = hit > 90 ? -hit * 0.7 : 0;
        }
        // Rolling: friction, and the spin follows the ground speed.
        if (ball.vy === 0) {
          ball.vx *= Math.exp(-1.6 * dt);
          ball.spin = ball.vx / r;
        }
      }
      if (ball.x < r || ball.x > w - r) {
        const hit = Math.abs(ball.vx);
        ball.x = ball.x < r ? r : w - r;
        ball.vx = -ball.vx * 0.72;
        ball.spin = -ball.spin * 0.6;
        if (hit > 140) {
          ball.squash = Math.min(0.3, hit / 5600);
          ball.squashV = 0;
          ball.squashAxis = 0;
          thud(hit * 0.8, ball.x < w / 2 ? -0.8 : 0.8);
        }
      }
      if (ball.y < r) {
        ball.y = r;
        ball.vy = Math.abs(ball.vy) * 0.6;
      }
    }
    // The squash springs back quickly.
    ball.squashV += (-ball.squash * 1100 - ball.squashV * 28) * dt;
    ball.squash = Math.max(0, ball.squash + ball.squashV * dt);

    history.push(pose(now));
    while (history.length > 2 && now - history[1].t > life + 60) history.shift();
    draw(now);

    const speed = Math.hypot(ball.vx, ball.vy);
    const s = clamp(speed / 2600, 0, 1);
    air.set({ gain: s < 0.08 ? 0 : 0.16 * s, rate: 0.85 + 0.5 * s, filter: { freq: 600 + 2200 * s } }, 0.06);

    const resting = !held && (reduced || (ball.vy === 0 && Math.abs(ball.vx) < 3 && ball.squash < 0.002));
    if (!resting) restSince = Infinity;
    else if (restSince === Infinity) restSince = now;
    if (resting) {
      ball.vx = 0;
      ball.spin = 0;
    }
    // Keep going until the ghosts have caught up with the ball.
    const done = resting && now - restSince > (reduced ? 0 : life + 30);
    if (done) {
      history = [];
      draw(now);
      air.set({ gain: 0 }, 0.1);
      el.dataset.settled = '';
    } else delete el.dataset.settled;
    return !done;
  });

  /** Throw the ball so the top of its arc is at (tx, ty). */
  function throwTo(tx: number, ty: number) {
    const r = radius();
    const fl = floor();
    if (reduced) {
      // No flight: it just moves to the spot on the floor.
      ball.x = clamp(tx, r, view.size.w - r);
      ball.y = fl - r;
      draw(performance.now());
      sound.play(BOUNCE, { gain: 0.12, rate: 1.2, vary: 0.05 });
      return;
    }
    const grav = gravity();
    const apex = clamp(ty, r + 8, fl - r - 24);
    const rise = Math.max(36, ball.y - apex);
    ball.vy = -Math.sqrt(2 * grav * rise);
    const up = -ball.vy / grav;
    ball.vx = clamp((tx - ball.x) / up, -3200, 3200);
    ball.spin = ball.vx / r;
    sound.play(['components/swish-1', 'components/swish-2', 'components/swish-3'], {
      gain: 0.05 + 0.12 * clamp(Math.hypot(ball.vx, ball.vy) / 3000, 0, 1),
      vary: 0.08,
      throttle: 120,
    });
    restSince = Infinity;
    runner.wake();
  }

  function toss(dir: -1 | 0 | 1) {
    const { w, h } = view.size;
    const x = dir === 0 ? ball.x + (Math.random() - 0.5) * w * 0.2 : ball.x + dir * w * (0.3 + Math.random() * 0.2);
    throwTo(clamp(x, 0, w), h * (0.12 + Math.random() * 0.15));
  }

  // ---- Input -------------------------------------------------------------------
  let drag: { id: number; dx: number; dy: number; lx: number; ly: number; lt: number; moved: number } | null = null;
  let justDragged = false;

  const onStageClick = (e: MouseEvent) => {
    if (e.target === handle || (handle && handle.contains(e.target as Node))) return;
    if (!(e.target as Element).closest?.('.mt-stage')) return;
    const p = local(stage, e);
    throwTo(p.x, p.y);
  };
  const onHandleDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const p = local(stage, e);
    handle?.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, dx: p.x - ball.x, dy: p.y - ball.y, lx: p.x, ly: p.y, lt: performance.now(), moved: 0 };
    justDragged = false;
  };
  const onHandleMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const p = local(stage, e);
    const now = performance.now();
    drag.moved += Math.abs(p.x - drag.lx) + Math.abs(p.y - drag.ly);
    if (drag.moved < 6) return;
    held = true;
    const r = radius();
    const dt = Math.max(8, now - drag.lt) / 1000;
    const nx = clamp(p.x - drag.dx, r, view.size.w - r);
    const ny = clamp(p.y - drag.dy, r, floor() - r);
    // Smoothed velocity, for the fling.
    ball.vx += ((nx - ball.x) / dt - ball.vx) * 0.5;
    ball.vy += ((ny - ball.y) / dt - ball.vy) * 0.5;
    ball.x = nx;
    ball.y = ny;
    ball.squash = 0;
    drag.lx = p.x;
    drag.ly = p.y;
    drag.lt = now;
    restSince = Infinity;
    runner.wake();
  };
  const onHandleUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const wasHeld = held;
    const lastMove = drag.lt;
    drag = null;
    held = false;
    if (!wasHeld) return; // a plain click: handled as a toss
    justDragged = true;
    // A pointer that stopped before letting go drops the ball instead of flinging it.
    if (performance.now() - lastMove > 80) {
      ball.vx *= 0.3;
      ball.vy *= 0.3;
    }
    ball.vx = clamp(ball.vx, -4000, 4000);
    ball.vy = clamp(ball.vy, -4000, 4000);
    ball.spin = ball.vx / radius();
    if (Math.hypot(ball.vx, ball.vy) > 900)
      sound.play(['components/swish-1', 'components/swish-2', 'components/swish-3'], { gain: 0.14, vary: 0.08 });
    runner.wake();
  };
  const onHandleClick = (e: MouseEvent) => {
    e.stopPropagation();
    if (justDragged) {
      justDragged = false;
      return;
    }
    toss(0);
  };
  const onHandleKey = (e: KeyboardEvent) => {
    const dir = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' ? 0 : null;
    if (dir === null) return;
    e.preventDefault();
    toss(dir);
  };

  stage.addEventListener('click', onStageClick);
  handle?.addEventListener('pointerdown', onHandleDown);
  handle?.addEventListener('pointermove', onHandleMove);
  handle?.addEventListener('pointerup', onHandleUp);
  handle?.addEventListener('pointercancel', onHandleUp);
  handle?.addEventListener('click', onHandleClick);
  handle?.addEventListener('keydown', onHandleKey);

  const stopView = onInView(stage, (visible) => {
    runner.setVisible(visible);
    if (visible && !thrown && !reduced) {
      thrown = true;
      // Start from the left and throw it across, so the first thing you see is the spacing.
      const r = radius();
      ball.x = r * 1.5;
      ball.y = floor() - r;
      throwTo(view.size.w * 0.62, view.size.h * 0.12);
    }
    if (!visible) air.set({ gain: 0 }, 0.1);
  });
  draw(performance.now());

  return {
    destroy() {
      stopView();
      runner.destroy();
      stage.removeEventListener('click', onStageClick);
      handle?.removeEventListener('pointerdown', onHandleDown);
      handle?.removeEventListener('pointermove', onHandleMove);
      handle?.removeEventListener('pointerup', onHandleUp);
      handle?.removeEventListener('pointercancel', onHandleUp);
      handle?.removeEventListener('click', onHandleClick);
      handle?.removeEventListener('keydown', onHandleKey);
      if (handle) {
        handle.style.removeProperty('transform');
        handle.style.removeProperty('width');
        handle.style.removeProperty('height');
      }
      view.destroy();
      delete el.dataset.settled;
    },
  };
}
