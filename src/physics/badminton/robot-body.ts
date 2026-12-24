/**
 * What a player looks like: a sports robot in matte shells over dark joints. The whole body is one mesh that hangs
 * on stiff bones, so it's drawn in one go, shadows included.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  LatheGeometry,
  Matrix4,
  MeshStandardMaterial,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';

/** The bones. Each one's shape is modelled around its own joint, with the player looking along -Z. */
export const BONES = [
  'hips',
  'waist',
  'chest',
  'neck',
  'head',
  'thighL',
  'shinL',
  'footL',
  'thighR',
  'shinR',
  'footR',
  'upperL',
  'foreL',
  'handL',
  'upperR',
  'foreR',
  'racket',
] as const;
export type Bone = (typeof BONES)[number];

/** Sizes in metres. */
export const SIZE = {
  hip: 0.098,
  thigh: 0.43,
  shin: 0.42,
  /** From the ball of the foot to the ankle: back and up. */
  ankleBack: 0.118,
  ankleUp: 0.078,
  /** From the hips to the waist, and from there to the shoulders and neck. */
  waist: 0.115,
  shoulder: { x: 0.186, y: 0.375, z: 0.012 },
  neck: 0.436,
  upper: 0.29,
  fore: 0.265,
  /** From the middle of the strings down the handle to the wrist. */
  racket: 0.5,
};

interface Look {
  color: Color;
  rough: number;
  metal: number;
  glow?: number;
}

const m4 = new Matrix4();

/** Joins points that share a place, so shapes have no seam. */
function weld(g: BufferGeometry) {
  g.computeVertexNormals();
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const same = new Map<string, { n: Vector3; i: number }>();
  const key = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].map((x) => Math.round(x * 2e4)).join();
  const keys = Array.from({ length: p.count }, (_, i) => key(i));
  keys.forEach((k, i) => {
    const s = same.get(k) ?? { n: new Vector3(), i };
    s.n.x += n.getX(i);
    s.n.y += n.getY(i);
    s.n.z += n.getZ(i);
    same.set(k, s);
  });
  for (const s of same.values()) s.n.normalize();
  keys.forEach((k, i) => {
    const s = same.get(k)!;
    n.setXYZ(i, s.n.x, s.n.y, s.n.z);
    // Exactly the same place too, or light shines through the seam.
    p.setXYZ(i, p.getX(s.i), p.getY(s.i), p.getZ(s.i));
  });
  return g;
}

