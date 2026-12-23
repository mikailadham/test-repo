/** Smoke, fire, dust, sparks and bits of glass. Moved on the processor, drawn in one go each. */
import {
  BufferAttribute,
  CustomBlending,
  DataTexture,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  RedFormat,
  RepeatWrapping,
  ShaderMaterial,
  Vector3,
  type Scene,
} from 'three';
import { clamp, random } from './noise';

/** Cloudy noise that tiles, made once. */
let cloud: DataTexture | null = null;
function clouds() {
  if (cloud) return cloud;
  const n = 256;
  const data = new Uint8Array(n * n);
  const sum = new Float32Array(n * n);
  let size = 4;
  let loud = 1;
  for (let o = 0; o < 6; o++) {
    const r = random(40 + o);
    const g = Float32Array.from({ length: size * size }, r);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const [u, v] = [(x / n) * size, (y / n) * size];
        const [i, j] = [Math.floor(u), Math.floor(v)];
        const s = (t: number) => t * t * (3 - 2 * t);
        const [a, b] = [s(u - i), s(v - j)];
        const at = (p: number, q: number) => g[((q + size) % size) * size + ((p + size) % size)];
        sum[y * n + x] +=
          loud *
          ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b);
      }
    size *= 2;
    loud *= 0.55;
  }
  const max = Math.max(...sum);
  const min = Math.min(...sum);
  for (let i = 0; i < data.length; i++) data[i] = ((sum[i] - min) / (max - min)) * 255;
  cloud = new DataTexture(data, n, n, RedFormat);
  cloud.wrapS = cloud.wrapT = RepeatWrapping;
  cloud.magFilter = LinearFilter;
  cloud.minFilter = LinearMipmapLinearFilter;
  cloud.generateMipmaps = true;
  cloud.needsUpdate = true;
  return cloud;
}

export interface Puff {
  at: Vector3;
  velocity: Vector3;
  /** Metres across, when it starts and when it ends. */
  size: [number, number];
  life: number;
  color?: [number, number, number];
  alpha?: number;
  /** How fast it rises (or, below 0, falls), in m/s². */
  lift?: number;
  /** How quickly the air stops it, per second. */
  drag?: number;
  /** For bits: how much they bounce off the ground at y = 0. */
  bounce?: number;
  /** The height of the ground here. */
  floor?: number;
}

type Look = 'smoke' | 'fire' | 'spark' | 'shard';

