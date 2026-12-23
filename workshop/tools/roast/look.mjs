/**
 * Photographs a page at desktop and phone width, and lists what is on it.
 *
 * It takes one picture per screen, the way a visitor sees the page while scrolling, instead of one
 * long picture. Pages with pinned or scroll-driven effects come out blank or broken in a long one.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { collect, findScroller, pageFacts, scrollToY, sideways, stillness } from './eyes.mjs';

/** A reason that is written for the person to read. */
export class CantLook extends Error {}

export const VIEWS = {
  desktop: { width: 1440, height: 900, scale: 1, step: 780, screens: 9 },
  phone: { width: 390, height: 844, scale: 2, step: 720, screens: 10 },
};
const TIMES = { load: 30_000, settle: 1800, first: 5000, view: 40_000 };

export function isPrivateHost(host) {
  const name = host
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (isIP(name) === 4) {
    const [a, b] = name.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b < 32) ||
      (a === 192 && b === 168)
    );
  }
  if (isIP(name) === 6) return /^(::1?$|f[cd]|fe[89ab]|::ffff:)/.test(name);
  return !name.includes('.') || /\.(localhost|local|lan|internal|home\.arpa)$/.test(name);
}

/** Turns what was typed into an address. `example.com` and `localhost:3000` both work. */
export function readAddress(text) {
  let typed = String(text ?? '').trim();
  if (!typed) throw new CantLook('Paste a link first.');
  if (typed.length > 2000) throw new CantLook('That link is too long.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(typed)) {
    const host = typed.split(/[/?#]/)[0].replace(/:\d+$/, '');
    typed = `${isPrivateHost(host) ? 'http' : 'https'}://${typed}`;
  }
  let url;
  try {
    url = new URL(typed);
  } catch {
    throw new CantLook('That doesn’t look like a link. Try something like https://example.com');
  }
  if (!['http:', 'https:'].includes(url.protocol))
    throw new CantLook('Only links that start with http or https work here.');
  if (url.username || url.password)
    throw new CantLook('Take the name and password out of the link. This tool never signs in.');
  return url;
}

function explain(err, url) {
  const text = String(err?.message ?? err);
  const local = isPrivateHost(url.hostname);
  if (/ERR_CONNECTION_REFUSED/.test(text))
    return local
      ? `Nothing is running at ${url.host}. Start your site first, then try again.`
      : `${url.host} isn’t answering. Check the link, or try again later.`;
  if (/ERR_NAME_NOT_RESOLVED|ERR_ADDRESS|ERR_NAME/.test(text))
    return `There’s no site at ${url.host}. Check the spelling.`;
  if (/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_PROXY/.test(text)) return 'This PC doesn’t seem to be online.';
  if (/ERR_CERT|ERR_SSL/.test(text))
    return `${url.host} has a problem with its security certificate, so the browser won’t open it.`;
  if (/ERR_INVALID_AUTH|ERR_UNEXPECTED_PROXY_AUTH/.test(text)) return NEEDS_LOGIN;
  if (/ERR_ABORTED|Download is starting/i.test(text)) return 'That link is a download, not a page.';
  if (/ERR_TOO_MANY_REDIRECTS/.test(text))
    return 'That page keeps sending visitors round in circles, so it never opens.';
  if (/timeout/i.test(text)) return 'The page took too long to open. Try again, or try another page.';
  return 'The page wouldn’t open. Check the link in your own browser, then try again.';
}
const NEEDS_LOGIN = 'That page needs a login. This tool never signs in, so pick a page anyone can open.';

const within = (promise, ms) => {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new CantLook('The page stopped answering while it was being photographed.')), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs our code beside the page's own, where the page can't change it. */
async function enter(page) {
  const cdp = await page.context().newCDPSession(page);
  const { frameTree } = await cdp.send('Page.getFrameTree');
  const { executionContextId } = await cdp.send('Page.createIsolatedWorld', {
    frameId: frameTree.frame.id,
    worldName: 'workshop',
  });
  return {
    async run(fn, arg) {
      const expression = `(${fn})(${JSON.stringify(arg ?? {})})`;
      const got = await within(
        cdp.send('Runtime.evaluate', { expression, contextId: executionContextId, returnByValue: true }),
        10_000,
      );
      if (got.exceptionDetails)
        throw new Error(got.exceptionDetails.exception?.description ?? got.exceptionDetails.text);
      return got.result.value;
    },
    picture: () => within(page.screenshot({ type: 'png', animations: 'allow', caret: 'initial' }), 15_000),
  };
}

/** Waits until things stop moving, or until it has waited long enough. True when it went still. */
async function settle(eyes, most) {
  const end = Date.now() + most;
  let last = null;
  let same = 0;
  await wait(120);
  while (Date.now() < end) {
    const now = await eyes.run(stillness);
    same = last && now.at === last.at && now.count === last.count && !now.loading && now.fonts ? same + 1 : 0;
    if (same >= 2) return true;
    last = now;
    await wait(130);
  }
  return false;
}

/** Where to stop. A very long page keeps its start and its end, and skips the middle. */
export function stops(height, view, step, screens) {
  const last = Math.max(0, height - view);
  const all = [0];
  while (all.at(-1) < last) all.push(Math.min(last, all.at(-1) + step));
  // A small last move would only repeat the picture before it.
  if (all.length > 1 && all.at(-1) - all.at(-2) < view - step - 20) all.splice(-2, 1);
  if (all.length <= screens) return { at: all, skipped: 0 };
  const at = [...all.slice(0, screens - 1), last];
  return { at, skipped: Math.max(0, last - (at.at(-2) + view)) };
}

/** Two looks at the same screen, just before and just after the picture. Things in between are where they were in it. */
function between(before, after) {
  const later = new Map(after.things.map((t) => [t.id, t]));
  return before.things
    .filter((t) => later.has(t.id))
    .map((t) => {
      const o = later.get(t.id).box;
      const box = { x: (t.box.x + o.x) / 2, y: (t.box.y + o.y) / 2, w: (t.box.w + o.w) / 2, h: (t.box.h + o.h) / 2 };
      return { ...t, box, moving: Math.hypot(t.box.x - o.x, t.box.y - o.y) > 6 || undefined };
    });
}

/**
 * Stops what the pages are doing before they are closed. Closing lifts the rules on what they may ask for
 * a moment before they are gone, and a page that keeps trying would get one request out.
 */
async function quiet(context) {
  const end = async (page) => {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setScriptExecutionDisabled', { value: true });
    await page.goto('about:blank', { timeout: 2000 }).catch(() => page.goto('about:blank', { timeout: 2000 }));
  };
  await Promise.all(context.pages().map((page) => within(end(page), 3000).catch(() => {})));
}

async function lookAt(browser, url, name, { local, onStep }) {
  const v = VIEWS[name];
  const phone = name === 'phone';
  const version = browser.version();
  const context = await browser.newContext({
    viewport: { width: v.width, height: v.height },
    deviceScaleFactor: v.scale,
    isMobile: phone,
    hasTouch: phone,
    acceptDownloads: false,
    serviceWorkers: 'block',
    ...(phone && {
      userAgent: `Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Mobile Safari/537.36`,
    }),
  });
  try {
    // Pop-ups are turned down before they exist. Any that still get through are closed.
    await context.addInitScript(() => Object.defineProperty(window, 'open', { value: () => null }));
    const page = await context.newPage();
    context.on('page', (other) => other !== page && other.close().catch(() => {}));
    let staying = false;
    const allowed = (req) => {
      const at = new URL(req.url());
      // A site on the internet has no business reading things on this PC or its network.
      if (!local && /^https?:$/.test(at.protocol) && isPrivateHost(at.hostname)) return false;
      if (!req.isNavigationRequest()) return true;
      // Nothing is submitted, and once we are looking the page doesn't get to leave.
      const frame = req.frame();
      if (req.method() !== 'GET' || frame.page() !== page) return false;
      return !staying || frame !== page.mainFrame();
    };
    await context.route('**/*', async (route) => {
      let ok = false;
      try {
        ok = allowed(route.request());
      } catch {
        // A window the page tried to open. It has no frame yet, and it isn't wanted.
      }
      await (ok ? route.continue() : route.abort('aborted')).catch(() => {});
    });

    onStep(phone ? 'Opening it at phone width' : 'Opening the page');
    let response;
    try {
      response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: TIMES.load });
    } catch (err) {
      throw new CantLook(explain(err, url));
    }
    await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
    await wait(400);
    staying = true;
    // It may have moved on by itself just now, so wait for wherever it landed.
    await page.waitForLoadState('domcontentloaded', { timeout: 10_000 }).catch(() => {});

    const landed = new URL(page.url());
    const status = response?.status() ?? 200;
    if (!local && isPrivateHost(landed.hostname))
      throw new CantLook('That link leads to an address inside your own network, so it was left alone.');
    if (status === 401 || status === 407) throw new CantLook(NEEDS_LOGIN);
    if (status === 403 || status === 429)
      throw new CantLook(`${url.host} turned the hidden browser away. Some sites only let people in, not tools.`);
    if (status === 404 || status === 410) throw new CantLook('That page doesn’t exist (404). Check the link.');
    if (status >= 400) throw new CantLook(`The site answered with an error (${status}). Try again later.`);

    const eyes = await enter(page);
    const facts = await eyes.run(pageFacts);
    if (!/html/.test(facts.type)) throw new CantLook('That link is a file, not a page.');
    const moved = landed.host !== url.host || landed.pathname.replace(/\/$/, '') !== url.pathname.replace(/\/$/, '');
    if (facts.signIn && moved) throw new CantLook(NEEDS_LOGIN);

    // Once through first, so pictures and sections that wait for a scroll have loaded.
    onStep(phone ? 'Scrolling the phone version' : 'Scrolling through it');
    const end = Date.now() + TIMES.view;
    await settle(eyes, 2500);
    let size = await eyes.run(findScroller);
    const deepest = v.step * v.screens;
    for (let y = 0; y < Math.min(size.height, deepest) && Date.now() < end - TIMES.view / 2; y += v.height * 0.8) {
      await eyes.run(scrollToY, y);
      await wait(110);
    }
    await eyes.run(scrollToY, 0);
    const still = await settle(eyes, TIMES.first);
    const wide = await eyes.run(sideways);
    if (wide) await wait(100);
    size = await eyes.run(findScroller);

    const plan = stops(size.height, size.view, (v.step / v.height) * size.view, v.screens);
    const screens = [];
    for (const [i, y] of plan.at.entries()) {
      if (Date.now() > end) {
        plan.skipped ||= Math.round(size.height - y);
        break;
      }
      onStep(phone ? 'Taking phone pictures' : 'Taking pictures', { done: i, of: plan.at.length });
      const now = await eyes.run(scrollToY, y);
      // If the first screen never went still, the rest won't either. Don't wait as long.
      if (i) await settle(eyes, still ? TIMES.settle : TIMES.settle / 2);
      const before = await eyes.run(collect);
      const picture = await eyes.picture();
      const after = await eyes.run(collect);
      screens.push({ y: now.y, picture, things: between(before, after), runs: before.runs });
    }
    // A page without a phone setting is drawn wide and shrunk to fit, so everything shrinks with it.
    const shrunk = v.width / size.width;
    return {
      name,
      width: v.width,
      height: v.height,
      scale: v.scale,
      shrunk,
      pageHeight: Math.round(size.height * shrunk),
      skipped: Math.round(plan.skipped * shrunk),
      sideways: Math.round(wide * shrunk),
      screens,
      facts,
      landed: landed.href,
    };
  } finally {
    await quiet(context);
    await context.close().catch(() => {});
  }
}

