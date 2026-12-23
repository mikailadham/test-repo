/** The feather room: one feather, one heavy ball, and a slider that takes the air away. */
import {
  CircleGeometry,
  CylinderGeometry,
  Group,
  HalfFloatType,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Quaternion,
  RingGeometry,
  TorusGeometry,
  Vector3,
  WebGLRenderTarget,
} from 'three';
import type { MakeRoom } from '../app';
import { AIR, drag } from '../engine/air';
import { Sounds } from '../engine/audio';
import { clamp, ease } from '../engine/noise';
import type { Room } from '../engine/stage';
import { groups, RAPIER, World, WORLD } from '../engine/world';
import { Falling } from './fall';
import { frame, freeSpace } from './framing';
import { featherModel } from './model';
import { buildRoom, GLASS, ROOM } from './set';

/** Both start with their lowest point this high. */
const DROP = 2.55;
const FEATHER_X = -0.24;
const BALL_X = 0.3;

/** How much air is left at each place on the slider. The glass has to close before any can go. */
export const airAt = (slider: number) => (slider >= 1 ? 0 : clamp((1 - slider) / 0.76) ** 2);

export interface FeatherLab {
  drop(): void;
  /** Runs the clock on without waiting for it. For tests. */
  run(seconds: number): void;
  set(slider: number): void;
  state(): {
    air: number;
    density: number;
    phase: 'held' | 'falling' | 'landed';
    feather: { x: number; y: number; z: number; landed: number | null; speed: number };
    ball: { y: number; landed: number | null };
  };
}

