/**
 * Workshop as a Windows app: one window around the same server that start.bat runs.
 *
 * The server runs in its own copy of Node, which comes with the app, so nobody has to install Node. It
 * tells this file when it's ready and what to open. The page gets no extra powers from being in an app.
 */
const { app, BrowserWindow, Menu, desktopCapturer, dialog, nativeTheme, screen, session, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const windows = process.platform === 'win32';
const home = process.env.WORKSHOP_HOME || os.homedir();
const data =
  process.env.WORKSHOP_DATA ||
  (windows ? path.join(home, 'AppData', 'Local', 'Workshop') : path.join(home, '.workshop'));
// The window's own cache stays with everything else, so there is one folder to know about.
app.setPath('userData', path.join(data, '_window'));

// In the installed app these sit next to app.asar. While working on it, they are in the project.
const inside = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', '..');
const SERVER = path.join(inside, 'workshop', 'server.mjs');
const NODE = app.isPackaged ? path.join(inside, windows ? 'node.exe' : 'node') : process.env.WORKSHOP_NODE || 'node';
const GUIDE = path.join(inside, 'workshop', 'guide', 'workshop-guide.pdf');
const PORTS = [4747, 4757, 4767, 4777];

let win = null;
let server = null; // The running server, or null when we are only showing one that start.bat runs.
let url = null;
let leaving = false;
const lines = []; // The last things the server said, in case it stops.

const log = (text) => {
  lines.push(...String(text).split(/\r?\n/).filter(Boolean));
  lines.splice(0, lines.length - 60);
};

/** Starts the server on the first port that's free. Resolves to its address. */
async function startServer() {
  for (const port of PORTS) {
    const got = await new Promise((resolve, reject) => {
      const env = { ...process.env };
      for (const name of Object.keys(env)) if (/^(ELECTRON|CHROME)_/i.test(name)) delete env[name];
      const child = spawn(NODE, [SERVER, '--port', String(port)], {
        cwd: home,
        env,
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        windowsHide: true,
      });
      child.stdout.on('data', log);
      child.stderr.on('data', log);
      child.on('error', reject);
      child.on('message', (m) => {
        if (m.ready) {
          server = child;
          resolve({ url: m.ready });
        } else if (m.busy) resolve(m.ours ? { url: `http://localhost:${port}/` } : { busy: true });
        else if (m.open) open(m.open);
      });
      child.on('exit', (code) => {
        if (server === child) {
          server = null;
          stopped();
        } else reject(new Error(`The server stopped (${code}).`));
      });
    });
    if (got.url) return got.url;
  }
  throw new Error('Other programs are using every port Workshop can use.');
}

/** Ends the server, giving it time to put things away. */
function stopServer() {
  const child = server;
  server = null;
  if (!child || child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const late = setTimeout(() => child.kill(), 8000);
    child.once('exit', () => {
      clearTimeout(late);
      resolve();
    });
    if (child.connected) child.send('stop');
    else child.kill();
  });
}

const ours = (address) => {
  try {
    return new URL(address).origin === new URL(url).origin;
  } catch {
    return false;
  }
};

/** Our own pages show in the window. Everything else goes to the usual browser. */
function open(address) {
  if (ours(address)) {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    const { hash } = new URL(address);
    if (hash) win.webContents.executeJavaScript(`location.hash = ${JSON.stringify(hash)}`).catch(() => {});
  } else if (/^https?:\/\//i.test(address)) shell.openExternal(address);
}

function makeWindow() {
  const area = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1440, area.width),
    height: Math.min(940, area.height),
    minWidth: 380,
    minHeight: 560,
    show: false,
    backgroundColor: '#0f0f0d',
    title: 'Workshop',
    icon: windows ? undefined : path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  win.once('ready-to-show', () => {
    if (area.width < 1500) win.maximize();
    win.show();
  });
  win.on('page-title-updated', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url: to }) => {
    open(to);
    return { action: 'deny' };
  });
  for (const name of ['will-navigate', 'will-redirect'])
    win.webContents.on(name, (e) => {
      if (ours(e.url)) return;
      e.preventDefault();
      if (name === 'will-navigate') open(e.url);
    });
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  win.webContents.on('render-process-gone', (_e, { reason }) => reason !== 'clean-exit' && !leaving && win.reload());
  win.on('close', (e) => {
    if (leaving) return;
    e.preventDefault();
    leave();
  });
  win.on('closed', () => (win = null));
  // Windows is shutting down or signing out, so there is no time to ask.
  win.on('session-end', () => {
    leaving = true;
    stopServer();
  });
}

