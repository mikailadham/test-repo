/** Which side a wipe comes in from. `center` opens from a line down the middle. */
export type RevealDirection = 'left' | 'right' | 'up' | 'down' | 'center';

/** Fully open, in the same `inset()` form as the closed shapes so GSAP can tween between them. */
export const OPEN = 'inset(0% 0% 0% 0%)';

/** Fully closed, collapsed against the side the wipe starts from. */
export function closedClip(direction: RevealDirection): string {
  switch (direction) {
    case 'right':
      return 'inset(0% 0% 0% 100%)';
    case 'up':
      return 'inset(100% 0% 0% 0%)';
    case 'down':
      return 'inset(0% 0% 100% 0%)';
    case 'center':
      return 'inset(0% 50% 0% 50%)';
    default:
      return 'inset(0% 100% 0% 0%)';
  }
}

/**
 * Venetian blinds: `bars` horizontal slats, each `open` (0–1) of its height, as one polygon.
 * Neighbouring slats are joined by zero-width edges down the left side, so it stays a
 * single shape with the same number of points at every step (which lets it animate).
 */
export function blindsClip(bars: number, open: number): string {
  const points: string[] = [];
  const h = 100 / bars;
  for (let i = 0; i < bars; i++) {
    const top = i * h;
    const bottom = top + h * Math.min(Math.max(open, 0), 1);
    points.push(`0% ${top}%`, `100% ${top}%`, `100% ${bottom}%`, `0% ${bottom}%`);
  }
  return `polygon(${points.join(', ')})`;
}
