import { createShaderView, webgl2Supported, type ShaderRunner, type ShaderView } from '../../lib/gl/shader';
import { prelude } from '../../lib/gl/glsl';
import { coverUv } from '../../lib/gl/utils';
import { horizontal, type Box, type FrontState } from './liquid-front';

/** A drop of liquid, in px from the top left of the box. */
export interface Drop {
  x: number;
  y: number;
  r: number;
}

/** Everything a renderer needs for one frame. */
export interface LiquidFrame {
  box: Box;
  /** Null once the front has gone (during the settle). */
  front: FrontState | null;
  drops: Drop[];
  /** The liquid's colour, 0–1 sRGB. */
  color: [number, number, number];
  /** A picture the liquid is made of (object-fit: cover over the box), if any. */
  image: HTMLImageElement | null;
  /** Darkening toward the bottom that matches a CSS scrim on the screen (0 = none). */
  scrim: number;
  /** 0–1: the settle ripple's strength, and where it is (px along). */
  settle: number;
  ridge: number;
  /** Time for the wobble, in seconds. */
  t: number;
}

export interface LiquidRenderer {
  readonly tier: 'webgl' | 'svg';
  /** Draw a frame, or clear with null. Draws at once, so it stays in step with the clip-path. */
  draw(frame: LiquidFrame | null): void;
  destroy(): void;
}

export const MAX_DROPS = 16;

// The overlay: only the liquid's edge, its drops and their shadow are drawn. Deep inside the
// liquid it's transparent, so the real HTML of the new screen shows through.
const fragment = /* glsl */ `${prelude}
uniform float uActive;
uniform float uHoriz;
uniform float uFlip;
uniform float uLength;
uniform float uBase;
uniform float uAmp;
uniform float uFront;
uniform vec4 uK;
uniform vec4 uW;
uniform vec4 uA;
uniform vec4 uP;
uniform float uWaveT;
uniform vec3 uDrops[${MAX_DROPS}];
uniform int uDropCount;
uniform float uEdge;
uniform float uBand;
uniform float uShadow;
uniform float uRefract;
uniform vec3 uColor;
uniform float uHasImage;
uniform sampler2D uImage;
uniform vec4 uCover;
uniform float uScrim;
uniform float uSettle;
uniform float uRidge;

vec2 toAS(vec2 p) {
  float along = uHoriz > 0.5 ? p.x : p.y;
  float side = uHoriz > 0.5 ? p.y : p.x;
  if (uFlip > 0.5) along = uLength - along;
  return vec2(along, side);
}

float frontSdf(vec2 p) {
  if (uFront < 0.5) return -1e4;
  vec2 as = toAS(p);
  vec4 ph = uK * as.y + uW * uWaveT + uP;
  float f = uBase + uAmp * dot(uA, sin(ph));
  float slope = uAmp * dot(uA * uK, cos(ph));
  return (as.x - f) / sqrt(1.0 + slope * slope);
}

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

// Distance to the liquid (negative inside): the front, with the drops melted into it.
float liquid(vec2 p, out float front) {
  front = frontSdf(p);
  float d = front;
  for (int i = 0; i < ${MAX_DROPS}; i++) {
    if (i >= uDropCount) break;
    vec3 drop = uDrops[i];
    d = smin(d, length(p - drop.xy) - drop.z, 7.0);
  }
  return d;
}

vec3 picture(vec2 p) {
  if (uHasImage < 0.5) return uColor;
  vec2 uv = clamp(vec2(p.x / uResolution.x, 1.0 - p.y / uResolution.y), 0.0, 1.0);
  vec3 c = texture(uImage, uv * uCover.xy + uCover.zw).rgb;
  // The same scrim the screen has in CSS (dark at the bottom, gone by 35% from the top).
  c *= 1.0 - uScrim * clamp((p.y / uResolution.y - 0.35) / 0.65, 0.0, 1.0);
  return c;
}

void main() {
  outColor = vec4(0.0);
  if (uActive < 0.5) return;
  vec2 p = fragPx();
  vec4 col = vec4(0.0);

  if (uFront > 0.5 || uDropCount > 0) {
    float front;
    float L = liquid(p, front);
    float depth = -L;
    if (depth > -uShadow && depth < uBand + 2.0) {
      // Soft shadow on the dry side, just past the edge.
      if (depth < 0.0) {
        float s = 1.0 - clamp(-depth / uShadow, 0.0, 1.0);
        col = vec4(0.0, 0.0, 0.0, 0.26 * s * s);
      }
      if (depth > -1.0) {
        float f2;
        vec2 g = vec2(liquid(p + vec2(1.0, 0.0), f2) - L, liquid(p + vec2(0.0, 1.0), f2) - L);
        float gl = length(g);
        g = gl > 1e-4 ? g / gl : vec2(0.0);
        // The surface curves down to the edge (the meniscus): steep at the rim, flat inside.
        float e = clamp(depth / uEdge, 0.0, 1.0);
        float slope = 2.0 * (1.0 - e);
        vec3 n = normalize(vec3(g * slope * 0.9, 1.0));
        vec3 base = picture(p - n.xy * uRefract);
        base = mix(base, base * base * 1.15, 0.32 * (1.0 - e));
        vec3 light = normalize(vec3(-0.5, -0.7, 0.9));
        vec3 halfV = normalize(light + vec3(0.0, 0.0, 1.0));
        float diffuse = dot(n, light) - light.z;
        float spec = pow(max(dot(n, halfV), 0.0), 56.0);
        vec3 c = base * (1.0 + 0.7 * diffuse) + vec3(spec * 0.9);
        float rim = smoothstep(0.6, 1.6, depth) * (1.0 - smoothstep(2.4, 4.4, depth));
        c += rim * 0.2;
        c *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 1.2, depth));
        // Over the old screen (drops, and the necks that join them) the liquid is solid;
        // over the new screen it fades out a little way in, where the real HTML takes over.
        float wet = step(front, 0.0);
        float alpha = mix(1.0, 1.0 - smoothstep(uBand * 0.5, uBand, depth), wet);
        alpha *= smoothstep(-0.8, 0.8, depth);
        col = vec4(c * alpha, alpha) + col * (1.0 - alpha);
      }
    }
  }

  // The settle: a soft ripple of light rolls back across the new screen and fades.
  if (uSettle > 0.001) {
    vec2 as = toAS(p);
    float wob = 9.0 * sin(as.y * 0.011 + uWaveT * 2.1) + 5.0 * sin(as.y * 0.029 - uWaveT * 3.3);
    float r = (as.x - uRidge - wob) / 30.0;
    float lean = -2.0 * r * exp(-r * r) * uSettle;
    float a = min(abs(lean), 1.0) * (lean > 0.0 ? 0.26 : 0.16);
    if (a > 0.003) {
      vec3 c = lean > 0.0 ? vec3(1.0) : vec3(0.0);
      col = vec4(c * a, a) + col * (1.0 - a);
    }
  }
  outColor = col;
}
`;

