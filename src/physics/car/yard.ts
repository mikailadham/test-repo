/**
 * The crash place: an old airfield with a car park to drive off, a very big drop, and a lot of things to hit.
 * Everything that can move goes back to where it was on a restart.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Fog,
  InstancedMesh,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  Vector3,
  type Material,
  type Scene,
  type Texture,
} from 'three';
import type { Sounds } from '../engine/audio';
import { clamp, random } from '../engine/noise';
import type { Stage } from '../engine/stage';
import { groups, RAMP, RAPIER, WORLD, type Hit, type Thing, type World } from '../engine/world';
import type { Effects } from './effects';

/** From the photo of the sky (see scripts/physics/make-textures.py). */
export const SUN = new Vector3(0.6825, 0.5356, 0.4973).normalize();
export const ROOF = 9;
export const TOWER = 26;
/** Where each start puts the car: position and heading. */
export const STARTS: Record<string, { at: Vector3; heading: number }> = {
  roof: { at: new Vector3(0, ROOF, -44), heading: 0 },
  tower: { at: new Vector3(46, TOWER, -40), heading: 0 },
  ground: { at: new Vector3(-26, 0, -52), heading: 0 },
};

interface Moved {
  thing: Thing;
  at: Vector3;
  turn: Quaternion;
}
interface Pane {
  mesh: Mesh;
  body: RAPIER.RigidBody;
  at: Vector3;
  whole: boolean;
}

const q = new Quaternion();
const p = new Vector3();

/** How each kind of thing sounds: a soft hit, a hard hit, and what counts as hard (m/s). */
const VOICE: Record<string, { sound: string; full: number; gain: number; every: number }> = {
  drum: { sound: 'drum', full: 9, gain: 0.75, every: 90 },
  brick: { sound: 'brick', full: 6, gain: 0.7, every: 260 },
  crate: { sound: 'wood', full: 7, gain: 0.75, every: 120 },
  box: { sound: 'hit-soft', full: 9, gain: 0.35, every: 110 },
  cone: { sound: 'cone', full: 9, gain: 0.6, every: 90 },
  pin: { sound: 'pin', full: 8, gain: 0.8, every: 70 },
  tyre: { sound: 'hit-soft', full: 9, gain: 0.4, every: 110 },
  panel: { sound: 'panel-drop', full: 6, gain: 0.6, every: 240 },
  wheel: { sound: 'wheel-bounce', full: 8, gain: 0.6, every: 180 },
  ball: { sound: 'container', full: 5, gain: 0.8, every: 700 },
};

export class Yard {
  private readonly moved: Moved[] = [];
  private readonly panes: Pane[] = [];
  private readonly trash: { dispose(): void }[] = [];
  private readonly objects: Object3D[] = [];
  private readonly fixed: RAPIER.RigidBody;
  readonly sun = new DirectionalLight(0xfff0dc, 5.2);
  private press!: {
    body: RAPIER.RigidBody;
    plate: Object3D;
    rods: Object3D[];
    height: number;
    going: number;
    wait: number;
  };
  private ball!: { thing: Thing; rope: Mesh; top: Vector3 };
  private pressing = 0;
  /** True while something is under the press. */
  underPress: () => boolean = () => false;

  constructor(
    private readonly world: World,
    private readonly scene: Scene,
    private readonly stage: Stage,
    private readonly sounds: Sounds,
    private readonly effects: Effects,
    sky: { light: Texture; photo: Texture },
  ) {
    this.fixed = world.rapier.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.dome(sky.photo);
    scene.environment = sky.light;
    scene.environmentIntensity = 0.85;
    scene.fog = new Fog(0x928d81, 60, 330);
    this.light();
    this.ground();
    this.roof();
    this.tower();
    this.kicker(new Vector3(-26, 0, 6), 0);
    this.bricks(new Vector3(0, 0, 52));
    this.drums(new Vector3(-26, 0, 36));
    this.crates(new Vector3(14, 0, 34));
    this.boxes(new Vector3(46, 0, 14));
    this.pins(new Vector3(-48, 0, 24));
    this.tyres(new Vector3(24, 0, 62));
    this.cones();
    this.glass(new Vector3(-14, 0, 24));
    this.poles();
    this.containers();
    this.buildPress(new Vector3(20, 0, 4));
    this.wrecker(new Vector3(-50, 0, -8));
    world.onHit((hit) => this.heard(hit));
    world.beforeStep((dt) => this.machines(dt));
  }

  // ---- helpers --------------------------------------------------------------------------------------

  private keep<T extends { dispose(): void }>(x: T): T {
    this.trash.push(x);
    return x;
  }
  private show<T extends Object3D>(o: T): T {
    this.scene.add(o);
    this.objects.push(o);
    return o;
  }

  private surface(name: string, repeat: number, more: ConstructorParameters<typeof MeshStandardMaterial>[0] = {}) {
    const t = (kind: string) => this.stage.texture(`${name}-${kind}`, repeat);
    const arm = t('arm');
    return this.keep(
      new MeshStandardMaterial({
        map: t('color'),
        normalMap: t('normal'),
        roughnessMap: arm,
        metalnessMap: arm,
        metalness: 0,
        ...more,
      }),
    );
  }

