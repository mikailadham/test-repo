import { getLenis } from '../../lib/scroll';
import { createGrower, growDefaults, type GrowOptions } from './grow';
import { SHAPES, type ShapeKind } from './shapes';
import './shape-transition.css';

export interface ShapeMenuOptions extends GrowOptions {
  shape: ShapeKind;
  /** Called when the menu opens or closes. */
  onToggle?: (open: boolean) => void;
}

export const menuDefaults: ShapeMenuOptions = { ...growDefaults, shape: 'circle' };

export interface ShapeMenuInstance {
  open(): void;
  close(): void;
  readonly isOpen: boolean;
  destroy(): void;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Expects `<div class="sxm"><button class="sxm-open"><div class="sxm-menu" role="dialog">…</div></div>`
 * with a `.sxm-close` button inside the menu.
 *
 * The button grows a shape (a circle by default) until it fills the screen, and that is the
 * menu. Closing shrinks it back into the button; turning round halfway is smooth. Escape and
 * Close close it, Tab stays inside, and focus goes back to the button.
 */
export function mount(el: HTMLElement, options: Partial<ShapeMenuOptions> = {}): ShapeMenuInstance {
  const opts = { ...menuDefaults, ...options };
  const shape: ShapeKind = SHAPES.includes(opts.shape) ? opts.shape : 'circle';
  const button = el.querySelector<HTMLButtonElement>('.sxm-open')!;
  const menu = el.querySelector<HTMLElement>('.sxm-menu')!;
  const closeBtn = menu.querySelector<HTMLButtonElement>('.sxm-close');
  const grower = createGrower(menu, opts);
  let open = false;

  const lock = (on: boolean) => {
    document.documentElement.classList.toggle('sx-locked', on);
    if (on) getLenis()?.stop();
    else getLenis()?.start();
  };

  function setOpen(on: boolean) {
    open = on;
    button.setAttribute('aria-expanded', String(on));
    el.toggleAttribute('data-open', on);
    opts.onToggle?.(on);
  }

  function show() {
    if (open) return;
    setOpen(true);
    menu.toggleAttribute('data-open', true);
    menu.inert = false;
    lock(true);
    closeBtn?.focus({ preventScroll: true });
    grower.to(1, { from: button, shape });
  }

  function hide(after?: () => void) {
    if (!open) return;
    setOpen(false);
    grower.to(0, {
      from: button,
      shape,
      onDone: () => {
        menu.removeAttribute('data-open');
        menu.inert = true;
        lock(false);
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
  // A link to a place on this page shrinks the menu first, then goes there.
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
  el.classList.add('sxm--ready');
  el.dataset.mounted = '';

  return {
    open: show,
    close: () => hide(),
    get isOpen() {
      return open;
    },
    destroy() {
      grower.destroy();
      button.removeEventListener('click', onButton);
      closeBtn?.removeEventListener('click', onClose);
      document.removeEventListener('keydown', onKey);
      menu.removeEventListener('click', onLink);
      if (open || menu.hasAttribute('data-open')) lock(false);
      menu.removeAttribute('data-open');
      menu.inert = false;
      button.setAttribute('aria-expanded', 'false');
      el.removeAttribute('data-open');
      el.classList.remove('sxm--ready');
      delete el.dataset.mounted;
    },
  };
}
