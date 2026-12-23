import { expect, test, type Page } from '@playwright/test';
import { disableWebGL, watchErrors } from './helpers';

/**
 * The car room on /physics. The tests take over the clock: the page stops moving by itself and they step it, so a
 * ten second fall takes as long as the maths does. Detail is at its lowest, because machines without a graphics
 * card draw this very slowly.
 */

interface Part {
  name: string;
  state: 'on' | 'loose' | 'off';
}
interface CarRoom {
  update(seconds: number): void;
  camera: { position: { x: number; y: number; z: number } };
  hold(key: 'rev' | 'back' | 'left' | 'right', on: boolean): void;
  parked: unknown[];
  effects: { smoke: { count: number }; fire: { count: number } };
  car: {
    root: { position: { x: number; y: number; z: number }; quaternion: { y: number; w: number } };
    speed: number;
    wreck: string | null;
    since: number;
    burning: number;
    metal: { total: number; rest: Float32Array; bent: Float32Array };
    parts: Part[];
    drive: { hardRevs: number; alive: boolean; onGround: boolean; wheels: { spin: number }[] };
    body: {
      setTranslation(v: object, wake: boolean): void;
      setRotation(v: object, wake: boolean): void;
      setLinvel(v: object, wake: boolean): void;
    };
  };
}
interface Win {
  physicsLab: { room(): CarRoom; stage: { draw(): void; measure(): void } };
  R: CarRoom;
  go(seconds: number): void;
  put(x: number, y: number, z: number, heading: number, speed: number): void;
  height(): number;
  played: string[];
}
declare const window: Window & Win;

async function open(page: Page) {
  await page.addInitScript(() => {
    // Notes every sound the page asks for, whether or not sound is on.
    window.played = [];
    const watch = setInterval(() => {
      const lab = (window as unknown as { LabSound?: { scope(): { play(n: string, o: object): unknown } } }).LabSound;
      if (!lab) return;
      clearInterval(watch);
      const make = lab.scope;
      lab.scope = () => {
        const s = make();
        const play = s.play;
        s.play = (n, o) => (window.played.push(n), play(n, o));
        return s;
      };
    }, 1);
  });
  await page.goto('/physics?tier=0');
  await expect(page.locator('[data-physics]')).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  await page.evaluate(() => {
    const lab = window.physicsLab;
    window.R = lab.room();
    const update = window.R.update;
    window.R.update = () => {};
    lab.stage.draw = lab.stage.measure = () => {};
    window.go = (s) => {
      for (let i = 0; i < Math.round(s * 60); i++) update(1 / 60);
    };
    window.put = (x, y, z, heading, speed) => {
      const { body, metal } = window.R.car;
      const [s, c] = [Math.sin(heading), Math.cos(heading)];
      const v = { x: s * speed, y: 0, z: c * speed };
      body.setTranslation({ x, y, z }, true);
      body.setRotation({ x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) }, true);
      body.setLinvel(v, true);
      const soft = (
        metal as unknown as {
          soft: { setParticlePosition(i: number, p: object): void; setParticleVelocity(i: number, p: object): void };
        }
      ).soft;
      for (let i = 0; i < metal.rest.length / 3; i++) {
        const [a, b, d] = metal.rest.slice(i * 3, i * 3 + 3);
        soft.setParticlePosition(i, { x: x + a * c + d * s, y: y + b, z: z - a * s + d * c });
        soft.setParticleVelocity(i, v);
      }
      for (const w of window.R.car.drive.wheels) w.spin = speed / 0.335;
    };
    window.height = () => {
      const { rest, bent } = window.R.car.metal;
      let top = 0;
      for (let i = 0; i < rest.length / 3; i++) top = Math.max(top, rest[i * 3 + 1] + bent[i * 4 + 1]);
      return top;
    };
    window.go(0.3);
  });
}

const state = (page: Page) =>
  page.evaluate(() => {
    const { car, effects } = window.R;
    return {
      ...{ x: car.root.position.x, y: car.root.position.y, z: car.root.position.z },
      heading: 2 * Math.atan2(car.root.quaternion.y, car.root.quaternion.w),
      speed: car.speed,
      wreck: car.wreck,
      bent: car.metal.total,
      off: car.parts.filter((p) => p.state === 'off').map((p) => p.name),
      loose: car.parts.filter((p) => p.state === 'loose').map((p) => p.name),
      revs: car.drive.hardRevs,
      since: car.since,
      smoke: effects.smoke.count,
      fire: effects.fire.count,
      played: window.played.splice(0),
    };
  });
