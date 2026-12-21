import { createGrower, growDefaults, type GrowOptions, type Grower } from './grow';
import { SHAPES, type ShapeKind } from './shapes';
import './shape-transition.css';

export type Theme = 'light' | 'dark';

export interface ShapeThemeOptions extends GrowOptions {
  shape: ShapeKind;
  /** Switching back shrinks the dark theme into the switch, instead of growing light out of it. */
  shrinkBack: boolean;
  /** Called with the new theme when it changes. */
  onChange?: (theme: Theme) => void;
}

export const themeDefaults: ShapeThemeOptions = { ...growDefaults, duration: 0.9, shape: 'circle', shrinkBack: true };

export interface ShapeThemeInstance {
  toggle(): void;
  readonly theme: Theme;
  destroy(): void;
}

/**
 * Expects `<div class="sxt" data-theme="light"><div class="sxt-panel">… <button class="sxt-switch"
 * role="switch"><span class="sxt-thumb">…</div></div>`; the colours come from CSS on `[data-theme]`.
 *
 * The real panel changes at once, under a copy of the old theme. A shape of the new theme grows
 * out of the switch by cutting a hole in that copy; switching back, the copy (dark) shrinks back
 * into the switch.
 */
export function mount(el: HTMLElement, options: Partial<ShapeThemeOptions> = {}): ShapeThemeInstance {
  const opts = { ...themeDefaults, ...options };
  const shape: ShapeKind = SHAPES.includes(opts.shape) ? opts.shape : 'circle';
  const panel = el.querySelector<HTMLElement>('.sxt-panel')!;
  const toggleBtn = el.querySelector<HTMLButtonElement>('.sxt-switch')!;
  let theme: Theme = el.dataset.theme === 'dark' ? 'dark' : 'light';
  let current: { ghost: HTMLElement; grower: Grower } | null = null;

  function makeGhost() {
    const ghost = document.createElement('div');
    ghost.className = 'sxt-ghost';
    ghost.dataset.theme = theme;
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    const copy = panel.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    ghost.append(copy);
    el.append(ghost);
    return ghost;
  }

  function apply(next: Theme) {
    theme = next;
    el.dataset.theme = next;
    toggleBtn.setAttribute('aria-checked', String(next === 'dark'));
    opts.onChange?.(next);
  }

  function clear() {
    if (!current) return;
    current.grower.destroy();
    current.ghost.remove();
    current = null;
    delete el.dataset.animating;
  }

  function toggle() {
    clear(); // a second switch mid-change finishes the first at once
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    const ghost = makeGhost();
    const from = ghost.querySelector('.sxt-thumb') ?? ghost.querySelector('.sxt-switch') ?? ghost;
    const grower = createGrower(ghost, opts);
    current = { ghost, grower };
    apply(next);
    el.dataset.animating = '';
    const onDone = () => {
      if (current?.ghost === ghost) clear();
    };
    if (next === 'light' && opts.shrinkBack) {
      // The dark copy shrinks back into the switch it came from.
      grower.set(1, { from, shape });
      grower.to(0, { from, shape, onDone });
    } else {
      // The new theme grows out of the switch: a widening hole in the copy of the old one.
      grower.to(1, { from, shape, hole: true, onDone });
    }
  }

  toggleBtn.addEventListener('click', toggle);
  toggleBtn.setAttribute('aria-checked', String(theme === 'dark'));
  toggleBtn.disabled = false;
  el.classList.add('sxt--ready');
  el.dataset.mounted = '';

  return {
    toggle,
    get theme() {
      return theme;
    },
    destroy() {
      clear();
      toggleBtn.removeEventListener('click', toggle);
      el.classList.remove('sxt--ready');
      delete el.dataset.mounted;
    },
  };
}
