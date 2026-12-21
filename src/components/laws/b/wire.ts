import { soundScope } from '../../../lib/sound';
import { cuePlayer, type Play } from './sounds';

export type Side = 'breaks' | 'follows';

export interface AppCtx {
  root: HTMLElement;
  side: Side;
  play: Play;
  /** Aborts on cleanup: pass it to every addEventListener. */
  signal: AbortSignal;
  /** A setTimeout that is cleared on cleanup. */
  later(fn: () => void, ms: number): void;
  /** Run something on cleanup. */
  onCleanup(fn: () => void): void;
  /** The first match inside the app; throws if it is missing, so a typo fails loudly. */
  $<T extends Element = HTMLElement>(selector: string): T;
  $$<T extends Element = HTMLElement>(selector: string): T[];
}

/**
 * Start a law's apps on every page load and stop them before the page is swapped (ClientRouter). Each
 * `.lb-app[data-lb="<law>"]` on the page gets `init` once; `data-mounted` is set while it runs.
 */
export function wire(law: string, init: (ctx: AppCtx) => void) {
  let stop: (() => void) | null = null;

  const start = () => {
    stop?.();
    stop = null;
    const roots = [...document.querySelectorAll<HTMLElement>(`.lb-app[data-lb="${law}"]`)];
    if (!roots.length) return;
    const sound = soundScope();
    const play = cuePlayer(sound);
    const ac = new AbortController();
    const timers = new Set<number>();
    const extra: (() => void)[] = [];

    for (const root of roots) {
      const $ = <T extends Element = HTMLElement>(selector: string) => {
        const el = root.querySelector<T>(selector);
        if (!el) throw new Error(`${law}: missing ${selector}`);
        return el;
      };
      init({
        root,
        side: root.dataset.side === 'follows' ? 'follows' : 'breaks',
        play,
        signal: ac.signal,
        later(fn, ms) {
          const id = window.setTimeout(() => {
            timers.delete(id);
            fn();
          }, ms);
          timers.add(id);
        },
        onCleanup: (fn) => extra.push(fn),
        $,
        $$: <T extends Element = HTMLElement>(selector: string) => [...root.querySelectorAll<T>(selector)],
      });
      root.dataset.mounted = '';
    }

    stop = () => {
      ac.abort();
      for (const id of timers) clearTimeout(id);
      timers.clear();
      for (const fn of extra) fn();
      sound.dispose();
      for (const root of roots) delete root.dataset.mounted;
    };
  };

  document.addEventListener('astro:page-load', start);
  document.addEventListener('astro:before-swap', () => {
    stop?.();
    stop = null;
  });
}

/** Show one view of an app and hide its siblings; focus the new view's heading for keyboard and screen readers. */
export function showView(root: HTMLElement, name: string, focus = true) {
  let shown: HTMLElement | null = null;
  for (const view of root.querySelectorAll<HTMLElement>('[data-view]')) {
    const on = view.dataset.view === name;
    view.hidden = !on;
    if (on) shown = view;
  }
  if (focus && shown) {
    const target = shown.querySelector<HTMLElement>('[data-focus]') ?? shown.querySelector<HTMLElement>('.lb-title');
    if (target) {
      if (!target.hasAttribute('tabindex') && !target.matches('button, input, a, select, textarea'))
        target.tabIndex = -1;
      target.focus({ preventScroll: true });
    }
  }
}

/** Play a short key sound while typing, but not for keys that don't change the text. */
export function typingSound(field: HTMLElement, play: Play, signal: AbortSignal) {
  field.addEventListener(
    'input',
    (e) => {
      const type = (e as InputEvent).inputType ?? '';
      if (type.startsWith('insert') || type.startsWith('delete')) play('key');
    },
    { signal },
  );
}
