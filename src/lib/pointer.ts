import { onFrame } from './loop';

export interface PointerState {
  /** Position in viewport pixels. */
  x: number;
  y: number;
  /** Smoothed velocity in pixels per second. */
  vx: number;
  vy: number;
  speed: number;
  /** False until the pointer has moved at least once. */
  active: boolean;
  /** 'mouse', 'pen' or 'touch', from the latest event. */
  type: string;
  /** True while a button or finger is down. A lifted finger leaves x/y where it was, so check this for touch. */
  pressed: boolean;
}

const state: PointerState = { x: 0, y: 0, vx: 0, vy: 0, speed: 0, active: false, type: 'mouse', pressed: false };
let users = 0;
let stopFrame: (() => void) | null = null;
let lastX = 0;
let lastY = 0;

function onMove(e: PointerEvent) {
  state.x = e.clientX;
  state.y = e.clientY;
  state.type = e.pointerType;
  if (!state.active) {
    lastX = state.x;
    lastY = state.y;
    state.active = true;
  }
}

function onDown(e: PointerEvent) {
  onMove(e);
  state.pressed = true;
}

function onUp(e: PointerEvent) {
  state.type = e.pointerType;
  state.pressed = false;
}

function tick(_time: number, deltaMs: number) {
  const dt = Math.max(deltaMs, 1) / 1000;
  const rawVx = (state.x - lastX) / dt;
  const rawVy = (state.y - lastY) / dt;
  lastX = state.x;
  lastY = state.y;
  // Smooth so one jumpy frame doesn't spike the value.
  const k = 1 - Math.pow(0.001, dt);
  state.vx += (rawVx - state.vx) * k;
  state.vy += (rawVy - state.vy) * k;
  state.speed = Math.hypot(state.vx, state.vy);
}

/**
 * Shared pointer tracker. The first user starts it, the last `release()` stops it,
 * so there is only ever one listener and one frame callback however many components use it.
 */
export function usePointer(): { state: Readonly<PointerState>; release: () => void } {
  if (users++ === 0) {
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('pointercancel', onUp, { passive: true });
    stopFrame = onFrame(tick);
  }
  let released = false;
  return {
    state,
    release() {
      if (released) return;
      released = true;
      if (--users === 0) {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerdown', onDown);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        stopFrame?.();
        stopFrame = null;
      }
    },
  };
}
