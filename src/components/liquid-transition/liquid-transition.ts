import { createFlood, averageColor, floodDefaults, type FloodOptions, type FloodTier } from './flood';
import type { Edge } from './liquid-front';
import './liquid-transition.css';

export interface LiquidSlidesOptions extends FloodOptions {
  /** After the last screen comes the first again (and before the first, the last). */
  loop: boolean;
  /** The edge the next screen floods in from. Going back drains it out the same way. */
  from: Edge;
  /** Darkening toward the bottom of each screen (a CSS scrim), 0–1, matched by the liquid. */
  scrim: number;
  /** Called with the new index when a change starts. */
  onChange?: (index: number) => void;
}

export const defaults: LiquidSlidesOptions = {
  ...floodDefaults,
  loop: true,
  from: 'right',
  scrim: 0.7,
};

export interface LiquidSlidesInstance {
  next(): void;
  prev(): void;
  go(index: number): void;
  readonly index: number;
  readonly tier: FloodTier;
  destroy(): void;
}

/**
 * Expects `<div class="lq"><div class="lq-stage"><article class="lq-screen">…</article>…</div></div>`,
 * optionally with `.lq-prev`, `.lq-next` buttons and a `.lq-status` element. A screen's liquid
 * is its `.lq-media` picture if it has one, else its `data-color`, else its background colour.
 *
 * Next: the next screen floods in from `from` as a wave, throws a few drips ahead of it and
 * settles. Back: the current screen drains back out the way it came, leaving drops that dry up.
 */
export function mount(el: HTMLElement, options: Partial<LiquidSlidesOptions> = {}): LiquidSlidesInstance {
  const opts = { ...defaults, ...options };
  const stage = el.querySelector<HTMLElement>('.lq-stage')!;
  const screens = [...stage.querySelectorAll<HTMLElement>(':scope > .lq-screen')];
  const prevBtn = el.querySelector<HTMLButtonElement>('.lq-prev');
  const nextBtn = el.querySelector<HTMLButtonElement>('.lq-next');
  const status = el.querySelector<HTMLElement>('.lq-status');
  const count = screens.length;
  let index = 0;

  const fx = document.createElement('div');
  fx.className = 'lq-fx';
  fx.setAttribute('aria-hidden', 'true');
  stage.append(fx);
  const flood = createFlood(stage, fx, opts);
  el.dataset.tier = flood.tier;

  // Pictures start lazy; load them now so the liquid can be made of them from the first change.
  const media = screens.map((s) => s.querySelector<HTMLImageElement>('.lq-media'));
  media.forEach((img) => {
    if (!img) return;
    img.loading = 'eager';
    img.decode().catch(() => {});
  });

  function liquidOf(i: number) {
    const s = screens[i];
    return s.dataset.color || averageColor(media[i]) || getComputedStyle(s).backgroundColor || '#222';
  }

  function show(i: number) {
    screens.forEach((s, k) => {
      const on = k === i;
      s.toggleAttribute('data-current', on);
      s.removeAttribute('data-moving');
      s.inert = !on;
    });
  }

  function updateControls() {
    if (prevBtn) prevBtn.disabled = !opts.loop && index === 0;
    if (nextBtn) nextBtn.disabled = !opts.loop && index === count - 1;
    if (status) {
      const title = screens[index].querySelector('h2, h3')?.textContent?.trim();
      status.textContent = `${index + 1} / ${count}${title ? `: ${title}` : ''}`;
    }
  }

  function go(target: number, direction?: 1 | -1) {
    if (count < 2) return;
    const to = opts.loop ? ((target % count) + count) % count : Math.min(Math.max(target, 0), count - 1);
    if (to === index) return;
    flood.finish(); // a change mid-flood finishes the current one at once, then starts the next
    const dir = direction ?? (to > index ? 1 : -1);
    const from = index;
    // If focus was in the screen that's going, it follows to the new one.
    const focusFollows = screens[from].contains(document.activeElement);
    index = to;
    updateControls();
    opts.onChange?.(to);
    el.dataset.animating = '';

    const done = () => {
      show(to);
      delete el.dataset.animating;
      if (focusFollows) screens[to].focus({ preventScroll: true });
    };

    screens[to].toggleAttribute('data-current', true);
    screens[to].inert = false;
    screens[from].inert = true;
    if (dir === 1) {
      // The next screen is the liquid: it floods in on top of this one.
      screens[to].setAttribute('data-moving', 'top');
      screens[from].setAttribute('data-moving', 'under');
      flood.run({
        layer: screens[to],
        side: 'wet',
        mode: 'fill',
        from: opts.from,
        color: liquidOf(to),
        image: media[to],
        scrim: media[to] ? opts.scrim : 0,
        settle: [...screens[to].querySelectorAll('.lq-body')],
        onDone: done,
      });
    } else {
      // This screen drains back out the way it came, uncovering the earlier one.
      screens[from].setAttribute('data-moving', 'top');
      screens[to].setAttribute('data-moving', 'under');
      flood.run({
        layer: screens[from],
        side: 'wet',
        mode: 'drain',
        from: opts.from,
        color: liquidOf(from),
        image: media[from],
        scrim: media[from] ? opts.scrim : 0,
        onDone: done,
      });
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

  screens.forEach((s) => (s.tabIndex = -1));
  show(0);
  updateControls();
  el.classList.add('lq--ready');
  el.dataset.mounted = '';

  return {
    next,
    prev,
    go: (i: number) => go(i),
    get index() {
      return index;
    },
    get tier() {
      return flood.tier;
    },
    destroy() {
      flood.destroy();
      fx.remove();
      el.removeEventListener('keydown', onKey);
      stage.removeEventListener('pointerdown', onDown);
      stage.removeEventListener('pointerup', onUp);
      stage.removeEventListener('pointercancel', onCancel);
      prevBtn?.removeEventListener('click', prev);
      nextBtn?.removeEventListener('click', next);
      screens.forEach((s) => {
        s.inert = false;
        s.removeAttribute('data-current');
        s.removeAttribute('data-moving');
        s.removeAttribute('tabindex');
      });
      el.classList.remove('lq--ready');
      delete el.dataset.animating;
      delete el.dataset.tier;
      delete el.dataset.mounted;
    },
  };
}
