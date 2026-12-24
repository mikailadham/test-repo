/**
 * The room. At one end of the slider it's an ordinary one, with a window and a parquet floor. Towards the other end
 * the blind comes down, a thick glass wall rises out of the floor, and it becomes a vacuum chamber.
 */
import {
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  ExtrudeGeometry,
  FrontSide,
  Group,
  HemisphereLight,
  LatheGeometry,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Path,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  Points,
  PointsMaterial,
  RectAreaLight,
  Scene,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  SpotLight,
  SRGBColorSpace,
  Texture,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { clamp, mix, random, smooth } from '../engine/noise';
import type { Stage } from '../engine/stage';

export const ROOM = { half: 2.7, back: -1.9, front: 7.4, tall: 3.15 };
/** The glass, in metres from the middle. */
export const GLASS = 0.82;
const WINDOW = { from: -0.35, to: 1.65, low: 0.85, high: 2.65 };
/** Which way the sunlight travels. */
const SUN = new Vector3(1, -0.42, -0.4).normalize();

/** Darker towards the edges, where less light gets to. */
function corners(w: number, h: number, dark = 0.55, reach = 0.55) {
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

/** A flat wall or floor whose texture is measured in metres. */
function sheet(w: number, h: number) {
  const g = new PlaneGeometry(w, h);
  const uv = g.getAttribute('uv') as BufferAttribute;
  g.setAttribute('uv1', uv.clone());
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h);
  return g;
}

/** The dial. Its needle is a separate piece. */
function dialFace() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f3f1ea';
  g.beginPath();
  g.arc(256, 256, 256, 0, 7);
  g.fill();
  const at = (v: number) => Math.PI * (0.75 + 1.5 * v);
  g.lineCap = 'butt';
  g.lineWidth = 20;
  g.strokeStyle = '#d8432f';
  g.beginPath();
  g.arc(256, 256, 206, at(0), at(0.08));
  g.stroke();
  g.fillStyle = g.strokeStyle = '#20201e';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '600 52px Inter Variable, system-ui, sans-serif';
  for (let i = 0; i <= 20; i++) {
    const a = at(i / 20);
    const big = i % 5 === 0;
    g.lineWidth = big ? 9 : 4;
    g.beginPath();
    g.moveTo(256 + Math.cos(a) * 218, 256 + Math.sin(a) * 218);
    g.lineTo(256 + Math.cos(a) * (big ? 178 : 194), 256 + Math.sin(a) * (big ? 178 : 194));
    g.stroke();
    if (big) g.fillText(String(i * 5), 256 + Math.cos(a) * 136, 256 + Math.sin(a) * 136);
  }
  g.font = '600 38px Inter Variable, system-ui, sans-serif';
  g.fillText('% air', 256, 366);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function marble() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  const r = random(9);
  g.fillStyle = '#4d0d14';
  g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = ['#8c1b22', '#2a060a', '#b8413a', '#691019'][i % 4];
    g.globalAlpha = 0.16 + r() * 0.24;
    g.lineWidth = 2 + r() * 16;
    let x = r() * 512;
    let y = r() * 256;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 6; k++) {
      const x1 = x + (r() - 0.5) * 130;
      const y1 = y + (r() - 0.5) * 80;
      g.quadraticCurveTo(x + (r() - 0.5) * 60, y + (r() - 0.5) * 60, x1, y1);
      x = x1;
      y = y1;
    }
    g.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export function buildRoom(stage: Stage) {
  const scene = new Scene();
  scene.background = new Color('#0b0b0c');
  const low = stage.tier === 0;
  const trash: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => (trash.push(x), x);
  const put = (g: BufferGeometry, m: Material | Material[], x = 0, y = 0, z = 0, parent: Group | Scene = scene) => {
    const mesh = new Mesh(keep(g), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const { half, back, front, tall } = ROOM;
  const deep = front - back;
  const middle = (front + back) / 2;

  // Surfaces.
  const steel = keep(new MeshStandardMaterial({ color: '#b9bdc0', metalness: 1, roughness: 0.28 }));
  const darkSteel = keep(new MeshStandardMaterial({ color: '#54585c', metalness: 0.9, roughness: 0.42 }));
  const rubber = keep(new MeshStandardMaterial({ color: '#17181a', roughness: 0.82 }));
  const white = keep(new MeshStandardMaterial({ color: '#eeece6', roughness: 0.55 }));
  const oak = keep(
    new MeshStandardMaterial({
      map: stage.texture('wood-color', 1.2),
      normalMap: stage.texture('wood-normal', 1.2),
      color: '#d8c0a2',
      roughness: 0.55,
    }),
  );
  const plaster = (w: number, h: number, color = '#93a79c') =>
    keep(
      new MeshStandardMaterial({
        normalMap: stage.texture('plaster-normal', 0.5),
        normalScale: new Vector2(0.35, 0.35),
        color,
        roughness: 0.93,
        aoMap: keep(corners(w, h)),
      }),
    );

  // Floor, walls, ceiling.
  const floor = put(
    sheet(half * 2, deep),
    keep(
      new MeshStandardMaterial({
        map: stage.texture('parquet-color', 0.62),
        normalMap: stage.texture('parquet-normal', 0.62),
        roughnessMap: stage.texture('parquet-arm', 0.62),
        color: '#e2cdb6',
        roughness: 0.95,
        aoMap: keep(corners(half * 2, deep)),
      }),
    ),
    0,
    0,
    middle,
  );
  floor.rotation.x = -Math.PI / 2;
  put(sheet(half * 2, tall), plaster(half * 2, tall), 0, tall / 2, back);
  const right = put(sheet(deep, tall), plaster(deep, tall), half, tall / 2, middle);
  right.rotation.y = -Math.PI / 2;
  const ceiling = put(sheet(half * 2, deep), plaster(half * 2, deep, '#efebe3'), 0, tall, middle);
  ceiling.rotation.x = Math.PI / 2;
  right.castShadow = false;
  // The side you look in from is a wall too, as far as the sun is concerned.
  const unseen = keep(new MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: DoubleSide }));
  const fourth = put(new PlaneGeometry(half * 2 + 3, tall + 3), unseen, 0, tall / 2, front);
  fourth.receiveShadow = false;
  const roof = put(new PlaneGeometry(half * 2 + 3, deep + 3), unseen, 0, tall + 0.03, middle);
  roof.rotation.x = Math.PI / 2;
  roof.receiveShadow = false;

  // The wall with the window, thick enough to see into.
  const outline = new Shape();
  outline
    .moveTo(back - 0.4, -0.2)
    .lineTo(front, -0.2)
    .lineTo(front, tall + 0.2)
    .lineTo(back - 0.4, tall + 0.2)
    .closePath();
  const hole = new Path();
  hole
    .moveTo(WINDOW.from, WINDOW.low)
    .lineTo(WINDOW.from, WINDOW.high)
    .lineTo(WINDOW.to, WINDOW.high)
    .lineTo(WINDOW.to, WINDOW.low)
    .closePath();
  outline.holes.push(hole);
  const wall = put(new ExtrudeGeometry(outline, { depth: 0.26, bevelEnabled: false }), plaster(1, 1), -half, 0, 0);
  (wall.material as MeshStandardMaterial).aoMap = null;
  wall.rotation.y = -Math.PI / 2;
  // ExtrudeGeometry grows along +z, which is now -x: outwards.
  wall.position.x = -half;

  const w = WINDOW.to - WINDOW.from;
  const h = WINDOW.high - WINDOW.low;
  const wz = (WINDOW.to + WINDOW.from) / 2;
  const wy = (WINDOW.high + WINDOW.low) / 2;
  const bar = (sy: number, sz: number, y: number, z: number) =>
    put(new BoxGeometry(0.055, sy, sz), white, -half - 0.12, y, z);
  bar(h, 0.055, wy, WINDOW.from + 0.028);
  bar(h, 0.055, wy, WINDOW.to - 0.028);
  bar(h, 0.045, wy, wz);
  bar(0.055, w, WINDOW.low + 0.028, wz);
  bar(0.055, w, WINDOW.high - 0.028, wz);
  bar(0.032, w, WINDOW.low + h * 0.66, wz);
  put(new BoxGeometry(0.34, 0.035, w + 0.14), white, -half - 0.05, WINDOW.low - 0.012, wz);
  // Outside: bright and out of focus.
  const outside = keep(new MeshBasicMaterial({ color: new Color(1.7, 1.95, 2.3), side: DoubleSide }));
  const sky = put(new PlaneGeometry(16, 9), outside, -half - 1.4, 2.6, wz - 2);
  sky.rotation.y = Math.PI / 2;
  sky.castShadow = false;
  const hedge = put(
    new PlaneGeometry(16, 1.9),
    keep(new MeshBasicMaterial({ color: new Color(0.5, 0.7, 0.34) })),
    -half - 1.35,
    0.35,
    wz - 2,
  );
  hedge.rotation.y = Math.PI / 2;
  hedge.castShadow = false;
  // The blind.
  const cloth = keep(new MeshStandardMaterial({ color: '#3b3f45', roughness: 0.9, side: DoubleSide }));
  const blind = put(new BoxGeometry(0.012, 1, w + 0.1), cloth, -half + 0.03, WINDOW.high, wz);
  const roll = put(new CylinderGeometry(0.035, 0.035, w + 0.12, 16), cloth, -half + 0.04, WINDOW.high + 0.06, wz);
  roll.rotation.x = Math.PI / 2;
  const hem = put(new BoxGeometry(0.02, 0.025, w + 0.1), darkSteel, -half + 0.03, WINDOW.high, wz);

  // Skirting boards.
  put(new BoxGeometry(half * 2, 0.11, 0.018), white, 0, 0.055, back + 0.009);
  put(new BoxGeometry(0.018, 0.11, deep), white, half - 0.009, 0.055, middle);
  put(new BoxGeometry(0.018, 0.11, deep), white, -half + 0.009, 0.055, middle);

  // An ordinary room has ordinary things in it.
  const cabinet = new Group();
  scene.add(cabinet);
  cabinet.position.set(1.98, 0, back + 0.24);
  put(new BoxGeometry(1.1, 0.5, 0.4), oak, 0, 0.42, 0, cabinet);
  for (const x of [-0.275, 0.275]) {
    put(new BoxGeometry(0.535, 0.46, 0.014), oak, x, 0.42, 0.207, cabinet);
    put(new CylinderGeometry(0.008, 0.008, 0.1, 10), darkSteel, x + (x < 0 ? 0.21 : -0.21), 0.5, 0.222, cabinet);
  }
  for (const x of [-0.48, 0.48])
    for (const z of [-0.14, 0.14]) put(new CylinderGeometry(0.015, 0.011, 0.17, 10), darkSteel, x, 0.085, z, cabinet);
  let x = -0.44;
  const r = random(5);
  for (const [color, thick, high] of [
    ['#33525c', 0.034, 0.23],
    ['#c9a24b', 0.026, 0.21],
    ['#8b3a2e', 0.041, 0.245],
    ['#e4ddcc', 0.022, 0.2],
    ['#53614a', 0.032, 0.225],
  ] as const) {
    const book = put(
      new BoxGeometry(thick, high, 0.16),
      keep(new MeshStandardMaterial({ color, roughness: 0.75 })),
      x + thick / 2,
      0.67 + high / 2,
      -0.02 + r() * 0.03,
      cabinet,
    );
    x += thick + 0.002;
    if (color === '#53614a') book.rotation.z = -0.16;
  }
  put(
    new LatheGeometry(
      [
        [0, 0],
        [0.075, 0],
        [0.095, 0.16],
        [0.088, 0.16],
        [0.07, 0.13],
        [0, 0.13],
      ].map(([a, b]) => new Vector2(a, b)),
      32,
    ),
    keep(new MeshStandardMaterial({ color: '#c96f4a', roughness: 0.8, side: DoubleSide })),
    0.3,
    0.67,
    0,
    cabinet,
  );
  const leaf = keep(new MeshStandardMaterial({ color: '#3d6b3a', roughness: 0.5, side: DoubleSide }));
  for (let i = 0; i < 17; i++) {
    const g = new PlaneGeometry(0.055 + r() * 0.03, 0.3 + r() * 0.2, 2, 8);
    const p = g.getAttribute('position') as BufferAttribute;
    const len = 0.3 + r() * 0.18;
    const bend = 0.25 + r() * 0.75;
    for (let k = 0; k < p.count; k++) {
      const t = clamp(p.getY(k) / 0.4 + 0.5);
      const side = p.getX(k) * Math.sin(Math.PI * clamp(t * 0.94 + 0.05)) ** 0.7;
      p.setXYZ(k, side, Math.sin(t * (1.5 - bend * 0.5)) * len, t * t * len * bend + Math.abs(side) * 0.25);
    }
    g.computeVertexNormals();
    const l = put(g, leaf, 0.3, 0.8, 0, cabinet);
    l.rotation.y = (i / 17) * Math.PI * 2 + r();
    l.scale.setScalar(0.75 + r() * 0.45);
  }
  // A picture.
  const art = document.createElement('canvas');
  art.width = 300;
  art.height = 400;
  const g2 = art.getContext('2d')!;
  g2.fillStyle = '#ece5d6';
  g2.fillRect(0, 0, 300, 400);
  g2.fillStyle = '#d98f4e';
  g2.beginPath();
  g2.arc(170, 150, 62, 0, 7);
  g2.fill();
  g2.fillStyle = '#2f5561';
  g2.beginPath();
  g2.moveTo(40, 340);
  g2.bezierCurveTo(90, 220, 150, 300, 260, 230);
  g2.lineTo(260, 345);
  g2.lineTo(40, 345);
  g2.fill();
  const artMap = keep(new CanvasTexture(art));
  artMap.colorSpace = SRGBColorSpace;
  put(new BoxGeometry(0.62, 0.8, 0.03), oak, -1.62, 1.72, back + 0.016);
  const print = put(
    new PlaneGeometry(0.56, 0.74),
    keep(new MeshStandardMaterial({ map: artMap, roughness: 0.35 })),
    -1.62,
    1.72,
    back + 0.033,
  );
  print.castShadow = false;

  // The chamber. The glass waits under the floor.
  const chamber = new Group();
  scene.add(chamber);
  const ringOf = (profile: [number, number][], m: Material, parent: Group | Scene, y = 0) => {
    const mesh = put(
      new LatheGeometry(
        profile.map(([a, b]) => new Vector2(a, b)),
        low ? 64 : 112,
      ),
      m,
      0,
      y,
      0,
      parent,
    );
    return mesh;
  };
  // Set in the floor and the ceiling.
  ringOf(
    [
      [GLASS - 0.045, 0],
      [GLASS - 0.045, 0.006],
      [GLASS + 0.055, 0.006],
      [GLASS + 0.055, 0],
    ],
    steel,
    scene,
  );
  const collar = new Group();
  scene.add(collar);
  ringOf(
    [
      [GLASS - 0.06, 0.2],
      [GLASS - 0.06, 0.03],
      [GLASS - 0.045, 0],
      [GLASS + 0.05, 0],
      [GLASS + 0.075, 0.025],
      [GLASS + 0.075, 0.2],
    ],
    steel,
    collar,
  );
  const bolt = keep(new CylinderGeometry(0.013, 0.013, 0.02, 6));
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.1;
    const b = new Mesh(bolt, darkSteel);
    b.position.set(Math.cos(a) * (GLASS + 0.08), 0.07, Math.sin(a) * (GLASS + 0.08));
    b.rotation.set(Math.PI / 2, 0, -a + Math.PI / 2);
    b.castShadow = true;
    collar.add(b);
  }
  const led = keep(new MeshBasicMaterial({ color: 0x000000 }));
  const lamp = put(new TorusGeometry(GLASS - 0.11, 0.012, 8, 96), led, 0, 0.035, 0, collar);
  lamp.rotation.x = Math.PI / 2;
  lamp.castShadow = false;
  const plate = put(new CylinderGeometry(GLASS - 0.05, GLASS - 0.05, 0.02, 64), darkSteel, 0, 0.12, 0, collar);
  plate.castShadow = false;

  // What holds the feather and the ball until you let go.
  const arms = new Group();
  scene.add(arms);

  const shine = keep(
    new MeshPhysicalMaterial({
      color: 0x000000,
      roughness: 0.03,
      metalness: 0,
      ior: 1.52,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      side: FrontSide,
    }),
  );
  // Reflections of the room only: the small lamps would leave hard white dots on it.
  shine.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      '#include <lights_fragment_end>\n reflectedLight.directSpecular = vec3(0.0);',
    );
  };
  const shineIn = keep(shine.clone());
  shineIn.onBeforeCompile = shine.onBeforeCompile;
  shineIn.side = BackSide;
  // Seen edge on, thick glass is green and dark.
  const edge = keep(
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      vertexShader: `varying vec3 n; varying vec3 v;
        void main() { n = normalMatrix * normal; vec4 p = modelViewMatrix * vec4(position, 1.0); v = -p.xyz; gl_Position = projectionMatrix * p; }`,
      fragmentShader: `varying vec3 n; varying vec3 v;
        void main() {
          float f = pow(1.0 - abs(dot(normalize(n), normalize(v))), 3.0);
          gl_FragColor = vec4(mix(vec3(0.10, 0.17, 0.16), vec3(0.35, 0.5, 0.47), f), 0.035 + 0.5 * f);
        }`,
    }),
  );
  const tube = keep(new CylinderGeometry(GLASS, GLASS, tall - 0.12, low ? 48 : 96, 1, true));
  const panes: Mesh[] = [];
  for (const [m, order] of [
    [edge, 3],
    [shineIn, 4],
    [shine, 5],
  ] as const) {
    const pane = new Mesh(tube, m);
    pane.position.y = (tall - 0.12) / 2;
    pane.renderOrder = order;
    chamber.add(pane);
    panes.push(pane);
  }
  const band = (y: number, m: Material, high: number, out: number) =>
    ringOf(
      [
        [GLASS - out, y],
        [GLASS - out, y + high],
        [GLASS + out, y + high],
        [GLASS + out, y],
      ],
      m,
      chamber,
    );
  band(0.012, rubber, 0.022, 0.026);
  band(0.034, steel, 0.075, 0.022);
  band(tall - 0.2, steel, 0.055, 0.02);
  band(tall - 0.145, rubber, 0.02, 0.018);
  // Four rods hold it together, with a strip of light in each.
  const strip = keep(new MeshBasicMaterial({ color: 0x000000 }));
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    put(
      new CylinderGeometry(0.009, 0.009, tall - 0.2, 10),
      steel,
      Math.cos(a) * (GLASS + 0.034),
      tall / 2 - 0.05,
      Math.sin(a) * (GLASS + 0.034),
      chamber,
    );
    put(
      new CylinderGeometry(0.0045, 0.0045, tall - 0.42, 8),
      strip,
      Math.cos(a) * (GLASS - 0.03),
      tall / 2 - 0.05,
      Math.sin(a) * (GLASS - 0.03),
      chamber,
    ).castShadow = false;
    for (const y of [0.075, tall - 0.17])
      put(
        new BoxGeometry(0.05, 0.05, 0.04),
        darkSteel,
        Math.cos(a) * (GLASS + 0.034),
        y,
        Math.sin(a) * (GLASS + 0.034),
        chamber,
      ).rotation.y = -a;
  }

  // The dial hangs from the ring, facing you.
  const dial = new Group();
  dial.position.set(0, -0.05, GLASS + 0.09);
  collar.add(dial);
  const DIAL = 0.125;
  const casing = put(new CylinderGeometry(DIAL + 0.016, DIAL + 0.016, 0.05, 48), steel, 0, 0, -0.012, dial);
  casing.rotation.x = Math.PI / 2;
  const face = put(
    new CircleGeometry(DIAL, 48),
    keep(
      new MeshStandardMaterial({ map: keep(dialFace()), roughness: 0.4, emissive: '#ffffff', emissiveIntensity: 0.12 }),
    ),
    0,
    0,
    0.0142,
    dial,
  );
  (face.material as MeshStandardMaterial).emissiveMap = (face.material as MeshStandardMaterial).map;
  face.castShadow = false;
  const needle = new Group();
  needle.position.z = 0.019;
  dial.add(needle);
  const hand = put(
    new BoxGeometry(DIAL * 0.98, 0.0065, 0.002),
    keep(new MeshStandardMaterial({ color: '#c93a26', roughness: 0.5 })),
    DIAL * 0.3,
    0,
    0,
    needle,
  );
  hand.castShadow = false;
  const hub = put(new CylinderGeometry(0.012, 0.012, 0.008, 20), rubber, 0, 0, 0.001, needle);
  hub.rotation.x = Math.PI / 2;

  // The pump, by the wall, with its hose.
  const pump = new Group();
  pump.position.set(1.72, 0, -0.62);
  pump.rotation.y = -0.35;
  scene.add(pump);
  const paint = keep(new MeshStandardMaterial({ color: '#3f6f86', roughness: 0.45, metalness: 0.2 }));
  put(new BoxGeometry(0.46, 0.04, 0.26), darkSteel, 0, 0.05, 0, pump);
  const motor = put(new CylinderGeometry(0.09, 0.09, 0.25, 28), paint, -0.08, 0.17, 0, pump);
  motor.rotation.z = Math.PI / 2;
  for (let i = 0; i < 8; i++) {
    const fin = put(new CylinderGeometry(0.099, 0.099, 0.006, 28), paint, -0.18 + i * 0.027, 0.17, 0, pump);
    fin.rotation.z = Math.PI / 2;
  }
  put(new BoxGeometry(0.16, 0.19, 0.18), darkSteel, 0.13, 0.165, 0, pump);
  put(new CylinderGeometry(0.022, 0.022, 0.09, 16), steel, 0.13, 0.3, 0, pump);
  for (const px of [-0.18, 0.18])
    for (const pz of [-0.09, 0.09]) put(new CylinderGeometry(0.02, 0.02, 0.03, 12), rubber, px, 0.015, pz, pump);
  const from = new Vector3(0.13, 0.34, 0).applyAxisAngle(new Vector3(0, 1, 0), pump.rotation.y).add(pump.position);
  put(
    new TubeGeometry(
      new CatmullRomCurve3([
        from,
        from.clone().add(new Vector3(-0.06, 0.12, 0.03)),
        new Vector3(1.4, 0.24, -0.4),
        new Vector3(1.12, 0.035, -0.22),
        new Vector3(GLASS + 0.05, 0.03, -0.12),
      ]),
      56,
      0.02,
      12,
    ),
    rubber,
  );

  // The ball.
  const BALL = 0.108;
  const ball = new Mesh(
    keep(new SphereGeometry(BALL, low ? 40 : 64, low ? 24 : 40)),
    keep(new MeshPhysicalMaterial({ map: keep(marble()), roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.05 })),
  );
  ball.castShadow = ball.receiveShadow = true;
  for (const [a, b, s] of [
    [0.55, 0.18, 0.0125],
    [0.55, -0.18, 0.0125],
    [0.98, 0.02, 0.0145],
  ]) {
    const d = new Vector3(Math.sin(a) * Math.sin(b), Math.cos(a), Math.sin(a) * Math.cos(b));
    const finger = new Mesh(keep(new CircleGeometry(s, 24)), keep(new MeshBasicMaterial({ color: '#070203' })));
    finger.position.copy(d).multiplyScalar(BALL + 0.0002);
    finger.lookAt(d.multiplyScalar(2));
    ball.add(finger);
  }
  scene.add(ball);

  // Light: the sun and the sky through the window, a lamp above, and what bounces about.
  const sun = new DirectionalLight('#ffe2b8', 7.5);
  sun.position
    .copy(SUN)
    .multiplyScalar(-8)
    .add(new Vector3(0, 1.4, 2.4));
  sun.target.position.set(0, 1.4, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(low ? 1024 : 2048);
  sun.shadow.camera.left = -5.8;
  sun.shadow.camera.right = 5.8;
  sun.shadow.camera.bottom = -3.6;
  sun.shadow.camera.top = 3.6;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 16;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.015;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  RectAreaLightUniformsLib.init();
  const glow = new RectAreaLight('#d5e4ff', 9, w, h);
  glow.position.set(-half + 0.02, wy, wz);
  glow.lookAt(4, wy - 0.5, wz);
  scene.add(glow);
  const top = new SpotLight('#ffffff', 0, 0, 0.36, 0.7, 2);
  top.position.set(0, tall - 0.06, 0);
  top.target.position.set(0, 0, 0);
  top.castShadow = true;
  top.shadow.mapSize.setScalar(low ? 512 : 1024);
  top.shadow.camera.near = 0.35;
  top.shadow.camera.far = 3.6;
  top.shadow.bias = -0.0004;
  top.shadow.normalBias = 0.004;
  scene.add(top, top.target);
  const fill = new HemisphereLight('#fff6ea', '#c9a884', 1.5);
  scene.add(fill);
  // The rods of the chamber have lamps in them.
  const sides = [-1, 1].map((side) => {
    const l = new PointLight('#c4dcff', 0, 5, 2);
    l.position.set(side * 0.62, 1.7, 0.5);
    scene.add(l);
    return l;
  });

  // Dust in the sunbeam shows that there's air. It goes when the air does.
  const COUNT = low ? 70 : 190;
  const dust = new BufferGeometry();
  const spots = new Float32Array(COUNT * 3);
  const shade = new Float32Array(COUNT * 3);
  const pace = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    spots.set([(r() - 0.5) * 4.6, r() * 2.9, (r() - 0.65) * 3], i * 3);
    pace[i] = r() * 7;
  }
  dust.setAttribute('position', new BufferAttribute(spots, 3));
  dust.setAttribute('color', new BufferAttribute(shade, 3));
  keep(dust);
  const speck = document.createElement('canvas');
  speck.width = speck.height = 32;
  const g3 = speck.getContext('2d')!;
  const soft = g3.createRadialGradient(16, 16, 0, 16, 16, 16);
  soft.addColorStop(0, '#fff');
  soft.addColorStop(1, '#0000');
  g3.fillStyle = soft;
  g3.fillRect(0, 0, 32, 32);
  const motes = new Points(
    dust,
    keep(
      new PointsMaterial({
        size: 0.012,
        map: keep(new CanvasTexture(speck)),
        vertexColors: true,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    ),
  );
  motes.frustumCulled = false;
  scene.add(motes);

  // Reflections: photographed from the middle of the room, once for each end of the slider.
  const pmrem = keep(new PMREMGenerator(stage.renderer));
  const views: Texture[] = [];
  let shown = -1;

  /** Everything that depends on the slider. `chamberAt` 0 is an ordinary room, 1 is the chamber; `air` is what's left. */
  function set(chamberAt: number, air: number) {
    const rise = smooth(0.02, 0.24, chamberAt);
    const shut = smooth(0.04, 0.4, chamberAt);
    chamber.position.y = mix(-tall, 0, rise) - 0.004;
    chamber.visible = rise > 0;
    collar.position.y = tall - mix(0.035, 0.1, rise);
    const down = mix(0.03, h + 0.04, shut);
    blind.scale.y = down;
    blind.position.y = WINDOW.high + 0.03 - down / 2;
    hem.position.y = WINDOW.high + 0.03 - down;
    glow.intensity = 9 * (1 - shut);
    const hard = smooth(0.12, 0.75, chamberAt);
    top.intensity = mix(10, 62, hard);
    top.color.set('#ffe9cf').lerp(cold, hard);
    top.angle = mix(0.44, 0.27, hard);
    top.penumbra = mix(1, 0.32, hard);
    top.shadow.radius = mix(6, 1.6, hard);
    led.color.copy(cold).multiplyScalar(0.12 + 7 * hard);
    strip.color.copy(cold).multiplyScalar(0.3 + 3.2 * hard);
    fill.intensity = mix(0.75, 0.16, hard);
    for (const l of sides) l.intensity = 4.2 * hard;
    fill.color.set('#fff6ea').lerp(cold, hard);
    scene.environmentIntensity = mix(1.25, 0.9, hard);
    needle.rotation.z = -Math.PI * (0.75 + 1.5 * air);
    const view = chamberAt < 0.32 ? 0 : 1;
    if (views[view] && view !== shown) {
      shown = view;
      scene.environment = views[view];
    }
  }
  const cold = new Color('#c4dcff');

  function photograph() {
    const hide = [ball, motes, ...panes];
    for (const o of hide) o.visible = false;
    stage.renderer.shadowMap.needsUpdate = true;
    for (const [i, at] of [0, 1].entries()) {
      set(at, 1 - at);
      scene.environment = null;
      const once = pmrem.fromScene(scene, 0.01, 0.05, 20, { position: new Vector3(0, 1.4, 0.2) });
      // Once more with the first one lighting the room: light that has bounced twice.
      scene.environment = once.texture;
      const twice = pmrem.fromScene(scene, 0.01, 0.05, 20, { position: new Vector3(0, 1.4, 0.2) });
      once.dispose();
      views[i] = twice.texture;
      trash.push(twice);
    }
    for (const o of hide) o.visible = true;
    shown = -1;
  }

  const beam = new Vector3();
  function drift(dt: number, time: number, air: number, light: number) {
    for (let i = 0; i < COUNT; i++) {
      const k = i * 3;
      const p = pace[i];
      const still = air < 0.02 ? 1 : 0;
      spots[k] += Math.sin(time * 0.3 + p * 3) * 0.02 * dt * (1 - still);
      spots[k + 1] += (Math.sin(time * 0.21 + p * 5) * 0.014 - 0.004 - 0.05 * (1 - air)) * dt;
      spots[k + 2] += Math.cos(time * 0.26 + p) * 0.016 * dt * (1 - still);
      if (spots[k + 1] < 0.02) spots[k + 1] = air > 0.1 ? 2.9 : 0.02;
      // Only what the sunbeam touches can be seen.
      beam.set(spots[k], spots[k + 1], spots[k + 2]);
      const back = (-half - beam.x) / SUN.x;
      const y = beam.y + SUN.y * back;
      const z = beam.z + SUN.z * back;
      const lit = y > WINDOW.low && y < WINDOW.high && z > WINDOW.from && z < WINDOW.to ? 1 : 0;
      const b = (0.12 + 0.88 * lit) * light * (0.55 + 0.45 * Math.sin(time * 0.8 + p * 9)) * Math.min(1, air * 1.4);
      shade[k] = b;
      shade[k + 1] = b * 0.9;
      shade[k + 2] = b * 0.74;
    }
    dust.getAttribute('position').needsUpdate = dust.getAttribute('color').needsUpdate = true;
  }

  return {
    scene,
    ball,
    BALL,
    arms,
    steel,
    rubber,
    set,
    drift,
    photograph,
    blindAt: (c: number) => 1 - smooth(0.04, 0.4, c),
    dispose() {
      for (const t of trash) t.dispose();
      sun.dispose();
      top.dispose();
      glow.dispose();
    },
  };
}
