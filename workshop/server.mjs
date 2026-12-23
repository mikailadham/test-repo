/**
 * Starts Workshop: `node workshop/server.mjs`, or double-click start.bat on Windows.
 *
 * Options: --port 4747, --no-open. What the person makes is kept in their own Windows profile, so
 * updating or deleting the repo doesn't lose it. WORKSHOP_HOME and WORKSHOP_DATA move the folders, and WORKSHOP_CLAUDE swaps Claude Code for a stand-in. Tests use
 * all three.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeClaude } from './core/claude.mjs';
import { makeServer, Problem } from './core/http.mjs';
import { homeAddresses, makePairing } from './core/pairing.mjs';
import { qrSvg } from './core/qr.mjs';
import { listSkills } from './core/skills.mjs';
import { makeStore } from './core/store.mjs';
import { cleanTheme, pageTheme } from './core/theme.mjs';
import { loadTools } from './core/tools.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.dirname(HERE);

/** Opens a page in the usual browser. The address is an argument, never part of a command line. */
export function openUrl(url) {
  if (!/^https?:\/\//.test(url)) throw new Error(`Won't open ${url}`);
  const [cmd, args] =
    process.platform === 'win32'
      ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
      : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true })
    .on('error', () => {})
    .unref();
}

const dataFolder = (home) =>
  process.platform === 'win32' ? path.join(home, 'AppData', 'Local', 'Workshop') : path.join(home, '.workshop');

const listen = (server, port, host) =>
  new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server.address().port));
  });

export async function start({
  port = 4747,
  home = process.env.WORKSHOP_HOME || os.homedir(),
  data = process.env.WORKSHOP_DATA || dataFolder(home),
  tools: toolsFolder = path.join(HERE, 'tools'),
  lanAddress = () => homeAddresses()[0],
  open = openUrl,
  log = (...parts) => console.error('[workshop]', ...parts),
} = {}) {
  const store = makeStore(data, '_base');
  const pairing = makePairing(store);
  const claude = makeClaude({ home, folder: path.join(data, '_base', 'claude'), log });
  const lab = JSON.parse(fs.readFileSync(path.join(HERE, 'lab.json'), 'utf8'));
  const lan = { server: null, address: null, port: null };
  let pcPort = port;
  let web;

  const plainTheme = () => cleanTheme(store.read('theme', {}));
  const theme = () => pageTheme(plainTheme());
  const phones = () => ({
    on: Boolean(lan.server),
    address: lan.address,
    url: lan.server ? `http://${lan.address}:${lan.port}` : null,
    keep: store.read('phones', {}).keep === true,
    devices: pairing.devices(),
  });

  async function phonesOn() {
    if (lan.server) return;
    const address = lanAddress();
    if (!address) throw new Problem('This PC isn’t on a home network. Connect it to your Wi-Fi or router first.');
    const server = http.createServer(web.handler('lan'));
    try {
      lan.port = await listen(server, pcPort ? pcPort + 1 : 0, address);
    } catch (err) {
      log('phones could not start', err);
      throw new Problem('Phones couldn’t be turned on. Another program may be using the same port.');
    }
    Object.assign(lan, { server, address });
  }
  function phonesOff() {
    pairing.cancelCode();
    if (!lan.server) return;
    web.closeStreams(true);
    lan.server.close();
    lan.server.closeAllConnections();
    Object.assign(lan, { server: null, address: null, port: null });
  }

  // The port comes first. A copy that can't have it must not start the tools: they'd share their things
  // with the copy that's already open, and on Windows the one that listens for the shortcut would stay.
  let begin;
  const begun = new Promise((resolve) => (begin = resolve));
  const server = http.createServer(async (req, res) => (await begun)(req, res));
  pcPort = await listen(server, port, '127.0.0.1');

  const tools = await loadTools({
    folder: toolsFolder,
    data,
    log,
    shared: (id) => ({
      claude: claude.ask,
      effects: lab.effects,
      laws: lab.laws,
      home,
      repo: REPO,
      skills: () => listSkills(home),
      skill: () => {
        try {
          return fs.readFileSync(path.join(home, '.claude', 'skills', 'my-style', 'SKILL.md'), 'utf8');
        } catch {
          return '';
        }
      },
      theme: plainTheme,
      setTheme(next) {
        store.write('theme', cleanTheme(next));
        web.emit('_', 'theme', theme());
      },
      /** A key that only reaches this tool's phone routes, for things like an iPhone shortcut. */
      phoneKey: (name) => ({
        ...pairing.toolKey(id, name),
        url: lan.server ? `http://${lan.address}:${lan.port}/api/${id}` : null,
      }),
      /** Cancels a key this tool made. */
      forgetKey(keyId) {
        if (pairing.devices().some((d) => d.id === keyId && d.kind === 'key' && d.tool === id)) pairing.forget(keyId);
      },
      emit: (name, value) => web.emit(id, name, value),
      openUrl: open,
      /** Where the desk is on this PC. */
      url: () => `http://localhost:${pcPort}/`,
      log: (...parts) => log(`[${id}]`, ...parts),
      Problem,
    }),
  });

  const card = (t) => ({
    id: t.id,
    name: t.name,
    blurb: t.blurb,
    object: t.object,
    ready: t.ready,
    broken: Boolean(t.broken),
  });
  const base = {
    'GET /hello': () => ({ workshop: true }),
    'GET /state': () => ({
      tools: [...tools.values()].map(card),
      skills: listSkills(home).map(({ folder: _folder, ...s }) => s),
      theme: theme(),
      phones: phones(),
      working: Boolean(tools.get('night-shift')?.api?.working?.()),
    }),
    'GET /theme': theme,
    'DELETE /theme': () => {
      store.write('theme', {});
      web.emit('_', 'theme', theme());
      return theme();
    },
    'GET /claude': () => claude.status(),
    'GET /folder': () => ({ folder: data }),
    'GET /phones': phones,
    'POST /phones': async ({ body }) => {
      if (typeof body.keep === 'boolean') store.write('phones', { keep: body.keep });
      if (body.on === true) await phonesOn();
      if (body.on === false) phonesOff();
      return phones();
    },
    'POST /phones/code': async () => {
      await phonesOn();
      const { value, ends } = pairing.newCode();
      // After the #, so the code never shows up in a log.
      const url = `http://${lan.address}:${lan.port}/#${value}`;
      return { svg: qrSvg(url), url, ends };
    },
    'DELETE /phones/:id': ({ params }) => {
      pairing.forget(params.id);
      web.closeStreams(true);
      return phones();
    },
    'GET /me': ({ who }) => ({
      name: who.name ?? 'This PC',
      tools: [...tools.values()].filter((t) => t.ready && t.phonePage).map(card),
      theme: theme(),
    }),
  };

  const modules = path.join(REPO, 'node_modules');
  web = makeServer({
    log,
    pairing,
    tools,
    base,
    basePhone: ['GET /me', 'GET /theme'],
    web: path.join(HERE, 'web'),
    vendor: {
      '/vendor/three/': path.join(modules, 'three'),
      '/vendor/gsap/': path.join(modules, 'gsap'),
      '/fonts/inter/': path.join(modules, '@fontsource-variable', 'inter'),
      '/fonts/instrument/': path.join(modules, '@fontsource', 'instrument-serif'),
      '/fonts/bricolage/': path.join(modules, '@fontsource-variable', 'bricolage-grotesque'),
      '/fonts/space/': path.join(modules, '@fontsource-variable', 'space-grotesk'),
      '/fonts/fraunces/': path.join(modules, '@fontsource-variable', 'fraunces'),
      '/fonts/jetbrains/': path.join(modules, '@fontsource-variable', 'jetbrains-mono'),
      '/fonts/anton/': path.join(modules, '@fontsource', 'anton'),
    },
    hosts: (side) => (side === 'pc' ? [`localhost:${pcPort}`, `127.0.0.1:${pcPort}`] : [`${lan.address}:${lan.port}`]),
    emit: (...args) => web.emit(...args),
  });

  begin(web.handler('pc'));
  // Only when the person asked for it in Set up.
  if (phones().keep) await phonesOn().catch((err) => log('phones stayed off', err.message));

  return {
    url: `http://localhost:${pcPort}/`,
    port: pcPort,
    tools,
    async stop() {
      for (const t of tools.values()) await t.stop();
      phonesOff();
      web.closeStreams();
      server.close();
      server.closeAllConnections();
    },
  };
}

