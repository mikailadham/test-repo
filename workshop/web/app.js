/** What every page and tool uses: calling the server, live updates, messages and the theme. */

/** Makes an element: `h('p', { class: 'muted' }, 'Hello')`. Text is always text, never HTML. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') Object.assign(el.style, v);
    else if (k in el && !k.includes('-') && k !== 'list' && k !== 'form') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

/** Swaps what's inside an element, leaving out anything that is false or missing. */
export function fill(el, ...children) {
  el.replaceChildren(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
}

/** Calls a route: `call('reels', 'POST /items', body)`. A Blob or File is sent as it is. */
export async function call(tool, route, body) {
  const [method, at] = route.split(' ');
  const init = { method };
  if (method !== 'GET') {
    const raw = body instanceof Blob;
    init.headers = {
      'X-Workshop': '1',
      'Content-Type': raw ? body.type || 'application/octet-stream' : 'application/json',
    };
    init.body = raw ? body : JSON.stringify(body ?? {});
  }
  let res;
  try {
    res = await fetch(`/api/${tool}${at}`, init);
  } catch {
    throw new Error('Workshop isn’t answering. Check that its window is still open on your PC.');
  }
  const value = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(value.error ?? 'Something went wrong. Try again.');
  return value;
}

const listeners = new Set();
let source = null;
/** Hears what a tool emits. Returns a function that stops listening. */
export function on(tool, name, fn) {
  if (!source) {
    source = new EventSource('/events');
    source.onmessage = (e) => {
      const m = JSON.parse(e.data);
      for (const l of [...listeners]) if (l.tool === m.tool && l.name === m.name) l.fn(m.data);
    };
  }
  const entry = { tool, name, fn };
  listeners.add(entry);
  return () => listeners.delete(entry);
}

let toasts = null;
export function toast(text) {
  if (!toasts) {
    toasts = h('div', { class: 'toasts', role: 'status' });
    document.body.append(toasts);
  }
  const el = h('div', { class: 'toast' }, text);
  toasts.append(el);
  setTimeout(() => el.remove(), Math.max(3000, text.length * 70));
}

/** Copies text. Phones reach Workshop over plain http, where the usual way is switched off. */
export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied.');
    return true;
  } catch {
    const box = h('textarea', { value: text, readOnly: true, style: { position: 'fixed', opacity: '0', inset: '0' } });
    document.body.append(box);
    box.select();
    box.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    box.remove();
    toast(ok ? 'Copied.' : 'Couldn’t copy. Select the text and copy it yourself.');
    return ok;
  }
}

/** Asks before doing something. Resolves to true or false. */
export function confirm({ title, text, yes = 'Yes', no = 'Cancel' }) {
  return new Promise((resolve) => {
    const dialog = h(
      'dialog',
      { class: 'ask', onClose: () => (resolve(dialog.returnValue === 'yes'), dialog.remove()) },
      h(
        'div',
        { class: 'stack' },
        h('h3', {}, title),
        text && h('p', { class: 'muted' }, text),
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'btn primary', type: 'button', onClick: () => dialog.close('yes') }, yes),
          h('button', { class: 'btn', type: 'button', onClick: () => dialog.close('no') }, no),
        ),
      ),
    );
    document.body.append(dialog);
    dialog.showModal();
  });
}

const motion = matchMedia('(prefers-reduced-motion: reduce)');
export const reduced = () => motion.matches;

export function applyTheme(t) {
  const root = document.documentElement.style;
  for (const k of ['bg', 'raised', 'fg', 'muted', 'line', 'accent']) root.setProperty(`--${k}`, t[k]);
  root.setProperty('--on-accent', t.onAccent);
  root.setProperty('--radius', `${t.radius}px`);
  root.setProperty('--font-body', t.bodyFont);
  root.setProperty('--font-display', t.displayFont);
  root.setProperty('--quick', `${Math.round(180 / t.speed)}ms`);
  root.setProperty('--slow', `${Math.round(420 / t.speed)}ms`);
  root.setProperty('--ease', `cubic-bezier(0.2, ${(0.85 + t.bounce * 0.7).toFixed(2)}, 0.3, 1)`);
  root.colorScheme = t.scheme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.bg);
  dispatchEvent(new CustomEvent('workshop-theme', { detail: t }));
}

/**
 * Shows a tool in `el`. Returns a function that takes it away again.
 * @param {{ id: string, name: string }} tool
 * @param {{ phone?: boolean, data?: unknown, open?: (id: string, data?: unknown) => void }} options
 */
export function mountTool(el, tool, { phone = false, data, open = () => {} } = {}) {
  let made = null;
  let gone = false;
  const stops = [];
  const app = {
    data,
    phone,
    h,
    toast,
    copy,
    confirm,
    open,
    get reduced() {
      return reduced();
    },
    api: (route, body) => call(tool.id, route, body),
    file: (name) => `/files/${tool.id}/${name.split('/').map(encodeURIComponent).join('/')}`,
    on(name, fn) {
      const stop = on(tool.id, name, fn);
      stops.push(stop);
      return stop;
    },
  };
  const css = `/tools/${tool.id}/web/panel.css`;
  if (!document.querySelector(`link[href="${css}"]`)) document.head.append(h('link', { rel: 'stylesheet', href: css }));
  el.replaceChildren(h('p', { class: 'muted busy' }, 'Opening…'));
  import(`/tools/${tool.id}/web/${phone ? 'phone' : 'panel'}.js`)
    .then((m) => {
      if (gone) return;
      el.replaceChildren();
      made = m.mount(el, app);
    })
    .catch((err) => {
      console.error(err);
      if (!gone) el.replaceChildren(h('p', { class: 'bad' }, `${tool.name} couldn’t open. Close it and try again.`));
    });
  return () => {
    gone = true;
    stops.forEach((s) => s());
    made?.destroy?.();
    el.replaceChildren();
  };
}
