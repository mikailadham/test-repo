import Lenis from 'lenis';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { prefersReducedMotion } from './reduced-motion';

gsap.registerPlugin(ScrollTrigger);

let lenis: Lenis | null = null;
let started = false;

function createLenis() {
  if (prefersReducedMotion()) return; // native scrolling only
  lenis = new Lenis({ autoRaf: false });
  lenis.on('scroll', ScrollTrigger.update);
}

/**
 * Smooth scrolling (Lenis) wired to ScrollTrigger and GSAP's ticker.
 * Call once from the base layout. Safe to call again: later calls do nothing.
 */
export function startScroll() {
  if (started) return;
  started = true;

  createLenis();
  gsap.ticker.add((time) => lenis?.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);

  // ClientRouter replaces the attributes on <html> during a page swap, which
  // removes the classes Lenis relies on. Recreate Lenis after every swap.
  document.addEventListener('astro:after-swap', () => {
    lenis?.destroy();
    lenis = null;
    createLenis();
  });

  // New page, new layout: let every ScrollTrigger measure again.
  document.addEventListener('astro:page-load', () => ScrollTrigger.refresh());
}

/** The current Lenis instance, or null when reduced motion is on. */
export function getLenis(): Lenis | null {
  return lenis;
}
