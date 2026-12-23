/** The laptop's own software: a home screen where every tool and every Claude skill is an app. */
import { copy, h, mountTool, toast } from './app.js';
import { mountSetup } from './setup.js';

const LAST_LINE = 'Ask me what you need to put for each prompt and kit.';
const icon = (id) => `/web/desk/icon-${id}.png`;
const SETUP = { id: 'setup', name: 'Set up', blurb: 'Claude and your phones.', ready: true };

/** A steady colour and two letters for a skill, so each one is easy to find again. */
export function skillLook(skill) {
  let n = 0x811c9dc5;
  for (const c of skill.id) n = Math.imul(n ^ c.codePointAt(0), 0x01000193) >>> 0;
  const words = skill.name.split(/[\s_:-]+/).filter(Boolean);
  const letters = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
  return { hue: ((n >>> 8) % 18) * 20, letters };
}
const tile = (hue) => `oklch(0.52 0.12 ${hue})`;

const time = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// The home screen is drawn twice: here for the 3D screen, and as real buttons once you are close.
// Both use these numbers, in hundredths of the screen's width, so one turns into the other.
const GRID = { side: 6, top: 9.5, columns: 6, icon: 7.4, row: 13.6, name: 1.25 };

const loaded = new Map();
function image(url) {
  if (!loaded.has(url)) {
    const img = new Image();
    img.src = url;
    loaded.set(
      url,
      img.decode().then(
        () => img,
        () => null,
      ),
    );
  }
  return loaded.get(url);
}

export async function drawHome(canvas, { tools, skills, theme }) {
  const g = canvas.getContext('2d');
  const u = canvas.width / 100;
  g.fillStyle = theme.bg;
  g.fillRect(0, 0, canvas.width, canvas.height);
  // The same two glows as `.os` in index.css.
  for (const [x, y, r, strength] of [
    [0.85, 1.1, 0.85, 0.34],
    [0.1, -0.1, 0.6, 0.12],
  ]) {
    const glow = g.createRadialGradient(
      x * canvas.width,
      y * canvas.height,
      0,
      x * canvas.width,
      y * canvas.height,
      r * canvas.width,
    );
    glow.addColorStop(0, `color-mix(in srgb, ${theme.accent} ${strength * 100}%, transparent)`);
    glow.addColorStop(1, `color-mix(in srgb, ${theme.accent} 0%, transparent)`);
    g.fillStyle = glow;
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
  await document.fonts.load(`${2 * u}px ${theme.bodyFont}`).catch(() => {});
  g.fillStyle = theme.fg;
  g.textBaseline = 'middle';
  g.font = `600 ${1.35 * u}px ${theme.bodyFont}`;
  g.fillText('Workshop', 2.2 * u, 2.6 * u);
  g.textAlign = 'center';
  const apps = [...tools, SETUP, ...skills.map((s) => ({ ...s, skill: true, ready: true }))];
  const cell = (100 - GRID.side * 2) / GRID.columns;
  const pictures = await Promise.all(apps.map((a) => (a.skill ? null : image(icon(a.id)))));
  apps.slice(0, GRID.columns * 4).forEach((a, i) => {
    const x = (GRID.side + cell * ((i % GRID.columns) + 0.5)) * u;
    const y = (GRID.top + GRID.row * Math.floor(i / GRID.columns)) * u;
    const s = GRID.icon * u;
    g.globalAlpha = a.ready ? 1 : 0.4;
    if (a.skill) {
      const { hue, letters } = skillLook(a);
      g.fillStyle = tile(hue);
      g.beginPath();
      g.roundRect(x - s / 2, y, s, s, s * 0.24);
      g.fill();
      g.fillStyle = '#fff';
      g.font = `600 ${s * 0.36}px ${theme.bodyFont}`;
      g.fillText(letters, x, y + s * 0.52);
    } else if (pictures[i]) g.drawImage(pictures[i], x - s / 2, y, s, s);
    g.fillStyle = theme.fg;
    g.font = `500 ${GRID.name * u}px ${theme.bodyFont}`;
    let name = a.name;
    while (name.length > 4 && g.measureText(name).width > cell * u * 0.94) name = `${name.slice(0, -2).trimEnd()}…`;
    g.fillText(name, x, y + s + 1.7 * u);
    g.globalAlpha = 1;
  });
  g.textAlign = 'left';
}

/** One skill as an app: say what you want, and it writes the prompt that uses the skill. */
function skillApp(el, skill, openApp) {
  const box = h('textarea', {
    id: 'skill-want',
    placeholder: 'A page for my car photos with a slow scroll through each one',
  });
  const prompt = () => `Use the ${skill.name} skill.\n\n${box.value.trim()}`;
  const ready = () => {
    if (box.value.trim()) return true;
    toast('Say what you want first.');
    box.focus();
    return false;
  };
  el.append(
    h(
      'div',
      { class: 'stack os-skill' },
      skill.description && h('p', { class: 'muted' }, skill.description),
      h('div', { class: 'field' }, h('label', { for: 'skill-want' }, 'What do you want to make with it?'), box),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          { class: 'btn primary', type: 'button', onClick: () => ready() && copy(`${prompt()}\n\n${LAST_LINE}`) },
          'Copy the prompt',
        ),
        h(
          'button',
          {
            class: 'btn',
            type: 'button',
            onClick: () =>
              ready() &&
              openApp('night-shift', { title: box.value.trim().split('\n')[0].slice(0, 60), prompt: prompt() }),
          },
          'Give it to night shift',
        ),
      ),
      h(
        'p',
        { class: 'small muted' },
        'Paste the prompt into Claude Code, or let night shift build it while you sleep.',
      ),
    ),
  );
  box.focus();
}