const go = (page: Page, seconds: number) => page.evaluate((s) => window.go(s), seconds);

test.setTimeout(120_000);

test('drives off the roof with the keyboard, falls, hits and comes apart, and restart gives a fresh car', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await open(page);
  const start = await state(page);
  expect(start.y).toBeGreaterThan(8.9);

  await page.keyboard.down('ArrowUp');
  await go(page, 2);
  const driving = await state(page);
  expect(driving.z).toBeGreaterThan(start.z + 4);
  expect(driving.y).toBeGreaterThan(8.9);
  expect(driving.revs, 'holding the button is driving, not revving').toBe(0);
  await go(page, 5.5);
  await page.keyboard.up('ArrowUp');
  const after = await state(page);
  expect(after.y, 'on the ground').toBeLessThan(2);
  expect(after.bent, 'the metal is bent').toBeGreaterThan(5);
  expect(after.off.length + after.loose.length, 'parts have come loose').toBeGreaterThan(2);
  expect(
    after.played.some((n) => n.startsWith('physics/hit-hard')),
    'a hard hit is heard',
  ).toBe(true);

  await page.getByRole('button', { name: 'Restart' }).click();
  await go(page, 0.3);
  const fresh = await state(page);
  expect(fresh.y).toBeGreaterThan(8.9);
  expect(fresh.bent).toBeLessThan(0.5);
  expect(fresh.off).toEqual([]);
  expect(fresh.wreck).toBeNull();
  expect(errors).toEqual([]);
});

test('ten hard revs wreck the engine: bang, then smoke, then fire', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  const rev = page.getByRole('button', { name: 'Rev', exact: true });
  const box = (await rev.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 1; i <= 10; i++) {
    await page.mouse.down();
    await go(page, 0.1);
    await page.mouse.up();
    await go(page, 0.7);
    await expect(page.locator('[data-count]')).toHaveText(`${i} of 10`);
    if (i === 9) expect((await state(page)).wreck, 'nine is not enough').toBeNull();
  }
  const bang = await state(page);
  expect(bang.wreck).toBe('revs');
  expect(bang.loose).toContain('bonnet');
  expect(bang.played).toContain('physics/blow');
  await expect(page.locator('[data-engine]').last()).toHaveText('Engine is wrecked');

  await go(page, 2);
  const smoking = await state(page);
  expect(smoking.smoke).toBeGreaterThan(3);
  expect(smoking.fire, 'no fire yet').toBe(0);
  await go(page, 3);
  const burning = await state(page);
  expect(burning.fire).toBeGreaterThan(3);
  expect(burning.played).toContain('physics/fire-catch');
  await expect(page.locator('[data-tip]')).toContainText('on fire');

  // A dead engine doesn't pull any more.
  await page.keyboard.down('KeyW');
  await go(page, 1.5);
  await page.keyboard.up('KeyW');
  expect((await state(page)).speed).toBeLessThan(0.6);
  expect(errors).toEqual([]);
});

test('the arrow buttons and the keyboard steer, and the brake stops and reverses', async ({ page }) => {
  await open(page);
  await page.locator('label', { hasText: 'Ground' }).click();
  await go(page, 0.3);
  const heading = async (name: string, key: string) => {
    await page.evaluate(() => (window.put(80, 0.02, -60, 0, 8), window.go(0.1)));
    if (key) await page.keyboard.down(key);
    else {
      const b = (await page.getByRole('button', { name }).boundingBox())!;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
    }
    await go(page, 0.8);
    if (key) await page.keyboard.up(key);
    else await page.mouse.up();
    return (await state(page)).heading;
  };
  expect(await heading('Steer left', '')).toBeGreaterThan(0.2);
  expect(await heading('Steer right', '')).toBeLessThan(-0.2);
  expect(await heading('', 'ArrowLeft')).toBeGreaterThan(0.2);
  expect(await heading('', 'KeyD')).toBeLessThan(-0.2);

  await page.evaluate(() => (window.put(80, 0.02, -60, 0, 8), window.go(0.1)));
  await page.keyboard.down('ArrowDown');
  await go(page, 0.9);
  const stopped = await state(page);
  await go(page, 1.5);
  await page.keyboard.up('ArrowDown');
  const back = await state(page);
  expect(stopped.speed).toBeLessThan(3);
  expect(back.z, 'it has gone backwards').toBeLessThan(stopped.z);
});