const make: MakeRoom = async (stage, hud) => {
  const slider = hud.querySelector<HTMLInputElement>('[data-air]')!;
  const button = hud.querySelector<HTMLButtonElement>('[data-drop]')!;
  const said = hud.querySelector<HTMLElement>('[data-said]')!;
  const times = {
    feather: hud.querySelector<HTMLElement>('[data-time="feather"]')!,
    ball: hud.querySelector<HTMLElement>('[data-time="ball"]')!,
  };

  const set = buildRoom(stage);
  const { scene, BALL } = set;
  const world = new World();
  const sounds = new Sounds();
  const camera = new PerspectiveCamera(30, 1, 0.1, 40);
  camera.position.set(0, 1.95, 6.3);
  camera.lookAt(0, 1.6, 0);
  camera.layers.enable(1);
  sounds.listen(camera);

  // The ball lives in Rapier. The feather has its own, finer clock, at the same beat.
  const floor = world.rapier.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
  world.rapier.createCollider(
    RAPIER.ColliderDesc.cuboid(6, 0.5, 6).setFriction(0.5).setRestitution(0.22).setCollisionGroups(groups(WORLD)),
    floor,
  );
  const body = world.rapier.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setLinearDamping(0).setAngularDamping(0.9).setCanSleep(false),
  );
  world.rapier.createCollider(
    RAPIER.ColliderDesc.ball(BALL)
      .setMass(6.4)
      .setRestitution(0.22)
      .setFriction(0.45)
      .setCollisionGroups(groups(WORLD)),
    body,
  );
  const ball = world.add({ kind: 'ball', body, object: set.ball });

  const feather = new Falling(0);
  const model = featherModel(feather.centre, stage.tier === 0 ? 1024 : 2048);
  scene.add(model.group);
  const before = { p: new Vector3(), q: new Quaternion() };

  // Two thin arms hold them by a pin and a sucker.
  const arm = (x: number, reach: number) => {
    const g = new Group();
    g.position.set(x, ROOM.tall, 0);
    const rod = new Mesh(new CylinderGeometry(0.006, 0.006, reach, 12), set.steel);
    rod.position.y = -reach / 2;
    rod.castShadow = true;
    g.add(rod);
    set.arms.add(g);
    return g;
  };
  const ballArm = arm(BALL_X, ROOM.tall - DROP - BALL * 2 - 0.018);
  const cup = new Mesh(new CylinderGeometry(0.014, 0.034, 0.03, 24, 1), set.rubber);
  cup.position.y = -(ROOM.tall - DROP - BALL * 2 - 0.012);
  ballArm.add(cup);
  const featherArm = arm(FEATHER_X, 0.4);
  const pins = [-1, 1].map((side) => {
    const pin = new Mesh(new CylinderGeometry(0.0022, 0.0012, 0.11, 8), set.steel);
    pin.geometry.translate(0, -0.055, 0);
    pin.position.set(0, -0.4, side * 0.006);
    featherArm.add(pin);
    return pin;
  });
  const knuckle = new Mesh(new TorusGeometry(0.009, 0.004, 8, 20), set.steel);
  knuckle.position.y = -0.4;
  knuckle.rotation.y = Math.PI / 2;
  featherArm.add(knuckle);

  // A close-up that follows the feather, because twelve centimetres is small on a phone.
  const LENS = 320;
  const lensTarget = new WebGLRenderTarget(LENS, LENS, { type: HalfFloatType, samples: stage.tier === 0 ? 0 : 4 });
  const lensCamera = new PerspectiveCamera(17, 1, 0.05, 20);
  const lens = new Group();
  const lensGlass = new Mesh(
    new CircleGeometry(1, 64),
    new MeshBasicMaterial({ map: lensTarget.texture, depthTest: false, depthWrite: false }),
  );
  const lensRim = new Mesh(
    new RingGeometry(0.985, 1.035, 80),
    new MeshBasicMaterial({ color: '#ece8df', depthTest: false, depthWrite: false, transparent: true }),
  );
  lensGlass.renderOrder = 50;
  lensRim.renderOrder = 51;
  for (const m of [lensGlass, lensRim]) m.layers.set(1);
  lens.add(lensGlass, lensRim);
  camera.add(lens);
  scene.add(camera);
  const lensAt = new Vector3(0, 1.5, 0);

  // The state of things.
  let wanted = Number(slider.value) / 100;
  let shown = wanted;
  let air = airAt(shown);
  let phase: 'held' | 'falling' | 'landed' = 'held';
  let since = 0;
  let wait = 0;
  let open = 0;
  let turn = 0;
  const landed: { feather: number | null; ball: number | null } = { feather: null, ball: null };
  // Not random in tests, but different every time for people.
  let seed = Math.random;

  const pump = sounds.loop('pump', { gain: 0 });

  function hold() {
    phase = 'held';
    since = 0;
    landed.feather = landed.ball = null;
    turn++;
    feather.hold(new Vector3(FEATHER_X, DROP, 0), seed);
    feather.position.y = DROP + feather.hang();
    before.p.copy(feather.position);
    before.q.copy(feather.rotation);
    body.setTranslation({ x: BALL_X, y: DROP + BALL, z: 0 }, true);
    body.setRotation({ x: 0.1, y: 0.5, z: 0.12, w: 0.85 }, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    body.setGravityScale(0, true);
    world.placed(ball);
    open = 0;
    say();
  }
  function release() {
    phase = 'falling';
    since = 0;
    body.setGravityScale(1, true);
    sounds.play('drop', { gain: 0.5 });
  }
  function drop() {
    if (phase !== 'held') {
      hold();
      wait = 0.28; // Long enough to see that they're back up.
    } else release();
    say();
  }

  const push = new Vector3();
  const speed = new Vector3();
  const offBefore = world.beforeStep((dt) => {
    if (wait > 0) {
      wait -= dt;
      if (wait <= 0) release();
    }
    before.p.copy(feather.position);
    before.q.copy(feather.rotation);
    if (phase === 'held') return;
    const density = AIR * air;
    // The glass only counts once it's most of the way up.
    feather.within = shown > 0.16 ? GLASS - 0.06 : Infinity;
    feather.step(dt, density);
    const v = body.linvel();
    drag(push, speed.set(v.x, v.y, v.z), Math.PI * BALL * BALL, 0.47, density);
    body.resetForces(false);
    body.addForce(push, true);
  });
  const offAfter = world.afterStep((dt) => {
    if (phase !== 'falling') return;
    since += dt;
    const y = body.translation().y - BALL;
    if (landed.ball === null && y < 0.004) {
      landed.ball = since;
      const at = new Vector3(BALL_X, 0, 0);
      // Without air, all you hear is the floor.
      sounds.play('ball-floor', { at, gain: 0.95 * Math.sqrt(air), reach: 20 });
      if (air < 0.9) sounds.play('ball-quiet', { at, gain: 0.8 * (1 - air), reach: 20 });
      say();
    }
    if (landed.feather === null && feather.touched) {
      landed.feather = since;
      if (air > 0.03) sounds.play('feather-land', { gain: 0.5 * air });
      say();
    }
    if (landed.ball !== null && landed.feather !== null && feather.resting) phase = 'landed';
  });

  let words = '';
  function say() {
    const left = Math.round(air * 100);
    const text =
      wanted <= 0.02
        ? 'A normal room, full of air.'
        : air <= 0
          ? 'A vacuum. No air at all.'
          : left > 97
            ? 'The glass is closing.'
            : `${left < 1 ? 'Under 1' : left}% of the air is left.`;
    if (text !== words) said.textContent = words = text;
    slider.setAttribute('aria-valuetext', text);
    for (const k of ['feather', 'ball'] as const) {
      const t = landed[k];
      times[k].textContent = t !== null ? `${t.toFixed(2)} s` : phase === 'falling' ? `${since.toFixed(1)} s` : '–';
      times[k].dataset.done = String(t !== null);
    }
  }

  const onSlide = () => {
    wanted = Number(slider.value) / 100;
    hud.style.setProperty('--at', `${slider.value}%`);
    say();
  };
  slider.addEventListener('input', onSlide);
  button.addEventListener('click', drop);
  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLElement && e.target.closest('input, button, a')) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) drop();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      slider.value = String(Number(slider.value) + (e.key === 'ArrowLeft' ? -5 : 5));
      onSlide();
    }
  };
  addEventListener('keydown', onKey);

  let width = 1;
  let height = 1;
  function resize(w: number, h: number) {
    width = w;
    height = h;
    const free = freeSpace(hud, w, h);
    frame(camera, w, h, free, { tall: 3.5, wide: 1.95, away: 6.31 });
    // The close-up sits at the right, in the middle of the free part.
    const freeW = w - free.left - free.right;
    const freeH = h - free.top - free.bottom;
    const r = Math.min(freeW * 0.15, freeH * 0.2, 118);
    const px = free.left + freeW - r - Math.max(12, Math.min(freeW * 0.07, 70));
    const py = free.top + freeH * 0.5;
    const deep = 1;
    const corner = new Vector3((px / w) * 2 - 1, 1 - (py / h) * 2, 0).applyMatrix4(camera.projectionMatrixInverse);
    corner.multiplyScalar(-deep / corner.z);
    lens.position.copy(corner);
    lens.scale.setScalar((r / h) * 2 * Math.tan((camera.fov * Math.PI) / 360) * deep);
    hud.style.setProperty('--lens-x', `${px}px`);
    hud.style.setProperty('--lens-y', `${py + r + 6}px`);
  }

  function move(seconds: number) {
    // The chamber follows the slider, but it's heavy.
    const was = air;
    shown = Math.abs(wanted - shown) < 0.002 ? wanted : ease(shown, wanted, 0.16, seconds);
    air = airAt(shown);
    const rate = (air - was) / Math.max(seconds, 1e-3);
    pump.set({ gain: rate < -0.004 ? clamp(0.25 - rate * 0.6, 0, 0.6) : air < 1 && wanted > 0.24 ? 0.07 : 0 }, 0.25);
    if (rate > 0.12) sounds.play('air-in', { gain: clamp(rate, 0.25, 0.8), throttle: 1900 });
    if (was !== air) say();
    set.set(shown, air);
  }

  let clock = 0;
  let skip = false;
  let told = 0;
  const away = new Vector3();
  function lookClose(seconds: number) {
    const f = model.group.position;
    lensAt.x = ease(lensAt.x, f.x, 0.03, seconds);
    lensAt.y = ease(lensAt.y, f.y, 0.03, seconds);
    lensAt.z = ease(lensAt.z, f.z, 0.03, seconds);
    if (lensAt.distanceToSquared(f) > 0.04) lensAt.copy(f);
    away.set(-0.14, 0.33, 0.37);
    lensCamera.position.copy(lensAt).add(away);
    lensCamera.position.y = Math.max(0.05, lensCamera.position.y);
    lensCamera.lookAt(lensAt);
  }

  const room: Room & FeatherLab = {
    scene,
    camera,
    glow: 0.12,
    update(seconds) {
      clock += seconds;
      move(seconds);
      world.advance(seconds);
      model.group.position.lerpVectors(before.p, feather.position, world.alpha);
      model.group.quaternion.slerpQuaternions(before.q, feather.rotation, world.alpha);
      open = ease(open, phase === 'held' ? 0 : 1, 0.04, seconds);
      pins[0].rotation.x = 0.05 + open * 0.5;
      pins[1].rotation.x = -0.05 - open * 0.5;
      cup.scale.y = 1 - open * 0.25;
      set.drift(Math.min(seconds, 0.05), clock, air, set.blindAt(shown));
      if (phase === 'falling' && clock - told > 0.1) {
        told = clock;
        say();
      }
      lookClose(seconds);
      // On slow machines the close-up takes turns with the rest.
      if (stage.tier === 0 && (skip = !skip)) return;
      const { renderer } = stage;
      const target = renderer.getRenderTarget();
      renderer.setRenderTarget(lensTarget);
      renderer.render(scene, lensCamera);
      renderer.setRenderTarget(target);
    },
    resize,
    dispose() {
      offBefore();
      offAfter();
      slider.removeEventListener('input', onSlide);
      button.removeEventListener('click', drop);
      removeEventListener('keydown', onKey);
      sounds.dispose();
      world.dispose();
      model.dispose();
      set.dispose();
      lensTarget.dispose();
      for (const g of [ballArm, featherArm, lens])
        g.traverse((o) => {
          if (!(o instanceof Mesh)) return;
          o.geometry.dispose();
          if (o.parent === lens) (o.material as MeshBasicMaterial).dispose();
        });
    },
    drop,
    set(v) {
      slider.value = String(Math.round(v * 100));
      onSlide();
      shown = wanted;
      move(1 / 60);
    },
    run(seconds) {
      for (let i = 0; i < Math.round(seconds * 120); i++) world.step();
      say();
    },
    state: () => ({
      air,
      density: AIR * air,
      phase,
      feather: {
        x: feather.position.x,
        y: feather.position.y,
        z: feather.position.z,
        landed: landed.feather,
        speed: feather.velocity.length(),
      },
      ball: { y: body.translation().y - BALL, landed: landed.ball },
    }),
  };

  hold();
  model.group.visible = false;
  set.arms.visible = false;
  set.photograph();
  model.group.visible = set.arms.visible = true;
  onSlide();
  shown = wanted;
  move(1 / 60);
  sounds.scope.preload([
    'physics/pump',
    'physics/air-in',
    'physics/drop',
    'physics/ball-floor-1',
    'physics/ball-quiet',
  ]);
  return room;
};
export default make;
