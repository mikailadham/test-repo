/** Everything loose in the air or on the ground around a car: smoke, fire, sparks, glass, skid marks and oil. */
import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  DynamicDrawUsage,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PointLight,
  Vector3,
  type Scene,
} from 'three';
import { Particles } from '../engine/particles';
import { random } from '../engine/noise';

const MARKS = 1400;
const up = new Vector3(0, 1, 0);
const a = new Vector3();

/** Black lines where tyres slide. */
class Skids {
  readonly mesh: Mesh;
  private readonly pos = new Float32Array(MARKS * 4 * 3);
  private readonly shade = new Float32Array(MARKS * 4 * 4);
  private next = 0;
  private readonly last = new Map<number, { at: Vector3; side: Vector3; index: number }>();

  constructor(private readonly scene: Scene) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage));
    g.setAttribute('color', new BufferAttribute(this.shade, 4).setUsage(DynamicDrawUsage));
    const index = new Uint32Array(MARKS * 6);
    for (let i = 0; i < MARKS; i++)
      index.set(
        [0, 1, 2, 2, 1, 3].map((n) => n + i * 4),
        i * 6,
      );
    g.setIndex(new BufferAttribute(index, 1));
    const m = new MeshBasicMaterial({
      color: 0x050505,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  /** Call every frame for each wheel. `strength` 0 ends the line. */
  mark(wheel: number, at: Vector3 | null, side: Vector3, width: number, strength: number) {
    const last = this.last.get(wheel);
    if (!at || strength < 0.08) {
      this.last.delete(wheel);
      return;
    }
    if (last && last.at.distanceToSquared(at) < 0.02) return;
    if (last && last.at.distanceToSquared(at) < 4) {
      const i = this.next;
      this.next = (this.next + 1) % MARKS;
      const put = (n: number, p: Vector3, s: Vector3, sign: number, dark: number) => {
        a.copy(p).addScaledVector(s, (sign * width) / 2);
        this.pos.set([a.x, a.y + 0.012, a.z], (i * 4 + n) * 3);
        this.shade.set([1, 1, 1, dark], (i * 4 + n) * 4);
      };
      const dark = Math.min(0.75, strength * 0.6);
      put(0, last.at, last.side, 1, dark);
      put(1, last.at, last.side, -1, dark);
      put(2, at, side, 1, dark);
      put(3, at, side, -1, dark);
      const g = this.mesh.geometry;
      g.attributes.position.needsUpdate = true;
      g.attributes.color.needsUpdate = true;
    }
    this.last.set(wheel, { at: at.clone(), side: side.clone(), index: this.next });
  }

  clear() {
    this.pos.fill(0);
    this.last.clear();
    this.mesh.geometry.attributes.position.needsUpdate = true;
  }
  dispose() {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshBasicMaterial).dispose();
  }
}

export class Effects {
  readonly smoke: Particles;
  readonly fire: Particles;
  readonly sparks: Particles;
  readonly shards: Particles;
  readonly skids: Skids;
  readonly glow = new PointLight(0xff7a2a, 0, 16, 1.8);
  readonly rnd = random(77);
  private readonly oil: Mesh;
  private oilSize = 0;
  private oilTo = 0;

  constructor(
    private readonly scene: Scene,
    tier: number,
  ) {
    const k = [0.4, 0.65, 1][tier];
    this.smoke = new Particles(scene, 'smoke', Math.round(420 * k));
    this.fire = new Particles(scene, 'fire', Math.round(260 * k));
    this.sparks = new Particles(scene, 'spark', Math.round(300 * k));
    this.shards = new Particles(scene, 'shard', Math.round(500 * k));
    this.skids = new Skids(scene);
    scene.add(this.glow);
    this.oil = new Mesh(
      new CircleGeometry(1, 28),
      new MeshStandardMaterial({
        color: 0x060505,
        roughness: 0.08,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -6,
      }),
    );
    const p = this.oil.geometry.getAttribute('position');
    for (let i = 1; i < p.count; i++) {
      const s = 0.75 + 0.25 * Math.sin(i * 1.7) + 0.14 * Math.sin(i * 4.1 + 1);
      if (i < p.count - 1) p.setXY(i, p.getX(i) * s, p.getY(i) * s);
    }
    p.setXY(p.count - 1, p.getX(1), p.getY(1));
    this.oil.rotation.x = -Math.PI / 2;
    this.oil.visible = false;
    this.oil.receiveShadow = true;
    this.oil.renderOrder = 1;
    scene.add(this.oil);
  }