/** The WebGL overlay, or null if WebGL 2 isn't available. */
export function createGLRenderer(
  host: HTMLElement,
  options: { maxDpr: number; onFail(): void },
): LiquidRenderer | null {
  if (!webgl2Supported()) return null;
  let runner: ShaderRunner | null = null;
  let last: LiquidFrame | null = null;
  const drops = new Float32Array(MAX_DROPS * 3);

  function render(r: ShaderRunner, frame: LiquidFrame | null, size: { width: number; height: number }) {
    if (!frame) {
      r.draw(fragment, { uActive: 0 }, size);
      return;
    }
    const { box, front } = frame;
    drops.fill(0);
    frame.drops.slice(0, MAX_DROPS).forEach((d, i) => drops.set([d.x, d.y, d.r], i * 3));
    const image = frame.image && frame.image.complete && frame.image.naturalWidth > 0 ? frame.image : null;
    const scale = Math.min(Math.max(Math.min(box.width, box.height) / 700, 0.65), 1.5);
    r.draw(
      fragment,
      {
        uActive: 1,
        uHoriz: horizontal(box.edge) ? 1 : 0,
        uFlip: box.edge === 'right' || box.edge === 'bottom' ? 1 : 0,
        uLength: horizontal(box.edge) ? box.width : box.height,
        uFront: front ? 1 : 0,
        uBase: front?.base ?? 0,
        uAmp: front?.amp ?? 0,
        uK: front?.wave.k ?? [0, 0, 0, 0],
        uW: front?.wave.w ?? [0, 0, 0, 0],
        uA: front?.wave.a ?? [0, 0, 0, 0],
        uP: front?.wave.p ?? [0, 0, 0, 0],
        uWaveT: frame.t,
        uDrops: drops,
        uDropCount: Math.min(frame.drops.length, MAX_DROPS),
        uEdge: 15 * scale,
        uBand: 30 * scale,
        uShadow: 18 * scale,
        uRefract: 7 * scale,
        uColor: frame.color,
        uHasImage: image ? 1 : 0,
        ...(image
          ? {
              uImage: { image, wrap: 'clamp' as const },
              uCover: [...coverUv(box.width, box.height, image.naturalWidth, image.naturalHeight)],
            }
          : {}),
        uScrim: frame.scrim,
        uSettle: frame.settle,
        uRidge: frame.ridge,
      },
      { width: box.width, height: box.height },
    );
  }

  const view: ShaderView = createShaderView(
    host,
    {
      setup(r) {
        runner = r;
      },
      draw(r, _time, _delta, size) {
        render(r, last, last ? { width: last.box.width, height: last.box.height } : size);
      },
      teardown() {
        runner = null;
      },
    },
    {
      maxDpr: options.maxDpr,
      alpha: true,
      onState(state) {
        if (state === 'failed') options.onFail();
      },
    },
  );

  return {
    tier: 'webgl',
    draw(frame) {
      last = frame;
      if (runner && view.state === 'ready') {
        try {
          render(runner, frame, frame ? { width: frame.box.width, height: frame.box.height } : { width: 1, height: 1 });
        } catch (err) {
          console.warn('Liquid transition: draw failed', err);
          options.onFail();
        }
      } else view.requestDraw();
    },
    destroy() {
      view.destroy();
      runner = null;
      last = null;
    },
  };
}
