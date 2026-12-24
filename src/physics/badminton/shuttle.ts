/** The shuttlecock: sixteen feathers, two rings of thread and a cork. Its cork points along +z. */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SHUTTLE } from './shot';

/** The end of the feathers, behind the balance point, and how wide they open. */
export const RIM = { z: SHUTTLE.tip - 0.085, r: 0.0325 };
const NECK = { z: SHUTTLE.tip - 0.025, r: 0.0112 };
const FEATHERS = 16;

/** Barbs, faint, so the feathers aren't flat white. */
function barbs() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f7f6f2';
  g.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 100; i++) {
    g.strokeStyle = i % 2 ? 'rgba(120,120,125,0.16)' : 'rgba(255,255,255,0.5)';
    g.lineWidth = 1;
    const y = i * 1.6 - 16;
    g.beginPath();
    g.moveTo(32, y + 14);
    g.lineTo(0, y);
    g.moveTo(32, y + 14);
    g.lineTo(64, y);
    g.stroke();
  }
  g.fillStyle = 'rgba(214,205,182,0.9)';
  g.fillRect(30.5, 0, 3, 128);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** One vane: it follows the cone round, and one edge lies under its neighbour. */
function vane(turn: number) {
  const along = 7;
  const across = 4;
  const at: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= along; i++) {
    const t = i / along;
    const k = 0.4 + 0.6 * t; // The bottom of the feather is bare.
    // Pointed at the bottom, broad, then rounded off at the top.
    const wide =
      0.0082 * Math.min(1, 0.35 + 1.5 * t) * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.72) / 0.28) ** 2.6) + 0.06);
    for (let j = 0; j <= across; j++) {
      const s = (j / across) * 2 - 1;
      const r = NECK.r + (RIM.r - NECK.r) * k;
      const a = turn + (s * wide) / r;
      const lift = r + s * 0.0013 - 0.0008 * s * s;
      const z = NECK.z + (RIM.z - NECK.z) * k + Math.abs(s) * 0.0012;
      at.push(Math.cos(a) * lift, Math.sin(a) * lift, z);
      uv.push(j / across, 1 - t);
      if (i < along && j < across) {
        const p = i * (across + 1) + j;
        index.push(p, p + across + 1, p + 1, p + 1, p + across + 1, p + across + 2);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function shuttleModel() {
  const vanes: BufferGeometry[] = [];
  const bits: BufferGeometry[] = [];
  const m = new Matrix4();
  const up = new Vector3(0, 1, 0);
  const a = new Vector3();
  const b = new Vector3();
  for (let i = 0; i < FEATHERS; i++) {
    const turn = (i / FEATHERS) * Math.PI * 2;
    vanes.push(vane(turn));
    a.set(Math.cos(turn) * NECK.r * 0.92, Math.sin(turn) * NECK.r * 0.92, NECK.z + 0.003);
    b.set(Math.cos(turn) * RIM.r * 0.97, Math.sin(turn) * RIM.r * 0.97, RIM.z + 0.002);
    const long = a.distanceTo(b);
    const shaft = new CylinderGeometry(0.0004, 0.0009, long, 5, 1, true);
    shaft.translate(0, long / 2, 0);
    const way = b.clone().sub(a).normalize();
    m.makeRotationAxis(new Vector3().crossVectors(up, way).normalize(), Math.acos(up.dot(way)));
    m.setPosition(a);
    bits.push(shaft.applyMatrix4(m));
  }
  for (const k of [0.2, 0.36]) {
    const ring = new TorusGeometry((NECK.r + (RIM.r - NECK.r) * k) * 0.97, 0.00065, 5, 40);
    ring.translate(0, 0, NECK.z + (RIM.z - NECK.z) * k);
    bits.push(ring);
  }
  // The cork, turned like a chess piece: a ball end, then straight sides.
  const outline: Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = (i / 12) * (Math.PI / 2);
    outline.push(new Vector2(Math.sin(t) * 0.0128, -Math.cos(t) * 0.0128));
  }
  outline.push(
    new Vector2(0.0131, 0.006),
    new Vector2(0.0129, 0.0122),
    new Vector2(0.011, 0.0126),
    new Vector2(0, 0.0126),
  );
  const cork = new LatheGeometry(outline, 28);
  // The lathe turns round y with the ball end down; lay it along z, ball end first.
  cork.rotateX(-Math.PI / 2);
  cork.translate(0, 0, SHUTTLE.tip - 0.0128);
  // The coloured band is painted on by position.
  const p = cork.getAttribute('position') as BufferAttribute;
  const colors = new Float32Array(p.count * 3);
  const white = new Color('#f2eee4');
  const green = new Color('#1f8a5b');
  for (let i = 0; i < p.count; i++) {
    const c = p.getZ(i) < SHUTTLE.tip - 0.0186 ? green : white;
    c.toArray(colors, i * 3);
  }
  cork.setAttribute('color', new BufferAttribute(colors, 3));

  const map = barbs();
  const feather = new MeshStandardMaterial({
    map,
    side: DoubleSide,
    roughness: 0.62,
    emissive: '#ffffff',
    emissiveIntensity: 0.07,
  });
  const bone = new MeshStandardMaterial({ color: '#efe6cf', roughness: 0.5 });
  const leather = new MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
  const parts = [
    { g: mergeGeometries(vanes), m: feather },
    { g: mergeGeometries(bits), m: bone },
    { g: cork, m: leather },
  ];
  for (const g of [...vanes, ...bits]) g.dispose();
  return {
    /** Another one, sharing everything. */
    make() {
      const group = new Group();
      for (const part of parts) {
        const mesh = new Mesh(part.g, part.m);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
      return group;
    },
    dispose() {
      for (const part of parts) {
        part.g.dispose();
        part.m.dispose();
      }
      map.dispose();
    },
  };
}
