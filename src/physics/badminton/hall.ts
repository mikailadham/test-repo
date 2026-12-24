/** A quiet sports hall: the court, the net, and what stands around it. All in real sizes, in metres. */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PMREMGenerator,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  type Material,
  type Texture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mix, random } from '../engine/noise';
import type { Stage } from '../engine/stage';
import { NET, tape } from './shot';

export const HALL = { half: 7.6, back: -11.2, front: 13.5, tall: 10.4 };
export const COURT = { half: 3.05, long: 6.7 };

function corners(w: number, h: number, dark = 0.5, reach = 1.5) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const px = g.createImageData(128, 128);
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 128; x++) {
      const dx = (Math.min(x, 127 - x) / 127) * w;
      const dy = (Math.min(y, 127 - y) / 127) * h;
      const v = (1 - dark * Math.exp(-dx / reach)) * (1 - dark * Math.exp(-dy / reach)) * 255;
      px.data.set([v, v, v, 255], (y * 128 + x) * 4);
    }
  g.putImageData(px, 0, 0);
  const t = new CanvasTexture(c);
  t.channel = 1;
  return t;
}
function sheet(w: number, h: number) {
  const g = new PlaneGeometry(w, h);
  const uv = g.getAttribute('uv') as BufferAttribute;
  g.setAttribute('uv1', uv.clone());
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h);
  return g;
}

