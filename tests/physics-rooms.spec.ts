import { test, expect, type Page } from '@playwright/test';
import type { BadmintonLab } from '../src/physics/badminton/room';
import type { FeatherLab } from '../src/physics/feather/room';
import { watchErrors } from './helpers';

/**
 * Badminton practice and the feather room at /physics. The clock is run on by hand, so a six-second fall takes a moment.
 * `?tier=0` keeps the drawing light: these check what happens, not how fast it draws.
 */

test.describe.configure({ timeout: 120_000 });

async function open(page: Page, room: 'practice' | 'feather') {
  // Notes which sounds are asked for, without needing sound to be on.
  await page.addInitScript(() => {
    const played: string[] = [];
    let kit: Window['LabSound'];
    Object.assign(window, { played });
    Object.defineProperty(window, 'LabSound', {
      get: () => kit,
      set(value: NonNullable<Window['LabSound']>) {
        const scope = value.scope;
        value.scope = () => {
          const s = scope();
          const play = s.play;
          s.play = (name, opts) => {
            played.push(String(name));
            return play(name, opts);
          };
          return s;
        };
        kit = value;
      },
    });
  });
  await page.goto(`/physics?tier=0#${room}`);
  await expect(page.locator('[data-physics]')).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  // A few real frames, so a broken shader or texture shows up as an error. After that only the clock matters.
  await page.waitForFunction(() => (window as unknown as Lab).physicsLab.stage.renderer.info.render.frame > 12);
  await page.evaluate(() => {
    (window as unknown as Lab).physicsLab.stage.renderer.render = () => {};
  });
}
const played = (page: Page) => page.evaluate(() => (window as unknown as { played: string[] }).played.splice(0));

type Lab = {
  physicsLab: {
    room(): unknown;
    stage: { renderer: { info: { render: { frame: number }; memory: Record<string, number> }; render(): void } };
  };
};

/** Runs something in the page with the badminton room. */
const court = <T, A>(page: Page, fn: (room: BadmintonLab, arg: A) => T, arg: A) =>
  page.evaluate(
    ([code, a]) =>
      new Function('room', 'arg', `return (${code})(room, arg)`)((window as unknown as Lab).physicsLab.room(), a) as T,
    [fn.toString(), arg] as const,
  );
const chamber = <T, A>(page: Page, fn: (room: FeatherLab, arg: A) => T, arg: A) =>
  page.evaluate(
    ([code, a]) =>
      new Function('room', 'arg', `return (${code})(room, arg)`)((window as unknown as Lab).physicsLab.room(), a) as T,
    [fn.toString(), arg] as const,
  );

