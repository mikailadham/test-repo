/**
 * What the car is covered in. Each vertex knows its place in the metal lattice (attribute `cell`), and the graphics
 * card moves it to wherever that place has gone, turns the light with it, adds the small folds metal gets when it's
 * crushed, and scrapes or burns the paint.
 */
import {
  Color,
  DoubleSide,
  Matrix4,
  MeshDepthMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RGBADepthPacking,
  type BufferGeometry,
  type DataTexture,
  type Material,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { BufferAttribute } from 'three';
import { locate, NX, NY, NZ, type Metal, type Outline } from './metal';

/** One set per part, so a part that comes off keeps its own bending. */
export interface SkinUniforms {
  bentMap: { value: DataTexture };
  restMap: { value: DataTexture };
  /** 0 until something is bent, which saves work. */
  bentOn: { value: number };
  /** The part's own movement, like a bonnet on its hinge. */
  part: { value: Matrix4 };
  /** 0 to 1: how burnt the car is, and where the fire is (in car space). */
  burnt: { value: number };
  fireAt: { value: [number, number, number] };
  /** How hot the metal by the engine glows. */
  heat: { value: number };
}

export const skinUniforms = (metal: Metal): SkinUniforms => ({
  bentMap: { value: metal.bentMap },
  restMap: { value: metal.restMap },
  bentOn: { value: 0 },
  part: { value: new Matrix4() },
  burnt: { value: 0 },
  fireAt: { value: [0, 0.7, 1.3] },
  heat: { value: 0 },
});

const HEAD = /* glsl */ `
attribute vec3 cell;
uniform highp sampler2D bentMap;
uniform highp sampler2D restMap;
uniform float bentOn;
uniform mat4 part;
varying float vHurt;
varying vec3 vRest;

float folds(vec3 p) {
  vec3 q = p * 7.0;
  float w = sin(q.x * 1.3 + 1.7 * sin(q.z * 0.8 + q.y)) + 0.8 * sin(q.z * 1.9 + 1.3 * sin(q.y * 1.7 - q.x)) ;
  float r = 1.0 - abs(sin(q.y * 1.4 + q.z * 1.1 + 1.6 * sin(q.x * 0.9)));
  return 0.35 * w + 0.9 * (r * r) - 0.35;
}
vec4 bentAt(ivec3 c) { return texelFetch(bentMap, ivec2(c.x + ${NX} * c.y, c.z), 0); }
vec3 restAt(ivec3 c) { return texelFetch(restMap, ivec2(c.x + ${NX} * c.y, c.z), 0).xyz; }

void bend(inout vec3 p, inout vec3 n) {
  vRest = p;
  vHurt = 0.0;
  if (bentOn > 0.5) {
    ivec3 c = ivec3(clamp(floor(cell), vec3(0.0), vec3(${NX - 2}.0, ${NY - 2}.0, ${NZ - 2}.0)));
    vec3 f = cell - vec3(c);
    vec4 b0 = bentAt(c), b1 = bentAt(c + ivec3(1,0,0)), b2 = bentAt(c + ivec3(0,1,0)), b3 = bentAt(c + ivec3(1,1,0));
    vec4 b4 = bentAt(c + ivec3(0,0,1)), b5 = bentAt(c + ivec3(1,0,1)), b6 = bentAt(c + ivec3(0,1,1)), b7 = bentAt(c + ivec3(1,1,1));
    vec3 r0 = restAt(c), r1 = restAt(c + ivec3(1,0,0)), r2 = restAt(c + ivec3(0,1,0)), r3 = restAt(c + ivec3(1,1,0));
    vec3 r4 = restAt(c + ivec3(0,0,1)), r5 = restAt(c + ivec3(1,0,1)), r6 = restAt(c + ivec3(0,1,1)), r7 = restAt(c + ivec3(1,1,1));
    vec4 lo = mix(mix(b0, b1, f.x), mix(b2, b3, f.x), f.y);
    vec4 hi = mix(mix(b4, b5, f.x), mix(b6, b7, f.x), f.y);
    vec4 moved = mix(lo, hi, f.z);
    // How the metal around this point is stretched and turned.
    mat3 D = mat3(
      mix(mix(b1 - b0, b3 - b2, f.y), mix(b5 - b4, b7 - b6, f.y), f.z).xyz,
      mix(mix(b2 - b0, b3 - b1, f.x), mix(b6 - b4, b7 - b5, f.x), f.z).xyz,
      (hi - lo).xyz);
    vec3 rlo = mix(mix(r0, r1, f.x), mix(r2, r3, f.x), f.y);
    vec3 rhi = mix(mix(r4, r5, f.x), mix(r6, r7, f.x), f.y);
    mat3 R = mat3(
      mix(mix(r1 - r0, r3 - r2, f.y), mix(r5 - r4, r7 - r6, f.y), f.z),
      mix(mix(r2 - r0, r3 - r1, f.x), mix(r6 - r4, r7 - r5, f.x), f.z),
      rhi - rlo);
    mat3 F = mat3(1.0) + D * inverse(R);
    mat3 co = mat3(cross(F[1], F[2]), cross(F[2], F[0]), cross(F[0], F[1]));
    vHurt = clamp(moved.w, 0.0, 1.0);
    vec3 turned = normalize(co * n + n * 1e-4);
    // Small folds, bigger where it's more crushed.
    float deep = 0.05 * vHurt * vHurt;
    if (deep > 0.0004) {
      vec3 t1 = normalize(abs(n.y) > 0.9 ? cross(n, vec3(1,0,0)) : cross(n, vec3(0,1,0)));
      vec3 t2 = cross(n, t1);
      float h = folds(p), e = 0.012;
      vec2 g = vec2(folds(p + t1 * e) - h, folds(p + t2 * e) - h) / e * deep;
      p += moved.xyz + turned * h * deep;
      turned = normalize(co * normalize(n - t1 * g.x - t2 * g.y));
    } else p += moved.xyz;
    n = turned;
  }
  p = (part * vec4(p, 1.0)).xyz;
  n = mat3(part) * n;
}
`;

const FRAGMENT = /* glsl */ `
varying float vHurt;
varying vec3 vRest;
uniform float burnt;
uniform vec3 fireAt;
uniform float heat;
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float scraped() {
  if (vHurt < 0.02) return 0.0;
  float n = vnoise(vRest * vec3(16.0, 38.0, 9.0)) * 0.6 + vnoise(vRest * 70.0) * 0.4;
  return smoothstep(0.86 - vHurt * 0.62, 0.98 - vHurt * 0.5, n);
}
float soot() {
  if (burnt <= 0.0) return 0.0;
  float d = distance(vRest, fireAt) - vRest.y * 0.25;
  float n = vnoise(vRest * 5.0) * 0.5 + vnoise(vRest * 19.0) * 0.25;
  return smoothstep(0.0, 0.5, burnt * 4.6 - d + n - 0.4);
}
`;

type Kind = 'paint' | 'metal' | 'trim';

/** Makes any three.js material follow the lattice. */
export function onLattice<M extends Material>(material: M, uniforms: SkinUniforms, kind: Kind): M {
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace(
        '#include <beginnormal_vertex>',
        'vec3 objectNormal = vec3(normal);\nvec3 bentPosition = vec3(position);\nbend(bentPosition, objectNormal);',
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = bentPosition;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float worn = ${kind === 'paint' ? 'scraped()' : '0.0'};
        float sooty = soot();
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.205, 0.215), worn);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.022, 0.02, 0.018) + 0.05 * vnoise(vRest * 24.0) * vec3(1.0, 0.75, 0.6), sooty * 0.96);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.55, worn);
        roughnessFactor = mix(roughnessFactor, 0.93, sooty);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.85, worn) * (1.0 - sooty);`,
      )
      .replace('#include <clearcoat_normal_fragment_maps>', '#include <clearcoat_normal_fragment_maps>')
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= (1.0 - worn) * (1.0 - sooty) * (1.0 - 0.55 * vHurt);
          material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.35, vHurt);
        #endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (heat > 0.0) {
          float close = exp(-3.2 * distance(vRest, fireAt));
          totalEmissiveRadiance += vec3(1.0, 0.16, 0.02) * heat * close * (0.5 + 0.8 * vnoise(vRest * 13.0));
        }`,
      );
  };
  material.customProgramCacheKey = () => `lattice-${kind}`;
  return material;
}

