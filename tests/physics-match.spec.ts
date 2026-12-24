import { expect, test, type Page } from '@playwright/test';
import { LEVELS } from '../src/physics/badminton/match/computer';
import { COURT, Game } from '../src/physics/badminton/match/game';
import type { MatchLab } from '../src/physics/badminton/match/room';
import { play, type Kind } from '../src/physics/badminton/match/strokes';
import { watchErrors } from './helpers';

/**
 * The badminton match at /physics. The first half plays without a browser: shots, rules and the computer. The second
 * half presses the real buttons, with the clock moved on by hand.
 */

test.describe('badminton rules', () => {
  test.beforeEach(({ isMobile }) => test.skip(isMobile, 'the same on every screen'));

  test('every shot flies like the real one', () => {
    const back = { x: 0.5, y: 2.6, z: 5.5 };
    const low = { x: 1, y: 0.45, z: 1.7 };
    const near = { x: 1, y: 1.2, z: 0.8 };
    // Kilometres an hour. The smash and the drop were measured with good players: 288 ± 50 and 97 ± 18.
    const real: [Kind, typeof back, { x: number; z: number }, number, number][] = [
      ['smash', back, { x: -1.5, z: -4.5 }, 238, 338],
      ['drop', back, { x: -1.8, z: -1.9 }, 70, 115],
      ['clear', back, { x: -1.5, z: -6.2 }, 140, 230],
      ['drive', { x: 1, y: 1.6, z: 3.6 }, { x: -2, z: -4.8 }, 80, 150],
      ['lift', low, { x: -2, z: -6.2 }, 80, 160],
      ['net', near, { x: 0.8, z: -0.6 }, 5, 30],
    ];
    const got = Object.fromEntries(
      real.map(([kind, from, to, least, most]) => {
        const s = play(kind, from, to)!;
        const kmh = s.speed * 3.6;
        expect(kmh, kind).toBeGreaterThan(least);
        expect(kmh, kind).toBeLessThan(most);
        expect(s.spare, `${kind} goes over the net`).toBeGreaterThan(0.04);
        expect(Math.hypot(s.lands.x - to.x, s.lands.z - to.z), `${kind} lands where it should`).toBeLessThan(0.6);
        return [kind, s];
      }),
    );
    expect(got.clear.flight.top).toBeGreaterThan(5);
    expect(got.lift.flight.top).toBeGreaterThan(4);
    expect(got.smash.flight.time).toBeLessThan(0.7);
    expect(got.clear.flight.time).toBeGreaterThan(1.6);
    // No smashing from below the net.
    expect(play('smash', low, { x: 0, z: -4 })).toBeNull();
  });

  test('serves cross to the other box, and swap sides with the score', () => {
    const game = new Game(11);
    for (const [mine, x] of [
      [0, 1],
      [1, -1],
      [2, 1],
    ]) {
      game.restart();
      game.score = [mine, 0];
      game.server = 0;
      expect(Math.sign(game.serveFrom())).toBe(x);
      game.serve(0, { x: 0, z: -6 }, null);
      const { lands } = game.runners[0].swing!.stroke;
      expect(Math.sign(lands.x)).toBe(-x);
      expect(lands.z).toBeLessThan(-COURT.short);
    }
  });

  test('whole games end by the rules, and harder levels win more', () => {
    const won: Record<string, number> = {};
    for (const name of ['easy', 'medium', 'hard'] as const) {
      let points = 0;
      let all = 0;
      for (let n = 0; n < 6; n++) {
        const game = new Game(11);
        game.level = LEVELS[name];
        let pick = 0;
        let left: object | null = null;
        for (let beats = 0; game.phase !== 'over'; beats++) {
          if (beats > 120 * 60 * 30) throw new Error('a game that never ends');
          if (game.phase === 'serve') game.tap({ x: 0, z: -6 });
          // An ordinary player: on time, not very clever about where, and now and then they miss.
          const close = game.closing;
          if (close !== null && close <= 0.02 && !game.wish && game.flying !== left) {
            pick++;
            if (pick % 11 === 0) left = game.flying;
            else game.tap({ x: ((pick * 7) % 9) / 2.2 - 1.8, z: pick % 3 ? -5.4 : -2 });
          }
          game.step();
          game.take();
        }
        const [a, b] = game.score;
        const top = Math.max(a, b);
        expect(top).toBeGreaterThanOrEqual(11);
        expect(top === 15 || Math.abs(a - b) >= 2).toBe(true);
        expect(game.winner).toBe(a > b ? 0 : 1);
        points += a;
        all += a + b;
      }
      won[name] = points / all;
    }
    expect(won.easy).toBeGreaterThan(won.hard + 0.1);
  });
});

