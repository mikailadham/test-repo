/** What the feather looks like: a bent shaft, and vanes painted barb by barb. */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  LinearMipmapLinearFilter,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  RGBADepthPacking,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { random } from '../engine/noise';
import { bow, FEATHER, halfWidth } from './fall';

const WIDE = 0.0205; // Half the width of the painted sheet, in metres.

/** Every barb is one brush stroke, in little bunches that have come apart here and there. */
function paint(size: number) {
  const canvas = document.createElement('canvas');
  const W = (canvas.width = size);
  const H = (canvas.height = size / 4);
  const g = canvas.getContext('2d')!;
  const r = random(41);
  const px = W; // the feather's whole length
  const y = (metres: number) => H / 2 + (metres / WIDE) * (H / 2);
  const cream = new Color('#efe7d8');
  const slate = new Color('#4d463f');
  const warm = new Color('#a98a66');
  const c = new Color();
  g.lineCap = 'round';

  // Downy bits near the root first, under everything.
  for (let i = 0; i < 420; i++) {
    const t = 0.085 + r() * 0.2;
    const side = r() < 0.5 ? -1 : 1;
    const long = (0.006 + r() * 0.012) * Math.min(1, (t - 0.07) * 9);
    c.copy(cream).multiplyScalar(0.9 + r() * 0.12);
    g.strokeStyle = `rgba(${c.r * 255 + 60 > 255 ? 250 : 236},${240},${232},${0.16 + r() * 0.3})`;
    g.lineWidth = (W / 2048) * (1 + r());
    let x0 = t * px;
    let y0 = H / 2;
    g.beginPath();
    g.moveTo(x0, y0);
    let angle = side * (0.7 + r() * 0.8);
    for (let k = 0; k < 7; k++) {
      angle += (r() - 0.5) * 1.1;
      x0 += Math.cos(angle) * (long / 7 / FEATHER.length) * px * 0.8;
      y0 += Math.sin(angle) * (long / 7 / WIDE) * (H / 2);
      g.lineTo(x0, y0);
    }
    g.stroke();
  }

  for (const side of [-1, 1]) {
    let bunch = 0;
    let left = 0;
    let part = 0;
    for (let t = 0.16; t < 0.992; t += 0.00135) {
      if (left-- <= 0) {
        left = 5 + Math.floor(r() * 26);
        bunch = (r() - 0.5) * 0.012;
        part = r() < 0.16 ? 0.012 + r() * 0.014 : 0;
      }
      // The gap opens towards the edge, never at the shaft.
      const gone = part * (left < 5 ? 1 - left / 5 : 0);
      const reach = halfWidth(Math.min(0.995, t + 0.05)) * (1 - 0.05 * r()) * (t < 0.24 ? 0.55 + 5.6 * (t - 0.16) : 1);
      const lean = 0.085 + 0.05 * t + bunch;
      const x0 = t * px;
      const x1 = (t + lean * (reach / 0.0165) - gone) * px;
      const bar = 0.5 + 0.5 * Math.sin(t * 34 + side * 0.35 + r() * 0.5);
      const dark = Math.min(1, Math.max(0, (t - 0.8) * 6)) * 0.85 + (t > 0.36 ? bar ** 6 * 0.5 : 0);
      for (let k = 0; k < 4; k++) {
        const a = k / 4;
        const b = (k + 1.15) / 4;
        c.copy(cream).lerp(warm, 0.12 + 0.3 * a * r());
        c.lerp(slate, Math.min(0.94, dark * (0.75 + 0.35 * b)));
        c.multiplyScalar(0.9 + r() * 0.16);
        g.strokeStyle = `rgba(${Math.min(255, c.r ** 0.4545 * 255) | 0},${Math.min(255, c.g ** 0.4545 * 255) | 0},${Math.min(255, c.b ** 0.4545 * 255) | 0},${k === 3 ? 0.78 : 0.95})`;
        g.lineWidth = Math.max(1, (W / 1024) * (1.55 - 0.7 * a));
        const at = (u: number): [number, number] => [
          x0 + (x1 - x0) * (u * 0.62 + 0.38 * u * u),
          y(side * reach * (1.08 * u - 0.08 * u * u)),
        ];
        g.beginPath();
        g.moveTo(...at(a));
        g.lineTo(...at((a + b) / 2));
        g.lineTo(...at(Math.min(1, b)));
        g.stroke();
      }
    }
  }
  return canvas;
}

