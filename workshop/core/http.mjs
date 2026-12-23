/**
 * The web server. One handler, used by two listeners:
 *
 *   pc   on 127.0.0.1, for the browser on this PC. Can do everything.
 *   lan  on the home network, only while phones are on. Needs a paired phone, and reaches only the
 *        routes each tool lists under `phone`.
 *
 * Other websites open in the same browser must not be able to use it, so every request has to name
 * the right address, come from our own pages, and carry a header that other sites can't send.
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { inside } from './store.mjs';

/** An error whose message is written for the person to read. */
export class Problem extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.wasm': 'application/wasm',
};
/** What a tool may show from its own data folder. No pages or scripts. */
const PICTURES = new Set(['.png', '.jpg', '.webp', '.gif', '.mp4', '.mp3']);
const MAX_BODY = 30 * 1024 * 1024;

const cookie = (req, name) =>
  (req.headers.cookie ?? '')
    .split(';')
    .map((c) => c.trim().split('='))
    .find(([k]) => k === name)?.[1];

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw new Problem('That file is too big. The most is 30 MB.', 413);
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks);
  const type = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') return { body: raw, type };
  try {
    return { body: raw.length ? JSON.parse(raw.toString('utf8')) : {}, type };
  } catch {
    throw new Problem('That request was damaged. Try again.');
  }
}

/** Finds the route for a request: `GET /items/:id` matches `/items/abc` with `{ id: 'abc' }`. */
export function matchRoute(routes, method, pathname) {
  const parts = pathname.split('/');
  for (const key of Object.keys(routes)) {
    const [verb, pattern] = key.split(' ');
    const want = pattern.split('/');
    if (verb !== method || want.length !== parts.length) continue;
    const params = {};
    const ok = want.every((w, i) => {
      if (!w.startsWith(':')) return w === parts[i];
      params[w.slice(1)] = parts[i];
      return parts[i] !== '';
    });
    if (ok) return { key, run: routes[key], params };
  }
  return null;
}

/**
 * @param {object} app
 * @param {(side: 'pc' | 'lan') => string[]} app.hosts  addresses each listener answers to
 * @param {string} app.web       the base's pages
 * @param {Record<string, string>} app.vendor  URL prefix to folder, for libraries and fonts
 * @param {Map<string, object>} app.tools
 * @param {object} app.base      the base's own routes, at /api/_/
 * @param {string[]} app.basePhone  the ones a phone may call
 * @param {object} app.pairing
 */
