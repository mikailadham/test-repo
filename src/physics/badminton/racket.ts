/** A racket that swings by itself, and the stand that holds the next shuttlecock up for it. */
import {
  BoxGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  RepeatWrapping,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  SRGBColorSpace,
  TubeGeometry,
  Vector3,
  Matrix4,
  type Material,
} from 'three';
import { clamp, ease, mix, smooth } from '../engine/noise';

const HEAD = { w: 0.096, h: 0.12 };
/** From the middle of the strings to the point it swings round: grip, wrist and forearm. */
const REACH = 0.92;

function strings() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 512, 512);
  g.strokeStyle = '#f4f3ea';
  g.lineWidth = 2.6;
  for (let i = 0; i <= 22; i++) {
    const p = (i / 22) * 512;
    g.beginPath();
    g.moveTo(p, 0);
    g.lineTo(p, 512);
    g.moveTo(0, p);
    g.lineTo(512, p);
    g.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function wrap() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#23262b';
  g.fillRect(0, 0, 64, 256);
  g.lineWidth = 5;
  for (let i = -2; i < 12; i++) {
    g.strokeStyle = '#0e1013';
    g.beginPath();
    g.moveTo(0, i * 25.6);
    g.lineTo(64, i * 25.6 + 25.6);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.09)';
    g.beginPath();
    g.moveTo(0, i * 25.6 + 5);
    g.lineTo(64, i * 25.6 + 30.6);
    g.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

const up = new Vector3();
const side = new Vector3();
const basis = new Matrix4();
const back = new Quaternion();
const X = new Vector3(1, 0, 0);

export function makeRacket() {
  const trash: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => (trash.push(x), x);
  const lacquer = keep(new MeshStandardMaterial({ color: '#c9341f', roughness: 0.22, metalness: 0.25 }));
  const carbon = keep(new MeshStandardMaterial({ color: '#1b1d20', roughness: 0.3, metalness: 0.4 }));
  const grip = keep(new MeshStandardMaterial({ map: keep(wrap()), roughness: 0.85 }));
  const gut = keep(
    new MeshStandardMaterial({
      map: keep(strings()),
      transparent: true,
      side: DoubleSide,
      roughness: 0.4,
      depthWrite: false,
    }),
  );
  const racket = new Group(); // The origin is the middle of the strings; the tip is up, the face looks along +z.
  const add = (g: ConstructorParameters<typeof Mesh>[0], m: Material, y = 0) => {
    const mesh = new Mesh(keep(g!), m);
    mesh.position.y = y;
    mesh.castShadow = true;
    racket.add(mesh);
    return mesh;
  };
  // A head is a little squarer than an ellipse.
  const rim = (a: number, grow = 0) => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return new Vector3(
      Math.sign(c) * Math.abs(c) ** 0.86 * (HEAD.w + grow),
      Math.sign(s) * Math.abs(s) ** 0.9 * (HEAD.h + grow),
      0,
    );
  };
  const ring = Array.from({ length: 48 }, (_, i) => rim((i / 48) * Math.PI * 2, 0.004));
  add(new TubeGeometry(new CatmullRomCurve3(ring, true), 96, 0.0052, 8, true), lacquer);
  const shape = new Shape();
  for (let i = 0; i <= 48; i++) {
    const p = rim((i / 48) * Math.PI * 2);
    if (i) shape.lineTo(p.x, p.y);
    else shape.moveTo(p.x, p.y);
  }
  const bed = new ShapeGeometry(shape);
  const uv = bed.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 0.25 + 0.5, uv.getY(i) / 0.25 + 0.5);
  add(bed, gut).castShadow = false;
  add(new CylinderGeometry(0.0062, 0.0045, 0.034, 12), carbon, -HEAD.h - 0.017);
  add(new CylinderGeometry(0.0037, 0.0037, 0.2, 12), carbon, -HEAD.h - 0.13);
  add(new CylinderGeometry(0.0042, 0.0115, 0.045, 12), carbon, -HEAD.h - 0.25);
  add(new CylinderGeometry(0.0136, 0.0142, 0.165, 8), grip, -HEAD.h - 0.353);
  add(new CylinderGeometry(0.0158, 0.0162, 0.012, 8), carbon, -HEAD.h - 0.44);

  const contact = new Vector3();
  const facing = new Quaternion();
  const wantAt = new Vector3();
  const wantFacing = new Quaternion();
  let since = Infinity;
  let lead = 0.13;
  let hard = 0.5;
  let ready = -1.25;

  return {
    racket,
    /** Gets ready to hit something at `at` towards `way`. */
    aim(at: Vector3, way: Vector3, strength: number) {
      wantAt.copy(at);
      // High up you hit with the racket over your head, low down with it hanging. In between it's out to the side.
      const roll = mix(2.35, 0.32, smooth(0.05, 0.85, strength));
      up.set(0, 1, 0).addScaledVector(way, -way.y);
      if (up.lengthSq() < 1e-4) up.set(0, 0, -1);
      up.normalize().applyAxisAngle(way, -roll);
      side.crossVectors(up, way);
      wantFacing.setFromRotationMatrix(basis.makeBasis(side, up, way));
      hard = strength;
    },
    /** Starts the swing. It meets the shuttlecock after this many seconds. */
    swing() {
      contact.copy(wantAt);
      facing.copy(wantFacing);
      lead = mix(0.2, 0.1, hard);
      since = -lead;
      return lead;
    },
    move(dt: number) {
      since += dt;
      const over = since > mix(0.55, 0.4, hard);
      if (over) {
        contact.lerp(wantAt, 1 - 2 ** (-dt / 0.07));
        facing.slerp(wantFacing, 1 - 2 ** (-dt / 0.07));
      }
      // Back, through, and round again. Fastest exactly when it meets the cork.
      let angle: number;
      if (since < 0) {
        const t = clamp(1 + since / lead);
        angle = mix(ready, 0, t * t);
      } else if (!over) angle = mix(0.6, 1.5, hard) * (1 - Math.exp(-since * mix(6, 13, hard)));
      else angle = ready = ease(ready, mix(-0.8, -1.3, hard), 0.09, dt);
      if (since < 0) ready = mix(-0.8, -1.3, hard);
      else if (!over) ready = angle;
      back.setFromAxisAngle(X, angle);
      racket.quaternion.copy(facing).multiply(back);
      // The strings go round a point well below the grip.
      racket.position.set(0, REACH, 0).applyQuaternion(back);
      racket.position.y -= REACH;
      racket.position.applyQuaternion(facing).add(contact);
    },
    dispose() {
      for (const t of trash) t.dispose();
    },
  };
}

