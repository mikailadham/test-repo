// Small helpers shared by the sprite-stacking demos, built on ply2d's primitives
// (createStage, drawVolumeInverse, drawProjectedShadow, applyOutlines, decodeStripVolume).
import {
  createStage, decodeStripVolume, drawVolumeInverse, drawProjectedShadow, applyOutlines,
  makeLight, rotZXY, BAYER4, packRgba,
} from "./ply2d.js";

export { packRgba };

/** Display: render at 1x art pixels, blit once at an integer scale with nearest filtering. */
export function createView(canvas, { minArtW = 300, minArtH = 190, maxScale = 6, pad = 2 } = {}) {
  const ctx = canvas.getContext("2d");
  const off = document.createElement("canvas");
  const octx = off.getContext("2d");
  const view = { canvas, ctx, off, octx, scale: 1, aw: 0, ah: 0, pad, stage: null, img: null, onResize: null, zoom: 0 };
  function resize() {
    const W = Math.max(1, canvas.clientWidth), H = Math.max(1, canvas.clientHeight);
    const fit = Math.min(W / minArtW, H / minArtH);
    let s = Math.floor(fit);
    // integer scale >= 2, except in small embeds (e.g. a card-sized iframe) where 1x keeps the whole scene in frame
    s = Math.max(Math.max(W, H) < 700 && fit < 1.6 ? 1 : 2, Math.min(maxScale, s));
    if (view.zoom) s = Math.max(view.minZoomScale || 1, Math.min(maxScale + 3, s + view.zoom));
    view.scale = s;
    view.aw = Math.ceil(W / s) + pad * 2;
    view.ah = Math.ceil(H / s) + pad * 2;
    canvas.width = W; canvas.height = H;
    off.width = view.aw; off.height = view.ah;
    view.stage = createStage(view.aw, view.ah);
    view.img = octx.createImageData(view.aw, view.ah);
    view.u8 = new Uint8ClampedArray(view.stage.buf32.buffer);
    if (view.onResize) view.onResize(view);
  }
  view.resize = resize;
  view.present = (subX = 0, subY = 0) => {
    view.img.data.set(view.u8);
    octx.putImageData(view.img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, 0, 0, view.aw, view.ah,
      Math.round(-pad * view.scale + subX), Math.round(-pad * view.scale + subY), view.aw * view.scale, view.ah * view.scale);
  };
  new ResizeObserver(() => resize()).observe(canvas);
  resize();
  return view;
}

/** Load a horizontal slice strip PNG (plus optional normal / emissive / material strips) into a Volume. */
async function imgData(url) {
  const im = new Image();
  im.src = url;
  await im.decode();
  const c = document.createElement("canvas");
  c.width = im.width; c.height = im.height;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(im, 0, 0);
  const d = x.getImageData(0, 0, im.width, im.height);
  return { width: d.width, height: d.height, data: d.data };
}
export async function loadStrip(base, meta) {
  const slices = await imgData(base + "_slices.png");
  const opt = {};
  if (meta.normals) opt.normals = await imgData(base + "_normals.png");
  if (meta.emissive) opt.emissive = await imgData(base + "_emissive.png");
  if (meta.materials) opt.materials = await imgData(base + "_materials.png");
  if (slices.width % meta.h !== 0 || slices.width / meta.h !== meta.w) throw new Error("strip width does not match slice count for " + base);
  return decodeStripVolume(slices, { name: base, w: meta.w, l: meta.l, h: meta.h, pivot: meta.pivot }, opt);
}

