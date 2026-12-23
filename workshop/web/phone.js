import { applyTheme, call, h, mountTool, on } from './app.js';

const body = document.getElementById('body');
const tabs = document.getElementById('tabs');
let close = null;

try {
  const me = await call('_', 'GET /me');
  applyTheme(me.theme);
  on('_', 'theme', applyTheme);
  const open = (id, data) => {
    const tool = me.tools.find((t) => t.id === id) ?? me.tools[0];
    close?.();
    scrollTo(0, 0);
    history.replaceState(null, '', `#${tool.id}`);
    for (const b of tabs.children) b.toggleAttribute('aria-current', b.value === tool.id);
    close = mountTool(body, tool, { phone: true, data, open });
  };
  tabs.append(...me.tools.map((t) => h('button', { type: 'button', value: t.id, onClick: () => open(t.id) }, t.name)));
  if (me.tools.length) open(location.hash.slice(1));
  else body.append(h('p', {}, 'You’re paired. There are no phone tools yet.'));
} catch (err) {
  body.append(h('p', { class: 'bad' }, err.message));
}