test('a nudge leaves a scratch, a crash wrecks it, and they sound different', async ({ page }) => {
  await open(page);
  // Into a shipping container, at walking pace and then at 80 km/h.
  await page.evaluate(() => (window.put(62, 0.02, 23.8, 0, 2.6), window.played.splice(0), window.go(1.4)));
  const nudge = await state(page);
  expect(nudge.wreck).toBeNull();
  expect(nudge.off).toEqual([]);
  expect(nudge.bent).toBeLessThan(6);

  await page.getByRole('button', { name: 'Restart' }).click();
  await page.evaluate(() => (window.go(0.7), window.put(62, 0.02, 12, 0, 22), window.played.splice(0), window.go(1.2)));
  const crash = await state(page);
  expect(crash.wreck).toBe('crash');
  expect(crash.bent).toBeGreaterThan(nudge.bent * 4);
  expect(crash.off).toContain('glass_f');
  const hits = (list: string[]) =>
    new Set(list.filter((n) => /physics\/hit-/.test(n)).map((n) => n.replace(/-\d$/, '')));
  expect([...hits(nudge.played)]).not.toContain('physics/hit-hard');
  expect([...hits(nudge.played)].length).toBeGreaterThan(0);
  expect([...hits(crash.played)]).toContain('physics/hit-hard');
});

test('the press crushes the car flat', async ({ page }) => {
  await open(page);
  const before = await page.evaluate(() => window.height());
  await page.evaluate(() => (window.put(20, 0.02, 4, 0, 0), window.go(0.5), window.played.splice(0), window.go(5.5)));
  expect((await state(page)).played, 'crushing is loud').toContain('physics/crush');
  const after = await page.evaluate(() => window.height());
  expect(before).toBeGreaterThan(1.15);
  expect(after).toBeLessThan(0.95);
});

test('every car loads, drives and can be picked with the keyboard', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  for (const name of ['Family', 'Rally', 'Pickup']) {
    // On a phone the choices are put away while driving. A restart brings them back at once.
    await page.getByRole('button', { name: 'Restart' }).click();
    const pick = page.getByRole('radio', { name });
    await pick.focus();
    await page.keyboard.press('Space');
    await expect(pick).toBeChecked();
    await expect(page.locator('[data-tip]')).toContainText('Hold Rev to drive', { timeout: 30_000 });
    await page.evaluate(
      () => (window.go(0.4), window.R.hold('rev', true), window.go(2.2), window.R.hold('rev', false)),
    );
    const s = await state(page);
    expect(s.speed, name).toBeGreaterThan(4);
    expect(s.bent, name).toBeLessThan(0.5);
    expect(s.wreck, name).toBeNull();
  }
  expect(errors).toEqual([]);
});

test('sound waits for the speaker button, then really plays', async ({ page }) => {
  const errors = watchErrors(page);
  const sounds: string[] = [];
  page.on('request', (r) => r.url().endsWith('.mp3') && sounds.push(r.url()));
  await open(page);
  expect(sounds).toEqual([]);
  await page.getByRole('button', { name: 'Sound off. Tap to turn it on' }).click();
  await expect.poll(() => sounds.length).toBeGreaterThan(4);
  await page.evaluate(() => window.R.hold('rev', true));
  const level = () =>
    page.evaluate(() => (window.go(0.2), (window as unknown as { LabSound: { level(): number } }).LabSound.level()));
  await expect.poll(level, { timeout: 15_000 }).toBeGreaterThan(-60);
  expect(errors).toEqual([]);
});

test('restarting again and again leaves nothing behind', async ({ page }) => {
  await open(page);
  const count = () =>
    page.evaluate(() => {
      const lab = window.physicsLab as unknown as {
        stage: { renderer: { info: { memory: { geometries: number; textures: number } } } };
        room(): {
          world: { rapier: { bodies: { len(): number }; softBodies: { len(): number } } };
          scene: { children: unknown[] };
        };
      };
      const r = lab.room();
      const { bodies, softBodies } = r.world.rapier;
      return [bodies.len(), softBodies.len(), r.scene.children.length, lab.stage.renderer.info.memory.geometries];
    });
  const again = async () => {
    await page.evaluate(() => (window.put(62, 0.02, 12, 0, 22), window.go(1.2)));
    await page.getByRole('button', { name: 'Restart' }).click();
    await expect.poll(() => page.evaluate(() => window.R.parked.length), { timeout: 30_000 }).toBeGreaterThan(0);
    await go(page, 0.3);
  };
  await again();
  const before = await count();
  for (let i = 0; i < 4; i++) await again();
  expect(await count()).toEqual(before);
});

