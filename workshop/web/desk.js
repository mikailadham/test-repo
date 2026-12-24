/** The 3D desk. Shows the room, answers the mouse and keyboard, and moves the camera. */
import gsap from 'gsap';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { h, reduced } from './app.js';
import { drawHome } from './laptop.js';

const HOME = { from: new THREE.Vector3(0, 1.02, 1.62), at: new THREE.Vector3(0, 0.055, -0.03) };
const NIGHT_WALL = new THREE.Color('#171226');
const NARROW = 1.78; // Below this shape of window the camera steps back, so nothing falls off the sides.

/** Blends the day light into the night light. Every surface reads the result. */
function makeLight(renderer, day, night, max) {
  const target = new THREE.WebGLRenderTarget(day.image.width, day.image.height, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
  });
  target.texture.channel = 1;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      day: { value: day },
      night: { value: night },
      size: { value: new THREE.Vector2(max.day, max.night) },
      t: { value: 0 },
    },
    vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D day, night; uniform vec2 size; uniform float t; varying vec2 v;
      void main() {
        vec3 a = pow(texture2D(day, v).rgb, vec3(2.2)) * size.x;
        vec3 b = pow(texture2D(night, v).rgb, vec3(2.2)) * size.y;
        // Real lamplight is this orange, but eyes get used to it, so some of the colour comes out.
        a = mix(vec3(dot(a, vec3(0.33))), a, 0.86);
        b = mix(vec3(dot(b, vec3(0.33))), b, 0.6);
        gl_FragColor = vec4(mix(a, b, t), 1.0);
      }`,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene().add(quad);
  const camera = new THREE.Camera();
  return {
    texture: target.texture,
    set(t) {
      material.uniforms.t.value = t;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
    },
    dispose() {
      target.dispose();
      material.dispose();
      quad.geometry.dispose();
    },
  };
}

/** The baked light already holds everything soft, so the room's reflections only add shine. */
function useBakedLight(material, texture) {
  material.lightMap = texture;
  material.lightMapIntensity = Math.PI;
  material.onBeforeCompile = (shader) => {
    const chunk = THREE.ShaderChunk.lights_fragment_maps
      .replace('iblIrradiance += getIBLIrradiance( geometryNormal );', '')
      .replace(
        'radiance += iblRadiance;',
        'float lit = clamp( dot( lightMapTexel.rgb, vec3( 0.4 ) ) + 0.12, 0.0, 1.0 ); radiance += iblRadiance * lit;',
      )
      .replace('clearcoatRadiance += getIBLRadiance(', 'clearcoatRadiance += lit * getIBLRadiance(');
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_maps>', chunk);
    // Smoothed edges can read the light just outside their own patch, which leaves dark dots.
    // "centroid" keeps the reading inside.
    for (const [kind, name] of [
      ['vertexShader', 'uv_pars_vertex'],
      ['fragmentShader', 'uv_pars_fragment'],
    ])
      shader[kind] = shader[kind].replace(
        `#include <${name}>`,
        THREE.ShaderChunk[name].replace('varying vec2 vLightMapUv;', 'centroid varying vec2 vLightMapUv;'),
      );
  };
}

/** What shiny things reflect: a window on the left, a soft ceiling and a dark room. */
function makeReflections(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#4a4846');
  const panel = (colour, power, w, tall, at) => {
    const m = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colour).multiplyScalar(power),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, tall), m);
    mesh.position.set(...at);
    mesh.lookAt(0, 0, 0);
    scene.add(mesh);
  };
  for (const x of [-0.7, 0.7]) for (const y of [-0.7, 0.7]) panel('#ffe6c8', 9, 1.2, 1.2, [-4, 3 + y, 1.5 + x]);
  panel('#fff4e4', 1.6, 5, 3, [1, 5, 1]);
  panel('#8d8172', 1, 8, 4, [0, 1, -4]);
  panel('#5a3a28', 0.8, 10, 10, [0, -3, 0]);
  const maker = new THREE.PMREMGenerator(renderer);
  const made = maker.fromScene(scene, 0.03);
  maker.dispose();
  scene.traverse((o) => (o.geometry?.dispose(), o.material?.dispose()));
  return made;
}

const canvas = (w, tall) => Object.assign(document.createElement('canvas'), { width: w, height: tall });
function screenTexture(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.anisotropy = 8;
  return t;
}