/** Bends every point of a shape. */
function shape(g: BufferGeometry, fn: (p: Vector3) => void) {
  const p = g.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    fn(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return weld(g);
}

/** Between a ball (k = 2) and a box with round corners (k = 4 and up). */
function pebble(hx: number, hy: number, hz: number, k: number, wide: number, tall: number) {
  return shape(new SphereGeometry(1, wide, tall), (p) => {
    const r = (Math.abs(p.x) ** k + Math.abs(p.y) ** k + Math.abs(p.z) ** k) ** (-1 / k);
    p.set(p.x * r * hx, p.y * r * hy, p.z * r * hz);
  });
}

/** Turned on a lathe: [radius, height] from bottom to top, then squashed to be deeper or flatter. */
function turned(points: [number, number][], around: number, sx = 1, sz = 1) {
  return new LatheGeometry(
    points.map(([r, y]) => new Vector2(r, y)),
    around,
  ).scale(sx, 1, sz);
}

/** A shell round a limb that hangs down from its joint, with rolled-in ends. */
function shell(profile: [number, number][], around: number, sx = 1, sz = 1) {
  const [r0, y0] = profile[0];
  const [r1, y1] = profile[profile.length - 1];
  return turned(
    [[r0 * 0.72, y0 + 0.006], [r0 * 0.93, y0 + 0.001], ...profile, [r1 * 0.93, y1 - 0.001], [r1 * 0.72, y1 - 0.006]],
    around,
    sx,
    sz,
  );
}

class Builder {
  private readonly list: { g: BufferGeometry; bone: number; look: Look }[] = [];

  add(bone: Bone, look: Look, g: BufferGeometry, x = 0, y = 0, z = 0, turn?: Matrix4) {
    if (turn) g.applyMatrix4(turn);
    g.translate(x, y, z);
    this.list.push({ g, bone: BONES.indexOf(bone), look });
  }

  build() {
    let points = 0;
    let corners = 0;
    for (const { g } of this.list) {
      points += g.getAttribute('position').count;
      corners += g.index ? g.index.count : g.getAttribute('position').count;
    }
    const position = new Float32Array(points * 3);
    const normal = new Float32Array(points * 3);
    const color = new Float32Array(points * 3);
    const surface = new Float32Array(points * 3);
    const skin = new Uint8Array(points * 4);
    const weight = new Float32Array(points * 4);
    const index = new Uint32Array(corners);
    let at = 0;
    let corner = 0;
    for (const { g, bone, look } of this.list) {
      const p = g.getAttribute('position');
      const n = g.getAttribute('normal');
      for (let i = 0; i < p.count; i++) {
        const o = at + i;
        position.set([p.getX(i), p.getY(i), p.getZ(i)], o * 3);
        normal.set([n.getX(i), n.getY(i), n.getZ(i)], o * 3);
        color.set([look.color.r, look.color.g, look.color.b], o * 3);
        surface.set([look.rough, look.metal, look.glow ?? 0], o * 3);
        skin[o * 4] = bone;
        weight[o * 4] = 1;
      }
      const count = g.index ? g.index.count : p.count;
      for (let i = 0; i < count; i++) index[corner++] = at + (g.index ? g.index.getX(i) : i);
      at += p.count;
      g.dispose();
    }
    const out = new BufferGeometry();
    out.setAttribute('position', new BufferAttribute(position, 3));
    out.setAttribute('normal', new BufferAttribute(normal, 3));
    out.setAttribute('color', new BufferAttribute(color, 3));
    out.setAttribute('surface', new BufferAttribute(surface, 3));
    out.setAttribute('skinIndex', new BufferAttribute(skin, 4));
    out.setAttribute('skinWeight', new BufferAttribute(weight, 4));
    out.setIndex(new BufferAttribute(index, 1));
    return out;
  }
}

const HEAD = { w: 0.096, h: 0.12 };

/** The racket, in the same shape as the one in racket.ts. The middle of the strings is at 0. */
function racket(b: Builder, frame: Look, carbon: Look, grip: Look, fine: number) {
  const ring = Array.from({ length: 40 }, (_, i) => {
    const a = (i / 40) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    return new Vector3(
      Math.sign(c) * Math.abs(c) ** 0.86 * (HEAD.w + 0.004),
      Math.sign(s) * Math.abs(s) ** 0.9 * (HEAD.h + 0.004),
      0,
    );
  });
  b.add(
    'racket',
    frame,
    new TubeGeometry(new CatmullRomCurve3(ring, true), fine ? 72 : 40, 0.0068, fine ? 7 : 5, true),
  );
  const rod = (r0: number, r1: number, long: number, y: number, look: Look, sides = 8) =>
    b.add('racket', look, new CylinderGeometry(r0, r1, long, sides), 0, y, 0);
  rod(0.0062, 0.0045, 0.034, -HEAD.h - 0.017, carbon);
  rod(0.0038, 0.0038, 0.2, -HEAD.h - 0.13, carbon);
  rod(0.0042, 0.0115, 0.045, -HEAD.h - 0.25, carbon);
  rod(0.0136, 0.0142, 0.165, -HEAD.h - 0.353, grip);
  rod(0.0158, 0.0162, 0.012, -HEAD.h - 0.44, carbon);
}

export function buildBody(accentColor: number, tier: number) {
  const fine = tier > 0 ? 1 : 0;
  /** Sides of a round thing. */
  const n = (many: number) => Math.max(8, Math.round(many * (fine ? 0.9 : 0.58)));
  const c = (hex: number | string) => new Color(hex);
  const white: Look = { color: c('#e8e7e2'), rough: 0.46, metal: 0 };
  const dark: Look = { color: c('#2a2d32'), rough: 0.5, metal: 0.45 };
  const black: Look = { color: c('#131416'), rough: 0.78, metal: 0 };
  const accent: Look = { color: c(accentColor), rough: 0.36, metal: 0.05 };
  const visor: Look = { color: c('#07080a'), rough: 0.05, metal: 0.25 };
  const eye: Look = { color: c('#5fd8ff'), rough: 0.3, metal: 0, glow: 2.2 };
  const sole: Look = { color: c('#f1efe9'), rough: 0.62, metal: 0 };
  const gum: Look = { color: c('#a8733d'), rough: 0.86, metal: 0 };
  const b = new Builder();
  const S = SIZE;
  const spin = (x: number, y: number, z: number) =>
    m4.clone().makeRotationX(x).multiply(m4.clone().makeRotationY(y)).multiply(m4.clone().makeRotationZ(z));

  // Hips: a dark block with a shell round it like shorts.
  b.add(
    'hips',
    white,
    shape(pebble(0.158, 0.088, 0.112, 2.9, n(30), n(18)), (p) => {
      // Cut up at the sides, so the legs have room.
      const side = Math.abs(p.x) / 0.158;
      if (p.y < 0) p.y *= 1 - 0.45 * side * side;
      p.x *= 1 + 0.05 * (p.y / 0.088);
    }),
    0,
    0.03,
    0.002,
  );
  b.add('hips', dark, pebble(0.128, 0.07, 0.092, 2.6, n(20), n(12)), 0, -0.022, 0);
  b.add(
    'hips',
    accent,
    turned(
      [
        [0.128, -0.006],
        [0.131, 0],
        [0.128, 0.006],
      ],
      n(30),
      1.12,
      0.79,
    ),
    0,
    0.106,
    0,
  );

  // Waist: soft dark rings.
  const rings: [number, number][] = [];
  for (let i = 0; i <= 12; i++) rings.push([0.099 + (i % 2 ? 0.006 : -0.002), -0.085 + i * 0.0145]);
  b.add('waist', dark, turned(rings, n(26), 1.1, 0.78));

  // Chest: broad at the shoulders, narrow at the waist, with the panels standing a little proud.
  const barrel = (k: number, grow: number) =>
    shape(pebble(0.176 + grow, 0.205 + grow, 0.118 + grow, k, n(36), n(26)), (p) => {
      const t = p.y / 0.205; // -1 to 1
      p.x *= 0.86 + 0.2 * t - 0.13 * Math.max(0, t) ** 3;
      p.z *= 0.97 + 0.06 * t - 0.26 * Math.max(0, t) ** 3;
      if (p.z > 0) p.z *= 0.93; // a flatter back
      p.z -= 0.012 * (1 - t * t); // chest out
    });
  b.add('chest', white, barrel(2.75, 0), 0, 0.225, 0);
  b.add('chest', dark, pebble(0.12, 0.05, 0.085, 2.4, n(20), n(10)), 0, 0.045, 0);
  // Stripes that follow the chest all the way round.
  const band = (y: number, h: number, look: Look, grow: number) => {
    // Follow the chest's own outline at this height.
    const at = (yy: number) => {
      const t = yy / 0.205;
      const flat = (1 - Math.abs(t) ** 2.75) ** (1 / 2.75);
      return {
        x: (0.176 + grow) * flat * (0.86 + 0.2 * t - 0.13 * Math.max(0, t) ** 3),
        z: (0.118 + grow) * flat * (0.97 + 0.06 * t - 0.26 * Math.max(0, t) ** 3),
        lean: -0.012 * (1 - t * t),
      };
    };
    const around = n(40);
    const pos: number[] = [];
    const idx: number[] = [];
    const rows = [-1, -0.8, 0.8, 1];
    rows.forEach((r, j) => {
      const o = at(y + (r * h) / 2);
      const inset = Math.abs(r) === 1 ? 0.004 : 0;
      for (let i = 0; i <= around; i++) {
        const a = (i / around) * Math.PI * 2;
        const [ca, sa] = [Math.cos(a), Math.sin(a)];
        const k = (Math.abs(ca) ** 2.75 + Math.abs(sa) ** 2.75) ** (-1 / 2.75);
        const z = sa * k * (o.z - inset);
        pos.push(ca * k * (o.x - inset), y + (r * h) / 2, z * (z > 0 ? 0.93 : 1) + o.lean);
        if (j && i) {
          const q = j * (around + 1) + i;
          idx.push(q, q - around - 2, q - 1, q, q - around - 1, q - around - 2);
        }
      }
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(idx);
    weld(g);
    b.add('chest', look, g, 0, 0.225, 0);
  };
  band(0.045, 0.03, accent, 0.0035);
  band(0.018, 0.006, dark, 0.002);
  // The spine: a dark inlay down the back, with a little pack at the top.
  b.add('chest', dark, pebble(0.03, 0.13, 0.02, 3, n(14), n(14)), 0, 0.2, 0.098);
  b.add('chest', dark, pebble(0.078, 0.052, 0.026, 3.4, n(20), n(12)), 0, 0.33, 0.082);
  b.add('chest', accent, pebble(0.05, 0.0065, 0.012, 3, n(14), n(8)), 0, 0.332, 0.1);
  // Collar.
  b.add(
    'chest',
    dark,
    turned(
      [
        [0.05, -0.02],
        [0.064, -0.012],
        [0.066, 0],
        [0.056, 0.012],
        [0.046, 0.014],
      ],
      n(22),
    ),
    0,
    0.432,
    0,
  );
  for (const s of [-1, 1])
    b.add(
      'chest',
      dark,
      pebble(0.046, 0.046, 0.046, 2, n(14), n(10)),
      s * (S.shoulder.x - 0.02),
      S.shoulder.y,
      S.shoulder.z,
    );

  // Neck and head.
  const rubber: [number, number][] = [];
  for (let i = 0; i <= 9; i++) rubber.push([0.045 - i * 0.0006 + (i % 2 ? 0.003 : 0), -0.03 + i * 0.012]);
  b.add('neck', dark, turned(rubber, n(18)));
  const skull = (grow: number, wide: number, tall: number) =>
    shape(pebble(0.09 + grow, 0.123 + grow, 0.11 + grow, 2.25, wide, tall), (p) => {
      const t = p.y / 0.123;
      const jaw = Math.max(0, -t) ** 1.8;
      p.x *= 1 - 0.2 * jaw;
      p.z *= 1 - 0.18 * jaw;
      if (p.z < 0) p.z -= 0.012 * jaw;
    });
  b.add('head', white, skull(0, n(34), n(26)), 0, 0.142, 0);
  {
    // The visor: a rounded patch that follows the front of the head, a hair above it, with its edge tucked in.
    const rows = fine ? 9 : 6;
    const round = n(44);
    const pos: number[] = [];
    const idx: number[] = [];
    const put = (a: number, y: number, grow: number) => {
      const k = 2.25;
      const [hx, hy, hz] = [0.09 + grow, 0.123 + grow, 0.11 + grow];
      const [x, z] = [Math.sin(a), Math.cos(a)];
      const r = ((1 - Math.abs(y / hy) ** k) / (Math.abs(x / hx) ** k + Math.abs(z / hz) ** k)) ** (1 / k);
      const jaw = Math.max(0, -y / 0.123) ** 1.8;
      pos.push(x * r * (1 - 0.2 * jaw), y, -z * r * (1 - 0.18 * jaw) - 0.012 * jaw);
    };
    put(0, 0.014, 0.0055);
    for (let j = 1; j <= rows; j++) {
      const r = j === rows ? 1.025 : j / (rows - 1);
      const grow = j === rows ? -0.004 : 0.0055 - 0.002 * r ** 6;
      for (let i = 0; i < round; i++) {
        const t = (i / round) * Math.PI * 2;
        const [c0, s0] = [Math.cos(t), Math.sin(t)];
        const k = (Math.abs(c0) ** 3.2 + Math.abs(s0) ** 3.2) ** (-1 / 3.2);
        put(c0 * k * r * 1.14, 0.014 + s0 * k * r * 0.056 - 0.01 * (c0 * k * r) ** 2 * (s0 < 0 ? -0.6 : 0.8), grow);
        const m = (i + 1) % round;
        if (j === 1) idx.push(0, 1 + i, 1 + m);
        else {
          const [q, w] = [1 + (j - 2) * round, 1 + (j - 1) * round];
          idx.push(q + i, w + i, w + m, q + i, w + m, q + m);
        }
      }
    }
    // Seen from the front this goes round the other way.
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(idx);
    b.add('head', visor, weld(g), 0, 0.142, 0);
  }
  for (const s of [-1, 1]) {
    b.add(
      'head',
      eye,
      pebble(0.0155, 0.021, 0.006, 2.4, n(14), n(10)),
      s * 0.034,
      0.156,
      -0.1115,
      spin(0, -s * 0.3, 0),
    );
    // Ears.
    b.add(
      'head',
      dark,
      turned(
        [
          [0, -0.007],
          [0.026, -0.007],
          [0.029, 0],
          [0.026, 0.007],
          [0, 0.008],
        ],
        n(18),
      ),
      s * 0.0865,
      0.15,
      0.012,
      spin(0, 0, -s * (Math.PI / 2)),
    );
    b.add(
      'head',
      accent,
      turned(
        [
          [0, 0],
          [0.0155, 0],
          [0.0165, 0.003],
          [0.013, 0.006],
          [0, 0.0065],
        ],
        n(16),
      ),
      s * 0.0925,
      0.15,
      0.012,
      spin(0, 0, -s * (Math.PI / 2)),
    );
  }
  // A stripe over the top, so the back of the head has something too.
  {
    const pts = Array.from({ length: 13 }, (_, i) => {
      const a = mixAngle(-0.35, 2.35, i / 12);
      return new Vector3(0, 0.142 + Math.cos(a) * 0.1235, Math.sin(a) * 0.1105);
    });
    const g = new TubeGeometry(new CatmullRomCurve3(pts), n(26), 0.006, 6);
    g.scale(2.1, 1, 1);
    b.add('head', accent, weld(g));
  }

  // Legs.
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? -1 : 1;
    const thigh = `thigh${side}` as Bone;
    const shin = `shin${side}` as Bone;
    const foot = `foot${side}` as Bone;
    b.add(thigh, dark, pebble(0.07, 0.07, 0.07, 2, n(20), n(14)));
    b.add(
      thigh,
      dark,
      turned(
        [
          [0.044, -0.4],
          [0.048, -0.3],
          [0.056, -0.05],
        ],
        n(14),
      ),
    );
    b.add(
      thigh,
      white,
      shape(
        shell(
          [
            [0.052, -0.355],
            [0.0575, -0.33],
            [0.066, -0.25],
            [0.0745, -0.16],
            [0.079, -0.09],
            [0.077, -0.05],
          ],
          n(24),
          1,
          1.06,
        ),
        (p) => {
          // The outside goes up higher than the inside.
          if (p.y > -0.12) p.y += 0.035 * Math.max(0, (p.x * s) / 0.08) * ((p.y + 0.12) / 0.07);
          p.z -= 0.007;
        },
      ),
    );
    b.add(thigh, dark, pebble(0.047, 0.047, 0.05, 2, n(18), n(12)), 0, -S.thigh, 0);
    b.add(shin, accent, pebble(0.039, 0.05, 0.024, 2.6, n(18), n(12)), 0, 0.004, -0.043);
    b.add(
      shin,
      dark,
      turned(
        [
          [0.03, -0.4],
          [0.034, -0.3],
          [0.04, -0.04],
        ],
        n(12),
      ),
    );
    b.add(
      shin,
      white,
      shape(
        shell(
          [
            [0.0375, -0.345],
            [0.0405, -0.31],
            [0.05, -0.22],
            [0.0575, -0.14],
            [0.055, -0.08],
            [0.0495, -0.055],
          ],
          n(24),
          0.95,
          1.06,
        ),
        (p) => {
          // A calf at the back, a straight front.
          const t = Math.max(0, 1 - Math.abs(p.y + 0.15) / 0.13);
          if (p.z > 0) p.z *= 1 + 0.28 * t;
          else p.z *= 0.95;
        },
      ),
    );
    b.add(shin, dark, pebble(0.034, 0.034, 0.036, 2, n(14), n(10)), 0, -S.shin, 0);

    // A court shoe, modelled round the ankle. The ball of the foot is ahead of it and below.
    const outline = (z: number) => {
      // Half width along the shoe, from the toe (-0.205) to the heel (0.075).
      const t = (z + 0.205) / 0.28;
      const toe = Math.sqrt(Math.max(0, 1 - (1 - Math.min(1, t / 0.28)) ** 2));
      const heel = Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.86) / 0.14) ** 2));
      return (0.05 - 0.012 * Math.max(0, Math.min(1, (t - 0.35) / 0.35))) * toe * heel;
    };
    const slab = (low: number, high: number, grow: number, look: Look) => {
      const rows = n(26);
      const pos: number[] = [];
      const idx: number[] = [];
      const loop: Vector2[] = [];
      for (let i = 0; i <= rows; i++)
        loop.push(
          new Vector2(
            outline(-0.205 + (0.28 * i) / rows) + (i && i < rows ? grow : 0),
            -0.205 - grow + ((0.28 + 2 * grow) * i) / rows,
          ),
        );
      const full = [
        ...loop.map((p) => [p.x, p.y]),
        ...loop
          .slice(1, -1)
          .reverse()
          .map((p) => [-p.x, p.y]),
      ];
      const m = full.length;
      const levels: [number, number][] = [
        [low, 0.94],
        [low + 0.003, 1],
        [high - 0.003, 1],
        [high, 0.95],
      ];
      const spring = (z: number) => 0.012 * Math.max(0, (-0.13 - z) / 0.075) ** 2; // toes curl up
      for (const [y, k] of levels)
        for (const [x, z] of full) pos.push(x * k, y + spring(z), (z + 0.065) * (k === 1 ? 1 : 0.98) - 0.065);
      for (let j = 0; j < 3; j++)
        for (let i = 0; i < m; i++) {
          const [a, c2] = [j * m + i, j * m + ((i + 1) % m)];
          idx.push(a, a + m, c2, c2, a + m, c2 + m);
        }
      const base = pos.length / 3;
      pos.push(0, low, -0.065, 0, high, -0.065);
      for (let i = 0; i < m; i++) {
        idx.push(base, i, (i + 1) % m);
        idx.push(base + 1, 3 * m + ((i + 1) % m), 3 * m + i);
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      b.add(foot, look, g);
    };
    slab(-S.ankleUp, -S.ankleUp + 0.009, 0, gum);
    slab(-S.ankleUp + 0.009, -S.ankleUp + 0.026, 0.0035, sole);
    b.add(
      foot,
      accent,
      shape(new SphereGeometry(1, n(26), n(18)), (p) => {
        const z = -0.065 + p.z * 0.139;
        const w = Math.max(0.004, outline(Math.max(-0.2045, Math.min(0.0745, z))));
        const t = (z + 0.205) / 0.28;
        const tall = 0.034 + 0.05 * Math.max(0, Math.min(1, (t - 0.25) / 0.5)) ** 1.3;
        const flat = Math.sqrt(p.x * p.x + p.y * p.y) || 1;
        p.set(
          (p.x / flat) * Math.sqrt(flat) * w * 0.985,
          -S.ankleUp + 0.02 + Math.max(0, p.y / flat) * flat ** 0.8 * tall,
          z,
        );
      }),
    );
    b.add(foot, white, pebble(0.027, 0.01, 0.036, 2.6, n(14), n(8)), 0, -0.024, -0.088, spin(-0.5, 0, 0)); // tongue and laces
    b.add(
      foot,
      dark,
      turned(
        [
          [0.041, -0.02],
          [0.0445, -0.004],
          [0.042, 0.012],
          [0.035, 0.018],
        ],
        n(18),
        0.9,
        1.08,
      ),
      0,
      -0.002,
      0.004,
    );
    b.add(foot, white, pebble(0.032, 0.02, 0.012, 2.6, n(14), n(8)), 0, -0.032, 0.066);
  }

  // Arms.
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? -1 : 1;
    const upper = `upper${side}` as Bone;
    const fore = `fore${side}` as Bone;
    b.add(
      upper,
      accent,
      shape(pebble(0.058, 0.066, 0.062, 2.5, n(24), n(18)), (p) => {
        // A cap: longer on the outside, cut short at the armpit.
        const out = (p.x * s) / 0.058;
        if (p.y < 0) p.y *= 0.72 + 0.4 * out;
        p.x += s * (0.008 + 0.006 * Math.max(0, p.y / 0.066));
      }),
      0,
      0.002,
      0,
    );
    b.add(
      upper,
      dark,
      turned(
        [
          [0.043, -0.072],
          [0.05, -0.058],
          [0.052, -0.03],
        ],
        n(20),
      ),
    );
    b.add(
      upper,
      dark,
      turned(
        [
          [0.03, -0.27],
          [0.033, -0.16],
          [0.038, -0.03],
        ],
        n(12),
      ),
    );
    b.add(
      upper,
      white,
      shell(
        [
          [0.0375, -0.235],
          [0.0405, -0.21],
          [0.046, -0.15],
          [0.0475, -0.105],
          [0.0455, -0.076],
        ],
        n(20),
      ),
    );
    b.add(upper, dark, pebble(0.037, 0.037, 0.037, 2, n(16), n(12)), 0, -S.upper, 0);
    b.add(
      fore,
      dark,
      turned(
        [
          [0.0215, -0.262],
          [0.025, -0.15],
          [0.029, -0.03],
        ],
        n(12),
      ),
    );
    b.add(
      fore,
      white,
      shell(
        [
          [0.0285, -0.205],
          [0.032, -0.18],
          [0.04, -0.11],
          [0.0425, -0.07],
          [0.0385, -0.042],
        ],
        n(20),
      ),
    );
    b.add(
      fore,
      accent,
      turned(
        [
          [0.0275, -0.0075],
          [0.0305, -0.004],
          [0.0305, 0.004],
          [0.0275, 0.0075],
        ],
        n(18),
      ),
      0,
      -0.2235,
      0,
    );
    b.add(fore, dark, pebble(0.026, 0.026, 0.026, 2, n(12), n(10)), 0, -S.fore, 0);
  }
  // The free hand: a mitt with fingers, hanging from the wrist, palm to the body.
  const finger = (bone: Bone, x: number, y: number, z: number, long: number, turn: Matrix4, r = 0.0088) =>
    b.add(bone, dark, new CapsuleGeometry(r, long, 3, n(8)), x, y, z, turn);
  b.add('handL', dark, pebble(0.018, 0.042, 0.036, 2.8, n(16), n(12)), 0, -0.05, 0);
  b.add('handL', white, pebble(0.008, 0.03, 0.028, 2.8, n(14), n(10)), -0.0145, -0.048, 0);
  for (let i = 0; i < 4; i++)
    finger(
      'handL',
      0.004 + (i === 0 ? 0.003 : 0),
      -0.108 + Math.abs(i - 1.3) * 0.004,
      -0.027 + i * 0.018,
      0.034,
      spin(0, 0, 0.22),
    );
  finger('handL', 0.01, -0.062, -0.043, 0.03, spin(0.75, 0, 0.25), 0.0095);
  // The racket hand is wrapped round the grip.
  b.add('racket', dark, pebble(0.026, 0.045, 0.03, 2.8, n(18), n(12)), 0, -S.racket + 0.042, 0.01);
  b.add('racket', white, pebble(0.017, 0.033, 0.01, 2.8, n(14), n(10)), 0.0, -S.racket + 0.042, 0.038);
  for (let i = 0; i < 4; i++) {
    const g = new TorusGeometry(0.0225, 0.0088, n(8), n(12), Math.PI * 1.45);
    b.add('racket', dark, g, 0, -S.racket + 0.012 + i * 0.0195, 0, spin(Math.PI / 2, 0, -0.5));
  }
  finger('racket', -0.014, -S.racket + 0.083, -0.019, 0.034, spin(0.15, 0, 0.35), 0.0095);
  b.add('racket', dark, pebble(0.024, 0.026, 0.024, 2, n(12), n(10)), 0, -S.racket, 0);
  racket(b, { ...accent, rough: 0.2, metal: 0.25 }, { color: c('#1b1d20'), rough: 0.3, metal: 0.4 }, black, fine);
  return b.build();
}