test('nothing falls over by itself', async ({ page }) => {
  await open(page);
  await go(page, 12);
  const moved = await page.evaluate(() => {
    const { moved: things } = (
      window.R as unknown as {
        yard: {
          moved: {
            thing: { kind: string; body: { translation(): Record<'x' | 'y' | 'z', number> } };
            at: Record<'x' | 'y' | 'z', number>;
          }[];
        };
      }
    ).yard;
    return things
      .filter(({ thing, at }) => {
        const t = thing.body.translation();
        return thing.kind !== 'ball' && Math.hypot(t.x - at.x, t.y - at.y, t.z - at.z) > 0.1;
      })
      .map(({ thing }) => thing.kind);
  });
  expect(moved).toEqual([]);
});

test('the three buttons at the top switch rooms, by press and by key', async ({ page, isMobile }) => {
  const errors = watchErrors(page);
  await open(page);
  const root = page.locator('[data-physics]');
  const press = async (name: string, how: 'press' | 'key') => {
    const tab = page.getByRole('link', { name, exact: true });
    if (how === 'key') {
      await tab.focus();
      await page.keyboard.press('Enter');
    } else if (isMobile) await tab.tap();
    else await tab.click();
    const room = name.toLowerCase();
    await expect(root).toHaveAttribute('data-room', room);
    await expect(root).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
    await expect(tab).toHaveAttribute('aria-current', 'page');
    await expect(page.locator(`[data-hud="${room}"]`)).toBeVisible();
    expect(new URL(page.url()).hash).toBe(`#${room}`);
    // Not drawing keeps this quick on machines without a graphics card.
    await page.evaluate(() => void (window.physicsLab.room().update = () => {}));
  };
  await press('Badminton', 'press');
  await press('Feather', 'press');
  await press('Car', 'press');
  await press('Badminton', 'key');
  await expect(page.locator('[data-hud="car"]')).toBeHidden();
  expect(errors).toEqual([]);
});

test('two fingers work: one holds Rev while the other steers', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch only');
  await open(page);
  await page.locator('label', { hasText: 'Ground' }).tap();
  await page.evaluate(() => (window.go(0.3), window.put(80, 0.02, -60, 0, 6), window.go(0.1)));
  const middle = async (name: string) => {
    const b = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const [rev, left] = [await middle('Rev'), await middle('Steer left')];
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchEnd', touchPoints: object[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints } as never);
  await touch('touchStart', [{ ...rev, id: 1 }]);
  await touch('touchStart', [
    { ...rev, id: 1 },
    { ...left, id: 2 },
  ]);
  await expect(page.locator('[data-key][data-down]')).toHaveCount(2);
  await go(page, 1);
  const turning = await state(page);
  expect(turning.speed).toBeGreaterThan(6);
  expect(turning.heading).toBeGreaterThan(0.2);
  await touch('touchEnd', [{ ...rev, id: 1 }]);
  await touch('touchEnd', []);
  await expect(page.locator('[data-key][data-down]')).toHaveCount(0);
});

test('it offers to turn on the sound, and then the engine is easy to hear', async ({ page }) => {
  await open(page);
  const offer = page.getByRole('button', { name: 'Turn on sound' });
  await expect(offer).toBeVisible();
  await offer.click();
  await expect(offer).toBeHidden();
  await expect(page.getByRole('button', { name: 'Sound on. Tap to turn it off' })).toBeVisible();
  const level = () =>
    page.evaluate(() => (window.go(0.1), (window as unknown as { LabSound: { level(): number } }).LabSound.level()));
  await expect.poll(level, { timeout: 15_000 }).toBeGreaterThan(-29);
  // Switching it off with the speaker brings the offer back.
  await page.getByRole('button', { name: 'Sound on. Tap to turn it off' }).click();
  await expect(offer).toBeVisible();
});

test('the home page links here', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('a.btn[href="/physics"]')).toBeVisible();
});

test('without WebGL it says so', async ({ page }) => {
  await disableWebGL(page);
  await page.goto('/physics');
  await expect(page.locator('[data-note]')).toContainText('needs 3D graphics');
  await expect(page.locator('[data-hud="car"]')).toBeHidden();
});

test('leaving and coming back starts it cleanly', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await page.getByRole('link', { name: '← Lab' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('canvas')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('[data-physics]')).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  await expect(page.locator('.view canvas')).toHaveCount(1);
  expect(errors).toEqual([]);
});
