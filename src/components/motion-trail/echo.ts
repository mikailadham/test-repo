import { CSS_BLEND, clamp, frameRunner, hsl, local, type ModeContext, type ModeInstance } from './shared';

interface Echo {
  node: HTMLElement;
  anim: Animation;
}

const SWISHES = ['components/swish-1', 'components/swish-2', 'components/swish-3'];

/**
 * A draggable thing (any HTML: a logo, a sticker, a card) that leaves echo copies of
 * itself while it moves: real DOM clones, dropped every `spacing` ms, that fade out and
 * remove themselves. Drag it and let go to throw it; it glides, bounces off the edges and
 * stops. Arrow keys push it, Enter or Space tosses it, Home brings it back.
 */
export function echo({ el, stage, opts, reduced, sound }: ModeContext): ModeInstance {
  const thing = el.querySelector<HTMLElement>('.mt-thing');
  const layer = el.querySelector<HTMLElement>('.mt-echoes');
  if (!thing || !layer) return { destroy() {} };

  const life = Math.max(60, opts.copies * opts.spacing);
  const pos = { x: 0, y: 0, vx: 0, vy: 0, rot: 0 };
  let homing = false;
  let lastSpawn = -Infinity;
  let hue = 0;
  const echoes: Echo[] = [];
  let bounds = { x: 0, y: 0 };

  function measure() {
    // How far the thing can move from the middle of the stage before it touches an edge.
    bounds = {
      x: Math.max(0, (stage.clientWidth - thing!.offsetWidth) / 2),
      y: Math.max(0, (stage.clientHeight - thing!.offsetHeight) / 2),
    };
    pos.x = clamp(pos.x, -bounds.x, bounds.x);
    pos.y = clamp(pos.y, -bounds.y, bounds.y);
    apply();
  }
  const ro = new ResizeObserver(measure);
  ro.observe(stage);

  function apply() {
    thing!.style.transform = `translate(${pos.x.toFixed(2)}px, ${pos.y.toFixed(2)}px) rotate(${pos.rot.toFixed(2)}deg)`;
  }

  function spawn(now: number) {
    lastSpawn = now;
    const node = document.createElement('div');
    node.className = 'mt-echo';
    node.setAttribute('aria-hidden', 'true');
    node.innerHTML = thing!.innerHTML;
    node.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    node.style.width = `${thing!.offsetWidth}px`;
    node.style.height = `${thing!.offsetHeight}px`;
    node.style.transform = thing!.style.transform;
    node.style.mixBlendMode = CSS_BLEND[opts.blend];
    if (opts.color === 'rainbow') node.style.color = hsl((hue += 24));
    else if (opts.color) node.style.color = opts.color;
    layer!.append(node);
    const start = 0.62;
    const anim = node.animate([{ opacity: start }, { opacity: start * (1 - opts.fade) }], {
      duration: life,
      easing: 'linear',
      fill: 'forwards',
    });
    const item = { node, anim };
    echoes.push(item);
    anim.onfinish = () => {
      node.remove();
      const i = echoes.indexOf(item);
      if (i >= 0) echoes.splice(i, 1);
    };
    while (echoes.length > opts.copies) {
      const old = echoes.shift()!;
      old.anim.cancel();
      old.node.remove();
    }
  }

  const air = sound.loop('components/air-loop', { gain: 0, filter: { type: 'lowpass', freq: 500, q: 0.8 } });

  const runner = frameRunner(el, (dt, now) => {
    if (!drag) {
      if (homing) {
        // A spring back to the middle.
        const k = 90;
        const damp = 2 * Math.sqrt(k) * 0.75;
        pos.vx += (-pos.x * k - pos.vx * damp) * dt;
        pos.vy += (-pos.y * k - pos.vy * damp) * dt;
      } else {
        const f = Math.exp(-2.1 * dt);
        pos.vx *= f;
        pos.vy *= f;
      }
      pos.x += pos.vx * dt;
      pos.y += pos.vy * dt;
      // Bounce off the edges.
      for (const axis of ['x', 'y'] as const) {
        const v = axis === 'x' ? 'vx' : 'vy';
        const lim = bounds[axis];
        if (Math.abs(pos[axis]) > lim) {
          const hit = Math.abs(pos[v]);
          pos[axis] = Math.sign(pos[axis]) * lim;
          pos[v] = -pos[v] * 0.62;
          if (hit > 220)
            sound.play(['components/impact-4', 'components/knock'], {
              gain: 0.06 + 0.3 * clamp(hit / 2400, 0, 1),
              rate: 1.15,
              vary: 0.06,
              pan: axis === 'x' ? Math.sign(pos.x) * 0.7 : 0,
              throttle: 60,
            });
        }
      }
    }
    const speed = Math.hypot(pos.vx, pos.vy);
    // Lean into the movement a little.
    const lean = reduced ? 0 : clamp(pos.vx * 0.006, -16, 16);
    pos.rot += (lean - pos.rot) * (1 - Math.exp(-dt * 10));
    apply();
    if (!reduced && speed > 40 && now - lastSpawn >= opts.spacing - 1) spawn(now);

    const s = clamp(speed / 2400, 0, 1);
    air.set({ gain: s < 0.04 ? 0 : 0.3 * s, rate: 0.85 + 0.5 * s, filter: { freq: 420 + 2600 * s } }, 0.05);

    const still = !drag && speed < 6 && Math.abs(pos.rot) < 0.05 && (!homing || Math.hypot(pos.x, pos.y) < 0.5);
    if (still) {
      if (homing) pos.x = pos.y = 0;
      homing = false;
      pos.vx = pos.vy = 0;
      pos.rot = 0;
      apply();
      air.set({ gain: 0 }, 0.1);
      el.dataset.settled = '';
    } else delete el.dataset.settled;
    return !still;
  });

  // ---- Input -------------------------------------------------------------------
  let drag: { id: number; dx: number; dy: number; lt: number } | null = null;
  let moved = 0;

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const p = local(stage, e);
    thing.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, dx: p.x - pos.x, dy: p.y - pos.y, lt: performance.now() };
    moved = 0;
    homing = false;
    thing.dataset.dragging = '';
    runner.wake();
  };
  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const p = local(stage, e);
    const now = performance.now();
    const dt = Math.max(8, now - drag.lt) / 1000;
    const nx = clamp(p.x - drag.dx, -bounds.x, bounds.x);
    const ny = clamp(p.y - drag.dy, -bounds.y, bounds.y);
    moved += Math.abs(nx - pos.x) + Math.abs(ny - pos.y);
    pos.vx += ((nx - pos.x) / dt - pos.vx) * 0.5;
    pos.vy += ((ny - pos.y) / dt - pos.vy) * 0.5;
    pos.x = nx;
    pos.y = ny;
    drag.lt = now;
    if (reduced) apply();
    runner.wake();
  };
  const onUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const stale = performance.now() - drag.lt > 80;
    drag = null;
    delete thing.dataset.dragging;
    if (reduced || stale) {
      pos.vx = pos.vy = 0;
    } else {
      pos.vx = clamp(pos.vx, -5000, 5000);
      pos.vy = clamp(pos.vy, -5000, 5000);
      if (Math.hypot(pos.vx, pos.vy) > 900) sound.play(SWISHES, { gain: 0.16, vary: 0.08, varyGain: 0.2 });
    }
    runner.wake();
  };
  const push = (dx: number, dy: number) => {
    homing = false;
    if (reduced) {
      pos.x = clamp(pos.x + dx * 0.04, -bounds.x, bounds.x);
      pos.y = clamp(pos.y + dy * 0.04, -bounds.y, bounds.y);
      apply();
      return;
    }
    pos.vx += dx;
    pos.vy += dy;
    sound.play(SWISHES, { gain: 0.12, vary: 0.08, throttle: 90 });
    runner.wake();
  };
  const onKey = (e: KeyboardEvent) => {
    const k = 1500;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-k, 0],
      ArrowRight: [k, 0],
      ArrowUp: [0, -k],
      ArrowDown: [0, k],
    };
    if (moves[e.key]) {
      e.preventDefault();
      push(...moves[e.key]);
    } else if (e.key === 'Home' || e.key === 'Escape') {
      e.preventDefault();
      goHome();
    }
  };
  const onClick = (e: MouseEvent) => {
    // A click that wasn't a drag (or Enter / Space): toss it somewhere.
    const wasDrag = moved > 4;
    moved = 0;
    if (wasDrag) return;
    e.preventDefault();
    const a = Math.random() * Math.PI * 2;
    push(Math.cos(a) * 2600, Math.sin(a) * 2600);
  };
  function goHome() {
    if (reduced) {
      pos.x = pos.y = 0;
      apply();
      return;
    }
    homing = true;
    runner.wake();
  }

  thing.addEventListener('pointerdown', onDown);
  thing.addEventListener('pointermove', onMove);
  thing.addEventListener('pointerup', onUp);
  thing.addEventListener('pointercancel', onUp);
  thing.addEventListener('keydown', onKey);
  thing.addEventListener('click', onClick);
  const homeButton = el.querySelector<HTMLButtonElement>('.mt-home');
  homeButton?.addEventListener('click', goHome);

  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) runner.setVisible(entry.isIntersecting);
    if (!runner.visible) air.set({ gain: 0 }, 0.1);
  });
  io.observe(stage);
  measure();

  return {
    destroy() {
      io.disconnect();
      ro.disconnect();
      runner.destroy();
      thing.removeEventListener('pointerdown', onDown);
      thing.removeEventListener('pointermove', onMove);
      thing.removeEventListener('pointerup', onUp);
      thing.removeEventListener('pointercancel', onUp);
      thing.removeEventListener('keydown', onKey);
      thing.removeEventListener('click', onClick);
      homeButton?.removeEventListener('click', goHome);
      for (const e of echoes) {
        e.anim.cancel();
        e.node.remove();
      }
      echoes.length = 0;
      thing.style.removeProperty('transform');
      delete thing.dataset.dragging;
      delete el.dataset.settled;
    },
  };
}