type Lab = {
  physicsLab: {
    room(): MatchLab & { update(seconds: number): void };
    stage: { renderer: { info: { render: { frame: number } }; render(): void } };
  };
  played: string[];
  go(seconds: number, rate?: number): void;
};
declare const window: Window & Lab;

test.describe('badminton match', () => {
  test.describe.configure({ timeout: 120_000 });

  async function open(page: Page, room = 'badminton') {
    await page.addInitScript(() => {
      const list: string[] = [];
      let kit: Window['LabSound'];
      Object.assign(window, { played: list });
      Object.defineProperty(window, 'LabSound', {
        get: () => kit,
        set(value: NonNullable<Window['LabSound']>) {
          const scope = value.scope;
          value.scope = () => {
            const s = scope();
            const start = s.play;
            s.play = (name, opts) => {
              list.push(String(name));
              return start(name, opts);
            };
            return s;
          };
          kit = value;
        },
      });
    });
    await page.goto(`/physics?tier=0#${room}`);
    await ready(page);
  }
  /** Lets it draw a little, then stops the clock: from here on it only moves when a test says so. */
  async function ready(page: Page) {
    await expect(page.locator('[data-physics]')).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
    await page.waitForFunction(() => window.physicsLab.stage.renderer.info.render.frame > 12);
    await page.evaluate(() => {
      const lab = window.physicsLab;
      lab.stage.renderer.render = () => {};
      const room = lab.room();
      const update = room.update.bind(room);
      window.go = (seconds, rate = 60) => {
        for (let i = Math.round(seconds * rate); i > 0; i--) update(1 / rate);
      };
      room.update = () => {};
      window.go(1.5);
    });
  }
  const press = async (page: Page, x: number, z: number, isMobile: boolean) => {
    const at = await page.evaluate(([a, b]) => window.physicsLab.room().pixel(a, b), [x, z]);
    if (isMobile) await page.touchscreen.tap(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
  };
  /** Runs on until the shuttlecock is coming to you and it's the moment to hit it. */
  const untilYours = (page: Page, least = 0) =>
    page.evaluate((height) => {
      const room = window.physicsLab.room();
      const { game } = room;
      for (let i = 0; i < 60 * 90; i++) {
        const { meet } = game.runners[0];
        const c = game.closing;
        if (c !== null && c < 0.25 && meet) {
          if (meet.at.y > height) return true;
          room.tap(0, -6, 'clear');
        }
        if (game.phase === 'serve' && game.server === 0) room.tap(0, -6, 'clear');
        window.go(1 / 60);
      }
      return false;
    }, least);

  test('tapping serves and hits it back, and the racket really meets it', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await open(page);
    await expect(page.locator('[data-say]')).toHaveText('Your serve. Tap inside the lit box.');
    await press(page, -1.3, -5.8, isMobile);
    const serve = await page.evaluate(() => {
      window.go(0.6);
      const { game } = window.physicsLab.room();
      return { by: game.flying?.by, kind: game.flying?.stroke.kind, lands: game.flying?.stroke.lands };
    });
    expect(serve).toMatchObject({ by: 0, kind: 'serve-high' });
    expect(serve.lands!.x).toBeLessThan(0);
    expect(await page.evaluate(() => window.played.some((n) => n.includes('shot-lift')))).toBe(true);

    expect(await untilYours(page)).toBe(true);
    await expect(page.locator('[data-ring] i')).toBeVisible();
    await press(page, 1.4, -5.2, isMobile);
    const hit = await page.evaluate(() => {
      const { game, seen } = window.physicsLab.room();
      const before = game.rally;
      let off = 9;
      for (let i = 0; i < 120 && game.rally === before; i++) {
        const swing = game.runners[0].swing;
        window.go(1 / 120, 120);
        if (!swing) continue;
        const { from } = swing.stroke;
        const [mine] = seen().strings;
        off = Math.min(off, Math.hypot(mine.x - from.x, mine.y - from.y, mine.z - from.z));
      }
      return { by: game.flying!.by, off, lands: game.flying!.stroke.lands };
    });
    expect(hit.by).toBe(0);
    expect(hit.off, 'metres between the strings and the shuttlecock').toBeLessThan(0.01);
    expect(Math.abs(hit.lands.x - 1.4)).toBeLessThan(0.8);
    await expect(page.locator('[data-shot]')).toContainText('km/h');
    expect(errors).toEqual([]);
  });

  test('the shot buttons play their shot, and say what it really is', async ({ page, isMobile }) => {
    await open(page);
    const button = (name: string) => page.locator(`[data-play="${name}"]`);
    await expect(button('clear')).toContainText('High serve');
    await expect(button('drop')).toContainText('Short serve');
    expect(await untilYours(page, 2.25)).toBe(true);
    if (isMobile) await button('smash').tap();
    else await page.keyboard.press('1');
    const kind = await page.evaluate(() => {
      const { game } = window.physicsLab.room();
      window.played.length = 0;
      for (let i = 0; i < 60 && game.flying?.by !== 0; i++) window.go(1 / 60);
      return { kind: game.flying?.stroke.kind, sounds: window.played.filter((n) => n.includes('shot-')) };
    });
    expect(kind.kind).toBe('smash');
    expect(kind.sounds).toEqual([expect.stringContaining('shot-smash')]);
    await expect(page.locator('[data-shot]')).toContainText('Smash');
  });

  test('the level is kept, a won match says so, and you can play again', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Hard' }).click();
    expect(await page.evaluate(() => window.physicsLab.room().game.level.name)).toBe('Hard');
    await page.reload();
    await ready(page);
    await expect(page.getByRole('button', { name: 'Hard' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Easy' }).click();

    await page.evaluate(() => {
      const { game } = window.physicsLab.room();
      game.score = [10, 3];
      // It lets everything drop, so the next serve in wins.
      game.level = { ...game.level, speed: 0.01, react: 9 };
      for (let i = 0; i < 60 * 60 && game.phase !== 'over'; i++) {
        if (game.phase === 'serve' && game.server === 0) game.tap({ x: 0, z: -6 });
        window.go(1 / 60);
      }
    });
    await expect(page.locator('[data-result]')).toHaveText('You won 11 to 3');
    await page.getByRole('button', { name: 'Play again' }).click();
    await expect(page.locator('[data-end]')).toBeHidden();
    await expect(page.locator('[data-out="you"]').first()).toHaveText('0');
    await expect(page.locator('[data-say]')).toHaveText('Your serve. Tap inside the lit box.');
  });

  test('a serve that falls short is called, and the point goes to the computer', async ({ page }) => {
    await open(page);
    const from = await page.evaluate(() => {
      const { game } = window.physicsLab.room();
      game.serve(0, { x: -1.2, z: -6 }, null);
      return game.runners[0].swing!.stroke.from;
    });
    // The same serve, only just over the net: it comes down in front of the line.
    const short = play('serve-short', from, { x: -1.2, z: -1.5 })!;
    await page.evaluate((stroke) => {
      const { game } = window.physicsLab.room();
      game.runners[0].swing!.stroke = stroke;
      // The computer lets it drop.
      game.level = { ...game.level, speed: 0.01, react: 9 };
      for (let i = 0; i < 300 && game.phase !== 'point'; i++) window.go(1 / 60);
      window.go(1 / 60);
    }, short);
    await expect(page.locator('[data-tag="land"]').first()).toHaveText('Too short');
    await expect(page.locator('[data-say]')).toHaveText('Computer’s point. Your serve was too short.');
    await expect(page.locator('[data-out="pc"]')).toHaveText('1');
  });

  test('switches between the match and practice', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page);
    const root = page.locator('[data-physics]');
    await page.getByRole('link', { name: 'Practice' }).click();
    await expect(root).toHaveAttribute('data-room', 'practice');
    await expect(root).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
    await expect(page).toHaveURL(/#practice$/);
    await expect(page.getByRole('slider')).toBeVisible();
    await expect(page.locator('[data-tab="badminton"]')).toHaveAttribute('aria-current', 'page');
    await page.getByRole('link', { name: 'Match', exact: true }).click();
    await expect(root).toHaveAttribute('data-room', 'badminton');
    await expect(root).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
    await expect(page.locator('[data-board]')).toBeVisible();
    expect(errors).toEqual([]);
  });
});