/** True when the thing already using the port is Workshop. */
async function alreadyRunning(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/_/hello`, { signal: AbortSignal.timeout(6000) });
    return (await res.json()).workshop === true;
  } catch {
    return false;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const port = Number(args[args.indexOf('--port') + 1]) || 4747;
  // The Windows app starts this file with a line back to it, and has its own window to show things in.
  const tell = process.send && ((message) => process.connected && process.send(message));
  const show = tell ? (url) => tell({ open: url }) : args.includes('--no-open') ? () => {} : openUrl;
  try {
    const app = await start({ port, ...(tell && { open: show }) });
    if (!tell)
      console.log(`\n  Workshop is open at ${app.url}\n  Keep this window open while you use it. Close it to stop.\n`);
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      app.stop().finally(() => process.exit(0));
    };
    // SIGHUP is what Windows sends when the window is closed. It allows a few seconds to finish.
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop);
    if (tell) {
      process.on('message', (message) => message === 'stop' && stop());
      process.on('disconnect', stop); // The app is gone, even if it crashed.
      tell({ ready: app.url });
    } else show(app.url);
  } catch (err) {
    if (err.code !== 'EADDRINUSE') throw err;
    const ours = await alreadyRunning(port);
    if (tell) {
      process.send({ busy: port, ours }, () => process.disconnect());
    } else if (ours) {
      console.log('\n  Workshop is already running. Opening it.\n');
      show(`http://localhost:${port}/`);
    } else {
      console.error(`\n  Another program is using port ${port}. Try: node workshop/server.mjs --port ${port + 10}\n`);
      process.exitCode = 1;
    }
  }
}