  private solid(size: [number, number, number], at: Vector3, turn = new Quaternion(), group = WORLD) {
    return this.world.rapier.createCollider(
      RAPIER.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2)
        .setTranslation(at.x, at.y, at.z)
        .setRotation(turn)
        .setFriction(0.9)
        .setCollisionGroups(groups(group)),
      this.fixed,
    );
  }

  /** A box you can see and hit, with its texture the same size on every side. */
  private block(
    size: [number, number, number],
    at: Vector3,
    material: Material,
    turn = new Quaternion(),
    metres = 3,
    group = WORLD,
  ) {
    const g = this.keep(new BoxGeometry(...size));
    const uv = g.getAttribute('uv');
    const normal = g.getAttribute('normal');
    for (let i = 0; i < uv.count; i++) {
      const [w, h] =
        Math.abs(normal.getX(i)) > 0.5
          ? [size[2], size[1]]
          : Math.abs(normal.getY(i)) > 0.5
            ? [size[0], size[2]]
            : [size[0], size[1]];
      uv.setXY(i, (uv.getX(i) * w) / metres, (uv.getY(i) * h) / metres);
    }
    const mesh = this.show(new Mesh(g, material));
    mesh.position.copy(at);
    mesh.quaternion.copy(turn);
    mesh.castShadow = mesh.receiveShadow = true;
    this.solid(size, at, turn, group);
    return mesh;
  }

  /** Lots of the same thing that can be knocked about. */
  private many(
    kind: string,
    geometry: BufferGeometry,
    material: Material,
    places: { at: Vector3; turn?: Quaternion }[],
    shape: () => RAPIER.ColliderDesc,
    mass: number,
    options: { friction?: number; bounce?: number; colors?: (i: number) => Color; damping?: number } = {},
  ) {
    const mesh = this.show(new InstancedMesh(this.keep(geometry), material, places.length));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.keep(mesh);
    places.forEach(({ at, turn = new Quaternion() }, index) => {
      const body = this.world.rapier.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(at.x, at.y, at.z)
          .setRotation(turn)
          .setAngularDamping(options.damping ?? 0.15)
          .setLinearDamping(0.02),
      );
      this.world.rapier.createCollider(
        shape()
          .setMass(mass)
          .setFriction(options.friction ?? 0.6)
          .setRestitution(options.bounce ?? 0.1)
          .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
          .setContactForceEventThreshold(mass * 140)
          .setCollisionGroups(groups(WORLD)),
        body,
      );
      body.sleep();
      const thing = this.world.add({ kind, body, copy: { mesh, index } });
      this.moved.push({ thing, at: at.clone(), turn: turn.clone() });
      if (options.colors) mesh.setColorAt(index, options.colors(index));
    });
    return mesh;
  }

  /** The photo of the sky, on the inside of a big ball that goes where the camera goes. */
  private dome(photo: Texture) {
    const g = this.keep(new SphereGeometry(500, 96, 48).scale(1, 1, -1)); // Inside out, the way the photo was taken.
    const material = this.keep(new MeshBasicMaterial({ map: photo, fog: false, depthWrite: false, toneMapped: false }));
    this.keep(photo);
    const ball = this.show(new Mesh(g, material));
    ball.frustumCulled = false;
    ball.renderOrder = -10;
    ball.onBeforeRender = (_r, _s, camera) => {
      ball.position.setFromMatrixPosition(camera.matrixWorld);
      ball.updateMatrixWorld();
      ball.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse, ball.matrixWorld);
    };
  }

  // ---- the place ------------------------------------------------------------------------------------

  private light() {
    const { sun, stage } = this;
    sun.castShadow = true;
    const size = [1024, 1536, 2048][stage.tier];
    sun.shadow.mapSize.set(size, size);
    const c = sun.shadow.camera;
    c.left = c.bottom = -26;
    c.right = c.top = 26;
    c.near = 1;
    c.far = 140;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.035;
    sun.shadow.radius = 3;
    this.show(sun);
    this.show(sun.target);
  }
  /** Keeps the sharp shadows around what you're looking at. */
  follow(at: Vector3) {
    // In steps of a few texels, or the edges would crawl.
    const step = 52 / this.sun.shadow.mapSize.x;
    p.copy(at)
      .divideScalar(step * 8)
      .round()
      .multiplyScalar(step * 8);
    this.sun.target.position.copy(p);
    this.sun.position.copy(p).addScaledVector(SUN, 70);
  }

  private ground() {
    this.solid([700, 2, 700], new Vector3(0, -1, 0));
    const material = this.surface('asphalt', 1, { color: 0xc9c0b0, roughness: 1 });
    // The photo repeats every few metres, so mix it with itself, turned, and with slow patches of light and dark.
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vPlace;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = position.xy;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec2 vPlace;
          float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(gh(i), gh(i + vec2(1,0)), f.x), mix(gh(i + vec2(0,1)), gh(i + vec2(1,1)), f.x), f.y); }`,
        )
        .replace(
          '#include <map_fragment>',
          `vec2 other = mat2(0.788, -0.616, 0.616, 0.788) * vPlace / 7.3 + 0.37;
          float blend = smoothstep(0.35, 0.65, gn(vPlace * 0.11) * 0.7 + gn(vPlace * 0.43) * 0.3);
          vec4 ground = mix(texture2D(map, vMapUv), texture2D(map, other), blend);
          float patches = 0.80 + 0.34 * gn(vPlace * 0.045) + 0.12 * gn(vPlace * 0.31);
          float far = smoothstep(18.0, 110.0, length(vViewPosition));
          ground.rgb = mix(ground.rgb, vec3(0.262, 0.248, 0.222), 0.30 + far * 0.55);
          diffuseColor *= vec4(ground.rgb * patches * 1.32, 1.0);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          normal = normalize(mix(normal, nonPerturbedNormal, smoothstep(10.0, 60.0, length(vViewPosition))));`,
        );
    };
    const g = this.keep(new PlaneGeometry(700, 700, 1, 1));
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 175, uv.getY(i) * 175);
    const mesh = this.show(new Mesh(g, material));
    mesh.rotation.x = -Math.PI / 2;
    mesh.receiveShadow = true;
    // A landing mark under each edge, and a lane for the pins.
    this.paint(new Vector3(0, 0, 14), 9, 9, 'cross');
    this.paint(new Vector3(46, 0, 4), 10, 10, 'cross');
    this.paint(new Vector3(-48, 0, -4), 5.2, 46, 'lane');
    this.paint(new Vector3(20, 0, 4), 6.4, 8.4, 'hatch');
  }

  /** Worn paint on the ground. */
  private paint(
    at: Vector3,
    w: number,
    d: number,
    what: 'cross' | 'lane' | 'hatch' | 'edge' | 'arrow',
    color = '#e9e6da',
  ) {
    const px = 512;
    const c = document.createElement('canvas');
    c.width = px;
    c.height = Math.round(clamp((px * d) / w, 64, 2048));
    const g = c.getContext('2d')!;
    const k = px / w;
    g.strokeStyle = g.fillStyle = color;
    g.lineWidth = 0.16 * k;
    if (what === 'cross') {
      g.lineWidth = 0.3 * k;
      g.beginPath();
      g.arc(px / 2, px / 2, px * 0.42, 0, 7);
      g.stroke();
      g.beginPath();
      g.moveTo(px * 0.3, px * 0.3);
      g.lineTo(px * 0.7, px * 0.7);
      g.moveTo(px * 0.7, px * 0.3);
      g.lineTo(px * 0.3, px * 0.7);
      g.stroke();
    } else if (what === 'lane') {
      g.fillRect(0, 0, 0.14 * k, c.height);
      g.fillRect(px - 0.14 * k, 0, 0.14 * k, c.height);
      for (let y = 0; y < c.height; y += 4 * k) {
        g.beginPath();
        g.moveTo(px / 2, y + 0.4 * k);
        g.lineTo(px / 2 - 0.4 * k, y + 1.3 * k);
        g.lineTo(px / 2 + 0.4 * k, y + 1.3 * k);
        g.fill();
      }
    } else if (what === 'hatch' || what === 'edge') {
      g.save();
      g.beginPath();
      g.rect(0, 0, px, c.height);
      if (what === 'hatch') g.rect(0.45 * k, 0.45 * k, px - 0.9 * k, c.height - 0.9 * k);
      g.clip('evenodd');
      for (let x = -c.height; x < px + c.height; x += 0.9 * k) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x + 0.45 * k, 0);
        g.lineTo(x + 0.45 * k - c.height, c.height);
        g.lineTo(x - c.height, c.height);
        g.fill();
      }
      g.restore();
    } else {
      g.beginPath();
      g.moveTo(px / 2, 0);
      g.lineTo(px, c.height * 0.45);
      g.lineTo(px * 0.66, c.height * 0.45);
      g.lineTo(px * 0.66, c.height);
      g.lineTo(px * 0.34, c.height);
      g.lineTo(px * 0.34, c.height * 0.45);
      g.lineTo(0, c.height * 0.45);
      g.fill();
    }
    // Wear.
    const r = random(Math.round(at.x * 7 + at.z * 13 + 991));
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 2600; i++) {
      g.globalAlpha = r() * 0.6;
      const s = r() * r() * 9;
      g.fillRect(r() * px, r() * c.height, s, s * (0.4 + r()));
    }
    const map = this.keep(new CanvasTexture(c));
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 8;
    const material = this.keep(
      new MeshStandardMaterial({
        map,
        transparent: true,
        roughness: 0.8,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
      }),
    );
    const mesh = this.show(new Mesh(this.keep(new PlaneGeometry(w, d)), material));
    mesh.rotation.set(-Math.PI / 2, 0, what === 'arrow' ? Math.PI : 0);
    mesh.position.copy(at).setY(at.y + 0.008);
    mesh.receiveShadow = true;
    return mesh;
  }

  /** The car park: two floors up, open at the front, with a ramp back up. */
  private roof() {
    const concrete = this.surface('concrete', 1, { color: 0xf0eef2 });
    const deck = this.surface('concrete', 1, { color: 0xd9d8dc });
    const [w, long] = [17, 58];
    const z = -30;
    this.block([w, 0.6, long], new Vector3(0, ROOF - 0.3, z), deck, undefined, 4);
    this.block([w, 0.45, long], new Vector3(0, ROOF / 2 - 0.2, z), concrete, undefined, 4);
    // Beams along the edge, columns, and a low wall on the sides.
    for (const x of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        const at = z - long / 2 + 1 + (i * (long - 2)) / 6;
        this.block([0.7, ROOF - 0.6, 0.7], new Vector3(x * (w / 2 - 0.5), (ROOF - 0.6) / 2, at), concrete);
      }
      this.block([0.22, 0.75, long], new Vector3(x * (w / 2 - 0.11), ROOF + 0.375, z), concrete);
      this.block([0.3, 0.7, long], new Vector3(x * (w / 2 - 0.15), ROOF - 0.9, z), concrete);
    }
    this.block([w, 0.5, 0.35], new Vector3(0, ROOF - 0.85, z + long / 2 - 0.18), concrete);
    this.paint(new Vector3(0, ROOF, z + long / 2 - 0.8), w - 0.6, 1.4, 'edge', '#e2a91c');
    for (const at of [-34, -22, -10]) this.paint(new Vector3(0, ROOF, at), 1.6, 4, 'arrow');
    // The way up, at the back.
    const run = 34;
    const slope = Math.atan2(ROOF, run);
    const length = Math.hypot(ROOF, run) + 0.4;
    q.setFromAxisAngle(new Vector3(1, 0, 0), -slope);
    const mid = new Vector3(0, ROOF / 2, z - long / 2 - run / 2);
    mid.addScaledVector(new Vector3(0, 1, 0).applyQuaternion(q), -0.25);
    this.block([7.5, 0.5, length], mid, deck, q.clone(), 4, RAMP);
    for (const x of [-1, 1])
      this.block([0.22, 0.9, length], mid.clone().add(new Vector3(x * 3.65, 0.5, 0)), concrete, q.clone());
    // Parked under the roof: shade, and something to look at.
    this.block([w - 1.4, ROOF - 1.2, 0.3], new Vector3(0, (ROOF - 1.2) / 2, z - 10), concrete);
  }

  /** The big drop: 26 metres, straight down. */
  private tower() {
    const concrete = this.surface('concrete', 1, { color: 0xe4e2e6 });
    const deck = this.surface('concrete', 1, { color: 0xd3d2d6 });
    const steel = this.keep(new MeshStandardMaterial({ color: 0x8c3b22, roughness: 0.55, metalness: 0.5 }));
    const [x, z, w, long] = [46, -24, 9, 40];
    this.block([w, 0.7, long], new Vector3(x, TOWER - 0.35, z), deck, undefined, 4);
    this.paint(new Vector3(x, TOWER, z + long / 2 - 0.8), w - 0.5, 1.4, 'edge', '#e2a91c');
    this.paint(new Vector3(x, TOWER, z - 6), 1.6, 4, 'arrow');
    for (const s of [-1, 1]) {
      this.block([0.2, 0.7, long], new Vector3(x + s * (w / 2 - 0.1), TOWER + 0.35, z), concrete);
      for (const at of [-long / 2 + 1.2, -4, long / 2 - 5]) {
        this.block(
          [1.1, TOWER - 0.7, 1.1],
          new Vector3(x + s * (w / 2 - 0.9), (TOWER - 0.7) / 2, z + at),
          concrete,
          undefined,
          4,
        );
      }
    }
    // Bracing, so it looks like it holds.
    const g = this.keep(new BoxGeometry(0.22, 1, 0.22));
    for (const s of [-1, 1])
      for (let i = 0; i < 4; i++)
        for (const [a, b] of [
          [-long / 2 + 1.2, -4],
          [-4, long / 2 - 5],
        ]) {
          const y0 = 1 + i * 6;
          const from = new Vector3(x + s * (w / 2 - 0.9), y0, z + (i % 2 ? a : b));
          const to = new Vector3(x + s * (w / 2 - 0.9), y0 + 6, z + (i % 2 ? b : a));
          const bar = this.show(new Mesh(g, steel));
          bar.position.copy(from).add(to).multiplyScalar(0.5);
          bar.scale.y = from.distanceTo(to);
          bar.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), to.sub(from).normalize());
          bar.castShadow = true;
        }
  }

  /** A jump. */
  private kicker(at: Vector3, heading: number) {
    const [w, long, high] = [4.6, 13, 1.7];
    const shape = new Shape();
    shape.moveTo(0, 0);
    for (let i = 1; i <= 12; i++) shape.lineTo((i / 12) * long, high * (i / 12) ** 1.35);
    shape.lineTo(long, 0);
    const g = this.keep(new ExtrudeGeometry(shape, { depth: w, bevelEnabled: false }));
    g.translate(-long / 2, 0, -w / 2);
    g.rotateY(-Math.PI / 2);
    const material = this.surface('wood', 1);
    material.color.setRGB(1.9, 1.8, 1.65);
    const mesh = this.show(new Mesh(g, material));
    mesh.position.copy(at);
    mesh.rotation.y = heading;
    mesh.castShadow = mesh.receiveShadow = true;
    q.setFromAxisAngle(new Vector3(0, 1, 0), heading);
    // Solid wedges: soft metal would get caught in a hollow shape.
    const pieces = 6;
    const rise = (t: number) => high * t ** 1.35;
    for (let i = 0; i < pieces; i++) {
      const [a, b] = [i / pieces, (i + 1) / pieces];
      const points: number[] = [];
      for (const x of [-w / 2, w / 2])
        for (const [t, y] of [
          [a, -0.4],
          [b, -0.4],
          [a, rise(a)],
          [b, rise(b)],
        ])
          points.push(x, y, (t - 0.5) * long);
      this.world.rapier.createCollider(
        RAPIER.ColliderDesc.convexHull(new Float32Array(points))!
          .setTranslation(at.x, at.y, at.z)
          .setRotation(q)
          .setFriction(0.9)
          .setCollisionGroups(groups(RAMP)),
        this.fixed,
      );
    }
  }

  // ---- things to hit --------------------------------------------------------------------------------

  private bricks(at: Vector3) {
    const [bw, bh, bd] = [0.62, 0.26, 0.3];
    const places = [];
    const r = random(3);
    // Each row sits a quarter of a brick over from the last. Any more and the ends would fall off by themselves.
    for (let row = 0; row < 9; row++)
      for (let i = 0; i < 11; i++)
        places.push({
          at: new Vector3(
            at.x + (i - 5 + (row % 2 ? 0.125 : -0.125)) * bw,
            at.y + bh / 2 + row * bh,
            at.z + (r() - 0.5) * 0.02,
          ),
        });
    const g = new BoxGeometry(bw - 0.012, bh - 0.004, bd);
    const material = this.keep(
      new MeshStandardMaterial({ roughness: 0.92, normalMap: this.stage.texture('concrete-normal', 1) }),
    );
    const base = new Color();
    this.many('brick', g, material, places, () => RAPIER.ColliderDesc.cuboid(bw / 2 - 0.006, bh / 2, bd / 2), 26, {
      friction: 0.75,
      colors: (i) => base.setHSL(0.035 + (((i * 37) % 11) - 5) * 0.0022, 0.5, 0.27 + ((i * 53) % 13) * 0.009),
    });
  }

  private drums(at: Vector3) {
    const [r, h] = [0.29, 0.88];
    const profile = [
      [0, 0],
      [r - 0.02, 0],
      [r, 0.02],
      [r - 0.008, 0.05],
      [r - 0.008, 0.28],
      [r + 0.006, 0.3],
      [r - 0.008, 0.32],
      [r - 0.008, 0.57],
      [r + 0.006, 0.59],
      [r - 0.008, 0.61],
      [r - 0.008, h - 0.04],
      [r, h - 0.02],
      [r - 0.015, h],
      [r - 0.03, h - 0.025],
      [0, h - 0.025],
    ].map(([x, y]) => new Vector2(x, y - h / 2));
    const g = new LatheGeometry(profile, 28);
    const places = [];
    for (let row = 0; row < 4; row++)
      for (let i = 0; i < 5 - row; i++)
        for (let k = 0; k < 2; k++)
          places.push({ at: new Vector3(at.x + (i - (4 - row) / 2) * 0.62, h / 2 + row * h, at.z + k * 0.64) });
    const colors = [0x1f5d86, 0xb4471b, 0x3a6a3d, 0xb9992a, 0x6b6e70].map((c) => new Color(c));
    this.many(
      'drum',
      g,
      this.keep(new MeshStandardMaterial({ roughness: 0.42, metalness: 0.55 })),
      places,
      () => RAPIER.ColliderDesc.cylinder(h / 2, r),
      22,
      { colors: (i) => colors[(i * 7) % 5], bounce: 0.2 },
    );
  }

  private crateGeometry(s: number) {
    // Planks with a frame around each side, as one shape.
    const parts: BufferGeometry[] = [new BoxGeometry(s * 0.95, s * 0.95, s * 0.95)];
    const t = s * 0.11;
    for (const y of [-1, 1])
      for (const z of [-1, 1]) {
        parts.push(new BoxGeometry(s, t, t).translate(0, (y * (s - t)) / 2, (z * (s - t)) / 2));
        parts.push(new BoxGeometry(t, t, s - 2 * t).translate((y * (s - t)) / 2, (z * (s - t)) / 2, 0));
        parts.push(new BoxGeometry(t, s - 2 * t, t).translate((y * (s - t)) / 2, 0, (z * (s - t)) / 2));
      }
    return merge(parts);
  }

  private crates(at: Vector3) {
    const s = 1.05;
    const places = [];
    for (let row = 0; row < 4; row++)
      for (let i = 0; i < 4 - row; i++)
        for (let k = 0; k < (row < 2 ? 2 : 1); k++)
          places.push({
            at: new Vector3(at.x + (i - (3 - row) / 2) * (s + 0.02), s / 2 + row * s, at.z + k * (s + 0.02)),
            turn: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), ((i + row + k) % 4) * (Math.PI / 2)),
          });
    const tint = new Color();
    this.many(
      'crate',
      this.crateGeometry(s),
      this.surface('wood', 1),
      places,
      () => RAPIER.ColliderDesc.cuboid(s / 2, s / 2, s / 2),
      38,
      {
        colors: (i) => tint.setRGB(2.3, 2.15, 1.95).multiplyScalar(0.85 + ((i * 29) % 9) * 0.03),
      },
    );
  }

  private boxes(at: Vector3) {
    const s = 0.8;
    const places = [];
    const r = random(12);
    for (let row = 0; row < 5; row++)
      for (let i = 0; i < 5; i++)
        for (let k = 0; k < 2; k++)
          places.push({
            at: new Vector3(at.x + (i - 2) * (s + 0.02), s * 0.35 + row * s * 0.7, at.z + 6 + k * (s + 0.02)),
            turn: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (r() - 0.5) * 0.12),
          });
    const g = new BoxGeometry(s, s * 0.7, s);
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d')!;
    x.fillStyle = '#a57c50';
    x.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 128; i += 3) {
      x.fillStyle = `rgba(90,60,30,${0.05 + r() * 0.08})`;
      x.fillRect(i, 0, 1, 128);
    }
    x.fillStyle = 'rgba(214,190,150,.75)';
    x.fillRect(0, 56, 128, 15);
    const map = this.keep(new CanvasTexture(c));
    map.colorSpace = SRGBColorSpace;
    this.many(
      'box',
      g,
      this.keep(new MeshStandardMaterial({ map, roughness: 0.92 })),
      places,
      () => RAPIER.ColliderDesc.cuboid(s / 2, s * 0.35, s / 2),
      3.5,
      {
        damping: 0.5,
      },
    );
  }

  private pins(at: Vector3) {
    const h = 2.3;
    const k = h / 0.381;
    const profile = [
      [0, 0],
      [0.0258, 0],
      [0.036, 0.019],
      [0.0498, 0.057],
      [0.0575, 0.086],
      [0.0605, 0.114],
      [0.058, 0.149],
      [0.047, 0.186],
      [0.0325, 0.222],
      [0.0238, 0.254],
      [0.0236, 0.276],
      [0.027, 0.3],
      [0.0318, 0.33],
      [0.0323, 0.343],
      [0.029, 0.362],
      [0.019, 0.376],
      [0, 0.381],
    ].map(([r, y]) => new Vector2(r * k, y * k - h / 2));
    const g = new LatheGeometry(profile, 26);
    // The stripes go straight into the colour of the points.
    const pos = g.getAttribute('position');
    const color = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const y = (pos.getY(i) + h / 2) / h;
      const red = (y > 0.63 && y < 0.67) || (y > 0.7 && y < 0.74);
      color.set(red ? [0.62, 0.02, 0.02] : [0.9, 0.88, 0.82], i * 3);
    }
    g.setAttribute('color', new BufferAttribute(color, 3));
    const places = [];
    for (let row = 0; row < 4; row++)
      for (let i = 0; i <= row; i++)
        places.push({ at: new Vector3(at.x + (i - row / 2) * 1.5, h / 2, at.z + row * 1.35) });
    const hull = new Float32Array(
      profile.flatMap((v) =>
        Array.from({ length: 8 }, (_, i) => [
          v.x * Math.cos((i * Math.PI) / 4),
          v.y,
          v.x * Math.sin((i * Math.PI) / 4),
        ]).flat(),
      ),
    );
    this.many(
      'pin',
      g,
      this.keep(
        new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 }),
      ),
      places,
      () => RAPIER.ColliderDesc.convexHull(hull)!,
      34,
      { bounce: 0.35 },
    );
  }

  private tyres(at: Vector3) {
    const [r, t] = [0.33, 0.115];
    const g = new TorusGeometry(r - t, t, 12, 26).rotateX(Math.PI / 2).scale(1, 0.95, 1);
    const places = [];
    for (let i = 0; i < 9; i++)
      for (let row = 0; row < 4; row++)
        places.push({ at: new Vector3(at.x + (i - 4) * 0.68, 0.11 + row * 0.218, at.z + (i % 2) * 0.3) });
    const colors = [new Color(0x1b1b1b), new Color(0xb9b5aa), new Color(0x8f1f16)];
    this.many(
      'tyre',
      g,
      this.keep(new MeshStandardMaterial({ roughness: 0.93 })),
      places,
      () => RAPIER.ColliderDesc.cylinder(0.109, r),
      9,
      {
        friction: 0.9,
        bounce: 0.35,
        colors: (i) => colors[i % 4 === 3 ? ((i >> 2) % 2) + 1 : 0],
      },
    );
  }

  private cones() {
    const h = 0.72;
    const cone = new LatheGeometry(
      [
        [0, h],
        [0.028, h],
        [0.036, h - 0.02],
        [0.15, 0.05],
        [0.16, 0.04],
        [0.15, 0.03],
      ]
        .reverse()
        .map(([x, y]) => new Vector2(x, y)),
      22,
    );
    const g = merge([cone, new BoxGeometry(0.42, 0.04, 0.42).translate(0, 0.02, 0)]).translate(0, -h / 2, 0);
    const pos = g.getAttribute('position');
    const color = new Float32Array(pos.count * 3);
    // More rings than the shape has points would need, so the white band is a separate thin sleeve.
    for (let i = 0; i < pos.count; i++) color.set([0.86, 0.16, 0.02], i * 3);
    const sleeve = new CylinderGeometry(0.073, 0.106, 0.2, 22, 1, true).translate(0, 0.02, 0);
    const white = new Float32Array(sleeve.getAttribute('position').count * 3).fill(0.88);
    g.setAttribute('color', new BufferAttribute(color, 3));
    sleeve.setAttribute('color', new BufferAttribute(white, 3));
    const both = merge([g, sleeve], true);
    const places = [];
    for (let i = 0; i < 9; i++) places.push({ at: new Vector3(-26 + (i % 2 ? 1.6 : -1.6), h / 2, -38 + i * 4.6) });
    for (const x of [-3.4, 3.4]) places.push({ at: new Vector3(-48 + x, h / 2, -26) });
    this.many(
      'cone',
      both,
      this.keep(new MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })),
      places,
      () =>
        RAPIER.ColliderDesc.convexHull(
          new Float32Array([
            -0.21,
            -h / 2,
            -0.21,
            0.21,
            -h / 2,
            -0.21,
            0.21,
            -h / 2,
            0.21,
            -0.21,
            -h / 2,
            0.21,
            0.03,
            h / 2,
            0.03,
            -0.03,
            h / 2,
            -0.03,
            0.03,
            h / 2,
            -0.03,
            -0.03,
            h / 2,
            0.03,
          ]),
        )!,
      2.6,
      { damping: 0.4 },
    );
  }

  /** A row of shop windows. */
  private glass(at: Vector3) {
    const frame = this.keep(new MeshStandardMaterial({ color: 0x2c2f31, roughness: 0.4, metalness: 0.7 }));
    const pane = this.keep(
      new MeshPhysicalMaterial({
        color: 0xbfd8d2,
        roughness: 0.02,
        transparent: true,
        opacity: 0.22,
        envMapIntensity: 1.6,
        clearcoat: 1,
      }),
    );
    const g = this.keep(new BoxGeometry(2.1, 2.5, 0.02));
    for (let i = 0; i < 4; i++) {
      const here = new Vector3(at.x + (i - 1.5) * 2.3, 1.36, at.z);
      const mesh = this.show(new Mesh(g, pane));
      mesh.position.copy(here);
      mesh.renderOrder = 3;
      const body = this.world.rapier.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(here.x, here.y, here.z),
      );
      // Only a feeler: anything big that touches it goes straight through, in pieces.
      this.world.rapier.createCollider(
        RAPIER.ColliderDesc.cuboid(1.05, 1.25, 0.12).setSensor(true).setCollisionGroups(groups(WORLD)),
        body,
      );
      this.panes.push({ mesh, body, at: here, whole: true });
      this.block([2.3, 0.1, 0.12], new Vector3(here.x, 0.05, at.z), frame);
    }
  }
  /** Breaks any window this box is in. */
  touchGlass(at: Vector3, velocity: Vector3) {
    for (const g of this.panes) {
      if (!g.whole) continue;
      if (Math.abs(at.x - g.at.x) > 2 || Math.abs(at.z - g.at.z) > 2.4 || at.y > 3) continue;
      if (Math.abs(at.z - g.at.z) < 2.1 && velocity.length() > 1.2) {
        g.whole = false;
        g.mesh.visible = false;
        for (let k = 0; k < 4; k++)
          this.effects.shatter(
            p.copy(g.at).add(new Vector3((k % 2) - 0.5, (k >> 1) - 0.3, 0)),
            velocity,
            42,
            0.6,
            [0.5, 0.62, 0.58],
          );
        this.sounds.play('glass', { at: g.at, gain: 1, reach: 24 });
      }
    }
  }

  /** Steel posts that don't move at all: they wrap the car around themselves. */
  private poles() {
    const steel = this.keep(new MeshStandardMaterial({ color: 0xd8a51d, roughness: 0.5, metalness: 0.2 }));
    const band = this.keep(new MeshStandardMaterial({ color: 0x17181a, roughness: 0.6 }));
    for (const [x, z] of [
      [-6.5, 36],
      [6.5, 42],
      [30, 26],
      [-36, -20],
      [36, 34],
    ]) {
      const g = this.keep(new CylinderGeometry(0.17, 0.17, 3.4, 20));
      const pole = this.show(new Mesh(g, steel));
      pole.position.set(x, 1.7, z);
      pole.castShadow = pole.receiveShadow = true;
      for (const y of [0.9, 1.7, 2.5]) {
        const b = this.show(new Mesh(this.keep(new CylinderGeometry(0.173, 0.173, 0.28, 20)), band));
        b.position.set(x, y, z);
      }
      this.world.rapier.createCollider(
        RAPIER.ColliderDesc.cylinder(1.7, 0.17)
          .setTranslation(x, 1.7, z)
          .setFriction(0.5)
          .setCollisionGroups(groups(WORLD)),
        this.fixed,
      );
    }
  }

  private containers() {
    const wave = document.createElement('canvas');
    wave.width = 64;
    wave.height = 4;
    const x = wave.getContext('2d')!;
    for (let i = 0; i < 64; i++) {
      // The slope of a boxy wave, as a normal map.
      const t = (i / 64) * Math.PI * 2;
      const s = clamp(Math.cos(t) * 2.2, -1, 1) * (Math.abs(Math.sin(t)) < 0.75 ? 1 : 0.1);
      x.fillStyle = `rgb(${Math.round(128 + s * 88)},128,${Math.round(225 - Math.abs(s) * 50)})`;
      x.fillRect(i, 0, 1, 4);
    }
    const make = (color: number) => {
      const map = this.keep(new CanvasTexture(wave));
      map.wrapS = map.wrapT = 1000;
      map.repeat.set(1, 1);
      return this.keep(
        new MeshStandardMaterial({
          color,
          roughness: 0.55,
          metalness: 0.35,
          normalMap: map,
          normalScale: new Vector2(1.1, 1.1),
        }),
      );
    };
    const colors = [0x1d4b66, 0x8e3420, 0x5c6b3c, 0xa08a3a, 0x565b5f];
    const mats = colors.map(make);
    const turn = (a: number) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), a);
    const list: [number, number, number, number, number][] = [
      [-10.5, 1.3, 64, 0.06, 0],
      [-4, 1.3, 67, Math.PI / 2 + 0.1, 1],
      [-9, 3.9, 64.6, 0.2, 2],
      [10, 1.3, 66, 0.35, 3],
      [62, 1.3, 30, 0.05, 1],
      [62, 3.9, 30.3, 0, 4],
      [-66, 1.3, 10, 0.02, 0],
      [-66, 1.3, 24, -0.05, 2],
      [-66, 3.9, 17, 0.03, 3],
    ];
    for (const [cx, y, cz, a, c] of list) this.block([2.44, 2.6, 6.06], new Vector3(cx, y, cz), mats[c], turn(a), 0.28);
  }

  /** Drive in, and it comes down. */
  private buildPress(at: Vector3) {
    const steel = this.keep(new MeshStandardMaterial({ color: 0xc78a12, roughness: 0.48, metalness: 0.35 }));
    const dark = this.keep(new MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.5, metalness: 0.7 }));
    const shiny = this.keep(new MeshStandardMaterial({ color: 0xd5d8da, roughness: 0.14, metalness: 1 }));
    const [w, long, high] = [4.6, 6.6, 4.6];
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        this.block([0.34, high, 0.5], new Vector3(at.x + (x * w) / 2, high / 2, at.z + z * (long / 2 - 0.3)), steel);
    this.block([w + 0.34, 0.7, long], new Vector3(at.x, high + 0.3, at.z), steel);
    const plate = this.show(new Mesh(this.keep(new BoxGeometry(w - 0.5, 0.46, long - 0.2)), dark));
    plate.castShadow = plate.receiveShadow = true;
    const body = this.world.rapier.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, 3.7, at.z),
    );
    this.world.rapier.createCollider(
      RAPIER.ColliderDesc.cuboid((w - 0.5) / 2, 0.23, (long - 0.2) / 2)
        .setFriction(0.6)
        .setCollisionGroups(groups(WORLD)),
      body,
    );
    const rods: Object3D[] = [];
    for (const z of [-1.7, 1.7]) {
      const rod = this.show(new Mesh(this.keep(new CylinderGeometry(0.15, 0.15, 1, 20)), shiny));
      rod.position.set(at.x, 0, at.z + z);
      rod.castShadow = true;
      rods.push(rod);
    }
    this.press = { body, plate, rods, height: 3.7, going: 0, wait: 0 };
    this.pressAt = at.clone();
    this.movePress();
  }
  private pressAt = new Vector3();
  private readonly pressSound = { on: false };

  private movePress() {
    const { plate, rods, height } = this.press;
    plate.position.set(this.pressAt.x, height, this.pressAt.z);
    for (const r of rods) {
      const top = 4.6;
      r.scale.y = Math.max(0.05, top - height);
      r.position.y = (top + height) / 2;
    }
  }

  /** Is this point on the press? */
  inPress(at: Vector3) {
    return Math.abs(at.x - this.pressAt.x) < 1.8 && Math.abs(at.z - this.pressAt.z) < 2.7 && at.y < 2;
  }

  /** A ball on a chain that never quite stops. */
  private wrecker(at: Vector3) {
    const top = new Vector3(at.x, 11, at.z + 4);
    const steel = this.keep(new MeshStandardMaterial({ color: 0xc78a12, roughness: 0.5, metalness: 0.35 }));
    const iron = this.keep(new MeshStandardMaterial({ color: 0x232527, roughness: 0.42, metalness: 0.85 }));
    this.block([0.6, 11.4, 0.6], new Vector3(at.x - 6, 5.7, top.z), steel);
    this.block([0.6, 11.4, 0.6], new Vector3(at.x + 6, 5.7, top.z), steel);
    this.block([12.6, 0.6, 0.6], new Vector3(at.x, 11.4, top.z), steel);
    const long = 9.6;
    const r = 0.8;
    const ball = this.show(new Mesh(this.keep(new SphereGeometry(r, 32, 24)), iron));
    ball.castShadow = ball.receiveShadow = true;
    const angle = 0.85;
    const start = new Vector3(top.x + Math.sin(angle) * long, top.y - Math.cos(angle) * long, top.z);
    const body = this.world.rapier.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(start.x, start.y, start.z).setCanSleep(false).setLinearDamping(0),
    );
    this.world.rapier.createCollider(
      RAPIER.ColliderDesc.ball(r)
        .setMass(1500)
        .setFriction(0.4)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(60000)
        .setCollisionGroups(groups(WORLD)),
      body,
    );
    this.world.rapier.createImpulseJoint(
      RAPIER.JointData.rope(long, { x: top.x, y: top.y, z: top.z }, { x: 0, y: 0, z: 0 }),
      this.fixed,
      body,
      true,
    );
    const rope = this.show(new Mesh(this.keep(new CylinderGeometry(0.045, 0.045, 1, 8)), iron));
    rope.castShadow = true;
    const thing = this.world.add({ kind: 'ball', body, object: ball });
    this.moved.push({ thing, at: start, turn: new Quaternion() });
    this.ball = { thing, rope, top };
  }

  /**
   * A tall pin on a small foot slowly rocks itself over. So they stand in thick air, so to speak, until something
   * knocks one.
   */
  private steady() {
    for (const { thing } of this.moved) {
      if (thing.kind !== 'pin' || thing.body.isSleeping()) continue;
      const v = thing.body.linvel();
      const calm = Math.hypot(v.x, v.y, v.z) < 0.35 && thing.body.rotation().w > 0.995;
      thing.body.setAngularDamping(calm ? 12 : 0.15);
    }
  }

  private machines(dt: number) {
    this.steady();
    // The press waits a moment, comes down slowly and hard, holds, and goes back up.
    const s = this.press;
    if (s.going === 0 && this.underPress()) {
      s.wait += dt;
      if (s.wait > 0.9) s.going = 1;
    } else if (s.going === 0) s.wait = 0;
    if (s.going === 1) {
      s.height -= dt * (s.height > 1.8 ? 0.9 : 0.42);
      if (s.height < 0.86) {
        s.going = 2;
        s.wait = 1.1;
      }
    } else if (s.going === 2) {
      s.wait -= dt;
      if (s.wait < 0) s.going = 3;
    } else if (s.going === 3) {
      s.height += dt * 0.9;
      if (s.height >= 3.7) {
        s.height = 3.7;
        s.going = 4;
      }
    } else if (s.going === 4 && !this.underPress()) s.going = 0;
    this.pressing = s.going === 1 || s.going === 3 ? 1 : 0;
    s.body.setNextKinematicTranslation({ x: this.pressAt.x, y: s.height, z: this.pressAt.z });

    // The ball gets a push at the bottom of each swing, just enough to keep going.
    const b = this.ball.thing.body;
    const at = b.translation();
    const v = b.linvel();
    const off = at.x - this.ball.top.x;
    if (Math.abs(off) < 2.2 && Math.abs(v.x) < 9.6)
      b.applyImpulse({ x: Math.sign(v.x || 1) * 1500 * 1.5 * dt, y: 0, z: (this.ball.top.z - at.z) * 200 * dt }, true);
  }

  private dusty = 0;
  private heard(hit: Hit) {
    if (this.world.time < this.settled) return;
    for (const [t, other] of [
      [hit.a, hit.b],
      [hit.b, hit.a],
    ]) {
      if (!t) continue;
      const voice = VOICE[t.kind];
      if (!voice || (t.kind === 'brick' && other?.kind === 'brick' && hit.speed < 1.5)) continue;
      const v = clamp(hit.speed / voice.full);
      if (v < 0.06) continue;
      this.sounds.play(voice.sound, {
        at: hit.point,
        gain: voice.gain * (0.15 + v),
        rate: 0.92 + v * 0.14,
        filter: v < 0.5 ? { type: 'lowpass', freq: 700 + v * 9000 } : undefined,
        throttle: voice.every,
        reach: 9 + v * 14,
      });
      if (t.kind === 'brick' && v > 0.45 && this.world.time > this.dusty) {
        this.dusty = this.world.time + 0.035;
        this.effects.dust(hit.point, 1, 1.4, [0.3, 0.255, 0.225]);
      }
      return;
    }
  }

  /** How loud the press is, for its sound. */
  get pressNoise() {
    return { on: this.pressing, at: this.pressAt };
  }

  frame() {
    this.movePress();
    const { rope, top, thing } = this.ball;
    const at = thing.object!.position;
    rope.position.copy(at).add(top).multiplyScalar(0.5);
    rope.scale.y = at.distanceTo(top);
    rope.quaternion.setFromUnitVectors(p.set(0, 1, 0), q3.copy(top).sub(at).normalize());
  }

  private settled = 0.6;
  /** Puts everything back. */
  reset() {
    this.settled = this.world.time + 0.6;
    for (const { thing, at, turn } of this.moved) {
      const b = thing.body;
      b.setTranslation(at, false);
      b.setRotation(turn, false);
      b.setLinvel({ x: 0, y: 0, z: 0 }, false);
      b.setAngvel({ x: 0, y: 0, z: 0 }, false);
      this.world.placed(thing);
      if (thing.kind === 'ball') b.wakeUp();
      else b.sleep();
    }
    for (const g of this.panes) g.whole = g.mesh.visible = true;
    Object.assign(this.press, { height: 3.7, going: 0, wait: 0 });
    this.press.body.setTranslation({ x: this.pressAt.x, y: 3.7, z: this.pressAt.z }, false);
  }

  dispose() {
    for (const o of this.objects) this.scene.remove(o);
    for (const t of this.trash) t.dispose();
    this.sun.dispose();
    this.scene.environment?.dispose();
  }
}

const q3 = new Vector3();

/** Joins shapes into one. */
function merge(list: BufferGeometry[], colored = false): BufferGeometry {
  const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
  const total = flat.reduce((n, g) => n + g.getAttribute('position').count, 0);
  const out = new BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ...(colored ? [['color', 3]] : [])] as [
    string,
    number,
  ][]) {
    const data = new Float32Array(total * size);
    let at = 0;
    for (const g of flat) {
      const a = g.getAttribute(name);
      data.set(a.array as Float32Array, at);
      at += a.count * size;
    }
    out.setAttribute(name, new BufferAttribute(data, size));
  }
  for (const g of [...list, ...flat]) g.dispose();
  return out;
}