async function nightShiftIsOn() {
  try {
    const res = await fetch(`${url}api/_/state`, { signal: AbortSignal.timeout(2000) });
    return (await res.json()).working === true;
  } catch {
    return false;
  }
}

let asking = false;
async function leave() {
  if (asking || leaving) return;
  asking = true;
  if (server && (await nightShiftIsOn())) {
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      title: 'Workshop',
      message: 'Night shift is still working.',
      detail: 'Closing Workshop stops the job it’s on. What it has done so far is kept.',
      buttons: ['Keep it going', 'Stop it and close'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (response === 0) {
      asking = false;
      win?.minimize();
      return;
    }
  }
  leaving = true;
  win?.hide();
  await stopServer();
  app.exit(0);
}

/** The server ended by itself. */
async function stopped() {
  if (leaving) return;
  const { response } = await dialog.showMessageBox({
    type: 'error',
    title: 'Workshop',
    message: 'Workshop stopped by itself.',
    detail: `Your things are safe.\n\n${lines.slice(-6).join('\n')}`.trim(),
    buttons: ['Start it again', 'Close'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (response === 1) {
    leaving = true;
    return app.exit(1);
  }
  app.relaunch();
  app.exit(0);
}

function makeMenu() {
  const guide = fs.existsSync(GUIDE)
    ? [{ label: 'Guide', accelerator: 'F1', click: () => shell.openPath(GUIDE) }, { type: 'separator' }]
    : [];
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: 'Edit', submenu: ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'].map((role) => ({ role })) },
      {
        label: 'View',
        submenu: ['reload', 'zoomIn', 'zoomOut', 'resetZoom', 'togglefullscreen'].map((role) => ({ role })),
      },
      {
        label: 'Help',
        submenu: [
          ...guide,
          { label: 'Open the folder with my things', click: () => shell.openPath(data) },
          { label: `Workshop ${app.getVersion()}`, enabled: false },
        ],
      },
    ]),
  );
}

/** Only what the pages use, and only for our own pages. */
function lockDown() {
  const may = new Set(['clipboard-sanitized-write', 'clipboard-read', 'fullscreen', 'display-capture', 'media']);
  const s = session.defaultSession;
  s.setPermissionRequestHandler((contents, permission, done, details) =>
    done(may.has(permission) && ours(details.requestingUrl ?? contents.getURL())),
  );
  s.setPermissionCheckHandler((_c, permission, origin) => may.has(permission) && ours(origin));
  // Saves without asking, since the pages say "Saved to your downloads", then shows where it went.
  s.on('will-download', (_e, item) => {
    const { name, ext } = path.parse(item.getFilename());
    let file = path.join(app.getPath('downloads'), name + ext);
    for (let n = 1; fs.existsSync(file); n++) file = path.join(app.getPath('downloads'), `${name} (${n})${ext}`);
    item.setSavePath(file);
    item.once('done', (_done, state) => state === 'completed' && shell.showItemInFolder(file));
  });
  // The bug button's spare way to take a picture. The window steps aside so it isn't in it.
  s.setDisplayMediaRequestHandler(async (_request, done) => {
    try {
      win.minimize();
      await new Promise((r) => setTimeout(r, 600));
      const [first] = await desktopCapturer.getSources({ types: ['screen'] });
      setTimeout(() => win?.restore(), 1200);
      done(first ? { video: first } : {});
    } catch {
      win?.restore();
      done({});
    }
  });
}

if (!app.requestSingleInstanceLock()) app.exit(0);
else {
  app.setAppUserModelId('com.workshop.desk');
  nativeTheme.themeSource = 'dark';
  app.on('second-instance', () => url && open(url));
  app.on('before-quit', (e) => {
    if (leaving) return;
    e.preventDefault();
    leave();
  });
  app.whenReady().then(async () => {
    try {
      lockDown();
      makeMenu();
      url = await startServer();
      makeWindow();
      await win.loadURL(url);
    } catch (err) {
      leaving = true;
      dialog.showErrorBox('Workshop couldn’t start', `${err.message}\n\n${lines.slice(-8).join('\n')}`.trim());
      await stopServer();
      app.exit(1);
    }
  });
}
