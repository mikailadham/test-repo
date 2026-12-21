import { test, expect, type Locator } from '@playwright/test';
import { mountedInView, touchDrag, watchErrors } from '../helpers';

/** Each layer's depth and how far it has moved (px). */
const layerMoves = (stage: Locator) =>
  stage.locator('.px-layer').evaluateAll((nodes) =>
    nodes.map((n) => {
      const m = new DOMMatrix(getComputedStyle(n).transform === 'none' ? '' : getComputedStyle(n).transform);
      return { depth: parseFloat((n as HTMLElement).dataset.depth ?? '0'), x: m.m41, y: m.m42 };
    }),
  );

const tilt = async (el: Locator) => {
  const [x, y] = ((await el.getAttribute('data-tilt')) ?? '0 0').split(' ').map(Number);
  return { x, y };
};

test.describe('parallax', () => {
  test('scroll hero: holds still while the near layers climb faster than the far ones', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/parallax');
    const hero = await mountedInView(page, '.px--scroll');
    await expect(hero).toHaveAttribute('data-tier', 'live');
    const vh = await page.evaluate(() => window.innerHeight);
    // It's 2.4 screens tall, and the scene is sticky inside it.
    expect((await hero.boundingBox())!.height).toBeGreaterThan(vh * 2);
    await expect(hero.locator('.px-layer svg').first()).toBeVisible();
    await expect(hero.locator('.px-layer[aria-hidden="true"]').first()).toBeAttached();
    await expect(hero.locator('.px-text')).toContainText('Into the valley');

    await hero.evaluate((n) => window.scrollTo(0, n.getBoundingClientRect().top + window.scrollY));
    await expect.poll(async () => parseFloat((await hero.getAttribute('data-progress')) ?? '1')).toBeLessThan(0.05);
    const top = await hero.evaluate((n) => n.getBoundingClientRect().top + window.scrollY);
    const height = (await hero.boundingBox())!.height;
    await page.evaluate((y) => window.scrollTo(0, y), top + (height - vh) * 0.6);
    await expect.poll(async () => parseFloat((await hero.getAttribute('data-progress')) ?? '0')).toBeGreaterThan(0.5);
    // The stage is still pinned to the top of the screen.
    expect(Math.abs((await hero.locator('.px-stage').boundingBox())!.y)).toBeLessThan(2);
    await expect
      .poll(async () => {
        const moves = (await layerMoves(hero.locator('.px-stage'))).filter((l) => l.depth > 0);
        const near = moves.reduce((a, b) => (b.depth > a.depth ? b : a));
        const far = moves.reduce((a, b) => (b.depth < a.depth ? b : a));
        return near.y < far.y * 1.5 && near.y < -50;
      })
      .toBe(true);
    expect(errors).toEqual([]);
  });

  test('pointer card: tilts toward the pointer or finger, and the arrow keys tilt it too', async ({
    page,
    isMobile,
  }) => {
    const errors = watchErrors(page);
    await page.goto('/c/parallax');
    const wrap = await mountedInView(page, '.px--pointer');
    const card = wrap.locator('.px-card');
    const box = (await card.boundingBox())!;
    if (isMobile) {
      // Record the furthest it turns while a finger drags across it.
      await wrap.evaluate((n) => {
        const w = window as unknown as { __tilt: number };
        w.__tilt = 0;
        new MutationObserver(() => {
          w.__tilt = Math.max(w.__tilt, Math.abs(parseFloat((n as HTMLElement).dataset.tilt ?? '0')));
        }).observe(n, { attributes: true, attributeFilter: ['data-tilt'] });
      });
      await touchDrag(
        page,
        { x: box.x + box.width * 0.5, y: box.y + box.height * 0.5 },
        { x: box.width * 0.4, y: 0 },
        14,
      );
      await expect
        .poll(() => page.evaluate(() => (window as unknown as { __tilt: number }).__tilt))
        .toBeGreaterThan(0.3);
    } else {
      await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
      await page.mouse.move(box.x + box.width * 0.95, box.y + box.height * 0.1, { steps: 6 });
      await expect.poll(async () => (await tilt(wrap)).x).toBeGreaterThan(0.6);
      expect((await tilt(wrap)).y).toBeLessThan(-0.5);
      const m = await card.evaluate((n) => getComputedStyle(n).transform);
      expect(m).toMatch(/^matrix3d/);
      // Layers slide the other way, the nearest furthest.
      const moves = await layerMoves(card);
      const deepest = moves.reduce((a, b) => (b.depth > a.depth ? b : a));
      expect(deepest.x).toBeLessThan(-5);
      await page.mouse.move(2, 2);
    }
    // Let go: it settles flat.
    await expect.poll(async () => Math.abs((await tilt(wrap)).x)).toBeLessThan(0.01);

    await card.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await tilt(wrap)).x).toBeGreaterThan(0.6);
    await page.keyboard.press('Escape');
    await expect.poll(async () => Math.abs((await tilt(wrap)).x)).toBeLessThan(0.01);
    expect(errors).toEqual([]);
  });

  test('speeds: pictures above 1 run ahead of the page and below 1 lag behind', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/parallax');
    const words = await mountedInView(page, '.px--speeds');
    const fast = words.locator('img[data-speed="1.4"]');
    const slow = words.locator('img[data-speed="0.7"]');
    await expect(fast).toBeVisible();
    const offset = (img: Locator) => img.evaluate((n) => new DOMMatrix(getComputedStyle(n).transform).m42);
    // Scrolling down, a fast one rises faster than the page and a slow one sinks back.
    await words.evaluate((n) => {
      const r = n.getBoundingClientRect();
      window.scrollTo(0, r.top + window.scrollY + r.height / 2 - window.innerHeight / 2 - 150);
    });
    await page.waitForTimeout(300);
    const a = { fast: await offset(fast), slow: await offset(slow) };
    await page.evaluate(() => window.scrollBy(0, 300));
    await expect.poll(async () => (await offset(fast)) - a.fast).toBeLessThan(-30);
    expect((await offset(slow)) - a.slow).toBeGreaterThan(15);
    // Nothing leaves the section.
    const inside = await words.evaluate((n) => {
      const box = n.getBoundingClientRect();
      return [...n.querySelectorAll('img')].every((img) => {
        const r = img.getBoundingClientRect();
        return r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
      });
    });
    expect(inside).toBe(true);
    expect(errors).toEqual([]);
  });

  test('strip: slides sideways as you scroll, the poles fastest', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/parallax');
    const strip = await mountedInView(page, '.px--strip');
    await expect(strip.locator('.px-stage')).toHaveAttribute('role', 'img');
    const p0 = parseFloat((await strip.getAttribute('data-progress')) ?? '0');
    // (It's the last thing on the page, so scroll back up.)
    await page.evaluate(() => window.scrollBy(0, -200));
    await expect
      .poll(async () => parseFloat((await strip.getAttribute('data-progress')) ?? '1'))
      .toBeLessThan(p0 - 0.05);
    await expect
      .poll(async () => {
        const moves = await layerMoves(strip.locator('.px-stage'));
        const near = moves.reduce((a, b) => (b.depth > a.depth ? b : a));
        const far = moves.filter((l) => l.depth > 0).reduce((a, b) => (b.depth < a.depth ? b : a));
        return near.x < far.x * 3 && near.x < -30 && Math.abs(near.y) < 0.5;
      })
      .toBe(true);
    expect(errors).toEqual([]);
  });

  test('leaving the page removes every transform and stops', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/c/parallax');
    for (let i = 0; i < 4; i++) await mountedInView(page, '.px', i);
    await page.evaluate(() => window.scrollBy(0, -400));
    await page.evaluate(() => {
      (window as unknown as { __px: Element[] }).__px = [...document.querySelectorAll('.px')];
    });
    await page.locator('a.back').first().click();
    await expect(page).toHaveURL(/\/$/);
    const left = await page.evaluate(() =>
      (window as unknown as { __px: HTMLElement[] }).__px.map((el) => ({
        mounted: el.hasAttribute('data-mounted'),
        progress: el.dataset.progress ?? null,
        moved: [...el.querySelectorAll<HTMLElement>('.px-layer, .px-card, [data-speed]')].filter(
          (n) => n.style.transform,
        ).length,
      })),
    );
    expect(left).toHaveLength(4);
    for (const l of left) expect(l).toEqual({ mounted: false, progress: null, moved: 0 });
    expect(errors).toEqual([]);
  });
});