/** World placement -> ply2d draw instance (same maths as ply2d/scene). */
export function place(vol, x, y, z, yaw = 0, pitch = 0, roll = 0, pivot = vol.pivot) {
  const M = rotZXY(yaw, pitch, roll);
  const [px, py, pz] = pivot;
  return {
    vol, M,
    bx: x - (M[0] * px + M[1] * py + M[2] * pz),
    by: y - (M[3] * px + M[4] * py + M[5] * pz),
    bz: z - (M[6] * px + M[7] * py + M[8] * pz),
  };
}
export function draw(stage, inst, dc, partId = 1) {
  drawVolumeInverse(stage, inst.vol, { M: inst.M, bx: inst.bx, by: inst.by, bz: inst.bz, partId, sliceSpread: inst.sliceSpread || 1, spreadZ0: inst.spreadZ0 || 0, swayX: inst.swayX || 0, swayY: inst.swayY || 0 }, dc);
}

/**
 * Projected shadows as a multiply on whatever ground is already in the buffer (grass, asphalt, floor),
 * so one pass works on every surface and at night. Bayer-dithered soft edge on the far band.
 */
export function shadowMultiply(stage, scratch, instances, { originX, originY, squash, shiftX = 0.4, shiftY = 0.22, near = 0.62, far = 0.8, onlyGround = true, onlyPad = false }) {
  if (!instances.length) return;
  drawProjectedShadow(scratch, instances, { originX, originY, squash, shiftX, shiftY, stride: 1 });
  const { aw, ah } = stage, sh = scratch.shBuf, buf = stage.buf32, id = stage.idBuf;
  for (let y = 0; y < ah; y++) {
    const row = y * aw, b = (y & 3) << 2;
    for (let x = 0; x < aw; x++) {
      const v = sh[row + x];
      if (!v) continue;
      if (onlyPad ? (id[row + x] >> 7) !== 511 : (onlyGround && id[row + x] && !(id[row + x] >> 7 === 511))) continue;
      if (v === 1 && BAYER4[b | (x & 3)] >= 9) continue;
      const k = v === 2 ? near : far, c = buf[row + x];
      buf[row + x] = (0xff000000 | (((c >>> 16 & 255) * k) << 16) | (((c >>> 8 & 255) * k) << 8) | ((c & 255) * k)) >>> 0;
    }
  }
}

/** Tint every non-emissive pixel (night grading). mul = [r, g, b]. */
export function grade(stage, mul, add = [0, 0, 0], skipBg = false) {
  const { buf32, emiBuf, idBuf } = stage, n = buf32.length;
  const [mr, mg, mb] = mul, [ar, ag, ab] = add;
  for (let i = 0; i < n; i++) {
    if (emiBuf[i] || (skipBg && !idBuf[i])) continue;
    const c = buf32[i];
    let r = (c & 255) * mr + ar, g = (c >>> 8 & 255) * mg + ag, b = (c >>> 16 & 255) * mb + ab;
    r = r > 255 ? 255 : r; g = g > 255 ? 255 : g; b = b > 255 ? 255 : b;
    buf32[i] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
  }
}

/** Crisp 1px emissive bloom ring (viewer.html step 5), then optional wider dithered halo. */
export function glow(stage, strength = 0.5, wide = 0) {
  const { aw, ah, buf32, emiBuf } = stage;
  const src = new Uint32Array(buf32);
  const pass = (k, radius) => {
    for (let y = radius; y < ah - radius; y++) {
      const b = (y & 3) << 2;
      for (let x = radius; x < aw - radius; x++) {
        const i = y * aw + x;
        if (emiBuf[i]) continue;
        let s = -1;
        if (radius === 1) {
          if (emiBuf[i - 1]) s = i - 1; else if (emiBuf[i + 1]) s = i + 1; else if (emiBuf[i - aw]) s = i - aw; else if (emiBuf[i + aw]) s = i + aw;
        } else {
          if (BAYER4[b | (x & 3)] > 7) continue;
          for (let d = 2; d <= radius && s < 0; d++) {
            if (emiBuf[i - d]) s = i - d; else if (emiBuf[i + d]) s = i + d; else if (emiBuf[i - aw * d]) s = i - aw * d; else if (emiBuf[i + aw * d]) s = i + aw * d;
          }
        }
        if (s < 0) continue;
        const c = buf32[i], e = src[s];
        const r = Math.min(255, (c & 255) + (e & 255) * k), g = Math.min(255, (c >>> 8 & 255) + (e >>> 8 & 255) * k), bb = Math.min(255, (c >>> 16 & 255) + (e >>> 16 & 255) * k);
        buf32[i] = (0xff000000 | (bb << 16) | (g << 8) | r) >>> 0;
      }
    }
  };
  pass(strength, 1);
  if (wide > 1) pass(strength * 0.45, wide);
}

