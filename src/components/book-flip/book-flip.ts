import { gsap } from 'gsap';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import './book-flip.css';

export interface BookFlipOptions {
  /** Seconds for one page turn. */
  duration: number;
  /** Below this width (px) the book shows one page at a time. */
  breakpoint: number;
  /** Called after each turn with the first visible page (0-based) and the page count. */
  onChange?: (firstVisible: number, total: number) => void;
}

export const defaults: BookFlipOptions = {
  duration: 0.9,
  breakpoint: 760,
};

export interface BookFlipInstance {
  next(): void;
  prev(): void;
  destroy(): void;
}

interface Leaf {
  el: HTMLElement;
  front: HTMLElement;
  back: HTMLElement;
  frontPage?: HTMLElement;
  backPage?: HTMLElement;
  shadeFront: HTMLElement;
  shadeBack: HTMLElement;
  angle: number;
  tween?: gsap.core.Tween;
}

/**
 * Expects:
 *   <div>                          ← el
 *     <div class="bf-book">        ← pages go here, in reading order
 *       <article class="bf-page">…</article>
 *     <button class="bf-prev"> <span class="bf-status"> <button class="bf-next">
 *
 * In two-page mode each leaf holds two pages (front and back), like a real book:
 * page 1 alone on the right, then 2|3, 4|5 and so on.
 */
