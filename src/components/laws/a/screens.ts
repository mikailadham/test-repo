/**
 * The runtime shared by laws-a's law pages (laws 1–10). Each side of a law page holds one `Screen.astro`: a task
 * strip ("Try …", a status line and Start over) above a small app. `screens()` finds every screen for a law on
 * the page, runs the law's setup on each, and tears it all down on `astro:before-swap`.
 *
 *   screens('proximity', (ctx) => {
 *     ctx.act({ create: () => { …; ctx.complete(); } });   // clicks on [data-act="create"]
 *   });
 *
 * - `ctx.complete()` marks the task done: a tick in the strip, "Done in 12 s" (timed from the first touch or key
 *   inside the app) and a soft confirm sound.
 * - Start over puts the app's original HTML back and runs the setup again, so every setup starts from the
 *   server-rendered markup and keeps no state outside it.
 * - Listeners and timers made through `ctx` are removed on Start over and on page swap.
 * - Sound is off until the site's speaker button is tapped (the kit in src/lib/sound.ts handles that). Both sides
 *   use the same sounds for the same actions.
 */
import { soundScope, type SoundScope } from '../../../lib/sound';

export type Side = 'breaks' | 'follows';

/** The UI sounds, all reused from the lab's library (Kenney's CC0 interface and RPG packs, and others). */
const S = {
  click: ['seecode/ui-click', 'seecode/button-click'],
  tick: ['ai-studio/ui-tick', 'seecode/ui-tick'],
  toggle: 'ai-studio/ui-toggle',
  confirm: 'visualize/confirm',
  chime: 'ai-studio/confirm',
  open: 'seecode/ui-open',
  close: 'seecode/ui-close',
  error: 'tinycharts/ui-narrow',
  select: 'tinycharts/ui-tab',
  key: ['components/key-1', 'components/key-2', 'components/key-3', 'components/key-4', 'components/key-5'],
  page: ['components/page-turn-1', 'components/page-turn-2', 'components/page-turn-3'],
  bookClose: 'components/book-close',
  whoosh: ['components/whoosh-1', 'components/whoosh-2'],
  swish: ['components/swish-1', 'components/swish-2', 'components/swish-3'],
  timerDone: 'antialgorithm/station-chime',
} as const;

export interface Sfx {
  /** A button press. */
  click(): void;
  /** Something ticked off or chosen. */
  tick(): void;
  /** Something unticked. */
  untick(): void;
  toggle(on: boolean): void;
  /** A panel, sheet or section opens / closes. */
  open(): void;
  close(): void;
  /** A form refused: something to fix. */
  error(): void;
  /** A value picked from a list or a segmented control. */
  select(): void;
  /** One key typed into a field (quiet, throttled). */
  key(): void;
  /** Paper: a page or a step turns. */
  page(): void;
  bookClose(): void;
  whoosh(): void;
  swish(): void;
  /** A step of work finished (a smaller confirm). */
  confirm(): void;
  /** The whole task done. */
  done(): void;
  timerDone(): void;
}

function makeSfx(s: SoundScope): Sfx {
  return {
    click: () => s.play([...S.click], { gain: 0.5, vary: 0.04, throttle: 40 }),
    tick: () => s.play([...S.tick], { gain: 0.6, vary: 0.05, throttle: 30 }),
    untick: () => s.play(S.tick[0], { gain: 0.4, rate: 0.82, throttle: 30 }),
    toggle: (on) => s.play(S.toggle, { gain: 0.45, rate: on ? 1.06 : 0.9, throttle: 40 }),
    open: () => s.play(S.open, { gain: 0.4, vary: 0.03, throttle: 60 }),
    close: () => s.play(S.close, { gain: 0.35, vary: 0.03, throttle: 60 }),
    error: () => s.play(S.error, { gain: 0.45, throttle: 120 }),
    select: () => s.play(S.select, { gain: 0.4, vary: 0.04, throttle: 40 }),
    key: () => s.play([...S.key], { gain: 0.16, vary: 0.08, varyGain: 0.25, throttle: 35 }),
    page: () => s.play([...S.page], { gain: 0.45, vary: 0.06, throttle: 80 }),
    bookClose: () => s.play(S.bookClose, { gain: 0.55 }),
    whoosh: () => s.play([...S.whoosh], { gain: 0.3, vary: 0.05, throttle: 120 }),
    swish: () => s.play([...S.swish], { gain: 0.3, vary: 0.06, throttle: 80 }),
    confirm: () => s.play(S.confirm, { gain: 0.45, rate: 1.12, throttle: 80 }),
    done: () => s.play(S.chime, { gain: 0.55 }),
    timerDone: () => s.play(S.timerDone, { gain: 0.4 }),
  };
}

