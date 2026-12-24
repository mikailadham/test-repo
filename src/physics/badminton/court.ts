/** What practice and the match share: the floor, the walls, the net, and how a shuttlecock tumbles through the air. */
import { Quaternion, Vector3 } from 'three';
import { drag } from '../engine/air';
import { ease } from '../engine/noise';
import { groups, RAPIER, World, WORLD } from '../engine/world';
import { HALL, type buildHall } from './hall';
import { SHUTTLE, type Point } from './shot';
import { RIM } from './shuttle';

/** Shuttlecocks fly past each other. They only meet the floor, the walls and the net. */
const SHUTTLES = 2;
const Z = new Vector3(0, 0, 1);

/** Builds the solid parts. Returns the net, which is real cloth. */
export function solidCourt(world: World, hall: ReturnType<typeof buildHall>) {
  const box = (hx: number, hy: number, hz: number, x: number, y: number, z: number) =>
    world.rapier.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setTranslation(x, y, z)
        .setFriction(0.55)
        .setRestitution(0.36)
        .setCollisionGroups(groups(WORLD)),
    );
  box(12, 0.5, 16, 0, -0.5, 0);
  box(12, 7, 0.5, 0, 6, HALL.back - 0.5);
  box(12, 7, 0.5, 0, 6, HALL.front + 0.5);
  box(0.5, 7, 16, -HALL.half - 0.5, 6, 0);
  box(0.5, 7, 16, HALL.half + 0.5, 6, 0);

  // The net is cloth, held along the top and at the posts.
  const { NU, NV, rest } = hall;
  const edges: number[] = [];
  const sheet: number[] = [];
  const pins: number[] = [];
  for (let j = 0; j < NV; j++)
    for (let i = 0; i < NU; i++) {
      const a = j * NU + i;
      if (j === 0 || i === 0 || i === NU - 1) pins.push(a);
      if (i < NU - 1) edges.push(a, a + 1);
      if (j < NV - 1) edges.push(a, a + NU);
      if (i < NU - 1 && j < NV - 1) {
        edges.push(a, a + NU + 1);
        sheet.push(a, a + NU, a + 1, a + 1, a + NU, a + NU + 1);
      }
    }
  const cord = RAPIER.SoftBodyMaterial.uniform(8, 0.18);
  return world.rapier.createSoftBody(
    new RAPIER.SoftBodyDesc(new Float32Array(rest.flatMap((p) => p.toArray())))
      .setParticleMass(0.006)
      .setEdges(new Uint32Array(edges))
      .setSurface(new Uint32Array(sheet))
      .setOriented(false)
      .setPinnedParticles(new Uint32Array(pins))
      .setMaterial(cord)
      .setLinearDamping(1.2)
      .setParticleRadius(0.012)
      .setSurfaceCollider(
        RAPIER.ColliderDesc.ball(0.01).setFriction(0.8).setRestitution(0).setCollisionGroups(groups(WORLD)),
      ),
  );
}

/** A solid shuttlecock at `from`, already moving. */
export function shuttleBody(world: World, from: Point, velocity: Point) {
  const body = world.rapier.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(from.x, from.y, from.z)
      .setLinvel(velocity.x, velocity.y, velocity.z)
      .setCcdEnabled(true)
      .setAngularDamping(0.4)
      .setAdditionalMassProperties(
        SHUTTLE.mass,
        { x: 0, y: 0, z: 0 },
        { x: 3.2e-6, y: 3.2e-6, z: 1.4e-6 },
        { x: 0, y: 0, z: 0, w: 1 },
      ),
  );
  const mine = groups(SHUTTLES, WORLD);
  world.rapier.createCollider(
    RAPIER.ColliderDesc.ball(0.0128)
      .setDensity(0)
      .setTranslation(0, 0, SHUTTLE.tip - 0.0128)
      .setRestitution(0.42)
      .setFriction(0.5)
      .setCollisionGroups(mine),
    body,
  );
  const rim: number[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    rim.push(Math.cos(a) * RIM.r, Math.sin(a) * RIM.r, RIM.z);
    if (i % 2) rim.push(Math.cos(a) * 0.012, Math.sin(a) * 0.012, 0);
  }
  const skirt = RAPIER.ColliderDesc.convexHull(new Float32Array(rim));
  if (skirt)
    world.rapier.createCollider(
      skirt.setDensity(0).setRestitution(0.2).setFriction(0.35).setCollisionGroups(mine),
      body,
    );
  return body;
}

const v = new Vector3();
const push = new Vector3();
const axis = new Vector3();
const spin = new Vector3();
const q = new Quaternion();

/** The air on a solid shuttlecock, for one beat. */
export function airOn(body: RAPIER.RigidBody, flying: boolean, dt: number) {
  if (body.isSleeping()) return;
  const lv = body.linvel();
  v.set(lv.x, lv.y, lv.z);
  drag(push, v, SHUTTLE.area, SHUTTLE.cd);
  body.resetForces(false);
  body.addForce(push, true);
  // The feathers catch the air behind the cork, so it swings round to point the way it flies.
  const speed = v.length();
  if (speed < 0.4) return;
  const r = body.rotation();
  q.set(r.x, r.y, r.z, r.w);
  axis.copy(Z).applyQuaternion(q);
  v.divideScalar(speed);
  const pull = Math.min(9 * speed * speed, 13000);
  const w = body.angvel();
  spin.set(w.x, w.y, w.z);
  const roll = spin.dot(axis);
  const damp = (flying ? 0.44 : 0.9) * Math.sqrt(pull);
  spin.addScaledVector(axis, -roll).multiplyScalar(1 / (1 + damp * dt));
  spin.addScaledVector(axis.cross(v), pull * dt);
  axis.copy(Z).applyQuaternion(q);
  // It turns round its own middle as it flies, faster when it's faster.
  spin.addScaledVector(axis, flying ? ease(roll, Math.min(60, 4 + speed * 1.6), 0.12, dt) : roll);
  body.setAngvel(spin, true);
}
