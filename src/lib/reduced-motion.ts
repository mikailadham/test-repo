const QUERY = '(prefers-reduced-motion: reduce)';

/** True when the visitor has asked their OS for less motion. Always false on the server. */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia(QUERY).matches;
}
