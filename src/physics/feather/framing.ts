/** Keeps what matters in view, clear of the buttons, on any screen. */
import type { PerspectiveCamera } from 'three';

export interface Free {
  /** Pixels taken by the page's own buttons on each side. */
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Where a room's controls are leaves this much room for the picture. */
export function freeSpace(hud: HTMLElement, width: number, height: number): Free {
  const free: Free = { top: 58, right: 0, bottom: 0, left: 0 };
  const box = hud.getBoundingClientRect();
  for (const el of hud.querySelectorAll<HTMLElement>('[data-block]')) {
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    if (el.dataset.block === 'side' || (height < 520 && r.width < width * 0.5))
      free.right = Math.max(free.right, box.right - r.left);
    else free.bottom = Math.max(free.bottom, box.bottom - r.top);
  }
  return free;
}

/**
 * Aims the lens so that `tall` metres (and at least `wide`) fit in the free part of the screen, `away` metres off.
 * The middle of what you see is in the middle of the free part, not of the screen.
 */
export function frame(
  camera: PerspectiveCamera,
  width: number,
  height: number,
  free: Free,
  { tall, wide, away }: { tall: number; wide: number; away: number },
) {
  const w = Math.max(80, width - free.left - free.right);
  const h = Math.max(80, height - free.top - free.bottom);
  const perPixel = Math.max(tall / h, wide / w);
  camera.aspect = width / height;
  camera.fov = (2 * Math.atan((perPixel * height) / 2 / away) * 180) / Math.PI;
  const x = (free.right - free.left) / 2;
  const y = (free.bottom - free.top) / 2;
  camera.setViewOffset(width, height, x, y, width, height);
  camera.updateProjectionMatrix();
}