const VERTEX = /* glsl */ `
attribute vec4 place; // xyz, size
attribute vec4 tint;  // rgb, alpha
attribute vec4 more;  // age 0-1, seed, turn, stretch
attribute vec3 along; // where it's heading, for sparks
varying vec2 vUv;
varying vec4 vTint;
varying vec2 vMore;
varying float vFar;
void main() {
  vUv = uv; vTint = tint; vMore = more.xy;
  vec4 mv = viewMatrix * vec4(place.xyz, 1.0);
  vec2 q = position.xy;
  #ifdef STREAK
    vec3 d = (viewMatrix * vec4(along, 0.0)).xyz;
    vec2 dir = length(d.xy) > 1e-4 ? normalize(d.xy) : vec2(0.0, 1.0);
    mv.xy += dir * q.y * place.w * (1.0 + length(d) * 0.35) + vec2(-dir.y, dir.x) * q.x * place.w * 0.16;
  #else
    float s = sin(more.z), c = cos(more.z);
    q.y *= more.w;
    mv.xy += mat2(c, s, -s, c) * q * place.w;
  #endif
  vFar = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const FRAGMENTS: Record<Look, string> = {
  smoke: /* glsl */ `
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    vec2 s = vUv * 0.42 + vec2(vMore.y * 7.31, vMore.y * 3.17);
    float n = texture2D(cloud, s + vec2(0.0, -vMore.x * 0.10)).r;
    float n2 = texture2D(cloud, s * 2.1 + vec2(vMore.x * 0.08, 0.0)).r;
    float body = n * 0.65 + n2 * 0.35;
    float a = smoothstep(1.0, 0.15, r + (body - 0.5) * 0.9);
    a *= smoothstep(0.0, 0.08, vMore.x) * (1.0 - smoothstep(0.45, 1.0, vMore.x)) ;
    // Lit from the sun's side, darker underneath.
    float e = 0.02;
    float up = texture2D(cloud, s + sunSide * e).r - n;
    float light = clamp(0.62 + dot(p, sunSide) * 0.3 - up * 3.2 , 0.18, 1.25);
    vec3 col = vTint.rgb * light;
    a = clamp(a * vTint.a * near, 0.0, 1.0);
    gl_FragColor = vec4(col * a, a);`,
  fire: /* glsl */ `
    vec2 p = vUv * 2.0 - 1.0;
    float t = vMore.x;
    float n = texture2D(cloud, vec2(vUv.x * 0.36 + vMore.y * 5.3, vUv.y * 0.30 - t * 0.55 + vMore.y * 2.1)).r;
    float n2 = texture2D(cloud, vec2(vUv.x * 0.9 - vMore.y, vUv.y * 0.7 - t * 1.1)).r;
    float shape = 1.0 - length(vec2(p.x * (1.2 + 0.8 * vUv.y), p.y * 0.95 + 0.12));
    float f = shape * 1.05 + (n - 0.5) * 2.1 + (n2 - 0.5) * 0.8 - 0.12 - t * t * 0.9;
    f *= smoothstep(0.0, 0.1, t);
    float a = smoothstep(0.05, 0.42, f) * smoothstep(1.0, 0.75, length(p));
    vec3 col = mix(vec3(0.55, 0.045, 0.004), vec3(1.0, 0.26, 0.02), smoothstep(0.08, 0.5, f));
    col = mix(col, vec3(1.0, 0.62, 0.16), smoothstep(0.5, 1.05, f));
    // Covers what's behind it a little, so flames in front of flames don't add up to white.
    gl_FragColor = vec4(col * a * vTint.a * near * 1.35, a * 0.42 * vTint.a * near);`,
  spark: /* glsl */ `
    vec2 p = vUv * 2.0 - 1.0;
    float a = (1.0 - smoothstep(0.0, 1.0, abs(p.x))) * (1.0 - smoothstep(0.3, 1.0, abs(p.y)));
    gl_FragColor = vec4(vTint.rgb * a * vTint.a * (1.0 - vMore.x) * 4.0, 0.0);`,
  shard: /* glsl */ `
    vec2 p = vUv * 2.0 - 1.0;
    float edge = abs(p.x) * 1.2 + abs(p.y + p.x * 0.4 * sin(vMore.y * 40.0));
    if (edge > 0.95) discard;
    float glint = pow(abs(sin(vMore.y * 60.0 + vMore.x * 30.0)), 24.0);
    float a = vTint.a * (1.0 - smoothstep(0.85, 1.0, vMore.x));
    gl_FragColor = vec4((vTint.rgb + glint * 1.6) * a, a);`,
};

const go = new Vector3();

export class Particles {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly place: InstancedBufferAttribute;
  private readonly tint: InstancedBufferAttribute;
  private readonly more: InstancedBufferAttribute;
  private readonly along: InstancedBufferAttribute;
  private readonly alive: (Puff & { age: number; seed: number; turn: number; spin: number })[] = [];
  wind = new Vector3(0.5, 0, 0.25);
  /** The height of the ground, for anything that doesn't say. */
  floor = 0;
  private rnd = random(9);

  constructor(
    private readonly scene: Scene,
    private readonly look: Look,
    private readonly most: number,
  ) {
    const g = new InstancedBufferGeometry();
    g.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3),
    );
    g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const make = (n: number) => new InstancedBufferAttribute(new Float32Array(most * n), n).setUsage(DynamicDrawUsage);
    g.setAttribute('place', (this.place = make(4)));
    g.setAttribute('tint', (this.tint = make(4)));
    g.setAttribute('more', (this.more = make(4)));
    g.setAttribute('along', (this.along = make(3)));
    g.instanceCount = 0;
    this.material = new ShaderMaterial({
      uniforms: { cloud: { value: clouds() }, sunSide: { value: [0.45, 0.75] } },
      defines: look === 'spark' ? { STREAK: 1 } : {},
      vertexShader: VERTEX,
      fragmentShader: `uniform sampler2D cloud; uniform vec2 sunSide; varying vec2 vUv; varying vec4 vTint; varying vec2 vMore; varying float vFar;
        void main() { float near = smoothstep(0.4, 1.8, vFar); ${FRAGMENTS[look]}
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    });
    this.mesh = new Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = { smoke: 5, shard: 4, fire: 6, spark: 7 }[look];
    scene.add(this.mesh);
  }

  get count() {
    return this.alive.length;
  }

  add(p: Puff) {
    if (this.alive.length >= this.most) this.alive.shift();
    this.alive.push({
      ...p,
      at: p.at.clone(),
      velocity: p.velocity.clone(),
      age: 0,
      seed: this.rnd(),
      turn: this.look === 'fire' ? (this.rnd() - 0.5) * 0.5 : this.rnd() * 6.28,
      spin: (this.rnd() - 0.5) * (this.look === 'shard' ? 12 : 0.6),
    });
  }

  update(dt: number) {
    const drift = this.look === 'smoke' ? 1 : this.look === 'fire' ? 0.3 : 0;
    let k = 0;
    for (const a of this.alive) {
      a.age += dt;
      if (a.age >= a.life) continue;
      const slow = Math.exp(-(a.drag ?? 0.8) * dt);
      go.copy(this.wind).multiplyScalar(drift);
      a.velocity.sub(go).multiplyScalar(slow).add(go);
      a.velocity.y += (a.lift ?? 0) * dt;
      a.at.addScaledVector(a.velocity, dt);
      if (a.bounce !== undefined && a.at.y < (a.floor ?? this.floor) + 0.015 && a.velocity.y < 0) {
        a.at.y = (a.floor ?? this.floor) + 0.015;
        a.velocity.y *= -a.bounce;
        a.velocity.x *= 0.55;
        a.velocity.z *= 0.55;
        a.spin *= 0.4;
      }
      a.turn += a.spin * dt;
      // Clouds rest on the ground instead of being cut by it.
      if (this.look === 'smoke') {
        const size = a.size[0] + (a.size[1] - a.size[0]) * (1 - (1 - a.age / a.life) ** 2);
        a.at.y = Math.max(a.at.y, (a.floor ?? this.floor) + size * 0.4);
      }
      this.alive[k++] = a;
    }
    this.alive.length = k;
    for (let i = 0; i < k; i++) {
      const a = this.alive[i];
      const t = a.age / a.life;
      const size = a.size[0] + (a.size[1] - a.size[0]) * (1 - (1 - t) ** 2);
      this.place.setXYZW(i, a.at.x, a.at.y, a.at.z, size);
      const c = a.color ?? [1, 1, 1];
      this.tint.setXYZW(i, c[0], c[1], c[2], clamp(a.alpha ?? 1));
      this.more.setXYZW(i, t, a.seed, a.turn, this.look === 'fire' ? 1.7 : 1);
      if (this.look === 'spark') this.along.setXYZ(i, a.velocity.x, a.velocity.y, a.velocity.z);
    }
    const g = this.mesh.geometry as InstancedBufferGeometry;
    g.instanceCount = k;
    this.mesh.visible = k > 0;
    if (!k) return;
    for (const b of [this.place, this.tint, this.more, this.along]) {
      b.clearUpdateRanges();
      b.addUpdateRange(0, k * b.itemSize);
      b.needsUpdate = true;
    }
  }

  clear() {
    this.alive.length = 0;
    this.update(0);
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