/**
 * @param {HTMLElement} el
 * @param {{ tools: object[], skills: object[], onApp: (id: string | null) => void, onShut: () => void }} options
 */
export function makeLaptop(el, { tools, skills, onApp, onShut }) {
  let close = null;
  let from = null;
  const clock = h('span', { class: 'os-clock' }, time());
  const timer = setInterval(() => (clock.textContent = time()), 5000);
  const app = (a) =>
    h(
      'button',
      {
        class: 'os-app',
        type: 'button',
        disabled: !a.ready,
        value: a.key,
        title: a.blurb || a.description || '',
        onClick: () => onApp(a.key),
      },
      a.skill
        ? h(
            'span',
            { class: 'os-icon os-tile', style: { background: tile(skillLook(a).hue) }, 'aria-hidden': 'true' },
            skillLook(a).letters,
          )
        : h('img', { class: 'os-icon', src: icon(a.id), alt: '' }),
      h('span', { class: 'os-name' }, a.name),
    );
  const apps = [
    ...tools.map((t) => ({ ...t, key: t.id })),
    { ...SETUP, key: 'setup' },
    ...skills.map((s) => ({ ...s, key: `skill/${s.id}`, skill: true, ready: true })),
  ];
  const home = h(
    'div',
    { class: 'os-home' },
    h('div', { class: 'os-grid' }, apps.map(app)),
    !skills.length && h('p', { class: 'os-none' }, 'Claude skills you install on this PC show up here as apps.'),
  );
  const title = h('h2', { tabIndex: -1 });
  const body = h('div', { class: 'panel-body' });
  const win = h(
    'section',
    { class: 'os-window', hidden: true },
    h(
      'header',
      { class: 'os-title row apart' },
      title,
      h('button', { class: 'btn', type: 'button', onClick: () => onApp(null) }, 'All apps'),
    ),
    body,
  );
  el.replaceChildren(
    h(
      'div',
      { class: 'os-bar' },
      h('span', { class: 'os-brand' }, 'Workshop'),
      h(
        'span',
        { class: 'os-right' },
        clock,
        h('button', { class: 'os-shut', type: 'button', onClick: onShut }, 'Back to the desk'),
      ),
    ),
    home,
    win,
  );

  function shut() {
    close?.();
    close = null;
    win.hidden = true;
    home.inert = false;
  }
  return {
    /** Puts the software exactly over the 3D screen. */
    place(r) {
      Object.assign(el.style, {
        left: `${r.left}px`,
        top: `${r.top}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
      });
      el.hidden = false;
    },
    show(key, data) {
      const a = apps.find((x) => x.key === key && x.ready);
      shut();
      if (!a) {
        (from ? home.querySelector(`[value="${CSS.escape(from)}"]`) : home.querySelector('button:enabled'))?.focus({
          preventScroll: true,
        });
        from = null;
        return;
      }
      from = key;
      title.textContent = a.name;
      body.replaceChildren();
      win.hidden = false;
      win.scrollTop = 0;
      home.inert = true;
      if (a.skill) {
        skillApp(body, a, onApp);
        close = () => body.replaceChildren();
      } else {
        close = key === 'setup' ? mountSetup(body) : mountTool(body, a, { data, open: onApp });
        title.focus({ preventScroll: true });
      }
    },
    shut,
    hide() {
      shut();
      from = null;
      el.hidden = true;
    },
    stop: () => clearInterval(timer),
  };
}
