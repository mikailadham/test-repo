import {
  CANVAS_BLEND,
  clamp,
  frameRunner,
  glowSprite,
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
  /** Half the ribbon's width here, already twisted (it can be negative: the ribbon has flipped over). */
  w: number;
  /** Normal to the path. */
  nx: number;
  ny: number;
  bright: number;
  hue: number;
}

interface Ribbon {
  points: Point[];
}

/** Seconds the intro loop takes to paint. */
const LOOP = 3.4;
/** Age steps: segments of the same age (and hue) are filled as one path, so they don't double up at the seams. */
const AGE_STEPS = 14;
const HUE_STEP = 15;

/**
 * Light painting, like a long-exposure photo: a moving light draws twisting ribbons that
 * glow where they cross and fade away after copies × spacing ms. Slow strokes are wide and
 * bright, fast ones thin and faint, as a real exposure would be.
 */
export function paint({ el, stage, opts, reduced, sound }: ModeContext): ModeInstance {
  const life = Math.max(200, opts.copies * opts.spacing);
  const view = stageCanvas(stage, () => draw(performance.now()));
  const g = view.ctx;
  const lightSprite = glowSprite(opts.color === 'rainbow' ? '#fff1d6' : opts.color, 0.26);

  const light = { x: 0, y: 0, tx: 0, ty: 0, on: false, speed: 0 };
  const ribbons: Ribbon[] = [];
  let current: Ribbon | null = null;
  let twist = 0;
  let auto: { start: number } | null = null;
  let painted = false;
  let fadeLight = 1; // seconds since the light went out (starts dark)

  const base = () => clamp(Math.min(view.size.w, view.size.h) * 0.03, 7, 18);

  function hueAt(t: number) {
    return opts.color === 'rainbow' ? (t / 1000) * 110 : 0;
  }
  function colorOf(hue: number, alpha: number) {
    if (opts.color === 'rainbow') return `hsl(${Math.round(hue) % 360} 95% 62% / ${alpha})`;
    return opts.color;
  }

  function addPoint(now: number) {
    if (!current) {
      current = { points: [] };
      ribbons.push(current);
    }
    const pts = current.points;
    const last = pts[pts.length - 1];
    if (last) {
      const dx = light.x - last.x;
      const dy = light.y - last.y;
      const d = Math.hypot(dx, dy);
      if (d < 1.2) return;
      twist += d * 0.018;
      const nx = -dy / d;
      const ny = dx / d;
      const fast = clamp(light.speed / 2600, 0, 1);
      pts.push({
        x: light.x,
        y: light.y,
        t: now,
        w: base() * (1.15 - 0.75 * fast) * Math.cos(twist),
        nx,
        ny,
        bright: 1 - 0.6 * fast,
        hue: hueAt(now),
      });
      if (pts.length === 2) {
        pts[0].nx = nx;
        pts[0].ny = ny;
      }
    } else {
      pts.push({ x: light.x, y: light.y, t: now, w: 0, nx: 0, ny: 1, bright: 1, hue: hueAt(now) });
    }
  }

  function draw(now: number) {
    view.clear();
    if (!reduced) {
      // Group every segment by age and hue, one path each.
      const fills = new Map<string, { path: Path2D; edges: Path2D; alpha: number; hue: number }>();
      for (const ribbon of ribbons) {
        const pts = ribbon.points;
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1];
          const b = pts[i];
          const age = clamp((now - b.t) / life, 0, 1);
          if (age >= 1) continue;
          const step = Math.min(AGE_STEPS - 1, Math.floor(age * AGE_STEPS));
          const hue = Math.round(b.hue / HUE_STEP) * HUE_STEP;
          const key = `${step}:${hue}`;
          let f = fills.get(key);
          if (!f) {
            const alpha = (1 - opts.fade * ((step + 0.5) / AGE_STEPS)) * (0.55 + 0.45 * b.bright);
            f = { path: new Path2D(), edges: new Path2D(), alpha, hue };
            fills.set(key, f);
          }
          const ax1 = a.x + a.nx * a.w;
          const ay1 = a.y + a.ny * a.w;
          const ax2 = a.x - a.nx * a.w;
          const ay2 = a.y - a.ny * a.w;
          const bx1 = b.x + b.nx * b.w;
          const by1 = b.y + b.ny * b.w;
          const bx2 = b.x - b.nx * b.w;
          const by2 = b.y - b.ny * b.w;
          f.path.moveTo(ax1, ay1);
          f.path.lineTo(bx1, by1);
          f.path.lineTo(bx2, by2);
          f.path.lineTo(ax2, ay2);
          f.path.closePath();
          f.edges.moveTo(ax1, ay1);
          f.edges.lineTo(bx1, by1);
          f.edges.moveTo(ax2, ay2);
          f.edges.lineTo(bx2, by2);
        }
      }
      g.globalCompositeOperation = CANVAS_BLEND[opts.blend];
      g.lineJoin = 'round';
      g.lineCap = 'round';
      for (const f of fills.values()) {
        if (f.alpha <= 0.004) continue;
        const color = colorOf(f.hue, 1);
        g.fillStyle = color;
        g.strokeStyle = color;
        // A soft wide glow, the ribbon's face, then its bright edges.
        g.globalAlpha = f.alpha * 0.14;
        g.lineWidth = 8;
        g.stroke(f.edges);
        g.globalAlpha = f.alpha * 0.42;
        g.fill(f.path);
        g.globalAlpha = f.alpha * 0.85;
        g.lineWidth = 1.4;
        g.stroke(f.edges);
        g.globalAlpha = f.alpha * 0.5;
        g.strokeStyle = '#fff';
        g.lineWidth = 0.6;
        g.stroke(f.edges);
      }
    }
    // The light itself.
    const glow = light.on ? 1 : Math.max(0, 1 - fadeLight / 0.4);
    if (glow > 0) {
      const r = base() * 2.6;
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = glow;
      g.drawImage(lightSprite, light.x - r, light.y - r, r * 2, r * 2);
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  }

  function autoTarget(now: number) {
    if (!auto) return;
    const p = (now - auto.start) / 1000 / LOOP;
    const { w, h } = view.size;
    if (p >= 1) {
      auto = null;
      light.on = false;
      current = null;
      return;
    }
    // A looping flourish: a 3:2 Lissajous figure, drawn once.
    const u = p * Math.PI * 2;
    light.tx = w / 2 + Math.sin(3 * u + Math.PI / 2) * w * 0.36;
    light.ty = h / 2 + Math.sin(2 * u) * h * 0.3;
    if (p < 0.01) {
      light.x = light.tx;
      light.y = light.ty;
    }
  }

  const shimmer = sound.loop('backgrounds/shimmer', { gain: 0, filter: { type: 'highpass', freq: 900, q: 0.5 } });
  const air = sound.loop('components/air-loop', { gain: 0, filter: { type: 'bandpass', freq: 1200, q: 0.9 } });

  const runner = frameRunner(el, (dt, now) => {
    // Small steps, so a slow frame still gives a smooth curve rather than a polygon.
    const steps = Math.min(12, Math.max(1, Math.ceil(dt / 0.005)));
    const sub = dt / steps;
    for (let i = 1; i <= steps; i++) {
      const t = now - dt * 1000 * (1 - i / steps);
      autoTarget(t);
      const px = light.x;
      const py = light.y;
      // The light trails the pointer by a hair, which smooths the strokes.
      const k = reduced ? 1 : 1 - Math.exp(-sub * 34);
      light.x += (light.tx - light.x) * k;
      light.y += (light.ty - light.y) * k;
      const v = Math.hypot(light.x - px, light.y - py) / sub;
      light.speed += (v - light.speed) * (1 - Math.exp(-sub * 12));
      if (light.on && !reduced) addPoint(t);
    }
    if (!light.on) fadeLight += dt;
    // Drop what has faded.
    for (const r of ribbons) while (r.points.length && now - r.points[0].t > life) r.points.shift();
    for (let i = ribbons.length - 1; i >= 0; i--)
      if (!ribbons[i].points.length && ribbons[i] !== current) ribbons.splice(i, 1);
    draw(now);

    const s = light.on ? clamp(light.speed / 2200, 0, 1) : 0;
    shimmer.set({ gain: light.on ? 0.06 + 0.22 * s : 0, rate: 0.9 + 0.3 * s }, 0.08);
    air.set({ gain: s < 0.04 ? 0 : 0.2 * s, rate: 0.9 + 0.5 * s, filter: { freq: 900 + 2400 * s } }, 0.06);

    const done = !light.on && fadeLight > 0.45 && ribbons.every((r) => r.points.length === 0);
    if (done) {
      ribbons.length = 0;
      current = null;
      draw(now);
      el.dataset.settled = '';
    } else delete el.dataset.settled;
    return !done;
  });

  function start(x: number, y: number) {
    auto = null;
    if (!light.on) {
      light.x = x;
      light.y = y;
      current = null;
    }
    light.tx = x;
    light.ty = y;
    light.on = true;
    fadeLight = 0;
    runner.wake();
  }
  function end() {
    light.on = false;
    current = null;
    runner.wake();
  }
  function play() {
    painted = true;
    if (reduced) return;
    light.on = true;
    fadeLight = 0;
    current = null;
    auto = { start: performance.now() };
    runner.wake();
  }

  const onMove = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    if (e.pointerType !== 'mouse' && !light.on) return;
    const p = local(stage, e);
    start(p.x, p.y);
  };
  const onDown = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    if (e.pointerType !== 'mouse') stage.setPointerCapture?.(e.pointerId);
    const p = local(stage, e);
    if (e.pointerType !== 'mouse') light.on = false; // a new stroke where the finger lands
    start(p.x, p.y);
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') end();
  };
  const onLeave = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') end();
  };
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerdown', onDown);
  stage.addEventListener('pointerup', onUp);
  stage.addEventListener('pointercancel', onUp);
  stage.addEventListener('pointerleave', onLeave);
  const button = el.querySelector<HTMLButtonElement>('.mt-play');
  button?.addEventListener('click', play);

  const stopView = onInView(stage, (visible) => {
    runner.setVisible(visible);
    if (visible && !painted) play();
    if (!visible) {
      shimmer.set({ gain: 0 }, 0.1);
      air.set({ gain: 0 }, 0.1);
    }
  });
  draw(performance.now());

  return {
    destroy() {
      stopView();
      runner.destroy();
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerdown', onDown);
      stage.removeEventListener('pointerup', onUp);
      stage.removeEventListener('pointercancel', onUp);
      stage.removeEventListener('pointerleave', onLeave);
      button?.removeEventListener('click', play);
      view.destroy();
      delete el.dataset.settled;
    },
  };
}
