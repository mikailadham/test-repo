import { applyTheme, call, fill, h, mountTool, on, toast } from './app.js';
import { makeLaptop } from './laptop.js';
import { mountSetup } from './setup.js';

const $ = (id) => document.getElementById(id);
const panel = $('panel');
const list = $('list');
const SETUP = { id: 'setup', name: 'Set up', blurb: 'Claude and your phones.', ready: true };

let state = null;
let desk = null;
let laptop = null;
let close = null;
let from = null;
let shown = '';
let handed = null; // What one tool passed to the next. Kept out of the address.
let working = false; // Night shift has a job running.

const find = (id) => (id === 'setup' ? SETUP : state.tools.find((t) => t.id === id && t.ready));
const keep = {
  get: () => {
    try {
      return localStorage.getItem('workshop-view');
    } catch {
      return null;
    }
  },
  set: (v) => {
    try {
      localStorage.setItem('workshop-view', v);
    } catch {
      // Private window. The choice lasts until it closes.
    }
  },
};

/** Goes to a place: `''` is the desk, `ramble` opens a tool, `laptop/ramble` opens it on the laptop. */
function go(where, data) {
  handed = data;
  if (location.hash.slice(1) !== where) history.pushState(null, '', where ? `#${where}` : location.pathname);
  show(where);
}

function closePanel() {
  close?.();
  close = null;
  panel.hidden = true;
}

function show(where) {
  const data = handed;
  handed = null;
  const [first, ...rest] = where.split('/');
  const onLaptop = first === 'laptop';
  const wasLaptop = shown.startsWith('laptop');
  const tool = onLaptop ? null : find(first);
  if (!onLaptop && !tool) where = '';
  if (!shown && where) from = document.activeElement;

  if (!onLaptop && wasLaptop) laptop.hide();
  if (!tool) closePanel();
  $('corner').inert = list.inert = Boolean(where);
  $('desk').inert = Boolean(where);
  const night = working || first === 'night-shift' || rest[0] === 'night-shift';
  desk?.setNight(night);

  if (onLaptop) {
    const app = rest.join('/') || null;
    if (wasLaptop) laptop.show(app, data);
    else {
      const full = { left: 0, top: 0, width: innerWidth, height: innerHeight };
      const arrive = (r) => {
        if (!shown.startsWith('laptop')) return;
        const fresh = $('laptop').hidden;
        laptop.place(r);
        if (fresh) laptop.show(shown.split('/').slice(1).join('/') || null, data);
      };
      if (desk && !document.body.classList.contains('as-list')) desk.laptop(arrive);
      else queueMicrotask(() => arrive(full));
    }
  } else if (tool) {
    close?.();
    $('panel-title').textContent = tool.name;
    panel.hidden = false;
    panel.scrollTop = 0;
    const body = $('panel-body');
    close = tool.id === 'setup' ? mountSetup(body) : mountTool(body, tool, { data, open: (id, d) => go(id, d) });
    $('panel-title').focus({ preventScroll: true });
    desk?.focus(tool.id, () => (panel.offsetWidth < innerWidth * 0.85 ? panel.offsetWidth / innerWidth : 0));
  } else {
    desk?.home();
    const back = from?.isConnected && from !== document.body ? from : null;
    back?.focus({ preventScroll: true });
    from = null;
  }
  shown = where;
}

function drawList() {
  const card = (t) =>
    h(
      'li',
      {},
      h(
        'button',
        { class: 'card', type: 'button', disabled: !t.ready, onClick: () => go(t.id) },
        t.id !== 'laptop' && h('img', { src: `/web/desk/icon-${t.id}.png`, alt: '', width: 72, height: 72 }),
        h('h3', {}, t.name),
        h(
          'span',
          { class: 'muted small' },
          t.ready ? t.blurb : t.broken ? 'This one didn’t start. Close Workshop and open it again.' : 'Not built yet.',
        ),
      ),
    );
  fill(list, h('h1', {}, 'Workshop'), h('ul', {}, state.tools.map(card), card(SETUP)));
}

function setView(asList) {
  document.body.classList.toggle('as-list', asList);
  $('view').textContent = asList ? 'Show the desk' : 'Show as a list';
}

async function startDesk() {
  try {
    const { makeDesk } = await import('./desk.js');
    desk = await makeDesk($('desk'), {
      tools: state.tools,
      skills: state.skills,
      theme: state.theme,
      onOpen: (id) => go(id),
    });
    $('desk').addEventListener('desk-lost', () => {
      setView(true);
      toast('The 3D desk stopped, so here is the list. Refresh to bring it back.');
    });
    document.body.classList.add('desk-ready');
  } catch (err) {
    console.warn('The 3D desk could not start', err);
    desk = null;
    setView(true);
    $('view').hidden = true;
  }
}

$('panel-close').addEventListener('click', () => go(''));
$('setup').addEventListener('click', () => go('setup'));
$('view').addEventListener('click', async () => {
  const asList = !document.body.classList.contains('as-list');
  keep.set(asList ? 'list' : 'desk');
  setView(asList);
  if (!asList && !desk) await startDesk();
});
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || !shown || document.querySelector('dialog[open]')) return;
  // Out of an app first, then away from the laptop.
  go(shown.startsWith('laptop/') ? 'laptop' : '');
});
addEventListener('popstate', () => show(location.hash.slice(1)));
addEventListener('resize', () => {
  if (shown.startsWith('laptop') && (!desk || document.body.classList.contains('as-list')))
    laptop.place({ left: 0, top: 0, width: innerWidth, height: innerHeight });
});

try {
  state = await call('_', 'GET /state');
  applyTheme(state.theme);
  working = state.working;
  drawList();
  laptop = makeLaptop($('laptop'), {
    tools: state.tools,
    skills: state.skills,
    onApp: (id, data) => go(id ? `laptop/${id}` : 'laptop', data),
    onShut: () => go(''),
  });
  on('_', 'theme', (t) => (applyTheme(t), desk?.setTheme(t)));
  on('night-shift', 'working', (d) => {
    working = Boolean(d?.on);
    desk?.setNight(working || /(^|\/)night-shift$/.test(shown));
  });
  setView(keep.get() === 'list');
  if (!document.body.classList.contains('as-list')) await startDesk();
  desk?.setNight(working);
  if (location.hash) show(location.hash.slice(1));
  call('_', 'GET /claude').then(
    (c) => {
      if (c.signedIn) return;
      $('setup').classList.add('primary');
      $('setup').textContent = 'Set up Claude first';
    },
    () => {},
  );
} catch (err) {
  document.body.classList.add('as-list');
  fill(list, h('h1', {}, 'Workshop'), h('p', { class: 'bad' }, err.message));
}
