import { noise, prelude, rgb } from '../../../lib/gl/glsl';
import type { RenderTarget } from '../../../lib/gl/shader';
import { random } from '../color';
import type { KindImpl, Options } from '../types';
import { liveShader, shaderStill } from './shared';

/**
 * 24. Water ripples. Live: a wave simulation on a small grid (two render targets, swapped
 * each step), fed by drops where the pointer moves or taps, and rain if it's on. The water is
 * drawn from the heights: refracted caustic light, depth colour and glints. It goes still
 * about six seconds after the last drop, unless drift or rain keeps it moving. Stills use a
 * few rings worked out directly instead of the simulation.
 */
const simulate = /* glsl */ `${prelude}
uniform sampler2D uState;
uniform vec2 uTexel;
uniform vec4 uDrop;
uniform float uDamping;
uniform int uEncoded;

vec2 read(vec2 uv) {
  vec2 v = texture(uState, uv).rg;
  return uEncoded == 1 ? (v - 0.5) * 2.0 : v;
}

void main() {
  vec2 uv = vUv;
  vec2 s = read(uv);
  float sum = read(uv + vec2(uTexel.x, 0.0)).r + read(uv - vec2(uTexel.x, 0.0)).r
    + read(uv + vec2(0.0, uTexel.y)).r + read(uv - vec2(0.0, uTexel.y)).r;
  float next = (sum * 0.5 - s.g) * uDamping;
  float d = length((uv - uDrop.xy) / uTexel) / max(uDrop.z, 0.5);
  next += uDrop.w * exp(-d * d * 2.5) * step(d, 2.0);
  vec2 v = vec2(next, s.r);
  outColor = vec4(uEncoded == 1 ? v * 0.5 + 0.5 : v, 0.0, 1.0);
}`;

const render = /* glsl */ `${prelude}${noise}
uniform sampler2D uState;
uniform int uEncoded;
uniform int uSim;
uniform vec4 uRings[4];
uniform vec3 uWater;
uniform float uDepth;
uniform float uCaustics;
uniform float uDrift;

float heightAt(vec2 p) {
  float h = 0.0;
  if (uSim == 1) {
    float v = texture(uState, vec2(p.x / uResolution.x, 1.0 - p.y / uResolution.y)).r;
    h = uEncoded == 1 ? (v - 0.5) * 2.0 : v;
  } else {
    for (int i = 0; i < 4; i++) {
      vec4 r = uRings[i];
      float d = length(p - r.xy) - r.z;
      h += r.w * sin(d * 0.16) * exp(-d * d / 1800.0);
    }
  }
  return h + uDrift * 0.35 * gnoise(p / 170.0 + vec2(uTime * 0.2, uTime * 0.13), seedInt());
}

// A network of light: bright where two moving cell points are almost equally near.
float caustic(vec2 p, float t, int salt) {
  vec2 g = p / 95.0;
  ivec2 c = ivec2(floor(g));
  float f1 = 9.0;
  float f2 = 9.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      ivec2 cc = c + ivec2(i, j);
      vec3 h = hash3(cc, seedInt() + salt);
      vec2 pt = vec2(cc) + 0.5 + 0.36 * vec2(sin(t * (0.6 + h.z) + h.x * 6.283), cos(t * (0.5 + h.x) + h.y * 6.283));
      float d = length(g - pt);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
    }
  }
  return pow(1.0 - smoothstep(0.0, 0.22, f2 - f1), 2.5);
}

void main() {
  vec2 p = fragPx();
  float e = 2.0;
  vec2 slope = vec2(heightAt(p + vec2(e, 0.0)) - heightAt(p - vec2(e, 0.0)), heightAt(p + vec2(0.0, e)) - heightAt(p - vec2(0.0, e)));
  vec3 n = normalize(vec3(-slope * 5.0, 1.0));
  vec2 bend = slope * 70.0;
  float y = p.y / uResolution.y;
  vec3 shallow = mix(uWater, vec3(1.0), 0.2);
  vec3 deep = mix(uWater, vec3(0.0, 0.03, 0.07), 0.3 + uDepth * 0.5);
  float depth = clamp(y * 0.75 + uDepth * 0.25 + fbm((p + bend) / 520.0, 3, seedInt() + 9) * 0.25, 0.0, 1.0);
  vec3 col = mix(shallow, deep, depth);
  float t = uTime * 0.6;
  float light = caustic(p + bend * 1.2, t, 51) * 0.65 + caustic(p * 1.37 + vec2(37.0, 11.0) + bend, t * 1.3, 77) * 0.45;
  col += uCaustics * light * vec3(0.86, 1.0, 1.0) * (0.6 - uDepth * 0.3);
  vec3 half_ = normalize(normalize(vec3(-0.4, -0.5, 0.8)) + vec3(0.0, 0.0, 1.0));
  col += pow(max(dot(n, half_), 0.0), 140.0) * 0.45;
  col -= (n.x + n.y) * 0.1;
  outColor = vec4(col, 1.0);
}`;