const mixAngle = (a: number, b: number, t: number) => a + (b - a) * t;

/** One material for the whole robot. Each point says how rough, how metallic and how bright it is. */
export function bodyMaterial() {
  const glow = { value: 1 };
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.eyes = glow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 surface;\nvarying vec3 vSurface;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = surface;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurface;\nuniform float eyes;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vSurface.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vSurface.y;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vSurface.z * eyes;',
      );
  };
  material.customProgramCacheKey = () => 'badminton-robot';
  return { material, glow };
}

/** The strings: a see-through sheet, so they're on their own. */
export function stringBed() {
  const outline = new Shape();
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const [x, y] = [Math.cos(a), Math.sin(a)];
    const px = Math.sign(x) * Math.abs(x) ** 0.86 * HEAD.w;
    const py = Math.sign(y) * Math.abs(y) ** 0.9 * HEAD.h;
    if (i) outline.lineTo(px, py);
    else outline.moveTo(px, py);
  }
  const geometry = new ShapeGeometry(outline);
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 0.25 + 0.5, uv.getY(i) / 0.25 + 0.5);
  let map: CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const g = canvas.getContext('2d')!;
    g.strokeStyle = '#f4f3ea';
    g.lineWidth = 1.5;
    for (let i = 0; i <= 22; i++) {
      const p = (i / 22) * 256;
      g.beginPath();
      g.moveTo(p, 0);
      g.lineTo(p, 256);
      g.moveTo(0, p);
      g.lineTo(256, p);
      g.stroke();
    }
    map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
  }
  const material = new MeshStandardMaterial({
    map,
    transparent: true,
    side: DoubleSide,
    roughness: 0.4,
    depthWrite: false,
  });
  return {
    geometry,
    material,
    dispose() {
      geometry.dispose();
      material.dispose();
      map?.dispose();
    },
  };
}