/** The phone on the stand: a made-up feed of colour cards. */
function drawPhone(c, at, theme) {
  const g = c.getContext('2d');
  g.fillStyle = '#0c0d10';
  g.fillRect(0, 0, c.width, c.height);
  const tall = c.height * 0.62;
  const looks = [theme.accent, '#3d7ea6', '#f2c14e', '#5fa777', '#55509b'];
  for (let i = -1; i < 4; i++) {
    const y = i * (tall + 14) - (at % ((tall + 14) * looks.length)) + 40;
    for (const wrap of [0, (tall + 14) * looks.length]) {
      const top = y + wrap;
      if (top > c.height || top < -tall) continue;
      const k = (((i % looks.length) + looks.length) % looks.length) | 0;
      g.fillStyle = looks[k];
      g.beginPath();
      g.roundRect(14, top, c.width - 28, tall, 18);
      g.fill();
      g.fillStyle = 'rgb(255 255 255 / 0.9)';
      g.beginPath();
      const x = c.width / 2;
      g.moveTo(x - 16, top + tall / 2 - 22);
      g.lineTo(x + 22, top + tall / 2);
      g.lineTo(x - 16, top + tall / 2 + 22);
      g.fill();
      g.fillStyle = 'rgb(0 0 0 / 0.35)';
      g.fillRect(30, top + tall - 44, c.width * 0.5, 9);
      g.fillRect(30, top + tall - 28, c.width * 0.32, 9);
    }
  }
}

/**
 * @param {HTMLElement} el
 * @param {{ tools: object[], skills: object[], theme: object, onOpen: (id: string) => void }} options
 * @returns {Promise<object>} rejects when this browser can't show it
 */
