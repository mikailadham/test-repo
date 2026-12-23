/** A loop drawn round something, like a pen would: a little uneven, and the end runs past the start. */

const GAP = { desktop: 16, phone: 8 };
export const PEN = { desktop: 8, phone: 3.4 };

/** The space the loop takes up: the thing plus some room, kept on the screen. */
export function ringBox(box, view) {
  const gap = GAP[view.name] + Math.min(box.w, box.h) * 0.12;
  const edge = PEN[view.name];
  const l = Math.max(edge, box.x - gap);
  const t = Math.max(edge, box.y - gap);
  const r = Math.min(view.width - edge, box.x + box.w + gap);
  const b = Math.min(view.height - edge, box.y + box.h + gap);
  return { x: l, y: t, w: Math.max(12, r - l), h: Math.max(12, b - t) };
}

/** The loop as an SVG path, in a space `w` by `h`. */
export function ringPath(w, h, seed = 1) {
  // Big things get a squarer loop, or it would cut their corners off.
  const square = 2 / (w > 500 || h > 400 ? 6 : 3.2);
  const wobble = (a) => 1 - 0.018 * (1 + Math.sin(a * 2 + seed)) - 0.012 * (1 + Math.cos(a * 3 + seed * 2));
  const points = [];
  const steps = 56;
  for (let i = 0; i <= steps + 5; i++) {
    const a = -2.1 + (i / steps) * Math.PI * 2;
    const k = wobble(a) - (i > steps ? (i - steps) * 0.006 : 0);
    const [c, s] = [Math.cos(a), Math.sin(a)];
    points.push([
      (w / 2) * (1 + Math.sign(c) * Math.abs(c) ** square * k),
      (h / 2) * (1 + Math.sign(s) * Math.abs(s) ** square * k),
    ]);
  }
  let d = `M${points[0].map((n) => n.toFixed(1)).join(' ')}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    d += `Q${x.toFixed(1)} ${y.toFixed(1)} ${((x + nx) / 2).toFixed(1)} ${((y + ny) / 2).toFixed(1)}`;
  }
  return d;
}

/** Things that sit side by side share one loop, so four buttons in a row don't get four. */
export function together(boxes, view, loose = 2.2) {
  const near = view.name === 'phone' ? 26 : 44;
  const groups = boxes.map((b) => ({ ...b, area: b.w * b.h }));
  for (let i = 0; i < groups.length; i++)
    for (let j = i + 1; j < groups.length; j++) {
      const [a, b] = [groups[i], groups[j]];
      const x = Math.min(a.x, b.x);
      const y = Math.min(a.y, b.y);
      const w = Math.max(a.x + a.w, b.x + b.w) - x;
      const h = Math.max(a.y + a.h, b.y + b.h) - y;
      const apart = Math.max(w - a.w - b.w, h - a.h - b.h);
      if (a.screen !== b.screen || apart > near || w * h > (a.area + b.area) * loose) continue;
      groups[i] = { ...a, x, y, w, h, area: a.area + b.area };
      groups.splice(j, 1);
      // The bigger loop may now reach others, so start again.
      i = -1;
      break;
    }
  return groups;
}

/** Two points about the same thing would hide each other's marks, so this says how far to move each along. */
export function markPlaces(rings, view) {
  const placed = [];
  return rings.map((r) => {
    const b = ringBox(r.box, view);
    const taken = placed.filter((p) => p.screen === r.screen && Math.hypot(p.x - b.x, p.y - b.y) < view.width * 0.05);
    placed.push({ ...b, screen: r.screen });
    return { ...r, along: taken.length };
  });
}
