import { gsap } from 'gsap';
import {
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PMREMGenerator,
  SRGBColorSpace,
  Scene,
  Vector2,
  type BufferGeometry,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { createGLView, webglSupported, type GLView } from '../../lib/gl/view';
import { onFrame } from '../../lib/loop';
import { soundOn, soundScope } from '../../lib/sound';
import { drawLabel, LABEL_HEIGHT, LABEL_WIDTH, type Flavour } from './label';
import './product-flip.css';

/** Where the product is at one step of the story. Angles in radians; turns add up from step to step. */
export interface Keyframe {
  x: number;
  y: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  scale: number;
}

export interface ProductFlipOptions {
  flavours: Flavour[];
  brand: string;
  tagline: string;
  /** One per step. Default: it swaps sides every step, flipping over as it goes. */
  keyframes: Keyframe[] | null;
  webgl: boolean;
  maxDpr: number;
  onFlavour?: (index: number) => void;
}

export interface ProductFlipInstance {
  readonly tier: 'webgl' | '2d' | 'static';
  setFlavour(index: number): void;
  next(): void;
  previous(): void;
  destroy(): void;
}

const R = 0.62; // can radius
const BODY = [0.2, 2.2]; // where the label runs, from the bottom

/**
 * Swap sides every step (opposite the text, which alternates), half a turn each time, lying on
 * its side every third step. The last step comes a little closer and ends facing front.
 */
export function defaultKeyframes(steps: number): Keyframe[] {
  return Array.from({ length: steps }, (_, i) => {
    const right = i % 2 === 0;
    const last = i === steps - 1 && steps > 1;
    return {
      x: (right ? 1 : -1) * (last ? 1.2 : 1.55),
      y: i % 3 === 2 ? -0.1 : 0.05,
      rotX: 0.1 + (i % 3 === 2 ? 0.2 : 0),
      rotY: (last ? Math.ceil(i / 2) * 2 : i) * Math.PI - 0.35,
      rotZ: i % 3 === 2 ? (right ? -1 : 1) * (Math.PI / 2 - 0.3) : right ? -0.14 : 0.16,
      scale: last ? 1.15 : 1,
    };
  });
}

function canGeometry() {
  // The metal ends, turned on a lathe from an outline (radius, height).
  const bottom = new LatheGeometry(
    [
      [0, 0.09],
      [0.38, 0.03],
      [0.47, 0],
      [0.56, 0.05],
      [R, BODY[0]],
    ].map(([x, y]) => new Vector2(x, y)),
    96,
  );
  const top = new LatheGeometry(
    [
      [R, BODY[1]],
      [0.6, 2.31],
      [0.53, 2.42],
      [0.505, 2.47],
      [0.5, 2.5],
      [0.47, 2.5],
      [0.46, 2.46],
      [0, 2.44],
    ].map(([x, y]) => new Vector2(x, y)),
    96,
  );
  // The label: an open cylinder whose middle (u = 0.5) faces you.
  const body = new CylinderGeometry(R, R, BODY[1] - BODY[0], 128, 1, true, Math.PI, Math.PI * 2).translate(
    0,
    (BODY[0] + BODY[1]) / 2,
    0,
  );
  const tab = new RoundedBoxGeometry(0.3, 0.025, 0.17, 2, 0.012).translate(0, 2.46, 0.1);
  return { bottom, top, body, tab };
}

/**
 * Expects:
 *   <section class="pc">                ← el: the scroll track
 *     <div class="pc-stage">            sticky; the canvas goes in here
 *       <div class="pc-flavours"><button class="pc-prev"> <span class="pc-name"> <button class="pc-next">
 *     <div class="pc-steps"><div class="pc-step">…</div>…</div>
 */
export function mount(el: HTMLElement, options: Partial<ProductFlipOptions> = {}): ProductFlipInstance {
  const opts: ProductFlipOptions = {
    flavours: [],
    brand: 'Tidewell',
    tagline: 'Sparkling tea',
    keyframes: null,
    webgl: true,
    maxDpr: 2,
    ...options,
  };
  const reduced = prefersReducedMotion();
  const stage = el.querySelector<HTMLElement>('.pc-stage')!;
  const steps = [...el.querySelectorAll<HTMLElement>('.pc-step')];
  const nameEl = el.querySelector<HTMLElement>('.pc-name');
  const prevBtn = el.querySelector<HTMLButtonElement>('.pc-prev');
  const nextBtn = el.querySelector<HTMLButtonElement>('.pc-next');
  const flavours = opts.flavours;
  const keyframes = opts.keyframes ?? defaultKeyframes(Math.max(1, steps.length));
  el.dataset.mounted = '';

  // ---- Sound ------------------------------------------------------------------------------
  // The can cracks open with a fizz the first time it's on screen with sound on; it whooshes as
  // it turns between steps (faster scroll, more air) and clinks down at each step; a flavour change
  // spins it with a whoosh and a fresh fizz. Reduced motion (or no WebGL): nothing turns, so only
  // the fizz of a new flavour.
  const sound = soundScope();
  const air = sound.loop('components/air-loop', { gain: 0, filter: { type: 'lowpass', freq: 900, q: 0.5 } });
  let turning = 0; // 0–1, set by the view while it draws
  let turningAt = -1;
  let opened = false;
  const stopAir = onFrame((time) => {
    const level = time - turningAt < 0.2 ? turning : 0;
    air.set({ gain: level < 0.02 ? 0 : level * 0.3, rate: 0.9 + level * 0.3, filter: { freq: 700 + level * 3500 } });
  });
  const fizz = (gain: number, delay = 0) =>
    sound.play('components/can-fizz', { gain, vary: 0.05, delay, duration: 1.4, fadeOut: 0.6 });
  function openCan() {
    if (opened || !soundOn()) return;
    opened = true;
    sound.play('components/can-crack', { gain: 0.4, vary: 0.04 });
    fizz(0.3, 0.04);
  }

  // ---- Flavour ------------------------------------------------------------------------------
  let flavour = 0;
  const labelCanvas = document.createElement('canvas');
  let labelTexture: CanvasTexture | null = null;
  let redraw2d: (() => void) | null = null;
  const fontsReady = document.fonts?.ready ?? Promise.resolve();

  function paintLabel(index: number) {
    const f = flavours[index];
    if (!f) return;
    drawLabel(labelCanvas, f, opts.brand, opts.tagline);
    if (labelTexture) labelTexture.needsUpdate = true;
    redraw2d?.();
    dirty = true;
  }
  /** The page around it takes the flavour's colours. */
  function paintPage(index: number) {
    const f = flavours[index];
    if (!f) return;
    el.style.setProperty('--pc-bg', f.background);
    el.style.setProperty('--pc-ink', f.ink);
    el.style.setProperty('--pc-accent', f.color);
    if (nameEl) nameEl.textContent = f.name;
    el.dataset.flavour = String(index);
  }

  let spin = { turn: 0 };
  let spinTween: gsap.core.Tween | null = null;
  function setFlavour(index: number) {
    if (!flavours.length) return;
    const nextIndex = ((index % flavours.length) + flavours.length) % flavours.length;
    if (nextIndex === flavour && !spinTween) return;
    const direction = nextIndex === (flavour + 1) % flavours.length ? 1 : -1;
    flavour = nextIndex;
    paintPage(flavour);
    opts.onFlavour?.(flavour);
    spinTween?.progress(1);
    if (reduced || tier !== 'webgl') {
      paintLabel(flavour);
      fizz(0.2);
      return;
    }
    sound.play(['components/whoosh-1', 'components/whoosh-2'], { gain: 0.32, rate: 1.1, vary: 0.05 });
    fizz(0.18, 0.55);
    // A full turn; the label changes halfway, when it's spinning fastest.
    let swapped = false;
    spin = { turn: 0 };
    spinTween = gsap.to(spin, {
      turn: direction,
      duration: 1.1,
      ease: 'power3.inOut',
      onUpdate() {
        if (!swapped && this.progress() >= 0.5) {
          swapped = true;
          paintLabel(flavour);
        }
        dirty = true;
      },
      onComplete() {
        spin.turn = 0;
        spinTween = null;
        dirty = true;
      },
    });
  }
  const next = () => setFlavour(flavour + 1);
  const previous = () => setFlavour(flavour - 1);
  prevBtn?.addEventListener('click', previous);
  nextBtn?.addEventListener('click', next);

  // ---- Scroll -------------------------------------------------------------------------------
  function progress() {
    const rect = el.getBoundingClientRect();
    const run = rect.height - window.innerHeight;
    return run > 0 ? gsap.utils.clamp(0, 1, -rect.top / run) : 0;
  }
  let shown = progress();
  let dirty = true;
  let stepIndex = -1;

  /** Sound for the can turning from one step to the next: air while it moves, a clink as it lands. */
  let held = true;
  function turnSound(from: number, to: number, dt: number, time: number) {
    const steps = Math.max(1, keyframes.length - 1);
    turning = Math.min(1, (Math.abs(to - from) * steps) / dt / 1.6);
    turningAt = time;
    const f = to * steps - Math.floor(to * steps);
    const nowHeld = keyframes.length < 2 || f <= 0.15 || f >= 0.85 || to >= 1;
    if (nowHeld && !held) sound.play('components/can-tap', { gain: 0.25, vary: 0.06, throttle: 200 });
    held = nowHeld;
  }

  /** The keyframe for a scroll position: it holds at each step and moves between them. */
  function pose(p: number): Keyframe {
    if (keyframes.length === 1) return keyframes[0];
    const k = p * (keyframes.length - 1);
    const i = Math.min(keyframes.length - 2, Math.floor(k));
    const f = k - i;
    const t = reduced ? (f < 0.5 ? 0 : 1) : gsap.utils.clamp(0, 1, (f - 0.15) / 0.7);
    const e = t * t * (3 - 2 * t);
    const a = keyframes[i];
    const b = keyframes[i + 1];
    const mix = (key: keyof Keyframe) => a[key] + (b[key] - a[key]) * e;
    return { x: mix('x'), y: mix('y'), rotX: mix('rotX'), rotY: mix('rotY'), rotZ: mix('rotZ'), scale: mix('scale') };
  }

  // ---- Tiers --------------------------------------------------------------------------------
  let tier: 'webgl' | '2d' | 'static' = 'static';
  let view: GLView | null = null;
  let canvas2d: HTMLCanvasElement | null = null;

  if (opts.webgl && webglSupported()) {
    tier = 'webgl';
    const scene = new Scene();
    const camera = new PerspectiveCamera(32, 1, 0.1, 100);
    camera.position.set(0, 0, 8);
    const group = new Group();
    const can = new Group();
    can.position.y = -1.25; // turn round its middle
    group.add(can);
    scene.add(group);
    let renderer: WebGLRenderer | null = null;
    let env: Texture | null = null;
    const geometries: BufferGeometry[] = [];
    const materials: { dispose(): void }[] = [];
    let narrow = false;

    view = createGLView(
      stage,
      {
        setup(r) {
          renderer = r;
          const pmrem = new PMREMGenerator(r);
          const room = new RoomEnvironment();
          env = pmrem.fromScene(room, 0.03).texture;
          room.dispose();
          pmrem.dispose();
          scene.environment = env;

          labelTexture = new CanvasTexture(labelCanvas);
          labelTexture.colorSpace = SRGBColorSpace;
          labelTexture.anisotropy = r.capabilities.getMaxAnisotropy();
          const metal = new MeshStandardMaterial({ color: 0xd6d9dc, metalness: 1, roughness: 0.26, side: DoubleSide });
          const label = new MeshPhysicalMaterial({
            map: labelTexture,
            metalness: 0.25,
            roughness: 0.34,
            clearcoat: 0.9,
            clearcoatRoughness: 0.18,
          });
          const { bottom, top, body, tab } = canGeometry();
          can.add(new Mesh(bottom, metal), new Mesh(top, metal), new Mesh(body, label), new Mesh(tab, metal));
          geometries.push(bottom, top, body, tab);
          materials.push(metal, label);
          fontsReady.then(() => paintLabel(flavour));
          paintLabel(flavour);
        },
        resize(w, h) {
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          narrow = w / h < 1.1;
          dirty = true;
        },
        frame(time, deltaMs, force) {
          if (!renderer) return;
          const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
          const goal = progress();
          const before = shown;
          shown += (goal - shown) * (reduced ? 1 : 1 - Math.exp(-dt * 9));
          if (Math.abs(goal - shown) < 1e-4) shown = goal;
          openCan();
          if (!reduced) turnSound(before, shown, dt, time);
          const moving = shown !== goal || spinTween !== null;
          updateStep(goal);
          if (!moving && !dirty && !force) return;
          dirty = false;
          const k = pose(reduced ? 0 : shown);
          // On tall screens it stays in the middle, above the text, and never lies flat.
          group.position.set(narrow ? k.x * 0.12 : k.x, narrow ? 0.55 + k.y * 0.3 : k.y, 0);
          group.rotation.set(
            k.rotX,
            k.rotY + spin.turn * Math.PI * 2,
            narrow ? gsap.utils.clamp(-0.5, 0.5, k.rotZ) : k.rotZ,
          );
          group.scale.setScalar(k.scale * (narrow ? 0.78 : 1));
          renderer.render(scene, camera);
        },
        teardown() {
          can.clear();
          geometries.splice(0).forEach((g) => g.dispose());
          materials.splice(0).forEach((m) => m.dispose());
          labelTexture?.dispose();
          labelTexture = null;
          env?.dispose();
          env = null;
          scene.environment = null;
          renderer = null;
        },
      },
      {
        maxDpr: opts.maxDpr,
        antialias: true,
        onState(state) {
          el.classList.toggle('pc--gl', state === 'ready');
          if (state === 'failed') start2d();
        },
      },
    );
  } else {
    start2d();
  }

  /** No WebGL: the front of the can, flat, on a 2D canvas. Still follows the flavour. */
  function start2d() {
    view?.destroy();
    view = null;
    tier = '2d';
    el.dataset.tier = '2d';
    canvas2d = document.createElement('canvas');
    canvas2d.className = 'pc-flat';
    canvas2d.setAttribute('aria-hidden', 'true');
    stage.append(canvas2d);
    redraw2d = () => {
      if (!canvas2d) return;
      const w = 420;
      const h = 760;
      canvas2d.width = w;
      canvas2d.height = h;
      const ctx = canvas2d.getContext('2d')!;
      const metal = ctx.createLinearGradient(0, 0, w, 0);
      metal.addColorStop(0, '#8d9296');
      metal.addColorStop(0.35, '#f1f3f4');
      metal.addColorStop(1, '#7c8185');
      ctx.fillStyle = metal;
      ctx.beginPath();
      ctx.roundRect(20, 0, w - 40, h, 40);
      ctx.fill();
      // The front third of the label, in the middle.
      ctx.drawImage(labelCanvas, LABEL_WIDTH * 0.32, 0, LABEL_WIDTH * 0.36, LABEL_HEIGHT, 20, 60, w - 40, h - 120);
      const shade = ctx.createLinearGradient(20, 0, w - 20, 0);
      shade.addColorStop(0, 'rgb(0 0 0 / 0.35)');
      shade.addColorStop(0.3, 'rgb(255 255 255 / 0.12)');
      shade.addColorStop(0.55, 'rgb(0 0 0 / 0)');
      shade.addColorStop(1, 'rgb(0 0 0 / 0.4)');
      ctx.fillStyle = shade;
      ctx.fillRect(20, 60, w - 40, h - 120);
    };
    fontsReady.then(() => paintLabel(flavour));
    paintLabel(flavour);
  }

  function updateStep(p: number) {
    const i = Math.round(p * Math.max(0, steps.length - 1));
    if (i === stepIndex) return;
    stepIndex = i;
    el.dataset.step = String(i);
  }

  if (tier === 'webgl') el.dataset.tier = 'webgl';
  paintPage(flavour);

  // Arrow keys move between flavours while the buttons have focus.
  const onKey = (e: KeyboardEvent) => {
    if (!(e.target as Element).closest('.pc-flavours')) return;
    if (e.key === 'ArrowRight') next();
    else if (e.key === 'ArrowLeft') previous();
    else return;
    e.preventDefault();
  };
  el.addEventListener('keydown', onKey);
  // Without WebGL there's no frame loop: keep the step attribute current on scroll.
  const onScroll = () => tier !== 'webgl' && updateStep(progress());
  window.addEventListener('scroll', onScroll, { passive: true });
  updateStep(progress());

  return {
    get tier() {
      return tier;
    },
    setFlavour,
    next,
    previous,
    destroy() {
      spinTween?.kill();
      view?.destroy();
      stopAir();
      sound.dispose();
      canvas2d?.remove();
      prevBtn?.removeEventListener('click', previous);
      nextBtn?.removeEventListener('click', next);
      el.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll);
      el.classList.remove('pc--gl');
      for (const prop of ['--pc-bg', '--pc-ink', '--pc-accent']) el.style.removeProperty(prop);
      for (const key of ['tier', 'flavour', 'step', 'mounted']) delete el.dataset[key];
    },
  };
}
