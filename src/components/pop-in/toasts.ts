import { gsap } from 'gsap';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { soundScope } from '../../lib/sound';
import { springEase } from '../overshoot/spring';
import { mount as mountPop, type PopInInstance } from './pop-in';
import './pop-in.css';

export interface ToastMessage {
  title: string;
  text: string;
  /** A short glyph for the round badge: a letter or a symbol. */
  badge: string;
  /** Badge colour. */
  color: string;
}

export type ToastCorner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

export interface ToastOptions {
  messages: ToastMessage[];
  corner: ToastCorner;
  /** Seconds a toast stays before it pops out again (paused while you point at or focus the stack). */
  timeout: number;
  /** Most toasts on screen at once; the oldest goes when there are more. */
  max: number;
  stiffness: number;
  damping: number;
}

export const defaults: ToastOptions = {
  messages: [],
  corner: 'bottom-right',
  timeout: 5,
  max: 3,
  stiffness: 460,
  damping: 23,
};

export interface ToastInstance {
  /** Show the next message (or the one given). */
  notify(message?: ToastMessage): void;
  destroy(): void;
}

export function toastNode(m: ToastMessage): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'pt-toast';
  li.setAttribute('data-pop', '');
  const badge = document.createElement('span');
  badge.className = 'pt-badge';
  badge.setAttribute('aria-hidden', 'true');
  badge.style.background = m.color;
  badge.textContent = m.badge;
  const body = document.createElement('div');
  body.className = 'pt-body';
  const title = document.createElement('p');
  title.className = 'pt-title';
  title.textContent = m.title;
  const text = document.createElement('p');
  text.className = 'pt-text';
  text.textContent = m.text;
  body.append(title, text);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'pt-close';
  close.setAttribute('aria-label', `Dismiss: ${m.title}`);
  close.textContent = '×';
  li.append(badge, body, close);
  return li;
}

/**
 * Notification toasts that pop in at a corner and pop out again.
 *
 * Expects:
 *   <div class="pt" data-corner="bottom-right">        ← el
 *     <div class="pt-stage"><ol class="pt-stack" aria-live="polite">[toasts]</ol></div>
 *     <button class="pt-notify">…</button>
 */
export function mount(el: HTMLElement, options: Partial<ToastOptions> = {}): ToastInstance {
  const opts = { ...defaults, ...options };
  const stack = el.querySelector<HTMLElement>('.pt-stack')!;
  const notifyButton = el.querySelector<HTMLButtonElement>('.pt-notify');
  const reduced = prefersReducedMotion();
  const top = opts.corner.startsWith('top');
  const pop: PopInInstance = mountPop(stack, {
    origin: opts.corner,
    stiffness: opts.stiffness,
    damping: opts.damping,
    stagger: 0.12,
    pitchStep: 0.08,
  });
  const slide = springEase({ stiffness: 300, damping: 22 });
  const sound = soundScope();
  const timers = new Map<HTMLElement, gsap.core.Tween>();
  const added = new Set<HTMLElement>();
  let next = stack.children.length % Math.max(1, opts.messages.length);
  let paused = false;
  el.dataset.corner = opts.corner;

  /** Change the stack, then slide the toasts that moved from where they were to where they are. */
  function flip(mutate: () => void) {
    const before = new Map<HTMLElement, number>();
    for (const n of stack.children as HTMLCollectionOf<HTMLElement>)
      before.set(n, n.offsetTop + (gsap.getProperty(n, 'y') as number));
    mutate();
    if (reduced) return;
    for (const n of stack.children as HTMLCollectionOf<HTMLElement>) {
      const was = before.get(n);
      if (was == null) continue;
      const dy = was - n.offsetTop;
      if (Math.abs(dy) < 0.5) continue;
      gsap.killTweensOf(n, 'y');
      gsap.fromTo(n, { y: dy }, { y: 0, duration: slide.duration, ease: slide.ease });
    }
  }

  function startTimer(node: HTMLElement) {
    const t = gsap.delayedCall(opts.timeout, () => dismiss(node));
    if (paused) t.pause();
    timers.set(node, t);
  }

  async function dismiss(node: HTMLElement) {
    if (!node.isConnected || node.dataset.leaving != null) return;
    node.dataset.leaving = '';
    timers.get(node)?.kill();
    timers.delete(node);
    // Keep focus in the stack (or on the button) if it was on this toast.
    const hadFocus = node.contains(document.activeElement);
    sound.play('components/swish-2', { gain: 0.12, rate: 1.5, vary: 0.05 });
    await pop.popOut(node);
    if (!node.isConnected) return;
    const sibling = (node.nextElementSibling ?? node.previousElementSibling) as HTMLElement | null;
    flip(() => node.remove());
    added.delete(node);
    if (hadFocus) (sibling?.querySelector<HTMLElement>('.pt-close') ?? notifyButton)?.focus();
  }

  function notify(message?: ToastMessage) {
    const m = message ?? opts.messages[next++ % opts.messages.length];
    if (!m) return;
    const live = [...stack.children].filter((n) => (n as HTMLElement).dataset.leaving == null) as HTMLElement[];
    // Too many: the oldest makes room.
    if (live.length >= opts.max) dismiss(top ? live[live.length - 1] : live[0]);
    const node = toastNode(m);
    added.add(node);
    flip(() => (top ? stack.prepend(node) : stack.append(node)));
    pop.popIn(node);
    sound.play('seecode/ping', { gain: 0.16, rate: 1.06, vary: 0.02, delay: 0.03 });
    startTimer(node);
  }

  function setPaused(p: boolean) {
    paused = p;
    timers.forEach((t) => (p ? t.pause() : t.resume()));
  }

  const onClick = (e: MouseEvent) => {
    const close = (e.target as Element).closest('.pt-close');
    if (close) dismiss(close.closest('.pt-toast') as HTMLElement);
  };
  const onNotify = () => notify();
  const onEnter = () => setPaused(true);
  const onLeave = () => setPaused(stack.contains(document.activeElement));
  const onFocusIn = () => setPaused(true);
  const onFocusOut = (e: FocusEvent) => {
    if (!stack.contains(e.relatedTarget as Node)) setPaused(stack.matches(':hover'));
  };

  stack.addEventListener('click', onClick);
  stack.addEventListener('pointerenter', onEnter);
  stack.addEventListener('pointerleave', onLeave);
  stack.addEventListener('focusin', onFocusIn);
  stack.addEventListener('focusout', onFocusOut);
  notifyButton?.addEventListener('click', onNotify);

  // The toasts already in the page pop in when they scroll into view, then time out like any other.
  for (const n of stack.children as HTMLCollectionOf<HTMLElement>) startTimer(n);
  el.dataset.mounted = '';

  return {
    notify,
    destroy() {
      timers.forEach((t) => t.kill());
      timers.clear();
      stack.removeEventListener('click', onClick);
      stack.removeEventListener('pointerenter', onEnter);
      stack.removeEventListener('pointerleave', onLeave);
      stack.removeEventListener('focusin', onFocusIn);
      stack.removeEventListener('focusout', onFocusOut);
      notifyButton?.removeEventListener('click', onNotify);
      for (const n of stack.children as HTMLCollectionOf<HTMLElement>) {
        gsap.killTweensOf(n);
        delete n.dataset.leaving;
      }
      pop.destroy();
      added.forEach((n) => n.remove());
      added.clear();
      sound.dispose();
      delete el.dataset.corner;
      delete el.dataset.mounted;
    },
  };
}
