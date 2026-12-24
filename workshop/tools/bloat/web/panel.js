/** Bloat finder's panel: look, tick, remove. Nothing is ticked for you, and nothing goes without a yes. */

const GROUPS = [
  ['go', 'You can probably remove these', 'Most people never miss them.'],
  ['ask', 'Keep these only if you use them', 'They’re fine, but not everyone needs them.'],
  ['unknown', 'Workshop doesn’t know these', 'You probably put most of them here yourself.'],
];
const DAY = 86_400_000;
const size = (n) =>
  n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1024 ** 2))} MB`;
const count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const date = (iso) =>
  new Date(iso).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    ...(new Date(iso).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
  });

export function mount(el, app) {
  const { h } = app;
  let s = null;
  let gone = false;
  const ticked = new Set();
  /** Long lists that were opened stay open when the screen is drawn again. */
  const unfolded = new Set();

  const btn = (label, fn, kind = '', more = {}) => {
    const b = h('button', { type: 'button', class: `btn ${kind}`, ...more }, label);
    b.addEventListener('click', async () => {
      if (b.getAttribute('aria-disabled') === 'true') return;
      b.setAttribute('aria-disabled', 'true');
      try {
        await fn();
      } catch (err) {
        app.toast(err.message);
      } finally {
        b.removeAttribute('aria-disabled');
      }
    });
    return b;
  };

  const root = h('div', { class: 'bloat stack loose' });
  // Outside the part that is drawn again, so a screen reader hears what changed.
  const news = h('p', { class: 'bloat-news', role: 'status' });
  const bar = h('div', { class: 'bloat-bar', hidden: true });
  el.append(h('div', { class: 'bloat-all' }, news, root, bar));

  const free = () => !s.looking && (!s.job || s.job.over);
  const set = (next) => {
    if (gone) return;
    s = next;
    for (const id of [...ticked]) if (!s.items.some((i) => i.id === id && !i.locked && !i.mine)) ticked.delete(id);
    draw();
  };
  const post = async (route, body) => set(await app.api(`POST ${route}`, body));
  const settings = (page, label) => btn(label, () => app.api('POST /page', { page }), 'quiet bloat-inline');

  // ---- one program ----

  function facts(i) {
    const old = i.last && Date.now() - Date.parse(i.last) > 180 * DAY;
    return [
      i.bytes > 0 && h('span', {}, size(i.bytes)),
      i.last &&
        h('span', { class: old ? 'bloat-old' : '' }, `${old ? 'Not opened since' : 'Last opened'} ${date(i.last)}`),
      i.starts && h('span', {}, 'Starts with Windows'),
      i.memory > 30 * 1024 ** 2 && h('span', {}, `Using ${size(i.memory)} of memory now`),
    ];
  }
  function row(i, plain = false) {
    const box = h('input', {
      type: 'checkbox',
      id: `bloat-${i.id}`,
      checked: ticked.has(i.id),
      disabled: !free(),
      onChange: () => {
        if (box.checked) ticked.add(i.id);
        else ticked.delete(i.id);
        drawBar();
      },
    });
    return h(
      'li',
      { class: plain ? 'bloat-row is-plain' : 'bloat-row' },
      !plain && box,
      h(
        plain ? 'div' : 'label',
        { class: 'bloat-words', ...(!plain && { htmlFor: box.id }) },
        h('span', { class: 'bloat-name' }, i.name, i.maker && h('span', { class: 'small muted' }, i.maker)),
        i.what && h('span', { class: 'bloat-what' }, i.what, i.claude && h('span', { class: 'chip' }, 'Claude says')),
        h('span', { class: 'bloat-facts small muted' }, facts(i)),
      ),
      !plain &&
        btn('I use this', () => post('/mine', { id: i.id, on: true }), 'quiet bloat-tiny', {
          'aria-label': `I use ${i.name}, leave it out`,
        }),
    );
  }
  /** Biggest reasons first: long unopened, then big. */
  const weight = (i) =>
    (i.last ? Math.min(1000, (Date.now() - Date.parse(i.last)) / DAY) : 200) + i.bytes / 1024 ** 2 / 4;

  function group([id, title, line]) {
    const list = s.items.filter((i) => i.say === id && !i.mine).sort((a, b) => weight(b) - weight(a));
    if (!list.length) return null;
    const most = unfolded.has(id) ? Infinity : 12;
    const all = list.every((i) => ticked.has(i.id));
    return h(
      'section',
      { class: 'stack' },
      h(
        'div',
        { class: 'row apart' },
        h('div', {}, h('h3', {}, title), h('p', { class: 'small muted' }, line)),
        id === 'go' &&
          list.length > 1 &&
          free() &&
          btn(all ? 'Untick all' : `Tick all ${list.length}`, () => {
            for (const i of list)
              if (all) ticked.delete(i.id);
              else ticked.add(i.id);
            draw();
          }),
        id === 'unknown' &&
          h(
            'div',
            { class: 'bloat-claude' },
            s.explaining
              ? h('p', { class: 'muted busy' }, 'Claude is reading the names…')
              : btn('Ask Claude what they are', () => post('/explain')),
            h('p', { class: 'small muted' }, 'Sends only their names and makers.'),
          ),
      ),
      h(
        'ul',
        { class: 'bloat-list' },
        list.slice(0, most).map((i) => row(i)),
      ),
      list.length > most &&
        h(
          'div',
          {},
          btn(`Show ${list.length - most} more`, () => (unfolded.add(id), draw()), ''),
        ),
    );
  }
  const fold = (id, title, ...inside) =>
    h(
      'details',
      {
        class: 'bloat-fold',
        open: unfolded.has(id),
        onToggle: (e) => (e.target.open ? unfolded.add(id) : unfolded.delete(id)),
      },
      h('summary', {}, title),
      h('div', { class: 'stack' }, inside),
    );

  // ---- what starts with Windows ----

  function starting() {
    if (!s.startup.length) return null;
    const on = s.startup.filter((x) => x.on).length;
    return h(
      'section',
      { class: 'stack' },
      h(
        'div',
        {},
        h('h3', {}, 'Starts with Windows'),
        h(
          'p',
          { class: 'small muted' },
          `${on === 1 ? '1 program opens by itself' : `${on} programs open by themselves`} when you turn on the PC. Turning one off doesn’t remove it.`,
        ),
      ),
      h(
        'ul',
        { class: 'bloat-list' },
        s.startup.map((x) =>
          h(
            'li',
            { class: 'bloat-row is-plain' },
            h(
              'div',
              { class: 'bloat-words' },
              h(
                'span',
                { class: 'bloat-name' },
                x.of || x.name,
                x.of && x.of !== x.name && h('span', { class: 'small muted' }, x.name),
              ),
              x.what && h('span', { class: 'bloat-what' }, x.what),
            ),
            x.say === 'stay'
              ? h('span', { class: 'small muted' }, x.on ? 'Leave it on' : 'Off')
              : x.ours
                ? h(
                    'label',
                    { class: 'bloat-switch' },
                    h('input', {
                      type: 'checkbox',
                      role: 'switch',
                      checked: x.on,
                      disabled: !free(),
                      'aria-label': `${x.of || x.name} starts with Windows`,
                      onChange: (e) =>
                        post('/startup', { id: x.id, on: e.target.checked }).catch((err) => {
                          e.target.checked = x.on;
                          app.toast(err.message);
                        }),
                    }),
                    h('span', { 'aria-hidden': 'true' }, x.on ? 'On' : 'Off'),
                  )
                : settings('startup', x.on ? 'On, change in Windows' : 'Off, change in Windows'),
          ),
        ),
      ),
    );
  }

  // ---- while it's removing ----

  const STATES = {
    waiting: ['Waiting', 'muted'],
    working: ['Removing…', ''],
    yours: ['Its own window is open. Follow the steps there.', ''],
    closing: ['Checking that it’s gone…', ''],
    done: ['Removed', 'good'],
    gone: ['Was already gone', 'good'],
    no: ['', 'bad'],
  };
  function removing() {
    const { rows, over } = s.job;
    const done = rows.filter((r) => ['done', 'gone'].includes(r.state));
    const freed = done.reduce((sum, r) => sum + r.bytes, 0);
    return h(
      'section',
      { class: 'card stack' },
      h(
        'h3',
        {},
        !over
          ? `Removing ${Math.min(rows.length, rows.filter((r) => ['done', 'gone', 'no'].includes(r.state)).length + 1)} of ${rows.length}`
          : done.length
            ? `Removed ${count(done.length, 'program')}${freed ? `, about ${size(freed)}` : ''}`
            : 'Nothing was removed',
      ),
      h(
        'ul',
        { class: 'bloat-steps' },
        rows.map((r) => {
          const [words, tone] = STATES[r.state];
          const now = ['working', 'yours', 'closing'].includes(r.state);
          return h(
            'li',
            { class: now ? 'is-now' : '' },
            h('b', {}, r.name),
            h('span', { class: `${tone} ${now ? 'busy' : ''}` }, words || r.why),
            ['yours', 'closing'].includes(r.state) &&
              h(
                'span',
                { class: 'small muted' },
                'Windows may ask for permission first. That question can hide behind other windows. ',
                btn('Stop waiting for this one', () => app.api('POST /skip'), 'quiet bloat-inline'),
              ),
          );
        }),
      ),
      over && rows.some((r) => r.state === 'no') && h('p', {}, settings('apps', 'Open the list in Windows settings')),
    );
  }

  // ---- the whole screen ----

  function drawBar() {
    const list = s.items.filter((i) => ticked.has(i.id));
    bar.hidden = !list.length || !free();
    if (bar.hidden) return;
    const bytes = list.reduce((sum, i) => sum + i.bytes, 0);
    bar.replaceChildren(
      h('span', {}, `${count(list.length, 'program')} ticked${bytes ? `, ${size(bytes)}` : ''}`),
      h(
        'span',
        { class: 'row' },
        btn('Untick', () => (ticked.clear(), draw()), 'quiet'),
        btn('Remove them', remove, 'primary'),
      ),
    );
  }
  async function remove() {
    const list = s.items.filter((i) => ticked.has(i.id));
    const programs = list.filter((i) => i.kind === 'program').length;
    const names = list.slice(0, 8).map((i) => i.name);
    const yes = await app.confirm({
      title: `Remove ${count(list.length, 'program')}?`,
      text: `${names.join(', ')}${list.length > 8 ? ` and ${list.length - 8} more` : ''}. ${
        programs
          ? `${programs === list.length ? 'Each one opens its own uninstaller' : programs === 1 ? '1 of them opens its own uninstaller' : `${programs} of them open their own uninstallers`}, and Windows may ask for permission.`
          : 'You can get Store apps back from the Microsoft Store.'
      } Things saved inside a program can go with it.`,
      yes: 'Remove',
    });
    if (!yes) return;
    const ids = list.map((i) => i.id);
    ticked.clear();
    await post('/remove', { ids });
    root.querySelector('.card')?.scrollIntoView({ block: 'nearest', behavior: app.reduced ? 'auto' : 'smooth' });
  }

  function draw() {
    if (!s || gone) return;
    const go = s.items.filter((i) => i.say === 'go' && !i.mine);
    const bytes = go.reduce((sum, i) => sum + i.bytes, 0);
    const locked = s.items.filter((i) => i.say === 'stay' && !i.mine);
    const mine = s.items.filter((i) => i.mine);
    const focus = root.contains(document.activeElement) ? document.activeElement.id : '';
    news.textContent = s.looking ? 'Looking at your programs…' : s.job && !s.job.over ? 'Removing…' : '';
    if (!s.windows)
      return root.replaceChildren(
        h('h2', {}, 'Bloat finder'),
        h('p', {}, 'This tool looks at Windows programs, so it only works on a Windows PC.'),
      );
    root.replaceChildren(
      ...[
        h(
          'header',
          { class: 'stack' },
          h(
            'h2',
            {},
            !s.at
              ? 'What’s on this PC that you don’t need?'
              : go.length
                ? `${count(go.length, 'program')} you probably don’t need`
                : 'Nothing here looks like bloat',
          ),
          h(
            'p',
            { class: 'muted' },
            !s.at
              ? 'Workshop reads the list of installed programs and tells you what each one is. Looking changes nothing. You tick what should go.'
              : go.length && bytes
                ? `Together they take ${size(bytes)}. Nothing goes until you tick it and say yes.`
                : 'Nothing goes until you tick it and say yes.',
          ),
          h(
            'div',
            { class: 'row' },
            s.looking
              ? h(
                  'p',
                  { class: 'busy' },
                  s.at && s.items.length ? 'Adding up the sizes…' : 'Looking. This takes up to a minute…',
                )
              : free() && btn(s.at ? 'Look again' : 'Look at my programs', () => post('/look'), s.at ? '' : 'primary'),
            s.at && !s.looking && h('span', { class: 'small muted' }, `Last look: ${date(s.at)}`),
          ),
        ),
        s.job && removing(),
        ...GROUPS.map(group),
        s.at && starting(),
        s.at &&
          h(
            'section',
            { class: 'stack' },
            mine.length > 0 &&
              fold(
                'mine',
                `You use these (${mine.length})`,
                h(
                  'ul',
                  { class: 'bloat-steps' },
                  mine.map((i) =>
                    h(
                      'li',
                      {},
                      h('b', {}, i.name),
                      btn(
                        'Put it back in the list',
                        () => post('/mine', { id: i.id, on: false }),
                        'quiet bloat-inline',
                      ),
                    ),
                  ),
                ),
              ),
            locked.length > 0 &&
              fold(
                'stay',
                `Leave these alone (${locked.length})`,
                h('p', { class: 'small muted' }, 'Windows, your hardware or other programs need them.'),
                h(
                  'ul',
                  { class: 'bloat-list' },
                  locked.map((i) => row(i, true)),
                ),
              ),
            s.removed.length > 0 &&
              fold(
                'removed',
                `Removed with Workshop (${s.removed.length})`,
                h(
                  'p',
                  { class: 'small muted' },
                  'Store apps come back from the Microsoft Store. For the others, use the maker’s own website.',
                ),
                h(
                  'ul',
                  { class: 'bloat-steps' },
                  s.removed.map((r, n) =>
                    h(
                      'li',
                      {},
                      h('b', {}, r.name),
                      h('span', { class: 'small muted' }, date(r.at)),
                      r.store && btn('Get it back', () => app.api('POST /page', { back: n }), 'quiet bloat-inline'),
                    ),
                  ),
                ),
              ),
          ),
      ].filter(Boolean),
    );
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
    drawBar();
  }

  root.append(h('p', { class: 'muted busy' }, 'Opening…'));
  const off = app.on('state', set);
  app.api('GET /state').then(set, (err) => !gone && root.replaceChildren(h('p', { class: 'bad' }, err.message)));
  return {
    destroy() {
      gone = true;
      off();
    },
  };
}
