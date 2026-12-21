import { test, expect, type Locator, type Page } from '@playwright/test';
import { mountedInView, watchErrors } from '../helpers';

const PAGE = '/c/follow-eyes';

/** Where the first eye of a creature is on screen, and how far its pupil is off centre (in SVG units). */
const look = (creature: Locator) =>
  creature.evaluate((svg: SVGSVGElement) => {
    const eye = svg.querySelector<SVGGElement>('.fe-eye')!;
    const cx = Number(eye.dataset.cx);
    const cy = Number(eye.dataset.cy);
    const m = eye
      .querySelector('.fe-pupil')!
      .getAttribute('transform')!
      .match(/translate\(([-\d.]+) ([-\d.]+)\)/)!;
    const rect = svg.getBoundingClientRect();
    const scale = rect.width / 200;
    return {
      x: Number(m[1]) - cx,
      y: Number(m[2]) - cy,
      eyeX: rect.left + cx * scale,
      eyeY: rect.top + cy * scale,
    };
  });

/** How closed the first eye's upper lid is: 0 open, about 1 shut. */
const lid = (creature: Locator) =>
  creature.evaluate((svg: SVGSVGElement) => {
    const eye = svg.querySelector<SVGGElement>('.fe-eye')!;
    const ry = Number(eye.dataset.ry);
    const m = eye
      .querySelector('.fe-lid-top')!
      .getAttribute('transform')
      ?.match(/translate\(0 ([-\d.]+)\)/);
    return m ? Number(m[1]) / (ry * 2.1) : 0;
  });

/** Watches every upper lid in an element and reports the most closed any of them got. */
async function watchBlinks(page: Page, selector: string) {
  await page.evaluate((sel) => {
    const root = document.querySelector(sel)!;
    const w = window as unknown as { __mostClosed: number };
    w.__mostClosed = 0;
    new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as SVGElement;
        if (!el.classList.contains('fe-lid-top')) continue;
        const ry = Number(el.closest<SVGGElement>('.fe-eye')!.dataset.ry);
        const m = el.getAttribute('transform')?.match(/translate\(0 ([-\d.]+)\)/);
        if (m) w.__mostClosed = Math.max(w.__mostClosed, Number(m[1]) / (ry * 2.1));
      }
    }).observe(root, { subtree: true, attributes: true, attributeFilter: ['transform'] });
  }, selector);
  return () => page.evaluate(() => (window as unknown as { __mostClosed: number }).__mostClosed);
}

/** Counts listeners on window and document that the page's own scripts added while recording. */
async function trackListeners(page: Page) {
  await page.addInitScript(() => {
    type Rec = { target: string; type: string; fn: unknown; capture: boolean; recorded: boolean };
    const records: Rec[] = [];
    let recording = false;
    const name = (t: EventTarget) => (t === window ? 'window' : t === document ? 'document' : '');
    const capture = (o: unknown) =>
      typeof o === 'boolean' ? o : !!(o as AddEventListenerOptions | undefined)?.capture;
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    EventTarget.prototype.addEventListener = function (type: string, fn: unknown, options?: unknown) {
      const target = name(this);
      const once = typeof options === 'object' && !!(options as AddEventListenerOptions | null)?.once;
      // Playwright's own listeners, and React's one per document, don't count.
      const ours = (new Error().stack ?? '').includes(location.origin);
      if (target && fn && !once && ours && type !== 'selectionchange') {
        const c = capture(options);
        if (!records.some((r) => r.target === target && r.type === type && r.fn === fn && r.capture === c)) {
          const rec = { target, type, fn, capture: c, recorded: recording };
          records.push(rec);
          (options as AddEventListenerOptions | undefined)?.signal?.addEventListener('abort', () => {
            const i = records.indexOf(rec);
            if (i >= 0) records.splice(i, 1);
          });
        }
      }
      return add.call(this, type, fn as EventListener, options as AddEventListenerOptions);
    };
    EventTarget.prototype.removeEventListener = function (type: string, fn: unknown, options?: unknown) {
      const target = name(this);
      if (target) {
        const c = capture(options);
        const i = records.findIndex((r) => r.target === target && r.type === type && r.fn === fn && r.capture === c);
        if (i >= 0) records.splice(i, 1);
      }
      return remove.call(this, type, fn as EventListener, options as EventListenerOptions);
    };
    Object.assign(window, {
      __record: (on: boolean) => (recording = on),
      __leaks: () => records.filter((r) => r.recorded).map((r) => `${r.target}:${r.type}`),
    });
  });
}