const look = (o: Options) => ({
  uWater: rgb(String(o.color)),
  uDepth: Number(o.depth),
  uCaustics: Number(o.caustics),
  uDrift: Number(o.drift),
});

/** A few rings from the seed, for stills. */
function rings(seed: number, width: number, height: number, size: number) {
  const r = random(seed * 24 + 5);
  const out: number[] = [];
  for (let i = 0; i < 4; i++) out.push(r() * width, r() * height, (60 + r() * 200) * size, i < 3 ? 0.5 : 0);
  return out;
}

const SETTLE_MS = 6000;

const water: KindImpl = {
  async still(o, env) {
    return shaderStill(
      render,
      { ...look(o), uSim: 0, uRings: rings(env.seed, env.width, env.height, Number(o.ripple)) },
      env,
    );
  },
  live(o, ctx) {
    let opts = o;
    let a: RenderTarget | null = null;
    let b: RenderTarget | null = null;
    let encoded = 0;
    let clock = 0;
    let lastDrop = performance.now();
    let lastRain = 0;
    let last = { x: -1e4, y: -1e4 };
    const drops: [number, number, number, number][] = [];
    const { root, env } = ctx;
    const box = () => root.getBoundingClientRect();

    const drop = (x: number, y: number, strength: number) => {
      const rect = box();
      drops.push([x / rect.width, 1 - y / rect.height, 4 * Number(opts.ripple), strength]);
      if (drops.length > 8) drops.shift();
      lastDrop = performance.now();
      handle.requestDraw();
    };
    // Start with a few drops, so it ripples as it appears.
    const r = random(env.seed * 24 + 9);
    for (let i = 0; i < 3; i++) drops.push([0.2 + r() * 0.6, 0.2 + r() * 0.6, 4 * Number(o.ripple), 0.9]);

    const move = (e: PointerEvent) => {
      const rect = box();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (Math.hypot(x - last.x, y - last.y) < 10) return;
      last = { x, y };
      drop(x, y, 0.35);
    };
    const down = (e: PointerEvent) => {
      const rect = box();
      drop(e.clientX - rect.left, e.clientY - rect.top, 1.4);
    };
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerdown', down);

    const handle = liveShader(ctx, {
      fragment: render,
      setup(runner) {
        const rect = box();
        const fit = Math.min(1 / 3, 512 / Math.max(rect.width, rect.height, 1));
        const w = Math.max(16, Math.round(rect.width * fit));
        const h = Math.max(16, Math.round(rect.height * fit));
        a = runner.createTarget(w, h);
        b = runner.createTarget(w, h);
        encoded = runner.floatTargets ? 0 : 1;
        if (encoded) {
          // 8-bit targets keep heights around 0.5: start them there.
          for (const t of [a, b]) {
            runner.gl.bindFramebuffer(runner.gl.FRAMEBUFFER, t.framebuffer);
            runner.gl.clearColor(0.5, 0.5, 0, 1);
            runner.gl.clear(runner.gl.COLOR_BUFFER_BIT);
          }
          runner.gl.bindFramebuffer(runner.gl.FRAMEBUFFER, null);
        }
      },
      passes(runner) {
        if (!a || !b) return;
        const now = performance.now();
        if (opts.rain && now - lastRain > 140) {
          lastRain = now;
          const rr = Math.random();
          drops.push([Math.random(), Math.random(), (2 + rr * 3) * Number(opts.ripple), 0.4 + rr * 0.5]);
          lastDrop = now;
        }
        const texel = [1 / a.width, 1 / a.height];
        for (let step = 0; step < 2; step++) {
          const d = drops.shift() ?? [-10, -10, 1, 0];
          runner.draw(
            simulate,
            { uState: { target: a }, uTexel: texel, uDrop: d, uDamping: 0.986, uEncoded: encoded },
            { width: a.width, height: a.height },
            b,
          );
          [a, b] = [b, a];
        }
        return { uState: { target: a }, uEncoded: encoded, uSim: 1 };
      },
      uniforms(_time, delta) {
        clock += Math.min(delta, 100) / 1000;
        return { ...look(opts), uTime: clock };
      },
      animating: () => performance.now() - lastDrop < SETTLE_MS || Number(opts.drift) > 0 || !!opts.rain,
      onUpdate(next) {
        opts = next;
        return true;
      },
      teardown() {
        a = b = null;
      },
    });

    return {
      requestDraw: handle.requestDraw,
      update: handle.update,
      destroy() {
        root.removeEventListener('pointermove', move);
        root.removeEventListener('pointerdown', down);
        handle.destroy();
      },
    };
  },
};

export default water;
