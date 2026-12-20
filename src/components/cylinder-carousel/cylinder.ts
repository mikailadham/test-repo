import { gsap } from 'gsap';
import { Draggable } from 'gsap/Draggable';
import { InertiaPlugin } from 'gsap/InertiaPlugin';
import {
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearSRGBColorSpace,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { createGLView, webglSupported, type GLView } from '../../lib/gl/view';
import { createImageAtlas, type ImageAtlas } from '../../lib/gl/atlas';
import { onFrame } from '../../lib/loop';
import { soundScope } from '../../lib/sound';
import './cylinder-carousel.css';

gsap.registerPlugin(Draggable, InertiaPlugin);

export interface CylinderOptions {
  /** Cards across the view (about). Default: 4 on wide screens, fewer on narrow ones. */
  cardsVisible: number | null;
  /** Card height ÷ width. */
  cardAspect: number;
  /** Radians per second it turns on its own (0 = still). */
  idleSpeed: number;
  /** 1 turns one way, -1 the other. */
  direction: 1 | -1;
  /** How much scrolling the page spins it. */
  scrollSpin: number;
  /** Throw with momentum after a drag. */
  inertia: boolean;
  webgl: boolean;
  maxDpr: number;
  /** The card at the front changed. */
  onFront?: (index: number) => void;
}

export const defaults: CylinderOptions = {
  cardsVisible: null,
  cardAspect: 1.25,
  idleSpeed: 0.06,
  direction: 1,
  scrollSpin: 0.0012,
  inertia: true,
  webgl: true,
  maxDpr: 2,
};

export interface CylinderInstance {
  readonly tier: 'webgl' | 'list';
  destroy(): void;
}

const RADIUS = 10;
const MAX_SLOTS = 72;

const vertexShader = /* glsl */ `
attribute float aSlot;
attribute vec4 aCell;
uniform float uRot;
uniform float uSlotAngle;
uniform float uCardAngle;
uniform float uRadius;
uniform float uHeight;
uniform float uVelocity;
varying vec2 vUv;
varying vec2 vLocal;
varying float vFacing;
varying float vSlot;
void main() {
  vLocal = uv;
  vUv = aCell.xy + uv * aCell.zw;
  vSlot = aSlot;
  // Wrap the flat card round the inside of the cylinder: x becomes an angle.
  float a = uRot + aSlot * uSlotAngle + position.x * uCardAngle;
  float y = position.y * uHeight;
  // Spinning fast, the cards lean into the turn a little.
  y += position.x * uVelocity * uHeight * 0.18;
  vec3 p = vec3(sin(a) * uRadius, y, -cos(a) * uRadius);
  vFacing = cos(a);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uPlaceholder;
uniform vec3 uAccent;
uniform vec2 uSize;
uniform float uCorner;
uniform float uHover;
uniform float uFocus;
varying vec2 vUv;
varying vec2 vLocal;
varying float vFacing;
varying float vSlot;
void main() {
  // Rounded corners: distance to the card's edge, in world units.
  vec2 p = (vLocal - 0.5) * uSize;
  vec2 q = abs(p) - uSize * 0.5 + uCorner;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uCorner;
  float aa = fwidth(d);
  float alpha = 1.0 - smoothstep(-aa, aa, d);
  if (alpha < 0.01) discard;

  vec4 tex = texture2D(uAtlas, vUv);
  vec3 color = mix(uPlaceholder, tex.rgb, step(0.5, tex.a)); // not loaded yet: a plain card
  // Cards turned away from you are darker, which sells the depth.
  color *= mix(0.32, 1.0, smoothstep(-0.2, 1.0, vFacing));
  float hover = 1.0 - step(0.5, abs(vSlot - uHover));
  color += hover * 0.06;
  float focus = 1.0 - step(0.5, abs(vSlot - uFocus));
  float ring = smoothstep(-0.075, -0.055, d) * focus;
  color = mix(color, uAccent, ring);
  gl_FragColor = vec4(color, alpha);
}
`;

/**
 * Expects:
 *   <div class="cc">                   ← el
 *     <ul class="cc-list"><li><a class="cc-link" data-title="…"><img></a></li>…</ul>
 *     <p class="cc-now"></p>           optional: the title of the card in front
 * The list is the no-WebGL version (a scrolling row) and stays for keyboards and screen readers.
 */
export function mount(el: HTMLElement, options: Partial<CylinderOptions> = {}): CylinderInstance {
  const opts = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const links = [...el.querySelectorAll<HTMLAnchorElement>('.cc-link')];
  const now = el.querySelector<HTMLElement>('.cc-now');
  const n = links.length;
  el.dataset.mounted = '';

  if (!opts.webgl || !webglSupported() || !n) {
    el.dataset.tier = 'list';
    return {
      tier: 'list',
      destroy() {
        delete el.dataset.tier;
        delete el.dataset.mounted;
      },
    };
  }
  el.dataset.tier = 'webgl';

  // Sound: a detent click each time a card passes the front, harder the faster it spins,
  // and a faint rush of air while it spins fast.
  const sound = soundScope();
  const air = sound.loop('components/air-loop', { gain: 0, filter: { type: 'lowpass', freq: 500, q: 0.5 } });
  let airLevel = 0;
  let airAt = -1; // when the view last drew a frame; off screen it stops, and so does the air
  const stopAir = onFrame((time) => {
    const level = time - airAt < 0.2 ? airLevel : 0;
    air.set({ gain: level, filter: { freq: 500 + level * 5000 } });
  });

  const sources = links.map((a) => {
    const img = a.querySelector('img')!;
    return img.currentSrc || img.src;
  });
  let dirty = true;
  const atlas: ImageAtlas = createImageAtlas(sources, {
    cellWidth: 480,
    aspect: opts.cardAspect,
    onLoad: () => (dirty = true),
  });

  // ---- Layout (recomputed on resize) -------------------------------------------------------
  let slots = n;
  let slotAngle = (Math.PI * 2) / n;
  let cardAngle = slotAngle * 0.88;
  let cardH = 1;
  let hfov = 1;
  const camera = new PerspectiveCamera(50, 1, 0.1, 100);

  function layout(w: number, h: number) {
    const aspect = w / h;
    const visible = opts.cardsVisible ?? (aspect >= 1.2 ? 4.2 : aspect >= 0.8 ? 3 : 1.45);
    // Start from a wide lens (the curve is the point), see how many cards that fits round the circle,
    // then round to whole sets of cards, so repeats never leave a seam.
    const lens = ((aspect < 0.8 ? 74 : aspect < 1.2 ? 60 : 50) * Math.PI) / 180;
    const wanted = (Math.PI * 2) / ((2 * Math.atan(Math.tan(lens / 2) * aspect)) / visible);
    slots = Math.min(MAX_SLOTS, n * Math.max(1, Math.round(wanted / n)));
    slotAngle = (Math.PI * 2) / slots;
    cardAngle = slotAngle * 0.88;
    cardH = cardAngle * RADIUS * opts.cardAspect;
    // Now fit the lens to the cards: `visible` across, and never so narrow that a card is cut off top and bottom.
    hfov = gsap.utils.clamp(0.5, 2.4, visible * slotAngle);
    let vfov = 2 * Math.atan(Math.tan(hfov / 2) / aspect);
    vfov = Math.max(vfov, 2 * Math.atan((cardH * 0.62) / RADIUS));
    vfov = gsap.utils.clamp(0.45, 1.5, vfov);
    hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    camera.fov = (vfov * 180) / Math.PI;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }

  // ---- Rotation: idle turn + scroll + drag -------------------------------------------------
  let base = 0;
  const proxy = document.createElement('div');
  /** Radians per dragged pixel: one card's on-screen width turns it by one card. */
  let perPixel = 0.003;
  const rotation = () => base + (gsap.getProperty(proxy, 'x') as number) * perPixel;
  let velocity = 0;
  let lastRot = 0;
  let lastScroll = window.scrollY;
  let hoverSlot = -10;
  let focusSlot = -10;
  let front = -1;
  let focusTween: gsap.core.Tween | null = null;
  /** Spin speed when the pointer went down: pressing to stop a spin isn't a click on a card. */
  let pressSpeed = 0;

  const itemOf = (slot: number) => ((slot % n) + n) % n;
  /** The slot nearest the front for a rotation. */
  const frontSlot = (rot: number) => ((Math.round(-rot / slotAngle) % slots) + slots) % slots;

  /** Which card (slot) is under a point on screen, or -1. Casts the ray from the centre onto the cylinder. */
  function slotAt(clientX: number, clientY: number): number {
    const rect = el.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((clientY - rect.top) / rect.height) * 2;
    const ty = Math.tan((camera.fov * Math.PI) / 180 / 2);
    const dx = nx * ty * camera.aspect;
    const dy = ny * ty;
    const t = RADIUS / Math.hypot(dx, 1);
    const y = dy * t;
    if (Math.abs(y) > cardH / 2) return -1;
    const a = Math.atan2(dx, 1); // angle of the hit point (0 = straight ahead)
    const rel = (a - rotation()) / slotAngle;
    const slot = Math.round(rel);
    if (Math.abs(rel - slot) * slotAngle > cardAngle / 2) return -1;
    return ((slot % slots) + slots) % slots;
  }

  const [drag] = Draggable.create(proxy, {
    type: 'x',
    trigger: el,
    inertia: opts.inertia && !reduced,
    minimumMovement: 6,
    dragClickables: true,
    allowContextMenu: true,
    cursor: 'grab',
    activeCursor: 'grabbing',
    onPress() {
      focusTween?.kill();
      pressSpeed = Math.abs(velocity);
    },
    onClick(this: Draggable) {
      if (pressSpeed > 0.6) return;
      const slot = slotAt(this.pointerX - window.scrollX, this.pointerY - window.scrollY);
      if (slot >= 0) links[itemOf(slot)].click();
    },
  });
  drag.disable(); // only while the WebGL view is showing

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const slot = slotAt(e.clientX, e.clientY);
    if (slot !== hoverSlot) {
      hoverSlot = slot;
      el.classList.toggle('cc--over-card', slot >= 0);
      dirty = true;
    }
  };
  const onPointerLeave = () => {
    hoverSlot = -10;
    el.classList.remove('cc--over-card');
    dirty = true;
  };

  // Tabbing to a card turns the cylinder until that card is in front.
  const onFocusIn = (e: FocusEvent) => {
    const i = links.indexOf(e.target as HTMLAnchorElement);
    if (i < 0) return;
    const rot = rotation();
    // The slot showing card i that is nearest the front.
    let best = i;
    let bestD = Infinity;
    for (let s = i; s < slots; s += n) {
      const d = Math.abs(Math.atan2(Math.sin(rot + s * slotAngle), Math.cos(rot + s * slotAngle)));
      if (d < bestD) [best, bestD] = [s, d];
    }
    focusSlot = best;
    const delta = -Math.atan2(Math.sin(rot + best * slotAngle), Math.cos(rot + best * slotAngle));
    drag.tween?.kill();
    focusTween?.kill();
    const state = { base };
    focusTween = gsap.to(state, {
      base: base + delta,
      duration: reduced ? 0 : 0.7,
      ease: 'power3.inOut',
      onUpdate: () => {
        base = state.base;
        dirty = true;
      },
    });
    dirty = true;
  };
  const onFocusOut = (e: FocusEvent) => {
    if (el.contains(e.relatedTarget as Node | null)) return;
    focusSlot = -10;
    dirty = true;
  };
  el.addEventListener('pointermove', onPointerMove);
  el.addEventListener('pointerleave', onPointerLeave);
  el.addEventListener('focusin', onFocusIn);
  el.addEventListener('focusout', onFocusOut);

  // ---- WebGL -------------------------------------------------------------------------------
  const scene = new Scene();
  const styles = getComputedStyle(el);
  const color = (name: string, fallback: string) =>
    new Color().setStyle(styles.getPropertyValue(name).trim() || fallback, LinearSRGBColorSpace);
  let renderer: WebGLRenderer | null = null;
  let mesh: InstancedMesh | null = null;
  let material: ShaderMaterial | null = null;
  let texture: Texture | null = null;
  let builtSlots = 0;

  function buildMesh() {
    if (!material) return;
    if (mesh) {
      scene.remove(mesh);
      mesh.geometry.dispose();
    }
    const geometry = new PlaneGeometry(1, 1, 32, 1);
    const slot = new Float32Array(slots);
    const cell = new Float32Array(slots * 4);
    for (let s = 0; s < slots; s++) {
      slot[s] = s;
      const c = atlas.cells[itemOf(s)];
      cell.set([c.u, c.v, c.w, c.h], s * 4);
    }
    geometry.setAttribute('aSlot', new InstancedBufferAttribute(slot, 1));
    geometry.setAttribute('aCell', new InstancedBufferAttribute(cell, 4));
    mesh = new InstancedMesh(geometry, material, slots);
    mesh.frustumCulled = false;
    scene.add(mesh);
    builtSlots = slots;
  }

  const view: GLView = createGLView(
    el,
    {
      setup(r) {
        renderer = r;
        texture = atlas.createTexture();
        material = new ShaderMaterial({
          vertexShader,
          fragmentShader,
          transparent: true,
          depthWrite: false,
          uniforms: {
            uAtlas: { value: texture },
            uRot: { value: 0 },
            uSlotAngle: { value: slotAngle },
            uCardAngle: { value: cardAngle },
            uRadius: { value: RADIUS },
            uHeight: { value: cardH },
            uVelocity: { value: 0 },
            uSize: { value: [cardAngle * RADIUS, cardH] },
            uCorner: { value: 0.18 },
            uHover: { value: -10 },
            uFocus: { value: -10 },
            uPlaceholder: { value: color('--cc-placeholder', '#1d1c1a') },
            uAccent: { value: color('--cc-accent', '#ff5c39') },
          },
        });
        builtSlots = 0;
        dirty = true;
      },
      resize(w, h) {
        const rot = rotation();
        layout(w, h);
        // Keep the same rotation with the new drag scale.
        perPixel = slotAngle / Math.max(1, (cardAngle / hfov) * w);
        base = rot - (gsap.getProperty(proxy, 'x') as number) * perPixel;
        if (material) {
          const u = material.uniforms;
          u.uSlotAngle.value = slotAngle;
          u.uCardAngle.value = cardAngle;
          u.uHeight.value = cardH;
          u.uSize.value = [cardAngle * RADIUS, cardH];
          u.uCorner.value = cardAngle * RADIUS * 0.045;
        }
        if (slots !== builtSlots) buildMesh();
        dirty = true;
      },
      frame(time, deltaMs, force) {
        if (!renderer || !material || !mesh) return;
        const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
        const keyboard = focusSlot >= 0;
        const dragging = drag.isPressed || drag.isThrowing;
        if (!reduced && !keyboard && !dragging && opts.idleSpeed) base += opts.idleSpeed * opts.direction * dt;
        // Scrolling the page past it gives it a spin.
        // (Capped per frame, so coming back on screen after a long scroll doesn't fling it.)
        const scroll = window.scrollY;
        const scrolled = gsap.utils.clamp(-120, 120, scroll - lastScroll);
        if (!reduced && opts.scrollSpin) base += scrolled * opts.scrollSpin * opts.direction;
        lastScroll = scroll;

        const rot = rotation();
        const v = (rot - lastRot) / dt;
        lastRot = rot;
        velocity += (gsap.utils.clamp(-3, 3, v) - velocity) * (1 - Math.exp(-dt * 8));
        const moving = Math.abs(v) > 1e-5 || Math.abs(velocity) > 1e-3;

        const f = itemOf(frontSlot(rot));
        const spinSpeed = Math.min(1, Math.abs(velocity) / 2.2);
        if (f !== front) {
          if (front >= 0) {
            sound.play(['components/tick-1', 'components/tick-2'], {
              gain: 0.06 + 0.34 * spinSpeed,
              rate: 0.75 + 0.35 * spinSpeed,
              vary: 0.06,
              throttle: 28,
            });
          }
          front = f;
          if (now)
            now.textContent = `${String(f + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')} · ${links[f].dataset.title ?? ''}`;
          opts.onFront?.(f);
        }

        airLevel = spinSpeed > 0.12 ? (spinSpeed - 0.12) * 0.3 : 0;
        airAt = time;

        if (!moving && !dirty && !force) return;
        dirty = false;
        const u = material.uniforms;
        u.uRot.value = rot;
        u.uVelocity.value = reduced ? 0 : velocity;
        u.uHover.value = hoverSlot;
        u.uFocus.value = focusSlot;
        renderer.render(scene, camera);
      },
      teardown() {
        if (mesh) {
          scene.remove(mesh);
          mesh.geometry.dispose();
        }
        material?.dispose();
        texture?.dispose();
        mesh = null;
        material = null;
        texture = null;
        renderer = null;
        builtSlots = 0;
      },
    },
    {
      maxDpr: opts.maxDpr,
      antialias: true,
      onState(state) {
        const on = state === 'ready';
        el.classList.toggle('cc--gl', on);
        if (on) drag.enable();
        else drag.disable();
        if (state === 'failed') el.dataset.tier = 'list';
      },
    },
  );

  return {
    get tier() {
      return el.dataset.tier === 'webgl' ? 'webgl' : 'list';
    },
    destroy() {
      focusTween?.kill();
      drag.kill();
      view.destroy();
      atlas.dispose();
      stopAir();
      sound.dispose();
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerleave', onPointerLeave);
      el.removeEventListener('focusin', onFocusIn);
      el.removeEventListener('focusout', onFocusOut);
      el.classList.remove('cc--gl', 'cc--over-card');
      delete el.dataset.tier;
      delete el.dataset.mounted;
    },
  };
}