test.describe('eyes that follow you', () => {
  test('the pupils follow the cursor, squint up close, go wide on a click, then settle', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Mouse');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const hero = await mountedInView(page, '.fe.hero');
    const pim = hero.locator('svg.fe-creature');
    await expect(pim).toHaveAttribute('data-mood', 'awake');
    await expect(hero).toContainText('Pim looked everywhere for this page.');
    // One description for a single creature, from its spec.
    await expect(pim).toHaveAttribute('role', 'img');

    const at = await look(pim);
    await page.mouse.move(5, at.eyeY, { steps: 5 });
    await expect.poll(async () => (await look(pim)).x).toBeLessThan(-3);
    await page.mouse.move(1270, at.eyeY + 200, { steps: 5 });
    await expect.poll(async () => (await look(pim)).x).toBeGreaterThan(3);
    await expect.poll(async () => (await look(pim)).y).toBeGreaterThan(1);

    // Settles: once the pointer stops, nothing more is written.
    await page.waitForTimeout(800);
    const still = await look(pim);
    await page.waitForTimeout(300);
    expect(await look(pim)).toEqual(still);

    // Right up close it squints.
    const open = await lid(pim);
    await page.mouse.move(at.eyeX, at.eyeY, { steps: 5 });
    await expect.poll(() => lid(pim)).toBeGreaterThan(open + 0.2);

    // A click anywhere: wide eyes and an "o" mouth, then back to normal.
    await page.mouse.move(1000, 700);
    await page.mouse.down();
    await expect(pim).toHaveAttribute('data-mood', 'surprised');
    await page.mouse.up();
    await expect(pim).toHaveAttribute('data-mood', 'awake');
    expect(errors).toEqual([]);
  });

  test('a crowd blinks now and then, each one on its own', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const crowd = await mountedInView(page, '.fe.crowd');
    await expect(crowd.locator('svg.fe-creature')).toHaveCount(12);
    // Described once, as a group.
    await expect(crowd.locator('.fe-stage')).toHaveAttribute('role', 'img');
    const mostClosed = await watchBlinks(page, '.fe.crowd');
    await expect.poll(mostClosed, { timeout: 8_000 }).toBeGreaterThan(0.8);
    expect(errors).toEqual([]);
  });

  test('left alone they doze off, and moving wakes them', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Mouse');
    test.setTimeout(40_000);
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const hero = await mountedInView(page, '.fe.hero');
    const pim = hero.locator('svg.fe-creature');
    // The hero dozes after 8 seconds of nothing.
    await expect(hero).toHaveAttribute('data-dozing', '', { timeout: 15_000 });
    await expect(pim).toHaveAttribute('data-mood', 'dozing');
    await expect.poll(() => lid(pim)).toBeGreaterThan(0.85);
    await expect(pim.locator('.fe-zzz').first()).toBeVisible();
    await page.mouse.move(200, 200, { steps: 4 });
    await expect(hero).not.toHaveAttribute('data-dozing', '');
    await expect(pim).toHaveAttribute('data-mood', 'awake');
    await expect.poll(() => lid(pim)).toBeLessThan(0.2);
    expect(errors).toEqual([]);
  });

  test('sign-in: covers its eyes for the password, peeks when it is shown', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const signin = await mountedInView(page, '.fe.signin');
    const bo = signin.locator('svg.fe-creature');
    const paw = bo.locator('.fe-paw').first();
    const rest = await paw.getAttribute('transform');

    // Typing the email: Bo reads along.
    const email = page.locator('#fe-email');
    await email.focus();
    await expect(signin).not.toHaveAttribute('data-covering', '');
    await email.pressSequentially('pim');
    const early = (await look(bo)).x;
    await email.pressSequentially('@example-mail-for-a-long-name.test');
    await expect.poll(async () => (await look(bo)).x).toBeGreaterThan(early + 0.5);

    const password = page.locator('#fe-password');
    await password.focus();
    await expect(signin).toHaveAttribute('data-covering', '');
    await expect(bo).toHaveAttribute('data-mood', 'covering');
    await expect.poll(() => paw.getAttribute('transform')).not.toBe(rest);
    await password.pressSequentially('hunter');

    const show = page.locator('input[data-fe-show]');
    await show.check();
    await expect(password).toHaveAttribute('type', 'text');
    await expect(signin).toHaveAttribute('data-peeking', '');
    await show.uncheck();
    await expect(password).toHaveAttribute('type', 'password');
    await expect(signin).not.toHaveAttribute('data-peeking', '');

    await email.focus();
    await expect(signin).not.toHaveAttribute('data-covering', '');
    await expect(bo).not.toHaveAttribute('data-mood', 'covering');

    await page.locator('.signin-submit').click();
    await expect(page.locator('.signin-status')).toHaveText(/nothing was sent/);
    expect(errors).toEqual([]);
  });

  test('keyboard: the eyes look at whatever has focus', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Keyboard');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const hero = await mountedInView(page, '.fe.hero');
    const pim = hero.locator('svg.fe-creature');
    for (const name of ['Back to the start', 'Meet the others']) {
      const link = hero.getByRole('link', { name });
      await link.focus();
      const box = (await link.boundingBox())!;
      await expect
        .poll(async () => {
          const l = await look(pim);
          const dx = box.x + box.width / 2 - l.eyeX;
          const dy = box.y + box.height / 2 - l.eyeY;
          // Looking the right way: along the line to the link.
          return (l.x * dx + l.y * dy) / (Math.hypot(l.x, l.y) * Math.hypot(dx, dy) || 1);
        })
        .toBeGreaterThan(0.9);
    }
    expect(errors).toEqual([]);
  });

  test('touch: they follow a finger while it is down, and jump at a tap', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Touch');
    const errors = watchErrors(page);
    await page.goto(PAGE);
    const crowd = await mountedInView(page, '.fe.crowd');
    const first = crowd.locator('svg.fe-creature').first();
    const box = (await crowd.boundingBox())!;
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 5, y, id: 1 }] });
    await expect(first).toHaveAttribute('data-mood', 'surprised');
    const leftward = (await look(first)).x;
    for (let k = 1; k <= 10; k++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: 5 + ((box.width - 10) * k) / 10, y, id: 1 }],
      });
      await page.waitForTimeout(30);
    }
    await expect.poll(async () => (await look(first)).x).toBeGreaterThan(leftward + 2);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    // Finger up: they look ahead again.
    await expect.poll(async () => Math.abs((await look(first)).x)).toBeLessThan(0.5);
    expect(errors).toEqual([]);
  });

  test('reduced motion: the eyes still follow, but nobody blinks or bounces', async ({ page, isMobile }) => {
    const errors = watchErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(PAGE);
    const crowd = await mountedInView(page, '.fe.crowd');
    await expect(crowd).toHaveAttribute('data-motion', 'reduced');
    const first = crowd.locator('svg.fe-creature').first();
    if (!isMobile) {
      const at = await look(first);
      await page.mouse.move(at.eyeX + 400, at.eyeY, { steps: 3 });
      await expect.poll(async () => (await look(first)).x).toBeGreaterThan(2);
      // Away from everyone, so nobody squints.
      await page.mouse.move(5, 5);
      await page.waitForTimeout(200);
    }
    const mostClosed = await watchBlinks(page, '.fe.crowd');
    await page.waitForTimeout(3_000);
    expect(await mostClosed()).toBeLessThan(0.3);
    // No lean either.
    const rig = await first.locator('.fe-rig').getAttribute('transform');
    expect(rig ?? 'rotate(0.00 100 196)').toMatch(/rotate\(-?0\.00 /);
    expect(errors).toEqual([]);
  });

  test('leaving the page removes every listener', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Mouse');
    const errors = watchErrors(page);
    await trackListeners(page);
    await page.goto(PAGE);
    await page.evaluate(() => (window as unknown as { __record: (on: boolean) => void }).__record(true));
    await mountedInView(page, '.fe.hero');
    await mountedInView(page, '.fe.crowd');
    await mountedInView(page, '.fe.signin');
    await page.locator('#fe-password').focus();
    await page.mouse.move(300, 300, { steps: 3 });
    await page.evaluate(() => (window as unknown as { __record: (on: boolean) => void }).__record(false));
    const live = await page.evaluate(() => (window as unknown as { __leaks: () => string[] }).__leaks());
    expect(live).toContain('window:pointermove');

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('a.back').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('.fe')).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __leaks: () => string[] }).__leaks()))
      .toEqual([]);
    expect(errors).toEqual([]);
  });
});
