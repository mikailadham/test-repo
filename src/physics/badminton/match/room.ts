/**
 * A badminton match against the computer. You pick where and when: your robot runs there by itself. `game.ts` decides
 * what happens, and this shows it, makes it heard and passes your taps on.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  Vector2,
  Vector3,
} from 'three';
import type { MakeRoom } from '../../app';
import { Sounds } from '../../engine/audio';
import { clamp, ease, mix, smooth } from '../../engine/noise';
import type { Room } from '../../engine/stage';
import { World, type Thing } from '../../engine/world';
import { freeSpace } from '../../feather/framing';
import { prefersReducedMotion } from '../../../lib/reduced-motion';
import { airOn, shuttleBody, solidCourt } from '../court';
import { buildHall, COURT as HALL_COURT, floorMarks, HALL } from '../hall';
import { Robot } from '../robot';
import { SHUTTLE } from '../shot';
import { shuttleModel } from '../shuttle';
import { LEVELS } from './computer';
import { COURT, Game, type Grade, type Happening, type Side } from './game';
import { fitting, NAMES, type Kind, type Stroke } from './strokes';

export type LevelName = keyof typeof LEVELS;
type Button = 'smash' | 'drive' | 'clear' | 'drop';

export interface MatchLab {
  readonly game: Game;
  /** Moves the clock on by hand. */
  run(seconds: number): void;
  tap(x: number, z: number, kind?: Kind | 'auto'): boolean;
  setLevel(name: LevelName): void;
  /** Pixels on the page for a spot on the floor. */
  pixel(x: number, z: number): { x: number; y: number };
  /** Where the shuttlecock and both rackets are drawn. */
  seen(): { shuttle: Vector3 | null; strings: [Vector3, Vector3] };
}

const Z = new Vector3(0, 0, 1);
const COURT_WIDE = HALL_COURT.half;
const COLOURS = [0xff5c39, 0x2f7de1] as const;
const TAIL = 26;
const KEY = 'lab-badminton-level';