/** For shadows, which have to bend too. */
export function latticeShadow(uniforms: SkinUniforms) {
  const m = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace(
        '#include <begin_vertex>',
        'vec3 bentPosition = vec3(position);\nvec3 bentNormal = vec3(normal);\nbend(bentPosition, bentNormal);\nvec3 transformed = bentPosition;',
      );
  };
  m.customProgramCacheKey = () => 'lattice-depth';
  return m;
}

/** Works out where each vertex sits in the lattice. The geometry must be in car space. */
export function addCells(geometry: BufferGeometry, outline: Outline) {
  const p = geometry.getAttribute('position');
  const cells = new Float32Array(p.count * 3);
  const c: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < p.count; i++) {
    locate(outline, p.getX(i), p.getY(i), p.getZ(i), c);
    cells.set(c, i * 3);
  }
  geometry.setAttribute('cell', new BufferAttribute(cells, 3));
}

const PAINT: Record<string, { color: number; color2?: number; metal: number }> = {
  coupe: { color: 0xb3240c, metal: 0.42 },
  saloon: { color: 0x7d9690, metal: 0.5 },
  hatch: { color: 0xd2d3d0, color2: 0x1d4f9c, metal: 0.05 },
  pickup: { color: 0x34442f, metal: 0.25 },
};

