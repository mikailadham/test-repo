import { onInView } from '../../lib/in-view';
import { getLenis } from '../../lib/scroll';
import { createFlood, floodDefaults, type FloodOptions, type FloodTier } from './flood';
import type { Edge } from './liquid-front';
import './liquid-transition.css';

export interface LiquidMenuOptions extends FloodOptions {
  /** The edge the colour pours in from. Closing drains it back out the same way. */
  from: Edge;
  /** Called when the menu opens or closes. */
  onToggle?: (open: boolean) => void;
}

export const menuDefaults: LiquidMenuOptions = {
  ...floodDefaults,
  duration: 1.15,
  voice: 'pour',
  from: 'top',
};

export interface LiquidMenuInstance {
  open(): void;
  close(): void;
  readonly isOpen: boolean;
  readonly tier: FloodTier;
  destroy(): void;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Expects `<div class="lqm"><button class="lqm-open"><div class="lqm-menu" role="dialog">…</div></div>`,
 * with a `.lqm-close` button and links inside the menu.
 *
 * The button pours colour down the screen (a wobbling, dripping front) and the full-screen menu
 * is what the liquid is made of: its links are real and focusable while it pours. Closing drains
 * it back up. Escape and the Close button close it, Tab stays inside, and focus goes back to the
 * button afterwards.
 */
export function mount(el: HTMLElement, options: Partial<LiquidMenuOptions> = {}): LiquidMenuInstance {
  const opts = { ...menuDefaults, ...options };
  const button = el.querySelector<HTMLButtonElement>('.lqm-open')!;
  const menu = el.querySelector<HTMLElement>('.lqm-menu')!;
  const closeBtn = menu.querySelector<HTMLButtonElement>('.lqm-close');
  let open = false;

  // The liquid's edge is drawn on a layer above the menu, so drops can fly past its clip.
  const fx = document.createElement('div');
  fx.className = 'lqm-fx';
  fx.setAttribute('aria-hidden', 'true');
  fx.hidden = true;
  el.append(fx);
  const flood = createFlood(menu, fx, opts);
  el.dataset.tier = flood.tier;
  // Only hold a canvas while the button is near the screen (or the menu is open).
  let near = false;
  const stopNear = onInView(
    button,
    (visible) => {
      near = visible;
      fx.hidden = !near && !open;
    },
    { rootMargin: '100% 0px 100% 0px' },
  );

  const lock = (on: boolean) => {
    document.documentElement.classList.toggle('lq-locked', on);
    if (on) getLenis()?.stop();
    else getLenis()?.start();
  };

  function setOpen(on: boolean) {
    open = on;
    button.setAttribute('aria-expanded', String(on));
    opts.onToggle?.(on);
  }

  function show() {
    if (open) return;
    setOpen(true);
    fx.hidden = false;
    menu.toggleAttribute('data-open', true);
    menu.inert = false;
    lock(true);
    closeBtn?.focus({ preventScroll: true });
    el.dataset.animating = '';
    flood.run({
      layer: menu,
      side: 'wet',
      mode: 'fill',
      from: opts.from,
      color: getComputedStyle(menu).backgroundColor,
      settle: [...menu.querySelectorAll('.lqm-links')],
      onDone: () => delete el.dataset.animating,
    });
  }

  function hide(after?: () => void) {
    if (!open) return;
    setOpen(false);
    el.dataset.animating = '';
    flood.run({
      layer: menu,
      side: 'wet',
      mode: 'drain',
      from: opts.from,
      color: getComputedStyle(menu).backgroundColor,
      onDone: () => {
        menu.removeAttribute('data-open');
        menu.inert = true;
        lock(false);
        fx.hidden = !near;
        delete el.dataset.animating;
        if (after) after();
        else button.focus({ preventScroll: true });
      },
    });
  }

  const onButton = () => (open ? hide() : show());
  const onClose = () => hide();

  const onKey = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      hide();
    } else if (e.key === 'Tab') {
      // Keep focus inside the menu.
      const items = [...menu.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!items.length) return;
      const i = items.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus();
    }
  };

  // A link to a place on this page drains the menu first, then goes there.
  const onLink = (e: MouseEvent) => {
    const link = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const target = document.getElementById(decodeURIComponent(link.hash.slice(1)));
    if (!target) return;
    e.preventDefault();
    hide(() => {
      const lenis = getLenis();
      if (lenis) lenis.scrollTo(target, { offset: -16 });
      else target.scrollIntoView({ block: 'start' });
      if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
      target.focus({ preventScroll: true });
    });
  };

  button.addEventListener('click', onButton);
  closeBtn?.addEventListener('click', onClose);
  document.addEventListener('keydown', onKey);
  menu.addEventListener('click', onLink);

  menu.inert = true;
  button.disabled = false;
  el.classList.add('lqm--ready');
  el.dataset.mounted = '';

  return {
    open: show,
    close: () => hide(),
    get isOpen() {
      return open;
    },
    get tier() {
      return flood.tier;
    },
    destroy() {
      flood.destroy();
      stopNear();
      fx.remove();
      button.removeEventListener('click', onButton);
      closeBtn?.removeEventListener('click', onClose);
      document.removeEventListener('keydown', onKey);
      menu.removeEventListener('click', onLink);
      if (open) lock(false);
      menu.removeAttribute('data-open');
      menu.inert = false;
      button.setAttribute('aria-expanded', 'false');
      el.classList.remove('lqm--ready');
      delete el.dataset.animating;
      delete el.dataset.tier;
      delete el.dataset.mounted;
    },
  };
}