const make: MakeRoom = async (stage, hud) => {
  const el = <T extends HTMLElement>(q: string) => hud.querySelector<T>(q)!;
  const show = {
    you: el('[data-out="you"]'),
    pc: el('[data-out="pc"]'),
    say: el('[data-say]'),
    shot: el('[data-shot]'),
    ring: el('[data-ring]'),
    land: el('[data-tag="land"]'),
    board: el('[data-board]'),
    end: el('[data-end]'),
    result: el('[data-result]'),
    stats: el('[data-stats]'),
  };
  const buttons = [...hud.querySelectorAll<HTMLButtonElement>('[data-play]')];
  const levels = [...hud.querySelectorAll<HTMLButtonElement>('[data-level]')];
  const calm = prefersReducedMotion();
  const off = new AbortController();
  const { signal } = off;

  const hall = buildHall(stage);
  const { scene } = hall;
  const world = new World();
  const net = solidCourt(world, hall);
  const sounds = new Sounds();
  const camera = new PerspectiveCamera(42, 1, 0.1, 60);
  const EYE = new Vector3(0, 5.7, 12.3);
  const LOOK = new Vector3(0, 0.6, 0);
  camera.position.copy(EYE);
  camera.lookAt(LOOK);
  const looking = camera.quaternion.clone();
  camera.updateMatrixWorld();
  /** What has to be on screen: your back line, the posts, and a high shot over the net. */
  const FRAME = [
    [0, 0, 6.85],
    [1.5, 0, 5.6],
    [-1.5, 0, 5.6],
    [2.8, 0, 0],
    [-2.8, 0, 0],
    [0, 5.2, 0],
  ].map(([x, y, z]) => {
    const p = new Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    return { x: p.x / -p.z, y: p.y / -p.z };
  });
  /** How much the camera moves along with you. On a narrow screen it has to do more. */
  let follow = 0.26;
  sounds.listen(camera);

  const game = new Game(11);
  const robots = [
    new Robot({ accent: COLOURS[0], side: 1, tier: stage.tier }),
    new Robot({ accent: COLOURS[1], side: -1, tier: stage.tier }),
  ] as const;
  for (const r of robots) scene.add(r.group);

  // ---- the shuttlecock ------------------------------------------------------------------------------

  const model = shuttleModel();
  const bird = model.make();
  scene.add(bird);
  /** Once it's down or in the net it's a solid thing, and falls by itself. */
  let loose: Thing | null = null;
  const at = new Vector3();
  const going = new Vector3();
  const side = new Vector3();
  const v = new Vector3();
  const w = new Vector3();
  const q = new Quaternion();
  const turn = new Quaternion();

  /** Its own shadow, straight below: that's how you see where it really is. */
  const spotG = new CircleGeometry(1, 28).rotateX(-Math.PI / 2);
  const spotM = new MeshBasicMaterial({ color: '#0b130e', transparent: true, opacity: 0.4, depthWrite: false });
  const spot = new Mesh(spotG, spotM);
  spot.renderOrder = 3;
  scene.add(spot);

  // A tail of light behind it.
  const tailG = new BufferGeometry();
  const tailAt = new BufferAttribute(new Float32Array(TAIL * 6), 3);
  const tailTint = new BufferAttribute(new Float32Array(TAIL * 8).fill(1), 4);
  const tailIndex: number[] = [];
  for (let i = 0; i < TAIL - 1; i++) {
    const a = i * 2;
    tailIndex.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  }
  for (let i = 0; i < TAIL; i++) for (const k of [0, 1]) tailTint.setW(i * 2 + k, 0.7 * (1 - i / (TAIL - 1)) ** 1.6);
  tailG.setAttribute('position', tailAt);
  tailG.setAttribute('color', tailTint);
  tailG.setIndex(tailIndex);
  const tailM = new MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  const tail = new Mesh(tailG, tailM);
  tail.frustumCulled = false;
  tail.renderOrder = 5;
  tail.visible = false;
  scene.add(tail);

  const marks = floorMarks();
  scene.add(marks.target, marks.landed);
  const aim = { x: 1.2, z: -5, free: true };

  // Lights up the box a serve has to land in.
  const boxG = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const boxM = new MeshBasicMaterial({ color: '#ffd9a8', transparent: true, opacity: 0.2, depthWrite: false });
  const box = new Mesh(boxG, boxM);
  box.renderOrder = 2;
  box.scale.set(COURT.half - 0.04, 1, COURT.long - COURT.short - 0.04);
  box.visible = false;
  scene.add(box);

  // In singles the narrow strips along the sides are out, so they're darker.
  const alleyG = new PlaneGeometry(COURT_WIDE - COURT.half, COURT.long * 2).rotateX(-Math.PI / 2);
  const alleyM = new MeshBasicMaterial({ color: '#06170f', transparent: true, opacity: 0.3, depthWrite: false });
  for (const s of [-1, 1]) {
    const alley = new Mesh(alleyG, alleyM);
    alley.position.set((s * (COURT_WIDE + COURT.half)) / 2, 0.0055, 0);
    alley.renderOrder = 1;
    scene.add(alley);
  }

  // ---- words ----------------------------------------------------------------------------------------

  let level: LevelName = 'easy';
  let rallies = 0;
  let quickest = 0;
  let shotLeft = 0;
  const say = (text: string) => {
    if (show.say.textContent !== text) show.say.textContent = text;
  };
  const kmh = (s: Stroke) => `${Math.round(s.speed * 3.6)} km/h`;
  const GRADES: Record<Grade, string> = {
    perfect: 'Perfect timing',
    good: 'Good timing',
    early: 'A bit early',
    late: 'A bit late',
  };
  function tellShot(who: Side, stroke: Stroke, grade: Grade | null) {
    show.shot.dataset.by = who === 0 ? 'you' : 'pc';
    show.shot.replaceChildren();
    const name = document.createElement('b');
    name.textContent = NAMES[stroke.kind];
    show.shot.append(name, ` ${kmh(stroke)}`);
    if (grade) {
      const how = document.createElement('span');
      how.textContent = GRADES[grade];
      how.dataset.grade = grade;
      show.shot.append(how);
    }
    show.shot.hidden = false;
    shotLeft = 1.7;
  }
  function score() {
    show.you.textContent = String(game.score[0]);
    show.pc.textContent = String(game.score[1]);
    show.board.dataset.serve = game.server === 0 ? 'you' : 'pc';
  }
  function whyPoint(e: Extract<Happening, { type: 'point' }>) {
    const mine = e.to === 0;
    const ending = {
      in: mine ? 'It landed in.' : 'It landed in on your side.',
      out: mine ? 'The computer hit it out.' : 'You hit it out.',
      net: mine ? 'The computer hit the net.' : 'You hit the net.',
      short: mine ? 'The computer served too short.' : 'Your serve was too short.',
      wrong: mine ? 'The computer served into the wrong box.' : 'Your serve went into the wrong box.',
    }[e.reason];
    const long = e.rally >= 6 ? ` ${e.rally} hits in that rally.` : '';
    say(`${mine ? 'Your point.' : 'Computer’s point.'} ${ending}${long}`);
  }
  function hint() {
    if (game.phase === 'serve')
      say(
        game.server === 0
          ? 'Your serve. Tap inside the lit box.'
          : rallies < 3
            ? 'The computer serves. Tap where you want to hit it back.'
            : 'The computer serves.',
      );
    else if (game.phase === 'rally' && rallies < 3) say('Tap the far side to hit it back. Best when the ring closes.');
    else if (game.phase === 'rally') say('');
  }
  function setLevel(name: LevelName) {
    level = name;
    game.level = LEVELS[name];
    for (const b of levels) b.setAttribute('aria-pressed', String(b.dataset.level === name));
    try {
      localStorage.setItem(KEY, name);
    } catch {
      // Private windows may not keep it. That's fine.
    }
  }

  // ---- what happens ---------------------------------------------------------------------------------

  /** The time the robots have been moved up to. */
  let was = 0;
  const heard = new Vector3();
  function hitSound(stroke: Stroke) {
    const family =
      stroke.kind === 'kill'
        ? 'smash'
        : stroke.kind === 'serve-short'
          ? 'net'
          : stroke.kind === 'serve-high'
            ? 'lift'
            : stroke.kind;
    // Measured: a smash is 20 dB louder than a drop. Squeezed to about 12, so small speakers still play the soft ones.
    const loud = 0.74 * clamp((stroke.speed / 74) ** 1.3, 0.19, 1.1);
    heard.set(stroke.from.x, stroke.from.y, stroke.from.z);
    sounds.play(`shot-${family}`, { at: heard, gain: loud, reach: 20, rate: mix(0.97, 1.04, Math.random()) });
  }
  function letGo(from: { x: number; y: number; z: number }, velocity: { x: number; y: number; z: number }) {
    dropOld();
    const body = shuttleBody(world, from, velocity);
    q.setFromUnitVectors(Z, v.set(velocity.x, velocity.y, velocity.z).normalize());
    body.setRotation(q, true);
    loose = world.add({ kind: 'shuttle', body, object: bird });
  }
  function dropOld() {
    if (loose) world.remove(loose);
    loose = null;
  }
  /** How fast it's going at a beat of its flight. */
  function speedAt(beat: number, out: Vector3) {
    const f = game.flying!;
    const i = clamp(beat, 0, f.beats - 2) * 3;
    return out
      .set(f.points[i + 3] - f.points[i], f.points[i + 4] - f.points[i + 1], f.points[i + 5] - f.points[i + 2])
      .multiplyScalar(120);
  }

  function happened(e: Happening) {
    switch (e.type) {
      case 'swing': {
        const { from, velocity } = e.stroke;
        // Your serve starts between two beats, so go by when it has to be there.
        const until = game.runners[e.side].swing?.at ?? game.time + e.seconds;
        const seconds = Math.max(0.01, until - was);
        robots[e.side].swing(
          e.stroke.kind,
          v.set(from.x, from.y, from.z).clone(),
          w.set(velocity.x, velocity.y, velocity.z).normalize().clone(),
          seconds,
        );
        robots[e.side === 0 ? 1 : 0].hop();
        const hard = clamp(e.stroke.speed / 70);
        if (hard > 0.15) sounds.play('swing', { at: v, gain: mix(0.12, 0.5, hard), rate: mix(0.85, 1.15, hard) });
        break;
      }
      case 'hit':
        dropOld();
        hitSound(e.stroke);
        tellShot(e.side, e.stroke, e.grade);
        if (e.side === 0 && e.stroke.kind === 'smash') quickest = Math.max(quickest, e.stroke.speed);
        // It brushed the tape on its way.
        if (e.stroke.spare < 0.03 && e.stroke.spare > -0.025) sounds.play('net-1', { gain: 0.25, at: heard });
        box.visible = false;
        show.land.hidden = true;
        marks.landed.visible = false;
        if (e.rally === 1) for (const r of robots) r.mood('rally');
        hint();
        break;
      case 'net':
        sounds.play('net-1', { gain: 0.7, at: v.set(e.at.x, e.at.y, 0) });
        break;
      case 'floor': {
        const f = game.flying!;
        speedAt(f.beats, v);
        sounds.play('shuttle-floor', {
          at: w.set(e.at.x, 0, e.at.z),
          gain: mix(0.35, 1, clamp(v.length() / 14)),
          reach: 14,
        });
        if (!loose) {
          const i = (f.beats - 1) * 3;
          letGo({ x: f.points[i], y: Math.max(0.03, f.points[i + 1]), z: f.points[i + 2] }, v);
        }
        const over = Math.max(Math.abs(e.at.x) - COURT.half, Math.abs(e.at.z) - COURT.long);
        const cm = Math.max(1, Math.round(Math.abs(over) * 100));
        show.land.textContent = over > 0 ? `Out by ${cm < 100 ? `${cm} cm` : `${(cm / 100).toFixed(1)} m`}` : 'In';
        show.land.dataset.call = over > 0 ? 'out' : 'in';
        show.land.hidden = false;
        marks.landed.position.set(e.at.x, 0.013, e.at.z);
        marks.landed.visible = true;
        break;
      }
      case 'point':
        rallies++;
        score();
        whyPoint(e);
        // Caught by the net: there was no floor to call.
        if (e.reason === 'net') show.land.hidden = true;
        // Inside the lines, but not where a serve has to go.
        if (e.reason === 'short' || e.reason === 'wrong') {
          show.land.textContent = e.reason === 'short' ? 'Too short' : 'Wrong box';
          show.land.dataset.call = 'out';
        }
        robots[e.to].mood('won');
        robots[e.to === 0 ? 1 : 0].mood('lost');
        break;
      case 'serve':
        dropOld();
        show.land.hidden = true;
        marks.landed.visible = false;
        for (const [i, r] of robots.entries()) r.mood(i === e.side ? 'serve' : 'rest');
        score();
        hint();
        break;
      case 'over':
        finish(e.winner);
        break;
    }
  }
  function finish(winner: Side) {
    const [a, b] = game.score;
    show.result.textContent = winner === 0 ? `You won ${a} to ${b}` : `The computer won ${b} to ${a}`;
    const lines = [`Longest rally: ${game.longest} hits`];
    if (quickest) lines.push(`Your fastest smash: ${Math.round(quickest * 3.6)} km/h`);
    show.stats.textContent = lines.join('\n');
    show.end.hidden = false;
    show.ring.hidden = show.land.hidden = show.shot.hidden = true;
    say('');
    el<HTMLButtonElement>('[data-again]').focus({ preventScroll: true });
  }
  function restart() {
    show.end.hidden = true;
    quickest = 0;
    game.restart();
    for (const e of game.take()) happened(e);
  }

  const offBefore = world.beforeStep((dt) => {
    if (loose) airOn(loose.body, loose.body.translation().y > 0.06, dt);
  });
  const shoes = [0, 0];
  const offAfter = world.afterStep((dt) => {
    const before = game.runners.map((r) => [r.vx, r.vz]);
    game.step();
    // Just before the net, a shot that won't clear it becomes a solid thing, so the cloth really catches it.
    const f = game.flying;
    if (f && !loose && f.stops !== Infinity && f.beat >= f.stops - 4) {
      const i = f.beat * 3;
      speedAt(f.beat, v);
      letGo({ x: f.points[i], y: f.points[i + 1], z: f.points[i + 2] }, v);
    }
    // Rubber soles squeak when someone stops or turns hard.
    game.runners.forEach((r, i) => {
      shoes[i] -= dt;
      const push = Math.hypot(r.vx - before[i][0], r.vz - before[i][1]) / dt;
      if (shoes[i] > 0 || push < 14 || Math.hypot(r.vx, r.vz) < 2.2) return;
      shoes[i] = 0.35 + Math.random() * 0.9;
      if (Math.random() < 0.6)
        sounds.play('shoe', { at: w.set(r.x, 0, r.z), gain: 0.1 + Math.random() * 0.14, vary: 0.12, reach: 12 });
    });
    for (const e of game.take()) happened(e);
  });

  // ---- taps, buttons and keys -----------------------------------------------------------------------

  const view = stage.host;
  const ray = new Raycaster();
  const ground = new Plane(new Vector3(0, 1, 0), 0);
  const wall = new Plane(new Vector3(0, 0, 1), -HALL.back);
  function floorAt(e: PointerEvent) {
    const b = view.getBoundingClientRect();
    ray.setFromCamera(
      new Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2),
      camera,
    );
    if (ray.ray.intersectPlane(ground, v) && v.z > HALL.back) return v;
    return ray.ray.intersectPlane(wall, v) ? v : null;
  }
  function aimAt(x: number, z: number) {
    aim.x = clamp(x, 0.12 - COURT.half, COURT.half - 0.12);
    aim.z = clamp(z, 0.15 - COURT.long, -0.45);
  }
  function play(kind: Kind | 'auto') {
    if (game.phase === 'over') return false;
    return game.tap({ x: aim.x, z: aim.z }, kind);
  }
  /** A shot button aims by itself: to the side the computer isn't on. */
  function playFree(kind: Button) {
    const them = game.runners[1];
    const away = Math.abs(them.x) > 0.35 ? -Math.sign(them.x) : Math.random() < 0.5 ? -1 : 1;
    aimAt(away * (1.55 + Math.random() * 0.5), { smash: -4.4, drive: -5, clear: -6.1, drop: -1.5 }[kind]);
    if (kind === 'drop' && game.runners[0].meet && game.runners[0].meet.at.z < 2.2) aim.z = -0.75;
    play(kind);
  }
  view.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      const p = floorAt(e);
      if (!p) return;
      e.preventDefault();
      aimAt(p.x, p.z);
      aim.free = false;
      play('auto');
    },
    { signal },
  );
  view.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      const p = floorAt(e);
      if (!p) return;
      aimAt(p.x, p.z);
      aim.free = false;
    },
    { signal },
  );
  for (const b of buttons)
    b.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        playFree(b.dataset.play as Button);
      },
      { signal },
    );
  // Reached with the keyboard or a screen reader, a button is clicked without being touched.
  for (const b of buttons)
    b.addEventListener('click', (e) => e.detail === 0 && playFree(b.dataset.play as Button), { signal });
  for (const b of levels) b.addEventListener('click', () => setLevel(b.dataset.level as LevelName), { signal });
  el('[data-again]').addEventListener('click', restart, { signal });
  el('[data-restart]').addEventListener('click', restart, { signal });
  const ORDER: Button[] = ['smash', 'drive', 'clear', 'drop'];
  addEventListener(
    'keydown',
    (e) => {
      const on = e.target instanceof HTMLElement ? e.target : null;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const number = ORDER[Number(e.key) - 1];
      if (number) {
        // With a mouse or the arrows you've picked a spot. Otherwise it finds the open side.
        if (!e.repeat) {
          if (aim.free) playFree(number);
          else play(number);
        }
      } else if (on?.closest('a, button')) return;
      else if (e.key === 'Enter' || e.key === ' ') {
        if (!e.repeat) play('auto');
      } else {
        const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (!by) return;
        const far = e.shiftKey ? 1.4 : 0.6;
        aimAt(aim.x + by[0] * far, aim.z + by[1] * far);
        aim.free = false;
      }
      e.preventDefault();
    },
    { signal },
  );

  // ---- the picture ----------------------------------------------------------------------------------

  let width = 1;
  let height = 1;
  const project = (x: number, y: number, z: number) => {
    side.set(x, y, z).project(camera);
    return { x: ((side.x + 1) / 2) * width, y: ((1 - side.y) / 2) * height };
  };
  const eye = EYE.clone();
  const held = new Vector3();
  let roll = 0;

  /** Puts the shuttlecock where it is right now. */
  function placeBird(seconds: number) {
    const f = game.flying;
    const serving = game.phase === 'serve';
    bird.visible = serving || !!f || !!loose;
    if (loose) {
      at.copy(bird.position);
      tail.visible = false;
      return;
    }
    if (serving) {
      // In the server's hand until just before the strings get there.
      const r = robots[game.server];
      const p = game.runners[game.server];
      const forward = game.server === 0 ? -1 : 1;
      r.holding(held);
      going.set(0, -0.55, forward).normalize();
      at.copy(held);
      if (p.swing) {
        const { from } = p.swing.stroke;
        const near = smooth(0.2, 0, p.swing.at - was);
        at.lerp(w.set(from.x, from.y, from.z), near);
      }
      bird.position.copy(at).addScaledVector(going, -SHUTTLE.tip);
      bird.quaternion.setFromUnitVectors(Z, going);
      tail.visible = false;
      return;
    }
    if (!f) return;
    const beat = Math.min(f.beats - 1.001, f.beat - 1 + world.alpha);
    const i = Math.max(0, Math.floor(beat));
    const part = Math.max(0, beat) - i;
    const get = (n: number, out: Vector3) => out.fromArray(f.points, clamp(n, 0, f.beats - 1) * 3);
    get(i, at).lerp(get(i + 1, w), part);
    speedAt(i, going);
    const speed = going.length();
    going.normalize();
    bird.position.copy(at);
    // Hit on the cork, it leaves tail first, flips round in a few hundredths of a second and wobbles straight.
    const age = Math.max(0, beat) / 120;
    const flip = Math.PI * Math.exp(-age / 0.05) * Math.cos((age * Math.PI * 2) / 0.13);
    q.setFromUnitVectors(Z, going);
    side.set(going.z, 0, -going.x).normalize();
    bird.quaternion.copy(q).premultiply(turn.setFromAxisAngle(side, flip));
    roll += Math.min(60, 4 + speed * 1.6) * seconds;
    bird.quaternion.multiply(turn.setFromAxisAngle(Z, roll));

    // The tail: narrow, facing you, longer when it's faster.
    tail.visible = beat > 1;
    const step = Math.min(1.5, beat / TAIL);
    for (let n = 0; n < TAIL; n++) {
      const b = beat - n * step;
      const k = Math.max(0, Math.floor(b));
      get(k, v).lerp(get(k + 1, w), Math.max(0, b) - k);
      side.copy(camera.position).sub(v).cross(going).normalize();
      const wide = 0.028 * (1 - n / TAIL) * bird.scale.x;
      tailAt.setXYZ(n * 2, v.x + side.x * wide, v.y + side.y * wide, v.z + side.z * wide);
      tailAt.setXYZ(n * 2 + 1, v.x - side.x * wide, v.y - side.y * wide, v.z - side.z * wide);
    }
    tailAt.needsUpdate = true;
    tailM.color.setHex(f.by === 0 ? 0xffb39e : 0xa9cbff);
  }

  /** The ring closes on the spot where your robot will meet it. */
  function placeRing() {
    const p = game.runners[0];
    const left = game.closing;
    const on = left !== null && p.meet !== null && left > -0.3;
    show.ring.hidden = !on;
    if (!on || !p.meet) return;
    const m = project(p.meet.at.x, p.meet.at.y, p.meet.at.z);
    const open = clamp(left / 0.9);
    show.ring.style.transform = `translate(${clamp(m.x, 30, width - 30)}px, ${clamp(m.y, 60, height - 60)}px)`;
    show.ring.style.setProperty('--open', String(1 + open * 2.2));
    show.ring.dataset.now = String(left < 0.13 && left > -0.09);
    show.ring.dataset.set = String(!!game.wish);
  }

  /** The buttons say what you'd really play from where it will be. */
  let named = '';
  function nameButtons() {
    const p = game.runners[0];
    const serve = game.phase === 'serve' && game.server === 0;
    const yours = game.phase === 'rally' && game.flying?.by === 1 && p.meet;
    const key = serve ? 'serve' : yours ? `${p.meet!.at.y.toFixed(1)} ${p.meet!.at.z.toFixed(1)}` : 'wait';
    if (key === named) return;
    named = key;
    for (const b of buttons) {
      const want = b.dataset.play as Button;
      let kind: Kind = want;
      let can = true;
      if (serve) {
        can = want === 'clear' || want === 'drop';
        if (can) kind = want === 'clear' ? 'serve-high' : 'serve-short';
      } else if (yours) {
        const got = fitting(want, p.meet!.at);
        if (want === 'smash' || want === 'drive') can = got === want || got === 'kill';
        if (can) kind = got;
      }
      b.querySelector('[data-name]')!.textContent = NAMES[kind];
      b.dataset.can = String(can);
    }
  }

  const meetAt = new Vector3();
  let glow = 0;
  const room: Room & MatchLab = {
    scene,
    camera,
    glow: 0.14,
    game,
    update(seconds) {
      world.advance(seconds);
      const now = world.time + world.alpha * world.dt;
      const passed = Math.max(0, now - was);

      game.runners.forEach((r, i) => {
        const robot = robots[i];
        const back = (1 - world.alpha) * world.dt;
        robot.move(r.x - r.vx * back, r.z - r.vz * back, r.vx, r.vz);
        const coming = game.flying;
        if (r.meet && !r.swing && coming) {
          // Once it's certain there will be a hit, it can jump in time.
          const sure = i === 0 ? !!game.wish : game.goingOut(coming) <= 0;
          const left = (r.meet.beat - coming.beat) * world.dt;
          robot.prepare(meetAt.set(r.meet.at.x, r.meet.at.y, r.meet.at.z), left, sure);
        }
        robot.watch(at);
        robot.update(passed);
      });
      was = now;
      placeBird(passed);
      const far = bird.position.distanceTo(camera.position);
      bird.scale.setScalar(mix(1.15, 2.1, smooth(5, 17, far)));
      spot.visible = bird.visible && game.phase !== 'serve';
      spot.position.set(bird.position.x, 0.012, bird.position.z);
      spot.scale.setScalar(mix(0.09, 0.2, clamp(bird.position.y / 7)));
      spotM.opacity = mix(0.55, 0.28, clamp(bird.position.y / 7));

      if (!net.isSleeping()) hall.drape(net.particlePositions());

      // Easy shows where it's going to land on your side.
      const f = game.flying;
      const helping = level === 'easy' && game.phase === 'rally' && f?.by === 1 && f.stops === Infinity;
      if (helping) marks.landed.position.set(f.stroke.lands.x, 0.013, f.stroke.lands.z);
      if (game.phase === 'rally') marks.landed.visible = helping;
      marks.target.position.set(aim.x, 0.011, aim.z);
      marks.target.visible = game.phase !== 'over' && (!aim.free || !!game.wish);
      const px = clamp(marks.target.position.distanceTo(camera.position) / 14, 0.6, 1.25);
      marks.target.scale.setScalar(0.52 * px);
      marks.landed.scale.setScalar(0.13 * px);

      box.visible = game.phase === 'serve' && game.server === 0 && !game.runners[0].swing;
      if (box.visible) {
        const s = -game.serveFrom();
        box.position.set((s * COURT.half) / 2, 0.009, -(COURT.long + COURT.short) / 2);
        glow += passed;
        boxM.opacity = calm ? 0.24 : 0.2 + 0.07 * Math.sin(glow * 3.4);
      }

      if (shotLeft > 0 && (shotLeft -= passed) <= 0) show.shot.hidden = true;

      // The camera leans a little with you.
      const me = game.runners[0];
      eye.x = ease(eye.x, calm ? 0 : me.x * follow, 0.28, seconds);
      camera.quaternion.copy(looking);
      camera.rotateY(eye.x * 0.02);
      camera.position.copy(eye);
      camera.updateMatrixWorld();

      placeRing();
      nameButtons();
      if (!show.land.hidden) {
        const p = marks.landed.position;
        const to = project(p.x, 0, p.z);
        show.land.style.transform = `translate(${clamp(to.x, 50, width - 50)}px, ${clamp(to.y + 26, 70, height - 30)}px) translate(-50%, -50%)`;
      }
    },
    resize(w0, h0) {
      width = w0;
      height = h0;
      const free = freeSpace(hud, w0, h0);
      const [wide, tall] = [Math.max(80, w0 - free.left - free.right), Math.max(80, h0 - free.top - free.bottom)];
      const xs = FRAME.map((p) => p.x);
      const ys = FRAME.map((p) => p.y);
      const [low, high] = [Math.min(...ys), Math.max(...ys)];
      const scale = Math.min(wide / (Math.max(...xs) * 2), tall / (high - low));
      camera.aspect = w0 / h0;
      camera.fov = (2 * Math.atan(h0 / 2 / scale) * 180) / Math.PI;
      // Any height left over goes mostly above, where the high shots are.
      const spare = tall - (high - low) * scale;
      const bottom = free.top + tall - spare * 0.3;
      camera.setViewOffset(w0, h0, w0 / 2 - (free.left + wide / 2), h0 / 2 - low * scale - bottom, w0, h0);
      camera.updateProjectionMatrix();
      follow = mix(0.55, 0.26, smooth(0.8, 1.5, wide / tall));
    },
    dispose() {
      off.abort();
      offBefore();
      offAfter();
      show.land.hidden = show.ring.hidden = show.shot.hidden = show.end.hidden = true;
      sounds.dispose();
      world.dispose();
      for (const r of robots) r.dispose();
      model.dispose();
      marks.dispose();
      for (const x of [spotG, spotM, tailG, tailM, boxG, boxM, alleyG, alleyM]) x.dispose();
      hall.dispose();
    },
    run(seconds) {
      for (let i = 0; i < Math.round(seconds * 120); i++) world.step();
    },
    tap(x, z, kind = 'auto') {
      aimAt(x, z);
      aim.free = false;
      return play(kind);
    },
    setLevel,
    pixel(x, z) {
      const b = view.getBoundingClientRect();
      const p = project(x, 0, z);
      return { x: p.x + b.left, y: p.y + b.top };
    },
    seen: () => ({
      shuttle: bird.visible ? at.clone() : null,
      strings: [robots[0].strings(new Vector3()), robots[1].strings(new Vector3())],
    }),
  };

  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    // No storage: start on easy.
  }
  setLevel(saved && Object.hasOwn(LEVELS, saved) ? (saved as LevelName) : 'easy');
  robots[0].mood('serve');
  score();
  hint();
  const extras: (Group | Mesh)[] = [robots[0].group, robots[1].group, bird, marks.target, box, spot];
  const seen = extras.map((o) => o.visible);
  for (const o of extras) o.visible = false;
  hall.photograph();
  extras.forEach((o, i) => (o.visible = seen[i]));
  sounds.loop('hall', { gain: 0.16 });
  sounds.scope.preload(
    ['smash', 'clear', 'drop', 'drive', 'lift', 'net']
      .map((n) => `physics/shot-${n}-1`)
      .concat('physics/swing-1', 'physics/shuttle-floor-1', 'physics/net-1', 'physics/shoe-1'),
  );
  return room;
};
export default make;
