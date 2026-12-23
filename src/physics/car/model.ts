/** Loads a car file and gets its parts ready to bend. */
import { BufferAttribute, Mesh, Vector3, type BufferGeometry, type Material } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { measure, type Outline } from './metal';
import { addCells } from './skin';

type V3 = [number, number, number];

/** What cars.json says about a car. Metres, kilograms, Y up, facing +Z, +X on its left. */
export interface Spec {
  name: string;
  length: number;
  width: number;
  height: number;
  wheelRadius: number;
  wheelWidth: number;
  wheels: { fl: V3; fr: V3; rl: V3; rr: V3 };
  mass: number;
  comY: number;
  bonnet: { hinge: V3; latch: V3 };
  boot: { hinge: V3; latch: V3 };
  doors: Record<string, { hinge: V3 }>;
  exhausts: V3[];
  engine: V3;
  engineSize: V3;
  headlights: V3[];
  taillights: V3[];
  cabin: { min: V3; max: V3 };
}

export interface Piece {
  geometry: BufferGeometry;
  material: string;
}
export interface Model {
  id: string;
  spec: Spec;
  outline: Outline;
  /** Everything but the wheel, by part name. */
  parts: Map<string, { pieces: Piece[]; middle: Vector3; min: Vector3; max: Vector3 }>;
  wheel: Piece[];
}

const PATH = '/physics/cars/';
let specs: Promise<Record<string, Spec>> | null = null;
const cache = new Map<string, Promise<Model>>();

/** The shell that decides how the metal is laid out. */
const OUTSIDE = /^(body|bonnet|boot|door_|bumper_|glass_)/;

/** Undoes the packing, so the numbers are plain metres in car space. */
function unpack(mesh: Mesh): BufferGeometry {
  const g = mesh.geometry.clone();
  for (const name of Object.keys(g.attributes)) {
    if (!['position', 'normal', 'color'].includes(name)) {
      g.deleteAttribute(name);
      continue;
    }
    const a = g.getAttribute(name);
    const out = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) {
      out[i * 3] = a.getX(i);
      out[i * 3 + 1] = a.getY(i);
      out[i * 3 + 2] = a.getZ(i);
    }
    g.setAttribute(name, new BufferAttribute(out, 3));
  }
  mesh.updateWorldMatrix(true, false);
  g.applyMatrix4(mesh.matrixWorld);
  if (!g.getAttribute('color')) {
    g.setAttribute('color', new BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(1), 3));
  }
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

async function load(id: string): Promise<Model> {
  specs ??= fetch(`${PATH}cars.json`).then((r) => r.json());
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [spec, gltf] = await Promise.all([specs.then((s) => s[id]), loader.loadAsync(`${PATH}${id}.glb`)]);
  gltf.scene.updateMatrixWorld(true);

  const found = new Map<string, Piece[]>();
  gltf.scene.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    // A node with several materials becomes a group of meshes, so its name may be on the parent.
    let name = '';
    for (let n: typeof node.parent | typeof node = node; n && n !== gltf.scene; n = n.parent)
      if (n.name && !/^(mesh|scene|root)/i.test(n.name)) name = n.name;
    name = name.replace(/\.\d+$/, '');
    const list = found.get(name) ?? [];
    list.push({ geometry: unpack(node), material: (node.material as Material).name });
    found.set(name, list);
    node.geometry.dispose();
  });

  const outside: number[] = [];
  for (const [name, pieces] of found)
    if (OUTSIDE.test(name))
      for (const p of pieces) outside.push(...(p.geometry.getAttribute('position').array as Float32Array));
  const outline = measure(outside);

  const parts: Model['parts'] = new Map();
  for (const [name, pieces] of found) {
    if (name === 'wheel') continue;
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = min.clone().negate();
    for (const p of pieces) {
      addCells(p.geometry, outline);
      min.min(p.geometry.boundingBox!.min);
      max.max(p.geometry.boundingBox!.max);
    }
    parts.set(name, { pieces, min, max, middle: min.clone().add(max).multiplyScalar(0.5) });
  }
  return { id, spec, outline, parts, wheel: found.get('wheel') ?? [] };
}

export function loadCar(id: string): Promise<Model> {
  let m = cache.get(id);
  if (!m) {
    m = load(id);
    m.catch(() => cache.delete(id));
    cache.set(id, m);
  }
  return m;
}