test.describe('badminton practice', () => {
  test('a tap picks where it lands, soft, medium and hard', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await open(page, 'practice');
    for (const [x, z, strength] of [
      [-1.6, -5.4, 0.05],
      [1.4, -4.2, 0.5],
      [0.2, -6.3, 1],
      [-2.2, -2.6, 0.9],
      [1.2, -1.1, 0.1],
    ]) {
      await court(page, (room, s) => room.setStrength(s), strength);
      const at = await court(page, (room, p) => room.pixel(p[0], p[1]), [x, z]);
      if (isMobile) await page.touchscreen.tap(at.x, at.y);
      else await page.mouse.click(at.x, at.y);
      const got = await court(
        page,
        (room) => {
          room.run(6);
          return room.state();
        },
        null,
      );
      const where = `tapped ${x}, ${z} at ${strength}`;
      // The tap is where it was aimed (a pixel is a few centimetres at the far end)…
      expect(Math.hypot(got.target.x - x, got.target.z - z), where).toBeLessThan(0.2);
      // …and it came down there, over the net.
      expect(got.marks?.low, where).not.toBeNull();
      expect(got.marks!.miss!, where).toBeLessThan(0.15);
      expect(got.marks!.net!, where).toBeGreaterThan(1.55);
      expect(got.marks!.hitNet, where).toBe(false);
      expect(got.flying, where).toBe(0);
    }
    expect(errors).toEqual([]);
  });

  test('it also lands in your own court when that’s where you tap', async ({ page }) => {
    await open(page, 'practice');
    for (const [x, z, s] of [
      [-1.5, 2.4, 0.1],
      [1.2, 3.4, 0.95],
    ]) {
      const got = await court(
        page,
        (room, a) => {
          room.hit(a[0], a[1], a[2]);
          room.run(5);
          return room.state();
        },
        [x, z, s],
      );
      expect(got.marks!.miss!).toBeLessThan(0.15);
      expect(got.marks!.net).toBeNull();
    }
  });

  test('hard is faster, flatter and sounds different; the high and low points are shown', async ({ page }) => {
    await open(page, 'practice');
    const slider = page.getByRole('slider');
    const shot = async (value: number) => {
      await slider.fill(String(value));
      return court(
        page,
        (room) => {
          room.hit(-1, -5);
          room.run(6);
          return room.state().marks!;
        },
        null,
      );
    };
    const soft = await shot(5);
    expect((await played(page)).filter((n) => n.includes('racket'))).toEqual([expect.stringContaining('racket-soft')]);
    await expect(page.locator('[data-tag="high"]')).toHaveText(`High point ${soft.high.y.toFixed(1)} m`);
    await expect(page.locator('[data-tag="high"]')).toBeVisible();
    await expect(page.locator('[data-tag="low"]')).toBeVisible();
    await expect(page.locator('[data-out="high"]')).toHaveText(`${soft.high.y.toFixed(1)} m`);

    const hard = await shot(100);
    expect((await played(page)).filter((n) => n.includes('racket'))).toEqual([expect.stringContaining('racket-hard')]);
    expect(hard.time).toBeLessThan(soft.time * 0.6);
    expect(hard.speed).toBeGreaterThan(soft.speed);
    expect(hard.high.y).toBeLessThan(soft.high.y - 1);
    expect(soft.high.y).toBeGreaterThan(3.5);
  });

  test('the keyboard aims, sets the strength and hits', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboards are for desktops');
    await open(page, 'practice');
    const before = await court(page, (room) => room.state(), null);
    for (const key of ['ArrowUp', 'ArrowUp', 'ArrowRight', '+', '+', '-']) await page.keyboard.press(key);
    const aimed = await court(page, (room) => room.state(), null);
    expect(aimed.target.z).toBeCloseTo(before.target.z - 0.6, 5);
    expect(aimed.target.x).toBeCloseTo(before.target.x + 0.3, 5);
    expect(aimed.strength).toBeCloseTo(before.strength + 0.05, 5);
    await page.keyboard.press('Enter');
    const got = await court(
      page,
      (room) => {
        room.run(6);
        return room.state();
      },
      null,
    );
    expect(got.down).toBe(1);
    expect(got.marks!.miss!).toBeLessThan(0.15);
  });

  test('the next one is ready at once, and old ones are cleared away', async ({ page }) => {
    await open(page, 'practice');
    const got = await court(
      page,
      (room) => {
        for (let i = 0; i < 15; i++) {
          room.hit(((i * 7) % 5) - 2, -2 - ((i * 3) % 4), (i % 5) / 4);
          room.run(0.5);
        }
        room.run(6);
        return room.state();
      },
      null,
    );
    expect(got.flying).toBe(0);
    expect(got.down).toBeGreaterThan(9);
    expect(got.down).toBeLessThanOrEqual(12);
    await expect.poll(() => court(page, (room) => room.state().waiting, null)).toBe(true);
  });
});

