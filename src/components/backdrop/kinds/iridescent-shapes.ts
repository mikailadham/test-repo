import {
  ACESFilmicToneMapping,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  DirectionalLight,
  IcosahedronGeometry,
  Mesh,
  MeshPhysicalMaterial,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TorusKnotGeometry,
  Vector3,
  WebGLRenderer,
  type Texture,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createGLView } from '../../../lib/gl/view';
import { random } from '../color';
import type { KindImpl, Options } from '../types';
import { makeCanvas, pixels } from './shared';

/**
 * 40. Iridescent shapes: glossy 3D shapes with a thin-film sheen (Three.js
 * MeshPhysicalMaterial `iridescence`) that shifts colour with the viewing angle, lit by a
 * soft studio environment, turning slowly. The only background that needs Three.js.
 */

const FOV = 35;
const DISTANCE = 12;

function blob(r: () => number): BufferGeometry {
  const geometry = new SphereGeometry(1, 96, 64);
  const pos = geometry.attributes.position;
  const [a, b, c] = [r() * 6, r() * 6, r() * 6];
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const d =
      1 +
      0.16 * Math.sin(v.x * 2.6 + a) * Math.sin(v.y * 2.2 + b) * Math.sin(v.z * 2.4 + c) +
      0.06 * Math.sin(v.y * 5 + a);
    v.multiplyScalar(d);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function geometryFor(shapes: string, i: number, r: () => number): BufferGeometry {
  const pick =
    shapes === 'blobs' ? 'blob' : shapes === 'rings' ? 'ring' : ['ring', 'blob', 'knot', 'capsule', 'gem'][i % 5];
  if (pick === 'blob') return blob(r);
  if (pick === 'ring') return new TorusGeometry(1, 0.28 + r() * 0.16, 48, 128);
  if (pick === 'knot') return new TorusKnotGeometry(0.75, 0.24, 200, 32, 2, 3);
  if (pick === 'capsule') return new CapsuleGeometry(0.45, 1.1, 12, 32);
  return new IcosahedronGeometry(1, 0);
}

interface Built {
  scene: Scene;
  camera: PerspectiveCamera;
  layout(width: number, height: number): void;
  animate(seconds: number): void;
  dispose(): void;
}

function build(o: Options, seed: number, renderer: WebGLRenderer): Built {
  const r = random(seed * 40 + 1);
  const scene = new Scene();
  scene.background = new Color(String(o.background));
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env: Texture = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  pmrem.dispose();
  scene.environment = env;
  // White key light, plus coloured ones from the sides: the film turns them into a rainbow.
  const lights: [number, number, [number, number, number]][] = [
    [0xffffff, 1.2, [-4, 6, 8]],
    [0xff5fd2, 2.2, [-9, -2, 3]],
    [0x3fd8ff, 2.2, [9, 1, 3]],
    [0xffd84a, 1.4, [0, -8, 4]],
  ];
  for (const [color, intensity, [x, y, z]] of lights) {
    const light = new DirectionalLight(color, intensity);
    light.position.set(x, y, z);
    scene.add(light);
  }

  const camera = new PerspectiveCamera(FOV, 1, 0.1, 100);
  camera.position.set(0, 0, DISTANCE);

  const film = Number(o.film);
  const count = Math.round(Number(o.count));
  const items: { mesh: Mesh; spin: Vector3; spot: [number, number, number]; phase: number }[] = [];
  const materials: MeshPhysicalMaterial[] = [];
  // Spread the shapes over a jittered grid, so they cover the box without piling up.
  const cols = Math.ceil(Math.sqrt(count * 1.6));
  const rows = Math.ceil(count / cols);
  const cells = Array.from({ length: cols * rows }, (_, i) => i)
    .sort(() => r() - 0.5)
    .slice(0, count);
  cells.forEach((cell, i) => {
    const material = new MeshPhysicalMaterial({
      color: new Color().setHSL(r(), 0.2, 0.7),
      metalness: 0.9,
      roughness: 0.12 + r() * 0.1,
      iridescence: film,
      iridescenceIOR: 1.35,
      iridescenceThicknessMinimum: 120,
      iridescenceThicknessMaximum: 820,
      clearcoat: 0.7,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.25,
    });
    materials.push(material);
    const mesh = new Mesh(geometryFor(String(o.shapes), i + Math.floor(r() * 5), r), material);
    const x = ((cell % cols) + 0.5 + (r() - 0.5) * 0.6) / cols - 0.5;
    const y = (Math.floor(cell / cols) + 0.5 + (r() - 0.5) * 0.6) / rows - 0.5;
    mesh.rotation.set(r() * 6.28, r() * 6.28, r() * 6.28);
    items.push({
      mesh,
      spin: new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.9),
      spot: [x, y, 0.7 + r() * 0.6],
      phase: r() * 6.28,
    });
    scene.add(mesh);
  });

  const base = items.map((it) => it.mesh.rotation.clone());
  return {
    scene,
    camera,
    layout(width, height) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      const h = 2 * Math.tan((FOV * Math.PI) / 360) * DISTANCE;
      const w = h * camera.aspect;
      const unit = Math.min(w / cols, h / rows) * 0.27;
      for (const it of items) {
        it.mesh.position.set(it.spot[0] * w * 0.92, -it.spot[1] * h * 0.92, (it.spot[2] - 1) * 2);
        it.mesh.scale.setScalar(unit * it.spot[2]);
      }
    },
    animate(t) {
      items.forEach((it, i) => {
        it.mesh.rotation.set(base[i].x + it.spin.x * t, base[i].y + it.spin.y * t, base[i].z + it.spin.z * t);
        it.mesh.position.z = (it.spot[2] - 1) * 2 + Math.sin(t * 0.6 + it.phase) * 0.25;
      });
    },
    dispose() {
      for (const it of items) it.mesh.geometry.dispose();
      for (const m of materials) m.dispose();
      env.dispose();
    },
  };
}

