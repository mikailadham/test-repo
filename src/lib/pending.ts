/**
 * Show content that a component hid until its JS was ready (marked `data-motion-pending`).
 * Wrappers call this if their component fails to load or to start, so a broken
 * animation never leaves content invisible.
 */
export function revealPending(root: Element | null | undefined) {
  if (!root) return;
  root.removeAttribute('data-motion-pending');
  root.querySelectorAll('[data-motion-pending]').forEach((node) => node.removeAttribute('data-motion-pending'));
}