export function mount(el: HTMLElement, options: Partial<BookFlipOptions> = {}): BookFlipInstance {
  const opts = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const duration = reduced ? 0 : opts.duration;
  const book = el.querySelector<HTMLElement>('.bf-book')!;
  const pages = Array.from(book.querySelectorAll<HTMLElement>(':scope > .bf-page'));
  const status = el.querySelector<HTMLElement>('.bf-status');
  const prevBtn = el.querySelector<HTMLButtonElement>('.bf-prev');
  const nextBtn = el.querySelector<HTMLButtonElement>('.bf-next');

  let mode: 'spread' | 'single' = 'spread';
  let leaves: Leaf[] = [];
  let turned = 0; // leaves turned to the left
  let animating = 0;

  // ---- Building the leaves ---------------------------------------------

  function firstVisible() {
    if (mode === 'single') return turned;
    return turned === 0 ? 0 : turned * 2 - 1;
  }

  function build(keepPage = 0) {
    leaves.forEach((l) => l.tween?.kill());
    pages.forEach((p) => book.append(p)); // put pages back in order
    leaves.forEach((l) => l.el.remove());

    mode = el.clientWidth < opts.breakpoint ? 'single' : 'spread';
    el.classList.toggle('bf--single', mode === 'single');
    el.classList.toggle('bf--spread', mode === 'spread');

    const perLeaf = mode === 'spread' ? 2 : 1;
    leaves = [];
    for (let i = 0; i < pages.length; i += perLeaf) {
      const leafEl = document.createElement('div');
      leafEl.className = 'bf-leaf';
      const front = document.createElement('div');
      front.className = 'bf-face bf-front';
      const back = document.createElement('div');
      back.className = 'bf-face bf-back';
      const frontPage = pages[i];
      const backPage = perLeaf === 2 ? pages[i + 1] : undefined;
      front.append(frontPage);
      if (backPage) back.append(backPage);
      else back.classList.add('bf-blank');
      const shadeFront = document.createElement('div');
      shadeFront.className = 'bf-shade';
      const shadeBack = document.createElement('div');
      shadeBack.className = 'bf-shade';
      front.append(shadeFront);
      back.append(shadeBack);
      leafEl.append(front, back);
      book.append(leafEl);
      leaves.push({ el: leafEl, front, back, frontPage, backPage, shadeFront, shadeBack, angle: 0 });
    }

    turned = mode === 'single' ? keepPage : keepPage === 0 ? 0 : Math.floor((keepPage + 1) / 2);
    turned = Math.min(turned, leaves.length);
    leaves.forEach((leaf, i) => setAngle(leaf, i < turned ? -180 : 0));
    restack();
    update(false);
  }

  // ---- Drawing ---------------------------------------------------------

  function setAngle(leaf: Leaf, angle: number) {
    leaf.angle = angle;
    const t = -angle / 180; // 0 = flat on the right, 1 = flat on the left
    gsap.set(leaf.el, { rotationY: angle });
    // Darken a page as it lifts toward the reader, lighten it as it lands.
    leaf.shadeFront.style.opacity = String(Math.sin(t * Math.PI) * 0.45 + t * 0.2);
    leaf.shadeBack.style.opacity = String(Math.sin(t * Math.PI) * 0.35 + (1 - t) * 0.25);
    if (mode === 'single') leaf.el.style.opacity = String(t < 0.5 ? 1 : 1 - (t - 0.5) * 2);
  }

  /** Right-hand leaves stack first-on-top, left-hand leaves last-on-top. Moving leaves go above both. */
  function restack() {
    leaves.forEach((leaf, i) => {
      if (leaf.tween?.isActive()) return;
      leaf.el.style.zIndex = String(leaf.angle < -90 ? i + 1 : leaves.length - i);
      leaf.el.style.visibility = mode === 'single' && leaf.angle <= -180 ? 'hidden' : '';
    });
  }

  function update(animate = true) {
    const first = firstVisible();
    const total = pages.length;

    if (status) {
      const last =
        mode === 'spread' && turned > 0 && turned < leaves.length && leaves[turned]?.frontPage ? first + 1 : first;
      status.textContent =
        last > first
          ? `Pages ${first + 1}–${last + 1} of ${total}`
          : `Page ${Math.min(first, total - 1) + 1} of ${total}`;
    }
    if (prevBtn) prevBtn.disabled = turned === 0;
    if (nextBtn) nextBtn.disabled = turned >= leaves.length || (mode === 'single' && turned >= leaves.length - 1);

    // Only the visible pages can take focus or be read in order.
    const visible = new Set<HTMLElement | undefined>();
    if (mode === 'spread') {
      visible.add(leaves[turned - 1]?.backPage);
      visible.add(leaves[turned]?.frontPage);
    } else {
      visible.add(leaves[turned]?.frontPage);
    }
    pages.forEach((p) => (p.inert = !visible.has(p)));

    el.dataset.at = turned === 0 ? 'start' : turned >= leaves.length ? 'end' : 'middle';

    // Two-page mode: centre the cover when closed, and the back page at the end.
    if (mode === 'spread') {
      const x = turned === 0 ? -25 : turned >= leaves.length ? 25 : 0;
      gsap.to(book, { x: 0, xPercent: x, duration: animate ? duration : 0, ease: 'power3.inOut' });
    } else {
      gsap.set(book, { x: 0, xPercent: 0 });
    }
    opts.onChange?.(first, total);
  }

  function animateLeaf(leaf: Leaf, to: number, speed = 1) {
    leaf.tween?.kill();
    leaf.el.style.zIndex = String(1000 + leaves.indexOf(leaf));
    leaf.el.style.visibility = '';
    const state = { a: leaf.angle };
    animating++;
    leaf.tween = gsap.to(state, {
      a: to,
      duration: (duration * Math.abs(to - leaf.angle)) / 180 / speed,
      ease: 'power2.inOut',
      onUpdate: () => setAngle(leaf, state.a),
      onComplete: () => {
        animating--;
        leaf.tween = undefined;
        restack();
      },
      onInterrupt: () => animating--,
    });
  }

  // ---- Turning ---------------------------------------------------------

  function next() {
    const lastAllowed = mode === 'single' ? leaves.length - 1 : leaves.length;
    if (turned >= lastAllowed) return;
    animateLeaf(leaves[turned], -180);
    turned++;
    update();
  }

  function prev() {
    if (turned <= 0) return;
    turned--;
    animateLeaf(leaves[turned], 0);
    update();
  }

  // ---- Dragging --------------------------------------------------------

  let press: { x: number; y: number; forward: boolean; id: number } | null = null;
  let drag: {
    leaf: Leaf;
    index: number;
    forward: boolean;
    startX: number;
    lastX: number;
    lastT: number;
    v: number;
  } | null = null;

  function onDown(e: PointerEvent) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('a, button, input, textarea, select')) return;
    const rect = book.getBoundingClientRect();
    const rel = (e.clientX - rect.left) / rect.width;
    press = { x: e.clientX, y: e.clientY, forward: mode === 'spread' ? rel > 0.5 : rel > 0.3, id: e.pointerId };
  }

  function onMove(e: PointerEvent) {
    if (!press || e.pointerId !== press.id) return;
    const dx = e.clientX - press.x;
    const dy = e.clientY - press.y;
    if (!drag) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy) || animating > 0) return;
      const index = press.forward ? turned : turned - 1;
      const lastAllowed = mode === 'single' ? leaves.length - 1 : leaves.length;
      if (index < 0 || index >= leaves.length || (press.forward && turned >= lastAllowed)) return;
      const leaf = leaves[index];
      leaf.el.style.zIndex = '1000';
      leaf.el.style.visibility = '';
      book.setPointerCapture(e.pointerId);
      drag = { leaf, index, forward: press.forward, startX: e.clientX, lastX: e.clientX, lastT: e.timeStamp, v: 0 };
      el.classList.add('is-dragging');
    }
    const pageW = book.getBoundingClientRect().width / (mode === 'spread' ? 2 : 1);
    const start = drag.forward ? 0 : -180;
    const angle = gsap.utils.clamp(-180, 0, start + ((e.clientX - drag.startX) / pageW) * 180);
    const dt = Math.max(e.timeStamp - drag.lastT, 1);
    drag.v = (e.clientX - drag.lastX) / dt;
    drag.lastX = e.clientX;
    drag.lastT = e.timeStamp;
    setAngle(drag.leaf, angle);
  }

  function onUp(e: PointerEvent) {
    if (!press || e.pointerId !== press.id) return;
    const wasForward = press.forward;
    press = null;
    if (!drag) {
      // A tap, not a drag: turn in the direction of the side that was tapped.
      if (wasForward) next();
      else prev();
      return;
    }
    const { leaf, index, v } = drag;
    drag = null;
    el.classList.remove('is-dragging');
    // A quick flick decides the direction; otherwise the page falls to whichever side it's past.
    const flick = Math.abs(v) > 0.5;
    const toLeft = flick ? v < 0 : leaf.angle < -90;
    turned = toLeft ? index + 1 : index;
    animateLeaf(leaf, toLeft ? -180 : 0, 1.6);
    update();
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'ArrowRight') next();
    else if (e.key === 'ArrowLeft') prev();
    else return;
    e.preventDefault();
  }

  const onPrev = () => prev();
  const onNext = () => next();

  book.addEventListener('pointerdown', onDown);
  book.addEventListener('pointermove', onMove);
  book.addEventListener('pointerup', onUp);
  book.addEventListener('pointercancel', onUp);
  el.addEventListener('keydown', onKey);
  prevBtn?.addEventListener('click', onPrev);
  nextBtn?.addEventListener('click', onNext);

  // Switch between one and two pages when the size crosses the breakpoint.
  const ro = new ResizeObserver(() => {
    const want = el.clientWidth < opts.breakpoint ? 'single' : 'spread';
    if (want !== mode) build(firstVisible());
  });
  ro.observe(el);

  build(0);
  el.classList.add('is-ready');
  el.dataset.mounted = '';

  return {
    next,
    prev,
    destroy() {
      ro.disconnect();
      book.removeEventListener('pointerdown', onDown);
      book.removeEventListener('pointermove', onMove);
      book.removeEventListener('pointerup', onUp);
      book.removeEventListener('pointercancel', onUp);
      el.removeEventListener('keydown', onKey);
      prevBtn?.removeEventListener('click', onPrev);
      nextBtn?.removeEventListener('click', onNext);
      leaves.forEach((l) => l.tween?.kill());
      gsap.killTweensOf(book);
      pages.forEach((p) => {
        p.inert = false;
        book.append(p);
      });
      leaves.forEach((l) => l.el.remove());
      leaves = [];
      gsap.set(book, { clearProps: 'transform' });
      el.classList.remove('is-ready', 'bf--single', 'bf--spread', 'is-dragging');
      delete el.dataset.mounted;
    },
  };
}
