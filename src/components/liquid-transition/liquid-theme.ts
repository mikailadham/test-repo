import { createFlood, floodDefaults, type FloodOptions, type FloodTier } from './flood';
import type { Edge } from './liquid-front';
import './liquid-transition.css';

export type Theme = 'light' | 'dark';

export interface LiquidThemeOptions extends FloodOptions {
  /** The edge the new theme pours in from. */
  from: Edge;
  /** Switching back drains the dark theme out the way it came, instead of pouring light in. */
  drainBack: boolean;
  /** Called with the new theme when it changes. */
  onChange?: (theme: Theme) => void;
}

export const themeDefaults: LiquidThemeOptions = {
  ...floodDefaults,
  duration: 1.2,
  voice: 'pour',
  from: 'top',
  drainBack: true,
};

export interface LiquidThemeInstance {
  toggle(): void;
  readonly theme: Theme;
  readonly tier: FloodTier;
  destroy(): void;
}

/**
 * Expects `<div class="lqt" data-theme="light"><div class="lqt-panel">… <button class="lqt-switch"
 * role="switch">…</div></div>`; the theme's colours come from CSS on `[data-theme]`.
 *
 * The switch changes the real panel at once (so focus, state and screen readers are right
 * straight away) and lays a copy of the old theme over it. The new theme pours down through
 * that copy as liquid; switching back drains it out again.
 */
export function mount(el: HTMLElement, options: Partial<LiquidThemeOptions> = {}): LiquidThemeInstance {
  const opts = { ...themeDefaults, ...options };
  const panel = el.querySelector<HTMLElement>('.lqt-panel')!;
  const toggleBtn = el.querySelector<HTMLButtonElement>('.lqt-switch')!;
  let theme: Theme = el.dataset.theme === 'dark' ? 'dark' : 'light';
  let ghost: HTMLElement | null = null;

  const fx = document.createElement('div');
  fx.className = 'lqt-fx';
  fx.setAttribute('aria-hidden', 'true');
  el.append(fx);
  const flood = createFlood(el, fx, opts);
  el.dataset.tier = flood.tier;

  /** A copy of the panel as it looks now, laid over the real one. */
  function makeGhost() {
    const wrap = document.createElement('div');
    wrap.className = 'lqt-ghost';
    wrap.dataset.theme = theme;
    wrap.setAttribute('aria-hidden', 'true');
    wrap.inert = true;
    const copy = panel.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    wrap.append(copy);
    el.append(wrap);
    return wrap;
  }

  function apply(next: Theme) {
    theme = next;
    el.dataset.theme = next;
    toggleBtn.setAttribute('aria-checked', String(next === 'dark'));
    opts.onChange?.(next);
  }

  function toggle() {
    flood.finish();
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    const old = makeGhost();
    ghost = old;
    const oldColor = getComputedStyle(old.firstElementChild as HTMLElement).backgroundColor;
    apply(next);
    el.dataset.animating = '';
    const done = () => {
      old.remove();
      if (ghost === old) ghost = null;
      delete el.dataset.animating;
    };
    if (next === 'light' && opts.drainBack) {
      // The dark copy is the liquid, and it drains back out the way it came.
      flood.run({ layer: old, side: 'wet', mode: 'drain', from: opts.from, color: oldColor, onDone: done });
    } else {
      // The new theme pours in: the old copy is what's left dry, below the front.
      flood.run({
        layer: old,
        side: 'dry',
        mode: 'fill',
        from: opts.from,
        color: getComputedStyle(panel).backgroundColor,
        settle: [...panel.querySelectorAll('.lqt-content')],
        onDone: done,
      });
    }
  }

  toggleBtn.addEventListener('click', toggle);
  toggleBtn.setAttribute('aria-checked', String(theme === 'dark'));
  toggleBtn.disabled = false;
  el.classList.add('lqt--ready');
  el.dataset.mounted = '';

  return {
    toggle,
    get theme() {
      return theme;
    },
    get tier() {
      return flood.tier;
    },
    destroy() {
      flood.destroy();
      ghost?.remove();
      fx.remove();
      toggleBtn.removeEventListener('click', toggle);
      el.classList.remove('lqt--ready');
      delete el.dataset.animating;
      delete el.dataset.tier;
      delete el.dataset.mounted;
    },
  };
}