/** The knots of the net, as a see-through picture that repeats. */
function mesh18() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#241c17';
  g.lineWidth = 7;
  for (let i = 0; i <= 4; i++) {
    const p = i * 32;
    g.beginPath();
    g.moveTo(p, 0);
    g.lineTo(p, 128);
    g.moveTo(0, p);
    g.lineTo(128, p);
    g.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function buildHall(stage: Stage) {
  const scene = new Scene();
  scene.background = new Color('#20262a');
  const low = stage.tier === 0;
  const trash: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => (trash.push(x), x);
  const put = (g: BufferGeometry, m: Material, x = 0, y = 0, z = 0, parent: Group | Scene = scene) => {
    const o = new Mesh(keep(g), m);
    o.position.set(x, y, z);
    o.receiveShadow = true;
    parent.add(o);
    return o;
  };
  const { half, back, front, tall } = HALL;
  const deep = front - back;
  const middle = (front + back) / 2;
  const mat = (color: string, roughness = 0.6, metalness = 0) =>
    keep(new MeshStandardMaterial({ color, roughness, metalness }));
  const steel = mat('#8d969b', 0.42, 0.75);
  const dark = mat('#23282c', 0.5, 0.4);

  // The wooden floor, and the green mat on top of it.
  const floor = put(
    sheet(half * 2, deep),
    keep(
      new MeshStandardMaterial({
        map: stage.texture('planks-color', 0.42),
        normalMap: stage.texture('planks-normal', 0.42),
        roughnessMap: stage.texture('planks-arm', 0.42),
        color: '#f0cfa6',
        roughness: 0.46,
        aoMap: keep(corners(half * 2, deep)),
      }),
    ),
    0,
    0,
    middle,
  );
  floor.rotation.x = -Math.PI / 2;
  const matW = 8.1;
  const matL = 15.4;
  const vinyl = put(
    sheet(matW, matL),
    keep(
      new MeshStandardMaterial({
        color: '#1f7a50',
        roughness: 0.58,
        normalMap: stage.texture('plaster-normal', 3),
        normalScale: new Vector2(0.25, 0.25),
      }),
    ),
    0,
    0.004,
    0,
  );
  vinyl.rotation.x = -Math.PI / 2;
  // Joins between the rolls of vinyl.
  const join = mat('#17603f', 0.8);
  for (const x of [-1.35, 1.35]) put(new BoxGeometry(0.006, 0.002, matL), join, x, 0.0042, 0);

  // Every line is 40 mm wide, measured to its outer edge.
  const lines: BufferGeometry[] = [];
  const line = (w: number, l: number, x: number, z: number) => {
    const g = new PlaneGeometry(w, l);
    g.rotateX(-Math.PI / 2);
    g.translate(x, 0, z);
    lines.push(g);
  };
  const T = 0.04;
  const { half: cw, long: cl } = COURT;
  for (const s of [-1, 1]) {
    line(T, cl * 2, s * (cw - T / 2), 0); // doubles sideline
    line(T, cl * 2, s * (2.59 - T / 2), 0); // singles sideline
    line(cw * 2, T, 0, s * (cl - T / 2)); // back
    line(cw * 2, T, 0, s * (cl - 0.76 - T / 2)); // doubles long service line
    line(cw * 2, T, 0, s * (1.98 + T / 2)); // short service line
    line(T, cl - 1.98, 0, s * ((cl + 1.98) / 2)); // centre line
  }
  const paint = put(mergeGeometries(lines), mat('#f2f4ef', 0.5), 0, 0.0062, 0);
  for (const g of lines) g.dispose();
  paint.receiveShadow = true;

  // Brick walls: painted dark low down, so you can see the shuttlecock, and pale above.
  const LOW = 3.3;
  const brick = (w: number, h: number, color: string) =>
    keep(
      new MeshStandardMaterial({
        map: stage.texture('brick-color', 0.5),
        normalMap: stage.texture('brick-normal', 0.5),
        normalScale: new Vector2(0.28, 0.28),
        color,
        roughness: 0.75,
        aoMap: keep(corners(w, h, 0.42, 1.8)),
      }),
    );
  const wall = (w: number, x: number, z: number, turn: number) => {
    const g = new Group();
    g.position.set(x, 0, z);
    g.rotation.y = turn;
    scene.add(g);
    put(sheet(w, LOW), brick(w, LOW * 2, '#3d7683'), 0, LOW / 2, 0, g);
    put(sheet(w, tall - LOW), brick(w, (tall - LOW) * 2, '#e6e4d9'), 0, (tall + LOW) / 2, 0, g);
    put(new BoxGeometry(w, 0.07, 0.03), mat('#e2dfd4', 0.5), 0, LOW, 0.012, g);
    put(new BoxGeometry(w, 0.14, 0.025), mat('#1d2529', 0.6), 0, 0.07, 0.012, g);
    return g;
  };
  wall(half * 2, 0, back, 0);
  const left = wall(deep, -half, middle, Math.PI / 2);
  const right = wall(deep, half, middle, -Math.PI / 2);

  // High windows down one side.
  const day = keep(new MeshBasicMaterial({ color: new Color(1.35, 1.6, 1.8) }));
  const frameM = mat('#dcdcd4', 0.5);
  for (let i = 0; i < 6; i++) {
    const x = -deep / 2 + 2.6 + i * 3.9;
    put(new PlaneGeometry(2.7, 1.5), day, x, 7.4, 0.02, left);
    for (const k of [-1.35, -0.45, 0.45, 1.35]) put(new BoxGeometry(0.06, 1.56, 0.08), frameM, x + k, 7.4, 0.03, left);
    for (const k of [-0.75, 0.75]) put(new BoxGeometry(2.76, 0.07, 0.09), frameM, x, 7.4 + k, 0.03, left);
  }

  // Wall bars, for climbing.
  const bars: BufferGeometry[] = [];
  const bit = (g: BufferGeometry, x: number, y: number, z: number) => bars.push(g.translate(x, y, z));
  for (const start of [-3.4, -0.9, 1.6]) {
    for (const s of [0, 1.15, 2.3]) bit(new BoxGeometry(0.05, 2.7, 0.13), start + s, 1.5, 0.09);
    for (let k = 0; k < 15; k++) {
      const g = new CylinderGeometry(0.019, 0.019, 2.3, 8);
      g.rotateZ(Math.PI / 2);
      bit(g, start + 1.15, 0.32 + k * 0.17, 0.14);
    }
  }
  const oak = keep(new MeshStandardMaterial({ map: stage.texture('wood-color', 2), color: '#e0bd8d', roughness: 0.5 }));
  put(mergeGeometries(bars.map((g) => (g.index ? g.toNonIndexed() : g))), oak, 0, 0, 0, right).castShadow = !low;

  // Doors, a bench, crash mats and a trolley for shuttlecock tubes.
  const doors = new Group();
  doors.position.set(4.7, 0, back + 0.02);
  scene.add(doors);
  put(new BoxGeometry(2.14, 2.3, 0.08), mat('#d9d6cb', 0.5), 0, 1.15, 0, doors);
  for (const s of [-1, 1]) {
    put(new BoxGeometry(0.98, 2.2, 0.05), mat('#b5652f', 0.45), s * 0.5, 1.1, 0.04, doors);
    put(new BoxGeometry(0.22, 0.62, 0.01), dark, s * 0.28, 1.5, 0.068, doors);
    put(new BoxGeometry(0.03, 0.24, 0.05), steel, s * 0.07, 1.05, 0.09, doors);
  }
  const bench = new Group();
  bench.position.set(-half + 0.55, 0, -1.6);
  scene.add(bench);
  put(new BoxGeometry(0.3, 0.05, 3.6), oak, 0, 0.43, 0, bench).castShadow = true;
  for (const z of [-1.4, 0, 1.4]) put(new BoxGeometry(0.26, 0.4, 0.05), dark, 0, 0.2, z, bench).castShadow = true;
  const mats = new Group();
  mats.position.set(-5.6, 0, back + 1.15);
  scene.add(mats);
  const r = random(3);
  for (let i = 0; i < 4; i++) {
    const m = put(
      new BoxGeometry(2.6, 0.28, 1.6),
      mat(i % 2 ? '#2c62a5' : '#28589a', 0.62),
      (r() - 0.5) * 0.08,
      0.14 + i * 0.285,
      (r() - 0.5) * 0.06,
      mats,
    );
    m.rotation.y = (r() - 0.5) * 0.05;
    m.castShadow = true;
  }

  // The roof: steel beams, ribbed sheets and rows of lamps.
  const ribs = document.createElement('canvas');
  ribs.width = 64;
  ribs.height = 8;
  const g2 = ribs.getContext('2d')!;
  const shade = g2.createLinearGradient(0, 0, 64, 0);
  shade.addColorStop(0, '#6a7275');
  shade.addColorStop(0.42, '#7d8689');
  shade.addColorStop(0.5, '#43494c');
  shade.addColorStop(0.92, '#525a5d');
  shade.addColorStop(1, '#6a7275');
  g2.fillStyle = shade;
  g2.fillRect(0, 0, 64, 8);
  const ribMap = keep(new CanvasTexture(ribs));
  ribMap.colorSpace = SRGBColorSpace;
  ribMap.wrapS = ribMap.wrapT = RepeatWrapping;
  ribMap.repeat.set(4, 1);
  const roof = put(
    sheet(half * 2, deep),
    keep(new MeshStandardMaterial({ map: ribMap, roughness: 0.7, aoMap: keep(corners(half * 2, deep, 0.4, 2.5)) })),
    0,
    tall,
    middle,
  );
  roof.rotation.x = Math.PI / 2;
  const truss: BufferGeometry[] = [];
  const beam = (a: Vector3, b: Vector3, thick: number) => {
    const g = new CylinderGeometry(thick, thick, a.distanceTo(b), 6);
    const m = new Matrix4().lookAt(a, b, new Vector3(0, 0.01, 1).normalize());
    g.rotateX(Math.PI / 2);
    g.applyMatrix4(m);
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    truss.push(g);
  };
  for (let z = back + 1.5; z < front; z += 4.2) {
    beam(new Vector3(-half, tall - 0.12, z), new Vector3(half, tall - 0.12, z), 0.05);
    beam(new Vector3(-half, tall - 0.82, z), new Vector3(half, tall - 0.82, z), 0.05);
    const n = 12;
    for (let i = 0; i < n; i++) {
      const x0 = mix(-half, half, i / n);
      const x1 = mix(-half, half, (i + 1) / n);
      beam(new Vector3(x0, tall - (i % 2 ? 0.12 : 0.82), z), new Vector3(x1, tall - (i % 2 ? 0.82 : 0.12), z), 0.026);
    }
  }
  put(mergeGeometries(truss), mat('#c9cdca', 0.5, 0.2));
  for (const g of truss) g.dispose();
  const lampGlow = keep(new MeshBasicMaterial({ color: new Color(6.5, 6.7, 6.4) }));
  for (const x of [-4.6, 0, 4.6])
    for (let z = back + 3.6; z < front; z += 4.2) {
      put(new BoxGeometry(0.5, 0.09, 2.1), dark, x, tall - 0.98, z);
      const lit = put(new PlaneGeometry(0.42, 2.0), lampGlow, x, tall - 1.03, z);
      lit.rotation.x = Math.PI / 2;
    }

  // The net: two posts with weights, a white tape, and a mesh that can swing.
  const posts = new Group();
  scene.add(posts);
  for (const s of [-1, 1]) {
    const x = s * (NET.half + 0.02);
    put(new CylinderGeometry(0.02, 0.02, NET.posts + 0.01, 18), dark, x, NET.posts / 2, 0, posts).castShadow = true;
    put(new CylinderGeometry(0.024, 0.024, 0.03, 18), steel, x, NET.posts, 0, posts);
    put(new BoxGeometry(0.34, 0.12, 0.5), mat('#c9341f', 0.5), x + s * 0.2, 0.1, 0, posts).castShadow = true;
    for (const z of [-0.18, 0.18]) {
      const wheel = put(new CylinderGeometry(0.05, 0.05, 0.03, 16), dark, x + s * 0.38, 0.05, z, posts);
      wheel.rotation.z = Math.PI / 2;
    }
  }
  const NU = 25;
  const NV = 4;
  /** Where each knot of the simulated net hangs when nothing touches it. Row 0 is the tape. */
  const rest: Vector3[] = [];
  for (let j = 0; j < NV; j++)
    for (let i = 0; i < NU; i++) {
      const x = mix(-NET.half, NET.half, i / (NU - 1));
      rest.push(new Vector3(x, tape(x) - 0.037 - (j / (NV - 1)) * 0.72, 0));
    }
  const netG = new BufferGeometry();
  const netAt = new Float32Array(rest.length * 3);
  const netUv: number[] = [];
  const netIndex: number[] = [];
  rest.forEach((p, k) => {
    p.toArray(netAt, k * 3);
    netUv.push((p.x / 0.076) * 1, (Math.floor(k / NU) / (NV - 1)) * (0.72 / 0.076));
  });
  for (let j = 0; j < NV - 1; j++)
    for (let i = 0; i < NU - 1; i++) {
      const a = j * NU + i;
      netIndex.push(a, a + NU, a + 1, a + 1, a + NU, a + NU + 1);
    }
  netG.setAttribute('position', new BufferAttribute(netAt, 3));
  netG.setAttribute('uv', new Float32BufferAttribute(netUv, 2));
  netG.setIndex(netIndex);
  netG.computeVertexNormals();
  const netM = keep(
    new MeshStandardMaterial({
      map: keep(mesh18()),
      transparent: true,
      side: DoubleSide,
      roughness: 0.9,
      depthWrite: false,
    }),
  );
  const net = put(netG, netM);
  net.frustumCulled = false;
  net.renderOrder = 1;
  // The tape is a flat tube folded over the top cord.
  const tapeG = new BufferGeometry();
  const tapeAt = new Float32Array(NU * 4 * 3);
  const tapeIndex: number[] = [];
  for (let i = 0; i < NU - 1; i++)
    for (let k = 0; k < 4; k++) {
      const a = i * 4 + k;
      const b = i * 4 + ((k + 1) % 4);
      tapeIndex.push(a, b, a + 4, b, b + 4, a + 4);
    }
  tapeG.setAttribute('position', new BufferAttribute(tapeAt, 3));
  tapeG.setIndex(tapeIndex);
  const tapeM = keep(new MeshStandardMaterial({ color: '#f1f0ea', roughness: 0.7, side: DoubleSide }));
  const band = put(tapeG, tapeM);
  band.castShadow = true;
  band.frustumCulled = false;

  /** Moves the net to where its knots are. */
  function drape(at: ArrayLike<number>) {
    for (let k = 0; k < netAt.length; k++) netAt[k] = at[k];
    netG.getAttribute('position').needsUpdate = true;
    for (let i = 0; i < NU; i++) {
      const k = i * 3;
      const [x, y, z] = [at[k], at[k + 1], at[k + 2]];
      const top = y + 0.037;
      tapeAt.set(
        [x, top, z - 0.004, x, top, z + 0.004, x, top - 0.075, z + 0.0055, x, top - 0.075, z - 0.0055],
        i * 12,
      );
    }
    tapeG.getAttribute('position').needsUpdate = true;
    tapeG.computeVertexNormals();
  }
  drape(rest.flatMap((p) => p.toArray()));

  // Light from the lamps: one set of soft shadows straight down, and the rest from all round.
  const above = new DirectionalLight('#fffaf0', 2.7);
  above.position.set(1.6, 12, 2.6);
  above.target.position.set(0, 0, -0.4);
  above.castShadow = true;
  above.shadow.mapSize.setScalar(low ? 1024 : 2048);
  above.shadow.camera.left = -8;
  above.shadow.camera.right = 8;
  above.shadow.camera.top = 8.4;
  above.shadow.camera.bottom = -10.6;
  above.shadow.camera.near = 2;
  above.shadow.camera.far = 15;
  above.shadow.bias = -0.0004;
  above.shadow.normalBias = 0.012;
  above.shadow.radius = 4;
  scene.add(above, above.target);
  const across = new DirectionalLight('#cfe2ff', 0.45);
  across.position.set(-8, 7, 3);
  scene.add(across);
  scene.add(new HemisphereLight('#f7f8f4', '#b9ab8c', 1.1));

  // Blurry shadows where big things meet the floor.
  const blob = document.createElement('canvas');
  blob.width = blob.height = 64;
  const g3 = blob.getContext('2d')!;
  const soft = g3.createRadialGradient(32, 32, 0, 32, 32, 32);
  soft.addColorStop(0, 'rgba(0,0,0,0.55)');
  soft.addColorStop(1, 'rgba(0,0,0,0)');
  g3.fillStyle = soft;
  g3.fillRect(0, 0, 64, 64);
  const blobM = keep(
    new MeshBasicMaterial({ map: keep(new CanvasTexture(blob)), transparent: true, depthWrite: false }),
  );
  for (const [x, z, w, l] of [
    [-5.6, back + 1.15, 3.8, 2.8],
    [-half + 0.55, -1.6, 1.1, 4.6],
    [NET.half + 0.22, 0, 0.8, 1],
    [-NET.half - 0.22, 0, 0.8, 1],
  ]) {
    const b = put(new PlaneGeometry(w, l), blobM, x, 0.009, z);
    b.rotation.x = -Math.PI / 2;
    b.renderOrder = 1;
  }

  const pmrem = keep(new PMREMGenerator(stage.renderer));
  function photograph() {
    scene.environment = null;
    let view: { texture: Texture; dispose(): void } | null = null;
    // Twice, so the light bounces off the floor and the walls too.
    for (let i = 0; i < 2; i++) {
      const next = pmrem.fromScene(scene, 0.012, 0.1, 40, { position: new Vector3(0, 1.8, -0.5) });
      view?.dispose();
      view = next;
      scene.environment = next.texture;
    }
    if (view) trash.push(view);
    scene.environmentIntensity = 1.35;
  }

  return {
    scene,
    NU,
    NV,
    rest,
    drape,
    photograph,
    dispose() {
      for (const t of trash) t.dispose();
      above.dispose();
    },
  };
}

/** Rings on the floor: where you tapped, and where it came down. */
export function floorMarks() {
  const ringMap = document.createElement('canvas');
  ringMap.width = ringMap.height = 256;
  const g = ringMap.getContext('2d')!;
  g.lineWidth = 12;
  g.strokeStyle = '#fff';
  g.beginPath();
  g.arc(128, 128, 104, 0, 7);
  g.stroke();
  g.lineWidth = 8;
  for (let i = 0; i < 4; i++) {
    g.save();
    g.translate(128, 128);
    g.rotate((i * Math.PI) / 2);
    g.beginPath();
    g.moveTo(78, 0);
    g.lineTo(120, 0);
    g.stroke();
    g.restore();
  }
  const map = new CanvasTexture(ringMap);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const ringM = new MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, opacity: 0.9 });
  const dotM = new MeshBasicMaterial({ color: '#ff5c39', transparent: true, depthWrite: false, toneMapped: false });
  const flat = new PlaneGeometry(1, 1);
  flat.rotateX(-Math.PI / 2);
  const round = new CircleGeometry(0.5, 32);
  round.rotateX(-Math.PI / 2);
  const target = new Mesh(flat, ringM);
  const landed = new Mesh(round, dotM);
  target.renderOrder = 3;
  landed.renderOrder = 4;
  target.position.y = 0.011;
  landed.position.y = 0.013;
  landed.visible = false;
  return {
    target,
    landed,
    dispose() {
      flat.dispose();
      round.dispose();
      ringM.dispose();
      dotM.dispose();
      map.dispose();
    },
  };
}
