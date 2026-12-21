import type { TransitionBeforeSwapEvent } from 'astro:transitions/client';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import { coverRadius, FIT, SHAPES, shapePath, type ShapeKind } from './shapes';

export interface ShapePageOptions {
  /** Milliseconds for the grow (shrinking back takes 85% of it). */
  duration: number;
}

const defaults: ShapePageOptions = { duration: 900 };
const STYLE_ID = 'shape-page-style';
const STORE = 'shape-page-origins';
const STEPS = 24;
let installed = false;

interface Origin {
  from: string;
  to: string;
  x: number;
  y: number;
  r: number;
  shape: ShapeKind;
}

function readOrigins(): Origin[] {
  try {
    const list = JSON.parse(sessionStorage.getItem(STORE) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveOrigin(o: Origin) {
  try {
    const list = readOrigins().filter((x) => !(x.from === o.from && x.to === o.to));
    sessionStorage.setItem(STORE, JSON.stringify([...list, o].slice(-12)));
  } catch {
    /* private mode: going back just won't shrink */
  }
}

/**
 * Page changes with `<ClientRouter />` (View Transitions) where the next page grows out of the
 * link you pressed, as a circle, rounded square, star or blob: `<a href="…" data-shape-link="star">`.
 * Going back with the browser (or a link that calls history.back()) shrinks the page back into
 * that link. The link's position is kept in sessionStorage, so back works after a reload too.
 *
 * Without View Transitions, or with reduced motion, Astro's normal fade runs instead.
 * Call once, from the base layout or from each page that uses it.
 */
export function enableShapePageTransitions(options: Partial<ShapePageOptions> = {}) {
  if (installed) return;
  installed = true;
  const opts = { ...defaults, ...options };

  document.addEventListener('astro:before-swap', (event) => {
    const e = event as TransitionBeforeSwapEvent;
    if (!('startViewTransition' in document) || !e.viewTransition || prefersReducedMotion()) return;

    const link = e.sourceElement instanceof Element ? e.sourceElement.closest<HTMLElement>('[data-shape-link]') : null;
    const from = e.from.pathname;
    const to = e.to.pathname;
    let origin: Origin | undefined;
    let grow = true;
    if (link && e.navigationType !== 'traverse') {
      const r = link.getBoundingClientRect();
      const kind = link.dataset.shapeLink as ShapeKind;
      origin = {
        from,
        to,
        x: r.left + r.width / 2,
        y: r.top + r.height / 2,
        r: (Math.min(r.width, r.height) / 2) * FIT[SHAPES.includes(kind) ? kind : 'circle'],
        shape: SHAPES.includes(kind) ? kind : 'circle',
      };
      saveOrigin(origin);
    } else if (e.navigationType === 'traverse') {
      const back = e.direction === 'back';
      // Back from B to A shrinks into the link on A that led to B; forward again grows from it.
      origin = readOrigins().find((o) => (back ? o.from === to && o.to === from : o.from === from && o.to === to));
      grow = !back;
    }
    if (!origin) return;

    const style = e.newDocument.createElement('style');
    style.id = STYLE_ID;
    style.textContent = shapeCss(origin, grow, opts);
    e.newDocument.head.append(style);
    e.newDocument.documentElement.setAttribute('data-shape-vt', grow ? 'grow' : 'shrink');

    // One-shots only, so the scope can go at once.
    const seconds = (opts.duration * (grow ? 1 : 0.85)) / 1000;
    const sound = soundScope();
    if (grow) {
      sound.play('ai-studio/pop', { gain: 0.3, rate: 0.9 });
      sound.play('shape-transition/grow', { gain: 0.36, delay: 0.03 });
    } else {
      sound.play('shape-transition/shrink', { gain: 0.36, delay: Math.max(0, seconds - 0.62) });
      sound.play('ai-studio/pop', { gain: 0.26, rate: 1.12, delay: seconds * 0.96 });
    }
    sound.dispose();

    e.viewTransition.finished.finally(() => {
      document.documentElement.removeAttribute('data-shape-vt');
      document.getElementById(STYLE_ID)?.remove();
    });
  });
}

const inOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

/** Keyframes that grow the shape from the link to cover the viewport (or the reverse). */
function shapeCss(o: Origin, grow: boolean, opts: ShapePageOptions) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const r1 = coverRadius(o.shape, o.x, o.y, w, h);
  const spin = o.shape === 'star' || o.shape === 'rounded' ? (40 * Math.PI) / 180 : 0;
  const frames: string[] = [];
  for (let k = 0; k <= STEPS; k++) {
    const s = k / STEPS;
    const p = inOut(grow ? s : 1 - s);
    const r = o.r + (r1 - o.r) * p;
    const clip =
      o.shape === 'circle'
        ? `circle(${r.toFixed(1)}px at ${o.x.toFixed(1)}px ${o.y.toFixed(1)}px)`
        : `path('${shapePath(o.shape, { cx: o.x, cy: o.y, r, turn: spin * p, t: p * 1.6 })}')`;
    frames.push(`${(s * 100).toFixed(2)}% { clip-path: ${clip}; }`);
  }
  const ms = `${Math.round(opts.duration * (grow ? 1 : 0.85))}ms`;
  return grow
    ? `@keyframes shape-grow { ${frames.join('\n')} }
html[data-shape-vt='grow']::view-transition-new(root) {
  animation: shape-grow ${ms} linear both; z-index: 1; mix-blend-mode: normal;
}
html[data-shape-vt='grow']::view-transition-old(root) { animation: none; mix-blend-mode: normal; }`
    : `@keyframes shape-shrink { ${frames.join('\n')} }
html[data-shape-vt='shrink']::view-transition-old(root) {
  animation: shape-shrink ${ms} linear both; z-index: 1; mix-blend-mode: normal;
}
html[data-shape-vt='shrink']::view-transition-new(root) { animation: none; mix-blend-mode: normal; }`;
}
