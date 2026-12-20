import { gsap } from 'gsap';
import { Draggable } from 'gsap/Draggable';
import { InertiaPlugin } from 'gsap/InertiaPlugin';
import {
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  NoColorSpace,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Texture,
  Vector2,
  Vector4,
  type WebGLRenderer,
} from 'three';
import { getLenis } from '../../lib/scroll';
import { prefersReducedMotion } from '../../lib/reduced-motion';
import { createGLView, webglSupported, type GLView } from '../../lib/gl/view';
import { coverUv, loadImage } from '../../lib/gl/utils';
import { onFrame } from '../../lib/loop';
import { soundScope } from '../../lib/sound';
import './warped-grid.css';

gsap.registerPlugin(Draggable, InertiaPlugin);

export interface WarpedGridOptions {
  /** Columns before the pattern repeats. */
  columns: number;
  /** Rows before the pattern repeats (raised automatically if there are more images than cells). */
  rows: number;
  /** Tile width as a share of the grid's shorter side. */
  tileSize: number;
  /** Gap between tiles as a share of the tile width. */
  gap: number;
  /** How much the middle bulges toward you (0 = flat, 1 = strong). */
  lens: number;
  /** How much dragging bends the grid away from you (0 = never). */
  bend: number;
  /** Offset every other column by half a tile. */
  stagger: boolean;
  /** Keep gliding after a throw. */
  inertia: boolean;
  /** Highest device pixel ratio to render at. */
  maxDpr: number;
}

export const defaults: WarpedGridOptions = {
  columns: 8,
  rows: 7,
  tileSize: 0.27,
  gap: 0.12,
  lens: 0.6,
  bend: 0.6,
  stagger: true,
  inertia: true,
  maxDpr: 2,
};

export interface WarpedGridInstance {
  /** Open item `index` full screen. */
  open(index: number): void;
  destroy(): void;
}

interface Item {
  index: number;
  link: HTMLAnchorElement;
  img: HTMLImageElement;
  src: string;
  full: string;
  alt: string;
  title: string;
  project: string | null;
  width: number;
  height: number;
  /** Decoded image, kept across WebGL contexts so a new context can re-upload it at once. */
  image: HTMLImageElement | null;
  loading: boolean;
  loadedAt: number;
}

interface Cell {
  i: number;
  j: number;
}

const TILE_ASPECT = 1.25; // height / width
const FOV = 40;
const LENS_FALLOFF = 1.2;
const BEND_DEPTH = 0.18;

const vertexShader = /* glsl */ `
uniform vec2 uHalf;
uniform float uDepth;
uniform float uLens;
uniform vec2 uVelocity;
uniform float uBend;
attribute vec3 aState;
varying vec2 vUv;
varying vec3 vState;
varying float vShade;
void main() {
  vec3 local = position;
  local.xy *= 1.0 + aState.x * 0.06; // hovered tile grows a little
  vec4 world = instanceMatrix * vec4(local, 1.0);
  vec2 n = world.xy / uHalf;
  // Lens: the middle bulges toward the camera, the edges stay back.
  float bulge = exp(-dot(n, n) * ${LENS_FALLOFF.toFixed(2)});
  world.z += uLens * uDepth * bulge;
  // Dragging bends the sheet away along the direction of travel.
  vec2 n2 = min(n * n, vec2(1.0));
  world.z -= uBend * uDepth * ${BEND_DEPTH.toFixed(2)} * (abs(uVelocity.x) * n2.x + abs(uVelocity.y) * n2.y);
  vUv = uv;
  vState = aState;
  vShade = bulge;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const fragmentShader = /* glsl */ `