export function makeServer(app) {
  const streams = new Set();

  function headers(res, extra = {}) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cache-Control', 'no-store');
    for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
  }
  function json(res, status, value) {
    headers(res, { 'Content-Type': TYPES['.json'] });
    res.statusCode = status;
    res.end(JSON.stringify(value ?? {}));
  }

  function page(res, name) {
    const nonce = randomBytes(16).toString('base64');
    const html = fs.readFileSync(path.join(app.web, name), 'utf8').replaceAll('{{nonce}}', nonce);
    headers(res, {
      'Content-Type': TYPES['.html'],
      'Content-Security-Policy': [
        "default-src 'self'",
        `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        "connect-src 'self' blob:",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
      ].join('; '),
    });
    res.end(html);
  }

  function file(res, dir, name, only) {
    const full = inside(dir, name);
    const ext = path.extname(name).toLowerCase();
    if (!full || !TYPES[ext] || (only && !only.has(ext)) || !fs.existsSync(full) || !fs.statSync(full).isFile())
      throw new Problem('Not found', 404);
    headers(res, { 'Content-Type': TYPES[ext], 'Content-Length': fs.statSync(full).size });
    fs.createReadStream(full)
      .on('error', () => res.destroy())
      .pipe(res);
  }

  /** Who is asking: this PC, a paired phone, a key for one tool, or null for a stranger. */
  function identify(req, side) {
    if (side === 'pc') return { kind: 'pc' };
    const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    const device = app.pairing.who(bearer ?? cookie(req, 'workshop'));
    // A one-tool key only works as a header, and a phone's key only as its cookie.
    return device && (device.kind === 'key') === Boolean(bearer) ? device : null;
  }

  function guard(req, side) {
    if (!app.hosts(side).includes(req.headers.host)) throw new Problem('Wrong address', 403);
    const reading = req.method === 'GET' || req.method === 'HEAD';
    const site = req.headers['sec-fetch-site'];
    const opening = reading && req.headers['sec-fetch-mode'] === 'navigate';
    if (site && site !== 'same-origin' && site !== 'none' && !opening) throw new Problem('Not allowed', 403);
    if (reading) return;
    if (req.headers['x-workshop'] !== '1') throw new Problem('Not allowed', 403);
    if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`)
      throw new Problem('Not allowed', 403);
  }

  async function handle(req, res, side) {
    guard(req, side);
    const url = new URL(req.url, 'http://workshop');
    const at = decodeURIComponent(url.pathname);
    const who = identify(req, side);
    const reading = req.method === 'GET';

    // Strangers on the network only get the page that lets them pair.
    if (!who) {
      if (reading && at === '/') return page(res, 'pair.html');
      for (const [prefix, dir] of Object.entries(app.vendor))
        if (reading && prefix.startsWith('/fonts/') && at.startsWith(prefix))
          return file(res, dir, at.slice(prefix.length));
      if (reading && ['/web/pair.js', '/web/ui.css'].includes(at)) return file(res, app.web, at.slice(5));
      if (req.method === 'POST' && at === '/api/_/join') {
        const { body } = await readBody(req);
        const joined = app.pairing.join(body?.code, body?.name);
        if (!joined) throw new Problem('That code has run out. Show a new one on your PC and scan again.', 403);
        res.setHeader('Set-Cookie', `workshop=${joined.key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`);
        app.emit('_', 'devices', {});
        return json(res, 200, { ok: true });
      }
      throw new Problem('This phone isn’t paired. Scan the code on your PC.', 401);
    }

    const phone = who.kind !== 'pc';
    const allowed = (tool, key) =>
      !phone || ((who.kind === 'phone' || who.tool === tool.id) && tool.phone.includes(key));

    if (reading && who.kind !== 'key') {
      if (at === '/') return page(res, phone ? 'phone.html' : 'index.html');
      if (at.startsWith('/web/')) return file(res, app.web, at.slice(5));
      if (at === '/events') {
        headers(res, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' });
        res.write(': hello\n\n');
        const stream = { res, phone };
        streams.add(stream);
        const beat = setInterval(() => res.write(': still here\n\n'), 25_000);
        res.on('close', () => {
          clearInterval(beat);
          streams.delete(stream);
        });
        return;
      }
      for (const [prefix, dir] of Object.entries(app.vendor))
        if (at.startsWith(prefix)) return file(res, dir, at.slice(prefix.length));
      // A tool's pages are in its web folder. Its server code next door is never sent.
      const own = /^\/(?:tools\/([a-z-]+)\/web|files\/([a-z-]+))\/(.+)$/.exec(at);
      const tool = own && app.tools.get(own[1] ?? own[2]);
      if (tool && own[1] && (!phone || tool.phone.length)) return file(res, path.join(tool.folder, 'web'), own[3]);
      if (tool && own[2] && allowed(tool, 'GET /files'))
        return file(res, path.join(tool.data, 'files'), own[3], PICTURES);
    }

    const call = /^\/api\/([a-z_-]+)(\/.*)$/.exec(at);
    if (call) {
      const isBase = call[1] === '_';
      const tool = isBase ? { id: '_', routes: app.base, phone: app.basePhone } : app.tools.get(call[1]);
      const route = tool?.routes && matchRoute(tool.routes, req.method, call[2]);
      if (route && !allowed(tool, route.key)) throw new Problem('That only works on your PC.', 403);
      if (route) {
        const { body, type } = reading ? {} : await readBody(req);
        const query = Object.fromEntries(url.searchParams);
        return json(res, 200, await route.run({ body, type, query, params: route.params, who }));
      }
    }
    throw new Problem('Not found', 404);
  }

  return {
    handler: (side) => async (req, res) => {
      try {
        await handle(req, res, side);
      } catch (err) {
        const known = err instanceof Problem;
        const bad = err instanceof URIError || err.code === 'ERR_INVALID_URL';
        if (!known && !bad) app.log('request failed', req.method, req.url, err);
        if (res.headersSent) return res.destroy();
        json(res, known ? err.status : bad ? 400 : 500, {
          error: known ? err.message : 'Something went wrong. Try again.',
        });
      }
    },
    /** Tells open pages something happened. Phones only hear from tools they can use. */
    emit(tool, name, data) {
      const forPhones = tool === '_' ? false : (app.tools.get(tool)?.phone.length ?? 0) > 0;
      const text = `data: ${JSON.stringify({ tool, name, data })}\n\n`;
      for (const s of streams) if (!s.phone || forPhones) s.res.write(text);
    },
    closeStreams(onlyPhones = false) {
      for (const s of streams) if (!onlyPhones || s.phone) s.res.end();
    },
  };
}