test.describe('parallax, reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the layers stay still', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.goto('/c/parallax');
    const hero = await mountedInView(page, '.px--scroll');
    await expect(hero).toHaveAttribute('data-tier', 'static');
    const vh = await page.evaluate(() => window.innerHeight);
    expect((await hero.boundingBox())!.height).toBeLessThanOrEqual(vh + 1);
    await page.evaluate(() => window.scrollBy(0, 200));
    await page.waitForTimeout(300);
    for (const l of await layerMoves(hero.locator('.px-stage'))) expect(l).toMatchObject({ x: 0, y: 0 });

    const wrap = await mountedInView(page, '.px--pointer');
    const card = wrap.locator('.px-card');
    const box = (await card.boundingBox())!;
    if (isMobile) await touchDrag(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, { x: 80, y: 0 });
    else await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.1, { steps: 4 });
    await card.focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    expect(await card.evaluate((n) => getComputedStyle(n).transform)).toBe('none');
    for (const l of await layerMoves(card)) expect(l).toMatchObject({ x: 0, y: 0 });

    const words = await mountedInView(page, '.px--speeds');
    await page.evaluate(() => window.scrollBy(0, 300));
    await page.waitForTimeout(300);
    const moved = await words
      .locator('[data-speed]')
      .evaluateAll((n) => n.filter((e) => (e as HTMLElement).style.transform).length);
    expect(moved).toBe(0);

    const strip = await mountedInView(page, '.px--strip');
    await page.evaluate(() => window.scrollBy(0, 200));
    await page.waitForTimeout(300);
    for (const l of await layerMoves(strip.locator('.px-stage'))) expect(l).toMatchObject({ x: 0, y: 0 });
    expect(errors).toEqual([]);
  });
});