/**
 * @param {URL} url
 * @param {{ openBrowser: () => Promise<any>, signal?: AbortSignal, onStep?: (text: string, count?: object) => void }} options
 */
export async function look(url, { openBrowser, signal, onStep = () => {} }) {
  onStep('Opening a hidden browser');
  const browser = await openBrowser();
  if (!browser)
    throw new CantLook(
      'This needs Microsoft Edge or Google Chrome, and neither was found on this PC. Install one and try again.',
    );
  const stop = async () => {
    await Promise.all(browser.contexts().map(quiet));
    await browser.close().catch(() => {});
  };
  signal?.addEventListener('abort', stop, { once: true });
  try {
    let local = isPrivateHost(url.hostname);
    if (!local && !isIP(url.hostname)) {
      // Some people give a site on their own PC a name.
      const found = await lookup(url.hostname, { all: true }).catch(() => []);
      local = found.length > 0 && found.every((f) => isPrivateHost(f.address));
    }
    const views = {};
    for (const name of Object.keys(VIEWS)) {
      if (signal?.aborted) break;
      views[name] = await lookAt(browser, url, name, { local, onStep });
    }
    if (signal?.aborted) throw new CantLook('Stopped.');
    if (Object.values(views).every((v) => v.screens.every((s) => !s.things.length)))
      throw new CantLook('The page opened but stayed empty. If it has a long loading screen, try again in a moment.');
    return views;
  } catch (err) {
    if (signal?.aborted) throw new CantLook('Stopped.');
    throw err;
  } finally {
    signal?.removeEventListener('abort', stop);
    await stop();
  }
}