/** The three.js materials for each name used in the car files. */
export function materialFor(name: string, car: string, tier: number): { material: MeshStandardMaterial; kind: Kind } {
  const look = PAINT[car] ?? PAINT.coupe;
  const std = (color: number, roughness: number, metalness = 0, more = {}) =>
    new MeshStandardMaterial({ color, roughness, metalness, vertexColors: true, ...more });
  switch (name) {
    case 'paint':
    case 'paint2': {
      const color = new Color(name === 'paint2' ? (look.color2 ?? 0xd8571d) : look.color);
      const more = { color, roughness: 0.42, metalness: look.metal, vertexColors: true, side: DoubleSide };
      return {
        kind: 'paint',
        material:
          tier > 0
            ? new MeshPhysicalMaterial({ ...more, clearcoat: 1, clearcoatRoughness: 0.05 })
            : new MeshStandardMaterial({ ...more, roughness: 0.24 }),
      };
    }
    case 'glass':
      return {
        kind: 'trim',
        material: std(0x0c1210, 0.03, 0, {
          transparent: true,
          opacity: 0.5,
          envMapIntensity: 1.5,
          vertexColors: false,
        }),
      };
    case 'chrome':
      return { kind: 'metal', material: std(0xd9dcdf, 0.12, 1) };
    case 'rim':
      return { kind: 'metal', material: std(car === 'pickup' ? 0x55585a : 0xb9bcc0, 0.3, 0.9) };
    case 'disc':
      return { kind: 'metal', material: std(0xb9bbbd, 0.38, 0.9) };
    case 'caliper':
      return { kind: 'trim', material: std(0xb8321a, 0.45, 0.2) };
    case 'rubber':
      return { kind: 'trim', material: std(0x141414, 0.88) };
    case 'black':
      return { kind: 'trim', material: std(0x17181a, 0.62) };
    case 'lamp_clear':
      return {
        kind: 'trim',
        material: std(0xe8eef2, 0.05, 0, {
          transparent: true,
          opacity: 0.32,
          envMapIntensity: 1.6,
          vertexColors: false,
        }),
      };
    case 'lamp_red':
      return { kind: 'trim', material: std(0x8f0f0b, 0.16, 0, { emissive: 0x5a0402, emissiveIntensity: 0.6 }) };
    case 'lamp_amber':
      return { kind: 'trim', material: std(0xd0660b, 0.18) };
    case 'lamp_inner':
      return { kind: 'metal', material: std(0xe4e6e8, 0.18, 0.95) };
    case 'seat':
      return { kind: 'trim', material: std(car === 'saloon' ? 0x5b5247 : 0x232427, 0.86) };
    case 'dash':
      return { kind: 'trim', material: std(0x1d1e20, 0.74) };
    case 'metal':
      return { kind: 'metal', material: std(0x8e9296, 0.42, 0.85) };
    case 'engine_dark':
      return { kind: 'metal', material: std(0x2b2c2e, 0.55, 0.55) };
    case 'under':
      return { kind: 'metal', material: std(0x1a1a1b, 0.85, 0.2) };
    case 'plate':
      return { kind: 'trim', material: std(0xd9d7cf, 0.5) };
    default:
      return { kind: 'trim', material: std(0x303234, 0.6) };
  }
}