  /** Draws one of each out of sight, so the first real smoke or flame doesn't wait for the graphics card. */
  warm() {
    const at = new Vector3(0, -60, 0);
    const velocity = new Vector3();
    for (const p of [this.smoke, this.fire, this.sparks, this.shards])
      p.add({ at, velocity, size: [0.01, 0.01], life: 0.4, floor: -99 });
    this.oil.position.copy(at);
    this.oil.scale.setScalar(0.001);
    this.oil.visible = true;
    this.oilSize = this.oilTo = 0.001;
  }

  spread(amount: number) {
    return (this.rnd() - 0.5) * 2 * amount;
  }

  /** Bright bits of metal. */
  sparkle(at: Vector3, along: Vector3, count: number, speed: number) {
    for (let i = 0; i < count; i++)
      this.sparks.add({
        at,
        velocity: a
          .copy(along)
          .multiplyScalar(0.5 + this.rnd() * 0.6)
          .add(new Vector3(this.spread(speed), this.rnd() * speed * 0.9, this.spread(speed))),
        size: [0.05 + this.rnd() * 0.07, 0.02],
        life: 0.25 + this.rnd() * 0.6,
        color: [1, 0.62 + this.rnd() * 0.25, 0.25],
        lift: -9.8,
        drag: 0.5,
        bounce: 0.35,
      });
  }

  /** A window, or a lamp, in pieces. */
  shatter(
    at: Vector3,
    velocity: Vector3,
    count: number,
    wide: number,
    color: [number, number, number] = [0.42, 0.5, 0.48],
  ) {
    for (let i = 0; i < count; i++)
      this.shards.add({
        at: new Vector3(at.x + this.spread(wide), at.y + this.spread(wide * 0.4), at.z + this.spread(wide)),
        velocity: new Vector3(
          velocity.x * 0.7 + this.spread(2.4),
          velocity.y * 0.4 + this.rnd() * 2.6,
          velocity.z * 0.7 + this.spread(2.4),
        ),
        size: [0.02 + this.rnd() * 0.035, 0.02],
        life: 3 + this.rnd() * 4,
        color,
        alpha: 0.75,
        lift: -9.8,
        drag: 0.35,
        bounce: 0.28,
      });
  }

  /** Dust from a big hit. */
  dust(at: Vector3, count: number, speed: number, color: [number, number, number] = [0.33, 0.31, 0.27]) {
    for (let i = 0; i < count; i++) {
      const turn = this.rnd() * Math.PI * 2;
      this.smoke.add({
        at: new Vector3(
          at.x + this.spread(0.6),
          Math.max(0.15, at.y - 0.2 + this.rnd() * 0.4),
          at.z + this.spread(0.6),
        ),
        velocity: new Vector3(
          Math.cos(turn) * speed * this.rnd(),
          0.4 + this.rnd() * speed * 0.25,
          Math.sin(turn) * speed * this.rnd(),
        ),
        size: [0.4, 1.4 + this.rnd() * 1.6],
        life: 0.7 + this.rnd() * 1.1,
        color,
        alpha: 0.2,
        drag: 1.7,
        lift: 0.1,
      });
    }
  }

  spill(at: Vector3) {
    this.oil.position.set(at.x, at.y + 0.014, at.z);
    this.oil.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), up);
    this.oil.visible = true;
    this.oilSize = 0.05;
    this.oilTo = 0.9;
  }

  /** The height of the ground around the car. */
  set floor(y: number) {
    for (const p of [this.smoke, this.fire, this.sparks, this.shards]) p.floor = y;
  }

  update(dt: number) {
    this.smoke.update(dt);
    this.fire.update(dt);
    this.sparks.update(dt);
    this.shards.update(dt);
    if (this.oil.visible) {
      this.oilSize += (this.oilTo - this.oilSize) * dt * 0.25;
      this.oil.scale.setScalar(this.oilSize);
    }
  }

  clear() {
    for (const p of [this.smoke, this.fire, this.sparks, this.shards]) p.clear();
    this.skids.clear();
    this.oil.visible = false;
    this.glow.intensity = 0;
  }

  dispose() {
    for (const p of [this.smoke, this.fire, this.sparks, this.shards]) p.dispose();
    this.skids.dispose();
    this.oil.geometry.dispose();
    (this.oil.material as MeshStandardMaterial).dispose();
    this.scene.remove(this.oil, this.glow);
    this.glow.dispose();
  }
}