export async function makeDesk(el, { tools, skills, theme, onOpen }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.1;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(); // Past the edges of the wall, in very tall windows.
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 12);

  const pictures = new THREE.TextureLoader();
  const picture = async (url) => {
    const t = await pictures.loadAsync(url);
    t.flipY = false;
    t.colorSpace = THREE.NoColorSpace;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    return t;
  };
  const [gltf, day, dark, max] = await Promise.all([
    new GLTFLoader().loadAsync('/web/desk/desk.glb'),
    picture('/web/desk/light-day.jpg'),
    picture('/web/desk/light-night.jpg'),
    fetch('/web/desk/light.json').then((r) => r.json()),
  ]);
  const light = makeLight(renderer, day, dark, max.max);
  const reflections = makeReflections(renderer);
  scene.environment = reflections.texture;
  const model = gltf.scene;
  scene.add(model);

  const byMaterial = {};
  const laptopCanvas = canvas(1224, 764);
  const phoneCanvas = canvas(276, 596);
  const laptopScreen = screenTexture(laptopCanvas);
  const phoneScreen = screenTexture(phoneCanvas);
  model.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    byMaterial[m.name] = m;
    if (o.geometry.attributes.uv1 && !m.lightMap) useBakedLight(m, light.texture);
    if (m.name === 'Screen' && o.name.startsWith('screen_'))
      o.material = new THREE.MeshBasicMaterial({
        map: o.name === 'screen_laptop' ? laptopScreen : phoneScreen,
        toneMapped: false,
      });
    if (m.map) m.map.anisotropy = 8;
  });
  if (byMaterial.Glass) Object.assign(byMaterial.Glass, { opacity: 0.18, depthWrite: false });
  byMaterial.Eyes.emissiveIntensity = 1.4;

  // A soft halo round the bulb, only at night.
  const glowCanvas = canvas(128, 128);
  {
    const g = glowCanvas.getContext('2d');
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgb(255 214 150 / 0.9)');
    r.addColorStop(0.25, 'rgb(255 180 90 / 0.28)');
    r.addColorStop(1, 'rgb(255 160 60 / 0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
  }
  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: screenTexture(glowCanvas),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0,
    }),
  );
  halo.scale.setScalar(0.34);
  halo.position.set(0, -0.05, 0);
  model.getObjectByName('part_shade').add(halo);

  /* ---- Moving parts ---- */
  let dirty = true;
  const wake = () => (dirty = true);
  const parts = new Map();
  const turn = new THREE.Quaternion();
  const angles = new THREE.Euler();
  /** A part and how far it is from where it was modelled. */
  function part(name) {
    if (parts.has(name)) return parts.get(name);
    const node = model.getObjectByName(name);
    const p = {
      node,
      at: node.position.clone(),
      facing: node.quaternion.clone(),
      v: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
    };
    parts.set(name, p);
    return p;
  }
  function place(p) {
    const { x, y, z, rx, ry, rz } = p.v;
    p.node.position.set(p.at.x + x, p.at.y + y, p.at.z + z);
    p.node.quaternion.copy(p.facing).multiply(turn.setFromEuler(angles.set(rx, ry, rz)));
    wake();
  }
  let look = theme;
  const ease = () => (look.bounce > 0.15 ? `back.out(${(1 + look.bounce * 2.2).toFixed(2)})` : 'power3.out');
  function move(name, to, seconds = 0.5, more = {}) {
    const p = part(name);
    gsap.to(p.v, {
      duration: reduced() ? 0 : seconds / look.speed,
      ease: ease(),
      overwrite: 'auto',
      ...to,
      ...more,
      onUpdate: () => place(p),
      onComplete: () => (place(p), more.onComplete?.()),
    });
  }

  const FAN = [48, 32, 16, 0, -16, -32, -48].map((d) => (d * Math.PI) / 180);
  let feed = 0;
  /** What each thing does when you point at it, and what it does when you open it. */
  const ACTS = {
    ramble: (s) => {
      move('part_cover', { rz: [0, 0.42, 2.85][s] }, s === 2 ? 0.8 : 0.5);
      move('part_pen', { y: [0, 0.018, 0.03][s], rz: [0, 0.1, 0.25][s] });
    },
    'taste-test': (s) => FAN.forEach((a, i) => move(`part_swatch${i}`, { ry: a * [0, 0.16, 0.3][s] }, 0.45 + i * 0.03)),
    roast: (s) => move('part_lens', { y: [0, 0.03, 0.05][s], rx: [0, 0.25, 0.4][s], rz: [0, -0.08, -0.12][s] }),
    'bug-button': (s) => {
      if (s === 2)
        move('part_dome', { y: -0.011 }, 0.09, {
          ease: 'power2.in',
          onComplete: () => move('part_dome', { y: 0 }, 0.5),
        });
      else move('part_dome', { y: [0, -0.004][s] }, 0.25);
    },
    'my-skill': (s) => {
      if (reduced() || s === 0) return move('part_armR', { rz: 0, rx: 0 });
      move('part_armR', { rz: 2.3 }, 0.4, {
        onComplete: () => move('part_armR', { rz: 1.8 }, 0.18, { ease: 'sine.inOut', repeat: 3, yoyo: true }),
      });
    },
    reels: (s) => {
      move('part_phone', { rx: [0, -0.06, -0.08][s], ry: [0, 0.1, 0.14][s] });
      const c = { feed };
      if (s && !reduced())
        gsap.to(c, {
          feed: feed + phoneCanvas.height * 0.62 + 14,
          duration: 0.7 / look.speed,
          ease: 'power3.inOut',
          onUpdate: () => (drawPhone(phoneCanvas, (feed = c.feed), look), (phoneScreen.needsUpdate = true), wake()),
        });
    },
    'night-shift': (s) => move('part_shade', { rz: [0, -0.1, 0.05][s] }),
    'skill-pack': (s) => {
      if (!s) return move('skill-pack', { y: 0, ry: 0 });
      move('skill-pack', { y: 0.02, ry: 0.07 }, 0.18, {
        ease: 'power2.out',
        onComplete: () => move('skill-pack', { y: 0, ry: s === 2 ? 0.1 : 0.04 }, 0.4, { ease: 'bounce.out' }),
      });
    },
    bloat: (s) => {
      // The loose paper ball hops into the bin, and back out when you look away. One whole turn, so the side
      // the light was baked on ends up on top again.
      const to = s ? { x: 0.094, y: 0.119, z: -0.012, rz: -2 * Math.PI } : { x: 0, y: 0, z: 0, rz: 0 };
      const { x, y } = part('part_ball').v;
      const drop = () => move('part_ball', { y: to.y }, s ? 0.24 : 0.42, { ease: s ? 'power2.in' : 'bounce.out' });
      move('part_ball', { x: to.x, z: to.z, rz: to.rz }, 0.5, { ease: 'sine.inOut' });
      if (Math.abs(x - to.x) < 0.004) drop();
      else move('part_ball', { y: Math.max(y, 0.12) + 0.065 }, 0.26, { ease: 'power2.out', onComplete: drop });
      move('bloat', { rz: s === 2 ? -0.05 : 0 }, 0.14, {
        ease: 'power2.out',
        ...(s === 2 && { onComplete: () => move('bloat', { rz: 0 }, 0.5) }),
      });
    },
    laptop: (s) => move('part_lid', { rx: [0, 0.03, 0][s] }),
  };

  /* ---- Things you can pick ---- */
  /** Where a name tag hangs: in front of the object, or of its foot when the rest leans away. */
  const footOf = (id, node, b) =>
    id === 'night-shift'
      ? new THREE.Vector3(node.position.x, 0, node.position.z + 0.085)
      : new THREE.Vector3((b.min.x + b.max.x) / 2, 0, b.max.z);
  model.updateMatrixWorld(true);
  const things = [];
  const tagBox = h('div', { class: 'tags' });
  const byId = new Map(tools.map((t) => [t.id, t]));
  const laptop = { id: 'laptop', name: 'Laptop', blurb: 'All your tools and Claude skills as apps.', ready: true };
  const ids = ['laptop', ...tools.map((t) => t.id)];
  for (const id of ids) {
    const node = model.getObjectByName(id);
    if (!node) continue;
    const tool = id === 'laptop' ? laptop : byId.get(id);
    // Measured along the object's own sides, so a turned object keeps a snug box.
    const back = node.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    node.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.computeBoundingBox();
      box.union(o.geometry.boundingBox.clone().applyMatrix4(back.clone().multiply(o.matrixWorld)));
    });
    box.expandByScalar(0.006);
    const size = box.getSize(new THREE.Vector3());
    const hit = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z));
    hit.geometry.translate(...box.getCenter(new THREE.Vector3()));
    hit.matrixAutoUpdate = false;
    hit.matrix.copy(node.matrixWorld);
    hit.matrixWorld.copy(node.matrixWorld);
    const world = hit.geometry.clone().applyMatrix4(node.matrixWorld);
    world.computeBoundingBox();
    const b = world.boundingBox;
    const tag = h(
      'button',
      {
        class: 'tag',
        type: 'button',
        'aria-disabled': tool.ready ? null : 'true',
        onClick: () => pick(id),
        onPointerenter: () => point(id),
        onPointerleave: () => point(null),
        onFocus: () => point(id),
        onBlur: () => point(null),
      },
      h('span', { class: 'tag-name' }, tool.name),
      h('span', { class: 'tag-blurb' }, tool.ready ? tool.blurb : 'Not ready yet.'),
    );
    tagBox.append(tag);
    hit.userData.id = id;
    things.push({
      id,
      tool,
      hit,
      tag,
      middle: b.getCenter(new THREE.Vector3()),
      foot: footOf(id, node, b),
    });
  }
  const hits = things.map((t) => t.hit);
  const ray = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  let pointed = null;
  let opened = null;
  let busy = false;

  function point(id) {
    if (pointed === id) return;
    const was = pointed;
    pointed = id;
    for (const t of things) t.tag.classList.toggle('on', t.id === id);
    if (was && was !== opened) ACTS[was]?.(0);
    if (id && id !== opened && things.find((t) => t.id === id).tool.ready) ACTS[id]?.(1);
    renderer.domElement.style.cursor = id ? 'pointer' : '';
  }
  function pick(id) {
    if (things.find((t) => t.id === id)?.tool.ready) onOpen(id);
  }

  /* ---- Camera ---- */
  const eye = { from: HOME.from.clone(), at: HOME.at.clone(), shift: 0 };
  const sway = { x: 0, y: 0, tx: 0, ty: 0 };
  let width = 1;
  let tall = 1;
  const homeEye = () => {
    const step = Math.max(1, NARROW / (width / tall));
    return {
      from: HOME.at.clone().add(HOME.from.clone().sub(HOME.at).multiplyScalar(step)),
      at: HOME.at.clone(),
      shift: 0,
    };
  };
  const screen = model.getObjectByName('screen_laptop');
  screen.geometry.computeBoundingBox();
  const screenCorners = [
    [screen.geometry.boundingBox.min.x, screen.geometry.boundingBox.min.y],
    [screen.geometry.boundingBox.max.x, screen.geometry.boundingBox.max.y],
  ].map(([x, y]) => new THREE.Vector3(x, y, 0));
  function laptopEye() {
    const [a, b] = screenCorners.map((c) => screen.localToWorld(c.clone()));
    const at = a.clone().add(b).multiplyScalar(0.5);
    const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(screen.getWorldQuaternion(new THREE.Quaternion()));
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(screen.getWorldQuaternion(new THREE.Quaternion()));
    const high = Math.abs(b.clone().sub(a).dot(up));
    const wide = Math.abs(b.x - a.x);
    const half = Math.tan((camera.fov * Math.PI) / 360);
    const far = Math.max(high / 0.94 / (2 * half), wide / 0.96 / (2 * half * (width / tall)));
    return { from: at.clone().addScaledVector(facing, far), at, shift: 0 };
  }
  function thingEye(id, covered) {
    const t = things.find((x) => x.id === id);
    if (!t) return homeEye();
    const at = t.middle.clone();
    const seen = Math.max(0.2, 1 - covered);
    const far = 0.72 * Math.max(1, 1.1 / ((width / tall) * seen));
    return {
      from: at.clone().add(new THREE.Vector3(0.02, 0.62, 0.86).normalize().multiplyScalar(far)),
      at,
      shift: covered / 2,
    };
  }
  function go(to, seconds = 1.1) {
    wake();
    const quick = reduced();
    return Promise.all(
      [
        [eye.from, { x: to.from.x, y: to.from.y, z: to.from.z }],
        [eye.at, { x: to.at.x, y: to.at.y, z: to.at.z }],
        [eye, { shift: to.shift }],
      ].map(([what, values]) =>
        gsap
          .to(what, {
            ...values,
            duration: quick ? 0 : seconds / look.speed,
            ease: 'power3.inOut',
            overwrite: true,
            onUpdate: wake,
          })
          .then(),
      ),
    );
  }

  const v = new THREE.Vector3();
  const placeTag = (t) => {
    v.copy(t.foot).project(camera);
    const x = ((v.x + 1) / 2) * width;
    const y = ((1 - v.y) / 2) * tall;
    const half = t.tag.offsetWidth / 2 + 8;
    t.tag.style.transform = `translate(${Math.min(width - half, Math.max(half, x)).toFixed(1)}px, ${(y + 6).toFixed(1)}px) translateX(-50%)`;
  };
  function frame() {
    const near = Math.abs(sway.tx - sway.x) + Math.abs(sway.ty - sway.y) > 0.0004;
    if (near) {
      sway.x += (sway.tx - sway.x) * 0.07;
      sway.y += (sway.ty - sway.y) * 0.07;
      const head = part('part_head');
      Object.assign(head.v, { ry: sway.x * 0.7, rx: sway.y * 0.25 });
      place(head);
    }
    if (!dirty) return;
    dirty = false;
    const calm = opened ? 0.15 : 1;
    camera.position.copy(eye.from);
    camera.position.x += sway.x * 0.07 * calm;
    camera.position.y -= sway.y * 0.035 * calm;
    camera.lookAt(eye.at);
    if (eye.shift) camera.setViewOffset(width, tall, width * eye.shift, 0, width, tall);
    else camera.clearViewOffset();
    renderer.render(scene, camera);
    for (const t of things) placeTag(t);
  }

  function resize() {
    width = el.clientWidth || 1;
    tall = el.clientHeight || 1;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(width, tall);
    camera.aspect = width / tall;
    camera.updateProjectionMatrix();
    wake();
    if (!busy) {
      const to = opened?.eye?.() ?? homeEye();
      eye.from.copy(to.from);
      eye.at.copy(to.at);
      eye.shift = to.shift;
      frame();
      opened?.after?.();
    }
  }

  /* ---- Input ---- */
  const events = new AbortController();
  const listen = (what, name, fn) => what.addEventListener(name, fn, { signal: events.signal });
  function under(e) {
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    ray.setFromCamera(mouse, camera);
    return ray.intersectObjects(hits, false)[0]?.object.userData.id ?? null;
  }
  listen(window, 'pointermove', (e) => {
    if (reduced() || opened) return;
    sway.tx = (e.clientX / innerWidth) * 2 - 1;
    sway.ty = (e.clientY / innerHeight) * 2 - 1;
  });
  listen(renderer.domElement, 'pointermove', (e) => opened || point(under(e)));
  listen(renderer.domElement, 'pointerleave', () => opened || point(null));
  listen(renderer.domElement, 'click', (e) => {
    const id = opened ? null : under(e);
    if (id) pick(id);
  });
  listen(
    renderer.domElement,
    'webglcontextlost',
    (e) => (e.preventDefault(), el.dispatchEvent(new Event('desk-lost'))),
  );

  let blinkTimer = null;
  const eyes = [];
  model.getObjectByName('part_head').traverse((o) => o.isMesh && o.material.name === 'Eyes' && eyes.push(o));
  function blink() {
    blinkTimer = setTimeout(blink, 3500 + Math.random() * 4000);
    if (reduced() || document.hidden || opened) return;
    for (const o of eyes)
      gsap.fromTo(o.scale, { z: 1 }, { z: 0.1, duration: 0.07, repeat: 1, yoyo: true, onUpdate: wake });
  }

  /* ---- Look ---- */
  const night = { t: 0 };
  let wantNight = false;
  function showNight() {
    light.set(night.t);
    renderer.toneMappingExposure = 1.1 - night.t * 0.45;
    scene.environmentIntensity = 0.8 - night.t * 0.66;
    scene.background.set('#a08c72').lerp(NIGHT_WALL, night.t);
    byMaterial.Glow.emissiveIntensity = night.t * 6;
    halo.material.opacity = night.t * 0.8;
    wake();
  }
  function setNight(on) {
    if (on === wantNight) return;
    wantNight = on;
    gsap.to(night, {
      t: on ? 1 : 0,
      duration: reduced() ? 0 : 0.9 / look.speed,
      ease: 'power2.inOut',
      overwrite: true,
      onUpdate: showNight,
      onComplete: showNight,
    });
  }
  async function setTheme(next) {
    look = next;
    byMaterial.Accent.color.set(next.accent);
    drawPhone(phoneCanvas, feed, next);
    phoneScreen.needsUpdate = true;
    await drawHome(laptopCanvas, { tools, skills, theme: next });
    laptopScreen.needsUpdate = true;
    wake();
  }

  el.replaceChildren(renderer.domElement, tagBox);
  renderer.domElement.setAttribute('aria-hidden', 'true');
  showNight();
  await setTheme(theme);
  const watch = new ResizeObserver(resize);
  watch.observe(el);
  resize();
  gsap.ticker.add(frame);
  blink();

  return {
    setNight,
    setTheme,
    /** Moves in on one object. `covered` is how much of the window the panel hides, from 0 to 1. */
    async focus(id, covered) {
      if (opened && opened.id !== id) ACTS[opened.id]?.(0);
      point(null);
      opened = { id, eye: () => thingEye(id, covered()) };
      el.classList.add('away');
      ACTS[id]?.(2);
      busy = true;
      await go(opened.eye());
      busy = false;
    },
    /** Moves up to the laptop's screen and says where it is, so real buttons can go on top. */
    async laptop(onMove) {
      if (opened && opened.id !== 'laptop') ACTS[opened.id]?.(0);
      point(null);
      ACTS.laptop(2);
      const where = () => {
        camera.updateMatrixWorld();
        const [a, b] = screenCorners.map((c) => screen.localToWorld(c.clone()).project(camera));
        const x = [a.x, b.x].map((n) => ((n + 1) / 2) * width).sort((p, q) => p - q);
        const y = [a.y, b.y].map((n) => ((1 - n) / 2) * tall).sort((p, q) => p - q);
        return { left: x[0], top: y[0], width: x[1] - x[0], height: y[1] - y[0] };
      };
      opened = { id: 'laptop', eye: laptopEye, after: () => onMove(where()) };
      el.classList.add('away');
      sway.tx = sway.ty = 0;
      busy = true;
      await go(laptopEye(), 1.25);
      sway.x = sway.y = 0;
      busy = false;
      dirty = true;
      frame();
      if (opened?.id === 'laptop') onMove(where());
    },
    async home() {
      if (opened) ACTS[opened.id]?.(0);
      opened = null;
      el.classList.remove('away');
      busy = true;
      await go(homeEye(), 1);
      busy = false;
    },
    tag: (id) => things.find((t) => t.id === id)?.tag,
    stop() {
      clearTimeout(blinkTimer);
      gsap.ticker.remove(frame);
      events.abort();
      watch.disconnect();
      light.dispose();
      reflections.dispose();
      renderer.dispose();
      el.replaceChildren();
    },
  };
}
