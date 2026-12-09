import { gsap } from 'gsap';

export type FrameCallback = (timeSeconds: number, deltaMs: number) => void;

/**
 * Run `cb` on every frame. Everything (GSAP, Lenis, every component) shares
 * GSAP's ticker, so the page has a single requestAnimationFrame loop.
 * Returns a function that stops the callback.
 */
export function onFrame(cb: FrameCallback): () => void {
  const fn = (time: number, delta: number) => cb(time, delta);
  gsap.ticker.add(fn);
  return () => gsap.ticker.remove(fn);
}