/** Additive elliptical light pool on the ground (squashed), stepped into 2 bands + Bayer edge. */
export function lightPool(stage, cx, cy, r, squash, col, k = 0.35, onlyGround = true) {
  const { aw, ah, buf32, idBuf } = stage;
  const ry = r * squash;
  const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(aw - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - ry)), y1 = Math.min(ah - 1, Math.ceil(cy + ry));
  for (let y = y0; y <= y1; y++) {
    const dy = (y - cy) / ry, b = (y & 3) << 2;
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / r, d2 = dx * dx + dy * dy;
      if (d2 >= 1) continue;
      const i = y * aw + x;
      if (onlyGround && idBuf[i] && (idBuf[i] >> 7) !== 511) continue;
      let f = d2 < 0.3 ? k : d2 < 0.65 ? k * 0.55 : (BAYER4[b | (x & 3)] < 6 ? k * 0.3 : 0);
      if (!f) continue;
      const c = buf32[i];
      const rr = Math.min(255, (c & 255) + col[0] * f), gg = Math.min(255, (c >>> 8 & 255) + col[1] * f), bb = Math.min(255, (c >>> 16 & 255) + col[2] * f);
      buf32[i] = (0xff000000 | (bb << 16) | (gg << 8) | rr) >>> 0;
    }
  }
}

export function hexRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
export function shade(c, k) { return [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)]; }
export function mixc(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
export function hash(x, y, s = 0) { let n = (x * 374761393 + y * 668265263 + s * 1442695041) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); n ^= n >>> 16; return (n & 0xffff) / 65535; }
export { makeLight, applyOutlines, createStage };

/** Drag-to-orbit with release inertia. Returns state {yaw, pitch, vel, dragging, idle}. */
export function orbitControls(el, st, { yawSpeed = 0.012, pitchSpeed = 0.004, minPitch = 0.55, maxPitch = 0.92, onTap = null, panWith = null } = {}) {
  const pts = new Map();
  let lx = 0, ly = 0, moved = 0, pinch0 = 0, zoom0 = 1, mode = "rot";
  el.addEventListener("contextmenu", (e) => e.preventDefault());
  el.addEventListener("pointerdown", (e) => {
    el.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    lx = e.clientX; ly = e.clientY; moved = 0; st.dragging = true; st.idle = 0; st.vel = 0;
    mode = (panWith && (e.button === 2 || e.shiftKey || pts.size === 2)) ? "pan" : "rot";
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); zoom0 = st.zoom || 1; }
  });
  el.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    const dx = e.clientX - lx, dy = e.clientY - ly; lx = e.clientX; ly = e.clientY;
    moved += Math.abs(dx) + Math.abs(dy); st.idle = 0;
    if (pts.size === 2 && st.zoom !== undefined) {
      const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch0 > 0) st.zoomTarget = Math.max(st.minZoom || 1, Math.min(st.maxZoom || 3, zoom0 * d / pinch0));
    }
    if (mode === "pan" && panWith) { panWith(dx, dy); return; }
    if (pts.size > 1) return;
    st.yaw += dx * yawSpeed; st.vel = dx * yawSpeed * 60;
    if (st.pitch !== undefined) st.pitch = Math.max(minPitch, Math.min(maxPitch, st.pitch - dy * pitchSpeed));
  });
  const up = (e) => {
    pts.delete(e.pointerId);
    if (!pts.size) { st.dragging = false; if (moved < 6 && onTap) onTap(e); }
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  return st;
}
