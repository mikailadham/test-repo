/** The car room: drive it, drop it, wreck it, start again. */
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import type { MakeRoom } from '../app';
import { Sounds } from '../engine/audio';
import { clamp, ease, smooth } from '../engine/noise';
import { RAPIER, World } from '../engine/world';
import { Car, type Wreck } from './car';
import { HARD_REVS, type Controls } from './drive';
import { Effects } from './effects';
import { loadCar } from './model';
import { STARTS, Yard } from './yard';
import { prefersReducedMotion } from '../../lib/reduced-motion';

type Key = 'rev' | 'back' | 'left' | 'right' | 'hand';
const KEYS: Record<string, Key> = {
  ArrowUp: 'rev',
  KeyW: 'rev',
  ArrowDown: 'back',
  KeyS: 'back',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Space: 'hand',
};
const CARS = ['coupe', 'saloon', 'hatch', 'pickup'];

const look = new Vector3();
const want = new Vector3();
const back = new Vector3();
const spot = new Vector3();

const make: MakeRoom = async (stage, hud) => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(52, 1, 0.15, 900);
  const $ = <T extends HTMLElement>(s: string) => hud.querySelector<T>(s)!;
  const picked = (name: string) => hud.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value ?? '';
  const calm = prefersReducedMotion();

  const [sky, first] = await Promise.all([stage.sky(), loadCar(picked('car') || 'coupe')]);
  const world = new World();
  const sounds = new Sounds();
  sounds.listen(camera);
  const effects = new Effects(scene, stage.tier);
  const yard = new Yard(world, scene, stage, sounds, effects, sky);
  const press = sounds.loop('press', { gain: 0 });
  const wind = sounds.loop('visualize/wind-loop', { gain: 0 });

  let model = first;
  let car: Car;
  let turn = 0;
  let gone = false;
  const parked: Car[] = [];
  const held = new Map<Key, Set<string>>();
  const down = (k: Key) => (held.get(k)?.size ?? 0) > 0;

  // ---- the car --------------------------------------------------------------------------------------

  /** Two old cars to run into. They come a moment later, so the first one is on screen sooner. */
  async function park() {
    const mine = turn;
    const others = CARS.filter((c) => c !== model.id);
    const spots = [
      { id: others[1], at: new Vector3(1.6, 0, 9.5), heading: Math.PI / 2 },
      { id: others[2], at: new Vector3(-40, 0, 40), heading: 0.5 },
    ];
    for (const [i, s] of spots.entries()) {
      if (stage.tier === 0 && i) break;
      const m = await loadCar(s.id);
      if (gone || mine !== turn) return;
      parked.push(
        new Car({
          world,
          scene,
          model: m,
          effects,
          sounds,
          tier: stage.tier,
          group: 4 << i,
          at: s.at,
          heading: s.heading,
          parked: true,
        }),
      );
    }
  }

  function fresh() {
    turn++;
    car?.dispose();
    for (const c of parked.splice(0)) c.dispose();
    effects.clear();
    effects.warm();
    yard.reset();
    const start = STARTS[picked('start')] ?? STARTS.roof;
    car = new Car({
      world,
      scene,
      model,
      effects,
      sounds,
      tier: stage.tier,
      group: 2,
      at: start.at,
      heading: start.heading,
    });
    car.onWreck = wrecked;
    car.onHardRev = (n) => {
      dirty = true;
      say(n < HARD_REVS ? WARN[Math.min(WARN.length - 1, Math.floor((n / HARD_REVS) * WARN.length))] : '');
    };
    yard.underPress = () => {
      const t = car.body.translation();
      return yard.inPress(spot.set(t.x, t.y, t.z));
    };
    heading = start.heading;
    moving = 0;
    hud.removeAttribute('data-moving');
    orbit = 0;
    lift = 0;
    snap = true;
    hud.dataset.engine = 'fine';
    engineText.textContent = 'Engine is fine';
    say('Hold Rev to drive. Quick taps are hard revs, and 10 of them wreck the engine.');
    dirty = true;
    void park().catch((err) => console.error(err));
  }

  const WARN = [
    'Easy on it.',
    'It’s getting hot.',
    'It’s starting to knock.',
    'That’s steam. It won’t take much more.',
  ];
  function wrecked(why: Wreck) {
    hud.dataset.engine = 'wrecked';
    engineText.textContent = 'Engine is wrecked';
    say(
      why === 'revs'
        ? 'Ten hard revs. The engine is gone. Watch the bonnet.'
        : 'The crash took the engine with it. Watch the bonnet.',
    );
    dirty = true;
  }

  // ---- controls -------------------------------------------------------------------------------------

  const tip = $('[data-tip]');
  const engineText = $('[data-engine]');
  const speedText = $('[data-speed]');
  const rpmBar = $('[data-rpm]');
  const count = $('[data-count]');
  const pips = [...hud.querySelectorAll<HTMLElement>('[data-pips] i')];
  let dirty = true;
  const say = (text: string) => {
    if (text) tip.textContent = text;
  };

  const off = new AbortController();
  const { signal } = off;
  const press1 = (k: Key, by: string, on: boolean) => {
    const set = held.get(k) ?? new Set<string>();
    if (on) set.add(by);
    else set.delete(by);
    held.set(k, set);
    hud.querySelector(`[data-key="${k}"]`)?.toggleAttribute('data-down', set.size > 0);
  };
  const letGo = () => {
    for (const [k, set] of held) {
      set.clear();
      press1(k, '', false);
    }
  };
  for (const b of hud.querySelectorAll<HTMLElement>('[data-key]')) {
    const k = b.dataset.key as Key;
    b.addEventListener(
      'pointerdown',
      (e) => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        press1(k, `p${e.pointerId}`, true);
      },
      { signal },
    );
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      b.addEventListener(end, (e) => press1(k, `p${e.pointerId}`, false), { signal });
    b.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    // With the keyboard on the button itself, Enter and Space hold it.
    b.addEventListener(
      'keydown',
      (e) => {
        if (e.code !== 'Enter' && e.code !== 'Space') return;
        e.preventDefault();
        e.stopPropagation();
        press1(k, 'button', true);
      },
      { signal },
    );
    b.addEventListener('keyup', () => press1(k, 'button', false), { signal });
    b.addEventListener('blur', () => press1(k, 'button', false), { signal });
  }
  addEventListener(
    'keydown',
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = KEYS[e.code];
      const on = e.target as HTMLElement | null;
      // Arrows drive even with a car picked: the choices change with a click or with Tab and Space.
      if (k && !(on?.tagName === 'INPUT' && e.code === 'Space') && !(on?.tagName === 'BUTTON' && e.code === 'Space')) {
        e.preventDefault();
        press1(k, e.code, true);
      } else if (e.code === 'KeyR' && !e.repeat) fresh();
    },
    { signal },
  );
  addEventListener('keyup', (e) => KEYS[e.code] && press1(KEYS[e.code], e.code, false), { signal });
  addEventListener('blur', letGo, { signal });
  document.addEventListener('visibilitychange', letGo, { signal });

  $('[data-restart]').addEventListener('click', () => fresh(), { signal });
  for (const input of hud.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
    input.addEventListener(
      'change',
      async () => {
        const mine = ++turn;
        if (input.name === 'car') {
          tip.textContent = 'Getting it ready…';
          const next = await loadCar(input.value);
          if (gone || mine !== turn) return;
          model = next;
        }
        fresh();
      },
      { signal },
    );

  // ---- camera ---------------------------------------------------------------------------------------

  let heading = 0;
  let orbit = 0;
  let lift = 0;
  let idle = 9;
  let snap = true;
  /** On phones the choices are put away while this is above 0. */
  let moving = 0;
  let shake = 0;
  let air = 0;
  let fov = 52;
  let portrait = false;
  let clear = 99;
  const sight = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  const target = new Vector3();
  const view = stage.renderer.domElement;
  let drag: { id: number; x: number; y: number } | null = null;
  view.addEventListener(
    'pointerdown',
    (e) => {
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      view.setPointerCapture(e.pointerId);
      (document.activeElement as HTMLElement | null)?.blur?.();
    },
    { signal },
  );
  view.addEventListener(
    'pointermove',
    (e) => {
      if (drag?.id !== e.pointerId) return;
      orbit -= (e.clientX - drag.x) * 0.006;
      lift = clamp(lift + (e.clientY - drag.y) * 0.004, -0.25, 1.1);
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      idle = 0;
    },
    { signal },
  );
  for (const end of ['pointerup', 'pointercancel'] as const)
    view.addEventListener(end, () => (drag = null), { signal });

  function film(dt: number) {
    const at = car.root.position;
    const v = car.velocity;
    const flat = Math.hypot(v.x, v.z);
    const flying = !car.drive!.onGround;
    air = flying ? air + dt : Math.max(0, air - dt * 1.4);
    idle += dt;
    // Behind the way it's going, or behind the car when it's slow.
    const f = look.set(0, 0, 1).applyQuaternion(car.root.quaternion);
    const facing = Math.atan2(f.x, f.z);
    const going = flat > 4 && car.speed > 0 && f.x * v.x + f.z * v.z > 0 ? Math.atan2(v.x, v.z) : facing;
    const upright = 1 - 2 * (car.root.quaternion.x ** 2 + car.root.quaternion.z ** 2) > 0.3;
    if (upright && !car.wreck) {
      const d = Math.atan2(Math.sin(going - heading), Math.cos(going - heading));
      heading += d * (1 - Math.exp(-dt * (flying ? 0.7 : 2.6)));
    }
    if (idle > 2.5 && !drag && !car.wreck) {
      orbit = ease(orbit, 0, 0.5, dt);
      lift = ease(lift, 0, 0.5, dt);
    }
    if (car.wreck && idle > 4 && !calm) orbit += dt * 0.11 * smooth(1, 4, car.since); // Walk around the wreck.
    const fall = smooth(0.25, 1.1, air);
    const big = model.id === 'pickup' ? 1.12 : 1;
    const far = (portrait ? 8.6 : 6.6) * big * (1 + fall * 0.65) + flat * 0.045;
    const high = (portrait ? 3 : 2.15) * big + fall * 1.6 + lift * 6;
    const a = heading + orbit;
    want.set(at.x - Math.sin(a) * far, Math.max(at.y, car.ground) + high, at.z - Math.cos(a) * far);
    target.set(at.x, at.y + 0.75 - fall * 0.6, at.z);
    if (!car.wreck) target.addScaledVector(back.set(Math.sin(heading), 0, Math.cos(heading)), 1.4 * (1 - fall));
    if (snap) {
      camera.position.copy(want);
      snap = false;
    } else camera.position.lerp(want, 1 - Math.exp(-dt * (flying ? 5 : 9)));
    // Not behind a wall: from the car outwards, stop at anything solid.
    spot.set(at.x, at.y + 1.1, at.z);
    back.copy(camera.position).sub(spot);
    const away = back.length();
    sight.origin = spot;
    sight.dir = back.divideScalar(away);
    const wall = world.rapier.castRay(
      sight,
      away + 0.4,
      true,
      RAPIER.QueryFilterFlags.ONLY_FIXED | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
    );
    const room = wall ? Math.max(1.6, wall.timeOfImpact - 0.4) : away;
    clear = room < clear ? room : ease(clear, room, 0.35, dt);
    if (clear < away) camera.position.copy(spot).addScaledVector(back, clear);
    const floor = Math.min(car.ground, at.y) + 0.45;
    if (camera.position.y < floor) camera.position.y = floor;
    shake = ease(Math.max(shake, calm ? 0 : car.jolt), 0, 0.09, dt);
    camera.lookAt(target);
    if (shake > 0.01) {
      const t = world.time * 60;
      camera.position.x += Math.sin(t * 1.7) * shake * 0.12;
      camera.position.y += Math.sin(t * 2.3 + 1) * shake * 0.14;
      camera.rotateZ(Math.sin(t * 1.9) * shake * 0.02);
    }
    fov = ease(fov, (portrait ? 62 : 50) + clamp(flat / 45) * 14, 0.3, dt);
    if (Math.abs(camera.fov - fov) > 0.02) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    wind.set({ gain: clamp((car.speed - 9) / 26) * (flying ? 0.5 : 0.18), rate: 0.8 + car.speed * 0.02 });
  }

  // ---- every frame ----------------------------------------------------------------------------------

  let shownSpeed = -1;
  function dials() {
    const d = car.drive!;
    const v = Math.round(car.speed * 3.6);
    if (v !== shownSpeed) speedText.textContent = String((shownSpeed = v));
    // On a phone the choices get out of the way while you drive.
    if (v > 14) moving = 1;
    else moving = Math.max(0, moving - 0.02);
    hud.toggleAttribute('data-moving', moving > 0 && !car.wreck);
    rpmBar.style.transform = `scaleX(${clamp(d.rpm / (d.setup.redline * 1.04)).toFixed(3)})`;
    rpmBar.parentElement!.toggleAttribute('data-red', d.rpm > d.setup.redline * 0.93);
    if (!dirty) return;
    dirty = false;
    count.textContent = `${Math.min(d.hardRevs, HARD_REVS)} of ${HARD_REVS}`;
    pips.forEach((p, i) => p.toggleAttribute('data-on', i < d.hardRevs));
    if (!car.wreck && d.hardRevs > 3) {
      hud.dataset.engine = 'hot';
      engineText.textContent = d.hardRevs > 7 ? 'Engine is about to go' : 'Engine is hot';
    }
  }

  function controls(): Controls {
    return {
      rev: down('rev'),
      back: down('back'),
      steer: (down('left') ? 1 : 0) - (down('right') ? 1 : 0),
      handbrake: down('hand'),
    };
  }

  const groundRay = new Vector3();
  function underfoot() {
    // The highest of the known floors that's under the car.
    const t = groundRay.copy(car.root.position);
    let floor = 0;
    if (t.y > 7.6 && Math.abs(t.x) < 8.6 && t.z > -59 && t.z < -1) floor = 9;
    if (t.y > 24 && Math.abs(t.x - 46) < 4.6 && t.z > -44 && t.z < -4) floor = 26;
    for (const c of [car, ...parked]) c.ground = c === car ? floor : 0;
    effects.floor = floor;
  }

  let said = '';
  function hints() {
    if (!car.wreck) return;
    const t = car.since;
    const line =
      t > 14 ? 'It’s done. Restart for a fresh one.' : t > 4.4 ? 'It’s on fire.' : t > 1.6 ? 'It’s smoking.' : '';
    if (line && line !== said) {
      said = line;
      say(line);
      hud.toggleAttribute('data-over', t > 4.4);
    }
  }

  fresh();
  const update = (dt: number) => {
    car.controls = controls();
    world.advance(dt);
    underfoot();
    yard.touchGlass(car.root.position, car.velocity);
    const jolt = car.jolt;
    car.frame(dt);
    for (const c of parked) c.frame(dt);
    car.jolt = jolt;
    yard.follow(car.root.position);
    yard.frame();
    film(dt);
    car.jolt = 0;
    effects.update(dt);
    const n = yard.pressNoise;
    press.set({ gain: n.on * 0.4 * sounds.place(n.at).gain });
    if (!car.wreck) {
      said = '';
      hud.removeAttribute('data-over');
    }
    hints();
    dials();
  };

  const room = {
    scene,
    camera,
    glow: 0.2,
    update,
    resize(w: number, h: number) {
      camera.aspect = w / h;
      portrait = w < h;
      camera.updateProjectionMatrix();
    },
    dispose() {
      gone = true;
      turn++;
      off.abort();
      letGo();
      car.dispose();
      for (const c of parked) c.dispose();
      yard.dispose();
      effects.dispose();
      sounds.dispose();
      world.dispose();
    },
    // For tests.
    get car() {
      return car;
    },
    parked,
    world,
    yard,
    effects,
    fresh,
    hold: (k: Key, on: boolean) => press1(k, 'test', on),
  };
  return room;
};

export default make;