/** A pole that slides up and down, with a thin springy arm that lets go when the shuttlecock is hit. */
export function makeStand() {
  const trash: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => (trash.push(x), x);
  const black = keep(new MeshStandardMaterial({ color: '#1d2023', roughness: 0.38, metalness: 0.6 }));
  const metal = keep(new MeshStandardMaterial({ color: '#b8bcc0', roughness: 0.25, metalness: 1 }));
  const rubber = keep(new MeshStandardMaterial({ color: '#c9341f', roughness: 0.7 }));
  const stand = new Group();
  const put = (g: ConstructorParameters<typeof Mesh>[0], m: Material, parent: Group) => {
    const mesh = new Mesh(keep(g!), m);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  put(new CylinderGeometry(0.15, 0.17, 0.028, 40), black, stand).position.y = 0.014;
  put(new CylinderGeometry(0.018, 0.018, 1.0, 18), black, stand).position.y = 0.52;
  put(new CylinderGeometry(0.024, 0.024, 0.06, 18), rubber, stand).position.y = 1.0;
  const inner = put(new CylinderGeometry(0.0125, 0.0125, 1, 16), metal, stand);
  const head = new Group();
  stand.add(head);
  put(new SphereGeometry(0.02, 20, 14), black, head);
  const arm = new Group();
  head.add(arm);
  const LONG = 0.34;
  const wire = put(
    new TubeGeometry(
      new CatmullRomCurve3([
        new Vector3(0, 0, 0),
        new Vector3(LONG * 0.4, 0.035, 0),
        new Vector3(LONG * 0.8, 0.03, 0),
        new Vector3(LONG, 0.0, 0),
      ]),
      20,
      0.0035,
      8,
    ),
    black,
    arm,
  );
  wire.receiveShadow = false;
  const clip = put(new BoxGeometry(0.02, 0.012, 0.016), rubber, arm);
  clip.position.set(LONG, 0, 0);
  let flick = 0;
  let speed = 0;
  return {
    stand,
    /** How far the arm reaches, so the pole can stand out of the way. */
    LONG,
    move(height: number, dt: number) {
      const top = Math.max(1.05, height);
      inner.scale.y = Math.max(0.02, top - 0.6);
      inner.position.y = 0.6 + (top - 0.6) / 2;
      head.position.y = height;
      if (height < 1.05) head.position.y = height;
      speed += (-flick * 900 - speed * 9) * Math.min(dt, 0.02);
      flick += speed * Math.min(dt, 0.02);
      arm.rotation.y = flick;
    },
    flick(strength: number) {
      speed = 9 + 16 * strength;
    },
    dispose() {
      for (const t of trash) t.dispose();
    },
  };
}