uniform sampler2D uMap;
uniform vec4 uCover;
uniform float uFade;
uniform vec2 uTile;
uniform float uRadius;
uniform vec3 uPlaceholder;
uniform vec3 uAccent;
varying vec2 vUv;
varying vec3 vState;
varying float vShade;
float roundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
void main() {
  vec2 p = (vUv - 0.5) * uTile;
  float d = roundedBox(p, uTile * 0.5, uRadius);
  float aa = fwidth(d) * 0.75 + 0.0001;
  float alpha = 1.0 - smoothstep(-aa, aa, d);
  vec3 color = mix(uPlaceholder, texture2D(uMap, vUv * uCover.xy + uCover.zw).rgb, uFade);
  color *= mix(0.5, 1.0, vShade);
  color = mix(color, vec3(1.0), vState.x * 0.06);
  // Keyboard focus ring, just inside the edge.
  float ring = (1.0 - smoothstep(-aa, aa, abs(d + 5.0) - 2.0)) * vState.y;
  color = mix(color, uAccent, ring);
  alpha *= 1.0 - vState.z;
  gl_FragColor = vec4(color * alpha, alpha);
}
`;

const mod = (a: number, n: number) => ((a % n) + n) % n;

/**
 * Give each cell of the repeating pattern an image, so no image sits next to
 * itself (including across the seams where the pattern wraps) and every image
 * is used about equally.
 */
function assignImages(cols: number, rows: number, count: number): Int32Array {
  const table = new Int32Array(cols * rows).fill(-1);
  const used = new Array(count).fill(0);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const near = new Set<number>();
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          if (dr || dc) near.add(table[mod(c + dc, cols) + mod(r + dr, rows) * cols]);
        }
      const start = (c * 3 + r * 5) % count;
      let best = -1;
      for (let pass = 0; pass < 2 && best < 0; pass++) {
        for (let k = 0; k < count; k++) {
          const candidate = (start + k) % count;
          if (pass === 0 && near.has(candidate)) continue;
          if (best < 0 || used[candidate] < used[best]) best = candidate;
        }
      }
      table[c + r * cols] = best;
      used[best]++;
    }
  }
  return table;
}

/**
 * Expects `<div><ul><li><a class="wg-link" data-full="…"><img></a></li>…</ul></div>`.
 * The list stays in the page: it is what keyboard and screen reader users move
 * through, and what browsers without WebGL show.
 */
export function mount(el: HTMLElement, options: Partial<WarpedGridOptions> = {}): WarpedGridInstance {
  const opts = { ...defaults, ...options };
  const reduced = prefersReducedMotion();
  const lensAmount = gsap.utils.clamp(0, 1, opts.lens) * 0.5; // stays below the point where the lens folds over
  const bendAmount = reduced ? 0 : gsap.utils.clamp(0, 1, opts.bend);

  // Sound: an airy whoosh that follows how fast the grid is dragged or thrown, and a soft
  // swish when a picture opens full screen and goes back.
  const sound = soundScope();
  const air = sound.loop('components/air-loop', { gain: 0, filter: { type: 'lowpass', freq: 450, q: 0.5 } });
  let airLevel = 0;
  let airAt = -1; // the view only draws while on screen; the air stops with it
  const stopAir = onFrame((time) => {
    const level = time - airAt < 0.2 ? airLevel : 0;
    air.set({ gain: level * 0.5, rate: 0.85 + level * 0.35, filter: { freq: 450 + level * 2600 } });
  });

  const items: Item[] = [...el.querySelectorAll<HTMLAnchorElement>('.wg-link')].map((link, index) => {
    const img = link.querySelector('img')!;
    return {
      index,
      link,
      img,
      src: img.currentSrc || img.src,
      full: link.dataset.full || img.currentSrc || img.src,
      alt: img.alt,
      title: link.dataset.title ?? '',
      project: link.hasAttribute('data-project') ? link.href : null,
      width: Number(img.getAttribute('width')) || 1,
      height: Number(img.getAttribute('height')) || 1,
      image: null,
      loading: false,
      loadedAt: -1,
    };
  });
  const count = items.length;
  if (!count) throw new Error('warped-grid: no .wg-link items found');

  const cols = Math.max(1, Math.round(opts.columns));
  const rows = Math.max(Math.round(opts.rows), Math.ceil(count / cols));
  const table = assignImages(cols, rows, count);
  const itemAt = (i: number, j: number) => table[mod(i, cols) + mod(j, rows) * cols];

  // ---- Layout (CSS pixels, origin at the centre of the grid, y down) ----
  let W = el.clientWidth;
  let H = el.clientHeight;
  let tileW = 200;
  let tileH = 250;
  let pitchX = 224;
  let pitchY = 274;
  let depth = 1000; // camera distance at which 1 unit = 1 CSS pixel

  function layout() {
    W = Math.max(1, el.clientWidth);
    H = Math.max(1, el.clientHeight);
    tileW = gsap.utils.clamp(110, 340, Math.min(W, H) * opts.tileSize);
    tileH = tileW * TILE_ASPECT;
    pitchX = tileW * (1 + opts.gap);
    pitchY = tileH + tileW * opts.gap;
    depth = H / 2 / Math.tan((FOV * Math.PI) / 360);
  }
  layout();

  const yShift = (i: number) => (opts.stagger && mod(i, 2) === 1 ? pitchY / 2 : 0);
  const cellX = (i: number, ox: number) => i * pitchX + ox;
  const cellY = (i: number, j: number, oy: number) => j * pitchY + yShift(i) + oy;
  const lensZ = (x: number, y: number) =>
    lensAmount * depth * Math.exp(-((x / (W / 2)) ** 2 + (y / (H / 2)) ** 2) * LENS_FALLOFF);

  /** Where a point on the flat grid ends up on screen (lens only; dragging has stopped when this matters). */
  function project(x: number, y: number): [number, number] {
    const k = depth / (depth - lensZ(x, y));
    return [x * k, y * k];
  }

  /** The grid point under a screen point: the lens, undone. */
  function unproject(sx: number, sy: number): [number, number] {
    let x = sx;
    let y = sy;
    for (let n = 0; n < 6; n++) {
      const k = (depth - lensZ(x, y)) / depth;
      x = sx * k;
      y = sy * k;
    }
    return [x, y];
  }

  // ---- Drag ---------------------------------------------------------
  // Draggable moves an off-screen proxy; its x/y is the grid's offset.
  const proxy = document.createElement('div');
  const offset = () => [gsap.getProperty(proxy, 'x') as number, gsap.getProperty(proxy, 'y') as number] as const;

  function cellAtClient(clientX: number, clientY: number): Cell | null {
    const rect = el.getBoundingClientRect();
    const [px, py] = unproject(clientX - rect.left - W / 2, clientY - rect.top - H / 2);
    const [ox, oy] = offset();
    const i = Math.round((px - ox) / pitchX);
    const j = Math.round((py - oy - yShift(i)) / pitchY);
    const inside = Math.abs(px - cellX(i, ox)) <= tileW / 2 && Math.abs(py - cellY(i, j, oy)) <= tileH / 2;
    return inside ? { i, j } : null;
  }

  /** On-screen box of a cell, in viewport pixels. */
  function cellRect(cell: Cell) {
    const rect = el.getBoundingClientRect();
    const [ox, oy] = offset();
    const cx = cellX(cell.i, ox);
    const cy = cellY(cell.i, cell.j, oy);
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const [dx, dy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const [x, y] = project(cx + (dx * tileW) / 2, cy + (dy * tileH) / 2);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    const ox0 = rect.left + W / 2;
    const oy0 = rect.top + H / 2;
    return { left: left + ox0, top: top + oy0, width: right - left, height: bottom - top };
  }

  /** The cell showing `index` that is closest to the middle. */
  function nearestCell(index: number): Cell {
    const [ox, oy] = offset();
    const ci = Math.round(-ox / pitchX);
    const cj = Math.round(-oy / pitchY);
    let best: Cell = { i: ci, j: cj };
    let bestDist = Infinity;
    for (let i = ci - cols; i <= ci + cols; i++) {
      for (let j = cj - rows; j <= cj + rows; j++) {
        if (itemAt(i, j) !== index) continue;
        const d = cellX(i, ox) ** 2 + cellY(i, j, oy) ** 2;
        if (d < bestDist) {
          bestDist = d;
          best = { i, j };
        }
      }
    }
    return best;
  }

  function panTo(cell: Cell, instant = false) {
    gsap.to(proxy, {
      x: -cell.i * pitchX,
      y: -(cell.j * pitchY + yShift(cell.i)),
      duration: instant || reduced ? 0 : 0.8,
      ease: 'power3.inOut',
      overwrite: true,
      onUpdate: () => drag?.update(),
    });
  }

  let drag: Draggable | null = null;
  let glReady = false;
  [drag] = Draggable.create(proxy, {
    type: 'x,y',
    trigger: el,
    inertia: opts.inertia && !reduced,
    minimumMovement: 6,
    dragClickables: true,
    allowContextMenu: true,
    cursor: 'grab',
    activeCursor: 'grabbing',
    onPress() {
      gsap.killTweensOf(proxy, 'x,y');
    },
    onClick(this: Draggable) {
      const cell = cellAtClient(this.pointerX - window.scrollX, this.pointerY - window.scrollY);
      if (cell) open(itemAt(cell.i, cell.j), cell, false);
    },
  });
  drag.disable(); // only while the WebGL grid is showing; the plain list scrolls natively

  // ---- WebGL ----------------------------------------------------------
  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 1, 10000);
  const accent = new Color(getComputedStyle(el).getPropertyValue('--wg-accent').trim() || '#ff5c39');
  const placeholder = new Color(getComputedStyle(el).getPropertyValue('--wg-placeholder').trim() || '#1d1c1a');
  const shared = {
    uHalf: { value: new Vector2(1, 1) },
    uDepth: { value: 1000 },
    uLens: { value: lensAmount },
    uVelocity: { value: new Vector2() },
    uBend: { value: bendAmount },
    uTile: { value: new Vector2(1, 1) },
    uRadius: { value: 6 },
    uPlaceholder: { value: placeholder },
    uAccent: { value: accent },
  };
  let renderer: WebGLRenderer | null = null;
  let meshes: InstancedMesh[] = [];
  let materials: ShaderMaterial[] = [];
  let textures: (Texture | null)[] = [];
  let capacity = 0;
  let lastOx = NaN;
  let lastOy = NaN;
  const velocity = { x: 0, y: 0 };
  let dirty = true;

  // Hover and focus, per cell ("i,j"), animated toward their targets.
  const hover = new Map<string, number>();
  let hoverKey: string | null = null;
  let focusCell: Cell | null = null;
  let focusAmount = 0;
  let hiddenCell: Cell | null = null;
  const keyOf = (c: Cell) => `${c.i},${c.j}`;

  function neededCapacity() {
    return (Math.ceil((W * 1.3) / pitchX) + 4) * (Math.ceil((H * 1.3) / pitchY) + 5);
  }

  function buildMeshes() {
    disposeMeshes();
    capacity = neededCapacity();
    const base = new PlaneGeometry(1, 1, 16, 20);
    for (const item of items) {
      const geometry = base.clone();
      geometry.setAttribute(
        'aState',
        new InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage),
      );
      const material = new ShaderMaterial({
        vertexShader,
        fragmentShader,
        transparent: true,
        premultipliedAlpha: true,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          ...shared,
          uMap: { value: textures[item.index] },
          uCover: { value: new Vector4(1, 1, 0, 0) },
          uFade: { value: item.image ? 1 : 0 },
        },
      });
      if (item.image) setCover(material, item);
      const mesh = new InstancedMesh(geometry, material, capacity);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      scene.add(mesh);
      meshes.push(mesh);
      materials.push(material);
    }
    base.dispose();
    dirty = true;
  }

  function disposeMeshes() {
    for (const mesh of meshes) {
      scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
    }
    materials.forEach((m) => m.dispose());
    meshes = [];
    materials = [];
  }

  function setCover(material: ShaderMaterial, item: Item) {
    material.uniforms.uCover.value.set(...coverUv(1, TILE_ASPECT, item.image!.naturalWidth, item.image!.naturalHeight));
  }

  function makeTexture(item: Item) {
    if (!renderer || !item.image) return;
    const texture = new Texture(item.image);
    texture.colorSpace = NoColorSpace;
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    texture.needsUpdate = true;
    textures[item.index] = texture;
    const material = materials[item.index];
    if (material) {
      material.uniforms.uMap.value = texture;
      setCover(material, item);
    }
  }

  function load(item: Item) {
    if (item.loading || item.image) return;
    item.loading = true;
    loadImage(item.src)
      .then((image) => {
        item.image = image;
        item.loadedAt = gsap.ticker.time;
        makeTexture(item);
        dirty = true;
      })
      .catch(() => {
        // Leave the placeholder; the plain list still has the image.
      })
      .finally(() => (item.loading = false));
  }

  /** Fill the instance buffers with every cell on (or just off) screen. */
  function writeInstances(ox: number, oy: number, time: number) {
    const counts = new Array(count).fill(0);
    const marginX = W * 0.15 + pitchX * 1.5;
    const marginY = H * 0.15 + pitchY * 1.5;
    const iMin = Math.floor((-W / 2 - marginX - ox) / pitchX);
    const iMax = Math.ceil((W / 2 + marginX - ox) / pitchX);
    let animating = false;

    for (let i = iMin; i <= iMax; i++) {
      const shift = yShift(i);
      const jMin = Math.floor((-H / 2 - marginY - oy - shift) / pitchY);
      const jMax = Math.ceil((H / 2 + marginY - oy - shift) / pitchY);
      const x = cellX(i, ox);
      for (let j = jMin; j <= jMax; j++) {
        const y = cellY(i, j, oy);
        const index = itemAt(i, j);
        const item = items[index];
        if (Math.abs(x) < W / 2 + tileW && Math.abs(y) < H / 2 + tileH) load(item);

        const k = counts[index]++;
        if (k >= capacity) continue;
        const mesh = meshes[index];
        const m = mesh.instanceMatrix.array as Float32Array;
        const o = k * 16;
        m[o] = tileW;
        m[o + 1] = m[o + 2] = m[o + 3] = m[o + 4] = 0;
        m[o + 5] = tileH;
        m[o + 6] = m[o + 7] = m[o + 8] = m[o + 9] = 0;
        m[o + 10] = 1;
        m[o + 11] = 0;
        m[o + 12] = x;
        m[o + 13] = -y; // three.js y points up
        m[o + 14] = 0;
        m[o + 15] = 1;

        const key = `${i},${j}`;
        const state = mesh.geometry.getAttribute('aState').array as Float32Array;
        state[k * 3] = hover.get(key) ?? 0;
        state[k * 3 + 1] = focusCell && focusCell.i === i && focusCell.j === j ? focusAmount : 0;
        state[k * 3 + 2] = hiddenCell && hiddenCell.i === i && hiddenCell.j === j ? 1 : 0;
      }
    }

    for (const item of items) {
      const mesh = meshes[item.index];
      mesh.count = Math.min(counts[item.index], capacity);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.geometry.getAttribute('aState').needsUpdate = true;
      if (item.image) {
        const fade = reduced ? 1 : Math.min(1, (time - item.loadedAt) / 0.6);
        materials[item.index].uniforms.uFade.value = fade;
        if (fade < 1) animating = true;
      }
    }
    return animating;
  }

  function frame(time: number, deltaMs: number, force: boolean) {
    if (!renderer) return;
    const dt = Math.min(Math.max(deltaMs, 1), 64) / 1000;
    const [ox, oy] = offset();
    const moved = ox !== lastOx || oy !== lastOy;

    // Smoothed drag velocity, -1..1, for the bend.
    const k = 1 - Math.exp(-dt * 10);
    const vx = Number.isNaN(lastOx) ? 0 : (ox - lastOx) / dt;
    const vy = Number.isNaN(lastOy) ? 0 : (oy - lastOy) / dt;
    velocity.x += (gsap.utils.clamp(-1, 1, vx / 2500) - velocity.x) * k;
    velocity.y += (gsap.utils.clamp(-1, 1, vy / 2500) - velocity.y) * k;
    if (Math.abs(velocity.x) < 0.001) velocity.x = 0;
    if (Math.abs(velocity.y) < 0.001) velocity.y = 0;
    lastOx = ox;
    lastOy = oy;
    const rush = Math.min(1, Math.hypot(velocity.x, velocity.y) * 1.4);
    airLevel = rush < 0.04 ? 0 : rush;
    airAt = time;

    // Ease hover and focus values.
    let animating = velocity.x !== 0 || velocity.y !== 0;
    const ease = 1 - Math.exp(-dt * 12);
    if (hoverKey && !hover.has(hoverKey)) hover.set(hoverKey, 0);
    for (const [key, value] of hover) {
      const target = key === hoverKey ? 1 : 0;
      const next = value + (target - value) * ease;
      if (Math.abs(target - next) < 0.005) {
        if (target === 0) hover.delete(key);
        else hover.set(key, 1);
      } else {
        hover.set(key, next);
        animating = true;
      }
    }
    const focusTarget = focusCell ? 1 : 0;
    if (focusAmount !== focusTarget) {
      focusAmount += (focusTarget - focusAmount) * ease;
      if (Math.abs(focusTarget - focusAmount) < 0.005) focusAmount = focusTarget;
      animating = true;
    }

    if (!(moved || animating || dirty || force)) return;
    dirty = false;
    shared.uVelocity.value.set(velocity.x, velocity.y);
    if (writeInstances(ox, oy, time)) dirty = true; // images still fading in
    renderer.render(scene, camera);
  }

  let view: GLView | null = null;
  if (webglSupported()) {
    view = createGLView(
      el,
      {
        setup(r) {
          renderer = r;
          textures = items.map(() => null);
          buildMeshes();
          items.forEach(makeTexture); // images decoded in an earlier context upload right away
        },
        resize() {
          layout();
          camera.aspect = W / H;
          camera.position.set(0, 0, depth);
          camera.near = Math.max(1, depth * 0.05);
          camera.far = depth * 3;
          camera.updateProjectionMatrix();
          shared.uHalf.value.set(W / 2, H / 2);
          shared.uDepth.value = depth;
          shared.uTile.value.set(tileW, tileH);
          shared.uRadius.value = Math.max(4, tileW * 0.03);
          if (neededCapacity() > capacity) buildMeshes();
          dirty = true;
        },
        frame,
        teardown() {
          disposeMeshes();
          textures.forEach((t) => t?.dispose());
          textures = [];
          renderer = null;
          capacity = 0;
        },
      },
      {
        maxDpr: opts.maxDpr,
        onState(state) {
          glReady = state === 'ready';
          el.classList.toggle('wg--gl', glReady);
          if (glReady) drag?.enable();
          else drag?.disable();
          el.dataset.gl = state;
        },
      },
    );
  } else {
    el.dataset.gl = 'failed';
  }

  // ---- Hover (mouse) ----------------------------------------------------
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || !glReady || drag?.isDragging || lightbox) return;
    const cell = cellAtClient(e.clientX, e.clientY);
    hoverKey = cell ? keyOf(cell) : null;
  };
  const onLeave = () => (hoverKey = null);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerleave', onLeave);

  // ---- Keyboard ---------------------------------------------------------
  let restoringFocus = false;
  const onFocusIn = (e: FocusEvent) => {
    const link = (e.target as HTMLElement).closest<HTMLAnchorElement>('.wg-link');
    if (!link || !glReady) return;
    const item = items.find((it) => it.link === link)!;
    if (restoringFocus && focusCell && itemAt(focusCell.i, focusCell.j) === item.index) return;
    focusCell = nearestCell(item.index);
    panTo(focusCell);
  };
  const onFocusOut = (e: FocusEvent) => {
    if (!el.contains(e.relatedTarget as Node | null)) focusCell = null;
  };
  // Enter on a link (or a click in the plain list) opens it here instead of following the link.
  const onLinkClick = (e: MouseEvent) => {
    const link = (e.target as HTMLElement).closest<HTMLAnchorElement>('.wg-link');
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    const item = items.find((it) => it.link === link)!;
    const cell = glReady ? (focusCell ?? nearestCell(item.index)) : null;
    open(item.index, cell, true);
  };
  el.addEventListener('focusin', onFocusIn);
  el.addEventListener('focusout', onFocusOut);
  el.addEventListener('click', onLinkClick);

  // ---- Full-screen view ------------------------------------------------
  let lightbox: { close: (instant?: boolean) => void } | null = null;

  function targetRect(item: Item) {
    const narrow = window.innerWidth < 640;
    const pad = narrow ? 16 : 48;
    const bar = 72;
    const maxW = window.innerWidth - pad * 2;
    const maxH = window.innerHeight - pad - bar;
    const aspect = item.width / item.height;
    const width = Math.min(maxW, maxH * aspect);
    const height = width / aspect;
    return { left: (window.innerWidth - width) / 2, top: pad + (maxH - height) / 2, width, height };
  }

  function sourceRect(item: Item, cell: Cell | null) {
    if (cell && glReady) return cellRect(cell);
    const r = item.img.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }

  function open(index: number, cell: Cell | null, fromKeyboard: boolean) {
    if (lightbox) return;
    const item = items[index];
    const overlay = document.createElement('div');
    overlay.className = 'wg-view';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', item.title || item.alt);
    overlay.innerHTML =
      '<div class="wg-view-bg"></div><div class="wg-view-frame"><img alt=""></div>' +
      '<div class="wg-view-bar"><p class="wg-view-caption"></p><div class="wg-view-actions"></div></div>';
    const bg = overlay.querySelector<HTMLElement>('.wg-view-bg')!;
    const frameEl = overlay.querySelector<HTMLElement>('.wg-view-frame')!;
    const img = frameEl.querySelector('img')!;
    const bar = overlay.querySelector<HTMLElement>('.wg-view-bar')!;
    const actions = overlay.querySelector<HTMLElement>('.wg-view-actions')!;
    overlay.querySelector('.wg-view-caption')!.textContent = item.title || item.alt;
    img.src = item.image?.src ?? item.src;
    img.alt = item.alt;
    if (item.project) {
      const a = document.createElement('a');
      a.className = 'btn';
      a.href = item.project;
      a.textContent = 'Open project';
      actions.append(a);
    }
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn wg-close';
    closeBtn.textContent = 'Close';
    actions.append(closeBtn);

    const from = sourceRect(item, cell);
    const to = targetRect(item);
    document.body.append(overlay);
    hiddenCell = cell;
    if (!glReady) item.img.style.visibility = 'hidden';
    hoverKey = null;
    dirty = true;
    getLenis()?.stop();
    document.documentElement.classList.add('wg-locked');
    drag?.disable();

    const duration = reduced ? 0 : 0.8;
    if (reduced) sound.play('components/card-place-2', { gain: 0.2, vary: 0.05 });
    else sound.play(['components/whoosh-1', 'components/whoosh-2'], { gain: 0.3, vary: 0.06 });
    gsap.fromTo(frameEl, { ...from, borderRadius: 6 }, { ...to, borderRadius: 4, duration, ease: 'power3.inOut' });
    gsap.fromTo(bg, { opacity: 0 }, { opacity: 1, duration: duration * 0.7 });
    gsap.fromTo(bar, { opacity: 0 }, { opacity: 1, delay: duration * 0.7, duration: reduced ? 0 : 0.3 });
    if (item.full && item.full !== img.src) {
      const hi = new Image();
      hi.onload = () => img.isConnected && (img.src = item.full);
      hi.src = item.full;
    }
    closeBtn.focus({ preventScroll: true });

    const onResize = () => gsap.set(frameEl, targetRect(item));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'Tab') {
        // Keep focus inside the dialog.
        const focusables = [...actions.querySelectorAll<HTMLElement>('a, button')];
        const i = focusables.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        focusables[(i + (e.shiftKey ? -1 : 1) + focusables.length) % focusables.length].focus();
      }
    };
    const onOverlayClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.wg-view-actions a')) close();
    };
    window.addEventListener('resize', onResize);
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('click', onOverlayClick);

    function close(instant = false) {
      if (!lightbox) return;
      lightbox = null;
      window.removeEventListener('resize', onResize);
      document.removeEventListener('keydown', onKey);
      overlay.removeEventListener('click', onOverlayClick);
      const finish = () => {
        overlay.remove();
        hiddenCell = null;
        item.img.style.visibility = '';
        dirty = true;
        getLenis()?.start();
        document.documentElement.classList.remove('wg-locked');
        if (glReady) drag?.enable();
        if (instant) return;
        // Back to where the user was: the link for keyboard users, the grid for pointer users.
        restoringFocus = true;
        if (fromKeyboard) item.link.focus({ preventScroll: true });
        else el.focus({ preventScroll: true });
        restoringFocus = false;
      };
      gsap.killTweensOf([frameEl, bg, bar]);
      if (!instant) {
        if (reduced) sound.play('components/card-place-2', { gain: 0.14, vary: 0.05 });
        else sound.play(['components/whoosh-1', 'components/whoosh-2'], { gain: 0.22, rate: 1.12, vary: 0.06 });
      }
      if (instant || reduced) return finish();
      gsap.to(bar, { opacity: 0, duration: 0.15 });
      gsap.to(bg, { opacity: 0, duration: 0.6, delay: 0.1 });
      gsap.to(frameEl, {
        ...sourceRect(item, cell),
        borderRadius: 6,
        duration: 0.7,
        ease: 'power3.inOut',
        onComplete: finish,
      });
    }

    lightbox = { close };
  }

  el.dataset.mounted = '';

  return {
    open(index: number) {
      const i = mod(Math.round(index), count);
      open(i, glReady ? nearestCell(i) : null, false);
    },
    destroy() {
      lightbox?.close(true);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('focusin', onFocusIn);
      el.removeEventListener('focusout', onFocusOut);
      el.removeEventListener('click', onLinkClick);
      gsap.killTweensOf(proxy);
      drag?.kill();
      drag = null;
      view?.destroy();
      stopAir();
      sound.dispose();
      el.classList.remove('wg--gl');
      delete el.dataset.gl;
      delete el.dataset.mounted;
    },
  };
}