test.describe('feather', () => {
  const drop = (page: Page, seconds: number) =>
    chamber(
      page,
      (room, s) => {
        room.run(s);
        return room.state();
      },
      seconds,
    );

  test('in air it takes its time, and never falls the same way twice', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await open(page, 'feather');
    await expect(page.locator('[data-hud="feather"] [data-said]')).toHaveText('A normal room, full of air.');
    const button = page.getByRole('button', { name: 'Drop' });
    const falls: number[] = [];
    for (let i = 0; i < 3; i++) {
      if (isMobile) await button.tap();
      else await button.click();
      const got = await drop(page, 11);
      expect(got.phase).toBe('landed');
      // √(2h/g) for the ball. The feather hangs in the air.
      expect(got.ball.landed!).toBeCloseTo(Math.sqrt((2 * 2.55) / 9.81), 1);
      expect(got.feather.landed!).toBeGreaterThan(got.ball.landed! * 5);
      falls.push(got.feather.landed!);
    }
    expect(new Set(falls.map((t) => t.toFixed(3))).size).toBeGreaterThan(1);
    await expect(page.locator('[data-time="feather"]')).toHaveText(`${falls[2].toFixed(2)} s`);
    expect(errors).toEqual([]);
  });

  test('sliding to the vacuum takes the air away, and then both land together', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await open(page, 'feather');
    const slider = page.getByRole('slider');
    const box = (await slider.boundingBox())!;
    const end = { x: box.x + box.width - 3, y: box.y + box.height / 2 };
    if (isMobile) await page.touchscreen.tap(end.x, end.y);
    else {
      await page.mouse.move(box.x + 14, end.y);
      await page.mouse.down();
      await page.mouse.move(end.x + 20, end.y, { steps: 6 });
      await page.mouse.up();
    }
    await expect.poll(() => chamber(page, (room) => room.state().air, null), { timeout: 40_000 }).toBeLessThan(0.001);
    // A tap can land a hair short of the end, which leaves a trace of air. Go all the way.
    await slider.press('End');
    await expect.poll(() => chamber(page, (room) => room.state().density, null), { timeout: 40_000 }).toBe(0);
    await expect(page.locator('[data-hud="feather"] [data-said]')).toHaveText('A vacuum. No air at all.');
    await played(page);
    await page.getByRole('button', { name: 'Drop' }).click();
    const half = await drop(page, 0.4);
    expect(Math.abs(half.feather.y - half.ball.y)).toBeLessThan(0.03);
    const got = await drop(page, 2);
    expect(got.phase).toBe('landed');
    expect(Math.abs(got.feather.landed! - got.ball.landed!)).toBeLessThanOrEqual(2 / 120 + 1e-9);
    // It hasn't moved sideways, and only the floor carries the sound.
    expect(Math.abs(got.feather.x + 0.24)).toBeLessThan(0.02);
    const heard = await played(page);
    expect(heard.some((n) => n.includes('ball-quiet'))).toBe(true);
    expect(errors).toEqual([]);
  });

  test('halfway along there’s thin air, and the feather falls faster', async ({ page }) => {
    await open(page, 'feather');
    const times: number[] = [];
    for (const at of [0.5, 0.8]) {
      const got = await chamber(
        page,
        (room, v) => {
          room.set(v);
          room.drop();
          room.run(9);
          return room.state();
        },
        at,
      );
      expect(got.air).toBeGreaterThan(0);
      expect(got.air).toBeLessThan(0.5);
      times.push(got.feather.landed!);
      if (at === 0.8) await expect(page.locator('[data-hud="feather"] [data-said]')).toHaveText(/% of the air is left/);
    }
    expect(times[0]).toBeLessThan(5.2);
    expect(times[1]).toBeLessThan(times[0]);
    expect(times[1]).toBeGreaterThan(0.75);
  });

  test('the keyboard moves the slider and drops', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboards are for desktops');
    await open(page, 'feather');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('slider')).toHaveValue('10');
    await page.keyboard.press('Space');
    expect((await drop(page, 1)).ball.landed).not.toBeNull();
    // Again, straight away, while the feather is still up there.
    await page.keyboard.press('Space');
    const again = await drop(page, 0.1);
    expect(again.ball.landed).toBeNull();
    expect(again.ball.y).toBeGreaterThan(2.5);
  });
});

test('going from room to room leaves nothing behind', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same on every size');
  const errors = watchErrors(page);
  await open(page, 'feather');
  const memory = () => page.evaluate(() => ({ ...(window as unknown as Lab).physicsLab.stage.renderer.info.memory }));
  const go = async (room: string) => {
    await page.evaluate((hash) => (location.hash = hash), room);
    await expect(page.locator('[data-physics]')).toHaveAttribute('data-room', room);
    await expect(page.locator('[data-physics]')).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  };
  const seen: number[] = [];
  for (let i = 0; i < 3; i++) {
    await go('badminton');
    await go('feather');
    seen.push((await memory()).geometries);
  }
  expect(seen[2]).toBeLessThanOrEqual(seen[0]);
  expect(errors).toEqual([]);
});

test('the picture never goes blank when it changes size or sharpness', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the same on every size');
  await page.goto('/physics?tier=1#feather');
  await expect(page.locator('[data-physics]')).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  const drawn = await page.evaluate(() => {
    const { stage } = (window as unknown as { physicsLab: { stage: { measure(s: number): void; draw(): void } } })
      .physicsLab;
    const canvas = document.querySelector<HTMLCanvasElement>('.physics canvas')!;
    const small = Object.assign(document.createElement('canvas'), { width: 8, height: 8 });
    const pen = small.getContext('2d', { willReadFrequently: true })!;
    const wide = canvas.width;
    stage.draw();
    // Fifty slow frames: it gives up some sharpness, which gives the canvas a new size.
    for (let i = 0; i < 101; i++) stage.measure(0.04);
    pen.drawImage(canvas, 0, 0, 8, 8);
    const solid = pen.getImageData(0, 0, 8, 8).data.filter((_, i) => i % 4 === 3);
    return { smaller: canvas.width < wide, least: Math.min(...solid) };
  });
  expect(drawn.smaller).toBe(true);
  expect(drawn.least).toBe(255);
});