function configure(renderer: WebGLRenderer) {
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = SRGBColorSpace;
}

const iridescent: KindImpl = {
  async still(o, env) {
    const { width, height } = pixels(env);
    const glCanvas = makeCanvas(width, height);
    const renderer = new WebGLRenderer({ canvas: glCanvas, antialias: true, preserveDrawingBuffer: true });
    try {
      configure(renderer);
      renderer.setSize(width, height, false);
      const built = build(o, env.seed, renderer);
      built.layout(env.width, env.height);
      built.animate(0);
      renderer.render(built.scene, built.camera);
      const out = makeCanvas(width, height);
      out.getContext('2d')!.drawImage(glCanvas, 0, 0);
      built.dispose();
      return out;
    } finally {
      renderer.dispose();
      renderer.forceContextLoss();
    }
  },
  live(o, ctx) {
    let opts = o;
    let built: Built | null = null;
    let renderer: WebGLRenderer | null = null;
    let clock = 0;
    let size = { width: 1, height: 1 };
    let readyCalled = false;
    const view = createGLView(
      ctx.layer,
      {
        setup(next) {
          renderer = next;
          configure(next);
          built = build(opts, ctx.env.seed, next);
          built.layout(size.width, size.height);
        },
        resize(width, height) {
          size = { width, height };
          built?.layout(width, height);
        },
        frame(_time, delta, force) {
          if (!built || !renderer) return;
          const speed = Number(opts.speed);
          if (!force && speed <= 0) return;
          clock += (Math.min(delta, 100) / 1000) * speed;
          built.animate(clock);
          renderer.render(built.scene, built.camera);
        },
        teardown() {
          built?.dispose();
          built = null;
          renderer = null;
        },
      },
      {
        alpha: false,
        antialias: true,
        onState(state) {
          if (state === 'ready' && !readyCalled) {
            readyCalled = true;
            ctx.ready();
          } else if (state === 'failed') ctx.ready(new Error('WebGL failed'));
        },
      },
    );
    return {
      update(next) {
        // Only the speed can change in place; anything else rebuilds the scene.
        const keys = Object.keys(next).filter((k) => k !== 'speed');
        if (keys.some((k) => next[k] !== opts[k])) return false;
        opts = next;
        return true;
      },
      destroy() {
        view.destroy();
      },
    };
  },
};

export default iridescent;