/** A sheet that follows the shaft's bow and dips a little to both sides. */
function vane(centre: Vector3) {
  const along = 40;
  const across = 8;
  const at: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= along; i++)
    for (let j = 0; j <= across; j++) {
      const t = i / along;
      const s = (j / across) * 2 - 1;
      const dip = -0.0022 * s * s + 0.0011 * Math.sin(t * 9 + s * 2) * Math.abs(s);
      at.push((t - 0.5) * FEATHER.length - centre.x, bow(t) + dip - centre.y, s * WIDE - centre.z);
      uv.push(t, 1 - j / across);
      if (i < along && j < across) {
        const a = i * (across + 1) + j;
        index.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1);
      }
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function shaft(centre: Vector3) {
  const rings = 44;
  const round = 7;
  const at: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = -0.075 + (i / rings) * 1.065;
    const thick = 0.00115 * (1 - 0.86 * Math.max(0, t)) * (t < -0.055 ? 0.35 + (t + 0.075) * 32 : 1);
    const y = bow(Math.max(0, t)) + (t < 0 ? -t * 0.02 : 0);
    for (let k = 0; k < round; k++) {
      const a = (k / round) * Math.PI * 2;
      at.push(
        (t - 0.5) * FEATHER.length - centre.x,
        y + Math.sin(a) * thick - 0.0002 - centre.y,
        Math.cos(a) * thick - centre.z,
      );
      if (i < rings) {
        const p = i * round + k;
        const q = i * round + ((k + 1) % round);
        index.push(p, q, p + round, q, q + round, p + round);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function featherModel(centre: Vector3, sharp = 2048) {
  const map = new CanvasTexture(paint(sharp));
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  map.minFilter = LinearMipmapLinearFilter;
  const vanes = new MeshStandardMaterial({
    map,
    transparent: true,
    alphaTest: 0.04,
    side: DoubleSide,
    roughness: 0.72,
    depthWrite: false,
  });
  // Light shines through it: the side away from the lamp glows a little instead of going dark.
  vanes.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
        for (int i = 0; i < NUM_DIR_LIGHTS; i++)
          reflectedLight.directDiffuse += max(0.0, -dot(normal, directionalLights[i].direction)) *
            directionalLights[i].color * diffuseColor.rgb * 0.16;
      #endif
      #if NUM_SPOT_LIGHTS > 0
        for (int i = 0; i < NUM_SPOT_LIGHTS; i++) {
          vec3 toLamp = spotLights[i].position - geometryPosition;
          float far = max(0.2, length(toLamp));
          reflectedLight.directDiffuse += max(0.0, -dot(normal, toLamp / far)) * spotLights[i].color *
            diffuseColor.rgb * 0.16 / (far * far);
        }
      #endif`,
    );
  };
  const bone = new MeshStandardMaterial({ color: '#e9dcc0', roughness: 0.38 });
  const group = new Group();
  const sheet = new Mesh(vane(centre), vanes);
  const stem = new Mesh(shaft(centre), bone);
  sheet.castShadow = stem.castShadow = true;
  sheet.receiveShadow = true;
  sheet.renderOrder = 2;
  const shade = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map, alphaTest: 0.45, side: DoubleSide });
  sheet.customDepthMaterial = shade;
  group.add(sheet, stem);
  return {
    group,
    dispose() {
      for (const m of [sheet, stem]) m.geometry.dispose();
      for (const m of [vanes, bone, shade]) m.dispose();
      map.dispose();
    },
  };
}