export interface Ctx {
  /** The whole screen: task strip and app. */
  root: HTMLElement;
  /** The app. Its HTML is put back on Start over. */
  app: HTMLElement;
  side: Side;
  sfx: Sfx;
  /** One element inside the app (throws if missing: the markup is ours). */
  $<T extends Element = HTMLElement>(selector: string): T;
  $$<T extends Element = HTMLElement>(selector: string): T[];
  on(target: EventTarget, type: string, fn: (event: Event) => void, options?: AddEventListenerOptions): void;
  /** Clicks on `[data-act="name"]` inside the app call `handlers[name](element, event)`. */
  act(handlers: Record<string, (el: HTMLElement, event: Event) => void>): void;
  later(fn: () => void, ms: number): void;
  every(fn: () => void, ms: number): () => void;
  /** Tell screen readers something that changed (the app's own polite live region). */
  say(text: string): void;
  /** The task is done. `note` is added after the time, e.g. "the driest day". */
  complete(note?: string): void;
  isDone(): boolean;
}

export type Setup = (ctx: Ctx) => void | (() => void);

function mountScreen(root: HTMLElement, setup: Setup): () => void {
  const app = root.querySelector<HTMLElement>('[data-la-app]')!;
  const status = root.querySelector<HTMLElement>('[data-la-status]')!;
  const reset = root.querySelector<HTMLButtonElement>('[data-la-reset]')!;
  const side = (root.closest<HTMLElement>('[data-law-side]')?.dataset.lawSide ?? root.dataset.side) as Side;
  const initial = app.innerHTML;
  const sound = soundScope();
  const sfx = makeSfx(sound);
  sound.preload([S.click[0], S.click[1], S.tick[0], S.tick[1], S.confirm, S.chime, S.open, S.close, S.error]);

  let startedAt = 0;
  let done = false;
  let inner: (() => void)[] = [];

  const onFirst = () => {
    if (!startedAt) startedAt = performance.now();
    root.dataset.started = '';
  };
  app.addEventListener('pointerdown', onFirst, true);
  app.addEventListener('keydown', onFirst, true);

  // The same sounds for the same actions, on both sides: a click for every button, a tick for a box ticked, a
  // switch for a switch, a soft blip for a choice, quiet keys for typing. `data-quiet` opts an element out
  // (when the law's own code plays something better).
  const onClickSound = (event: Event) => {
    const b = (event.target as Element).closest('button');
    if (b && app.contains(b) && !b.disabled && !b.hasAttribute('data-quiet')) sfx.click();
  };
  const onChangeSound = (event: Event) => {
    const t = event.target as HTMLInputElement;
    if (t.hasAttribute('data-quiet')) return;
    if (t.type === 'checkbox') {
      if (t.getAttribute('role') === 'switch') sfx.toggle(t.checked);
      else if (t.checked) sfx.tick();
      else sfx.untick();
    } else if (t.type === 'radio' || t.tagName === 'SELECT') sfx.select();
  };
  // A field being fixed loses its error straight away (both sides).
  const onEdit = (event: Event) => {
    const t = event.target as HTMLElement;
    const name = t.getAttribute('name');
    if (name && t.getAttribute('aria-invalid') === 'true') {
      const err = app.querySelector<HTMLElement>(`[data-err="${name}"]`);
      if (err) err.hidden = true;
      t.removeAttribute('aria-invalid');
    }
  };
  const onInputSound = (event: Event) => {
    const t = event.target as HTMLElement;
    if (t.matches('input[type="text"], input[type="email"], input[type="password"], input:not([type]), textarea')) {
      sfx.key();
    }
  };
  app.addEventListener('click', onClickSound);
  app.addEventListener('change', onChangeSound);
  app.addEventListener('input', onInputSound);
  app.addEventListener('input', onEdit);
  app.addEventListener('change', onEdit);

  const run = () => {
    const ctx: Ctx = {
      root,
      app,
      side,
      sfx,
      $<T extends Element = HTMLElement>(selector: string) {
        const el = app.querySelector<T>(selector);
        if (!el) throw new Error(`laws-a: no ${selector} in the ${side} screen`);
        return el;
      },
      $$<T extends Element = HTMLElement>(selector: string) {
        return [...app.querySelectorAll<T>(selector)];
      },
      on(target, type, fn, options) {
        target.addEventListener(type, fn, options);
        inner.push(() => target.removeEventListener(type, fn, options));
      },
      act(handlers) {
        ctx.on(app, 'click', (event) => {
          const el = (event.target as Element).closest<HTMLElement>('[data-act]');
          if (!el || !app.contains(el)) return;
          if (el instanceof HTMLButtonElement && el.disabled) return;
          handlers[el.dataset.act!]?.(el, event);
        });
      },
      later(fn, ms) {
        const id = window.setTimeout(fn, ms);
        inner.push(() => window.clearTimeout(id));
      },
      every(fn, ms) {
        const id = window.setInterval(fn, ms);
        const stop = () => window.clearInterval(id);
        inner.push(stop);
        return stop;
      },
      say(text) {
        const live = app.querySelector<HTMLElement>('[data-la-live]');
        if (!live) return;
        live.textContent = '';
        // A fresh text node so the same words are announced twice in a row.
        window.setTimeout(() => (live.textContent = text), 30);
      },
      complete(note) {
        if (done) return;
        done = true;
        const secs = startedAt ? Math.max(1, Math.round((performance.now() - startedAt) / 1000)) : 0;
        status.textContent = (secs ? `Done in ${secs} s` : 'Done') + (note ? ` · ${note}` : '');
        root.dataset.done = '';
        root.dataset.started = '';
        sfx.done();
      },
      isDone: () => done,
    };
    const cleanup = setup(ctx);
    if (cleanup) inner.push(cleanup);
  };

  const teardown = () => {
    inner.forEach((fn) => fn());
    inner = [];
  };

  const onReset = () => {
    teardown();
    app.innerHTML = initial;
    done = false;
    startedAt = 0;
    delete root.dataset.done;
    status.textContent = 'Started over';
    delete root.dataset.started;
    sfx.click();
    run();
    // Start over hides itself until the next touch: hand focus to the app's first control.
    app.querySelector<HTMLElement>('button, input, select, textarea, [tabindex="0"]')?.focus();
  };
  reset.addEventListener('click', onReset);

  run();
  root.dataset.mounted = '';

  return () => {
    teardown();
    reset.removeEventListener('click', onReset);
    app.removeEventListener('pointerdown', onFirst, true);
    app.removeEventListener('keydown', onFirst, true);
    app.removeEventListener('click', onClickSound);
    app.removeEventListener('change', onChangeSound);
    app.removeEventListener('input', onInputSound);
    app.removeEventListener('input', onEdit);
    app.removeEventListener('change', onEdit);
    sound.dispose();
    delete root.dataset.mounted;
    delete root.dataset.started;
  };
}

/** Run `setup` on both screens of a law page, on every page load, and clean up before the page is swapped. */
export function screens(law: string, setup: Setup) {
  let cleanups: (() => void)[] = [];
  const stop = () => {
    cleanups.forEach((fn) => fn());
    cleanups = [];
  };
  const start = () => {
    stop();
    document
      .querySelectorAll<HTMLElement>(`[data-la-screen="${law}"]`)
      .forEach((root) => cleanups.push(mountScreen(root, setup)));
  };
  document.addEventListener('astro:page-load', start);
  document.addEventListener('astro:before-swap', stop);
}

/** Show a field's error (or clear it with ''). The message element is `[data-err="name"]`. */
export function fieldError(ctx: Ctx, name: string, message: string) {
  const err = ctx.$(`[data-err="${name}"]`);
  const field = ctx.app.querySelector<HTMLElement>(`[name="${name}"]`);
  err.textContent = message;
  err.hidden = !message;
  if (field) {
    if (message) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
  }
}
