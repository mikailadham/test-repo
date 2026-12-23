/** Skill pack's panel: pick skills, clear up anything private, and make one page to send. */

const STATES = {
  ready: 'Ready',
  ask: 'One question',
  look: 'Needs a look',
  no: 'Can’t be shared',
};
const size = (n) =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

export function mount(el, app) {
  const { h } = app;
  let skills = [];
  let last = null;
  let making = false;
  const picked = new Set();
  /** Details of the skills that are open, by id. */
  const open = new Map();
  const words = { title: '', from: '', note: '' };
  let gone = false;

  const btn = (text, fn, kind = '', more = {}) => {
    const b = h('button', { type: 'button', class: `btn ${kind}`, ...more }, text);
    b.addEventListener('click', async () => {
      if (b.getAttribute('aria-disabled') === 'true') return;
      b.setAttribute('aria-disabled', 'true');
      b.classList.add('busy');
      try {
        await fn(b);
      } catch (err) {
        app.toast(err.message);
      } finally {
        b.removeAttribute('aria-disabled');
        b.classList.remove('busy');
      }
    });
    return b;
  };

  const root = h('div', { class: 'skill-pack stack loose' });
  el.append(root);

  async function load() {
    const got = await app.api('GET /skills');
    if (gone) return;
    ({ skills, last } = got);
    for (const id of [...picked]) if (!skills.some((s) => s.id === id)) picked.delete(id);
  }

  // One skill

  /** Saves a choice, then redraws only that skill so nobody loses their place. */
  async function change(id, body, focus) {
    const view = await app.api(`POST /skills/${encodeURIComponent(id)}`, body);
    if (gone) return;
    settle(view);
    if (open.has(id)) open.set(id, view);
    redraw(id, focus);
  }
  function settle(view) {
    const s = skills.find((x) => x.id === view.id);
    if (s)
      Object.assign(s, {
        state: view.state,
        why: view.why,
        owner: view.owner,
        credit: view.credit,
        licence: view.licence.name,
        size: view.size,
      });
    if (view.state === 'no') picked.delete(view.id);
  }
  async function show(id, on = !open.has(id)) {
    if (on) open.set(id, await app.api(`GET /skills/${encodeURIComponent(id)}`));
    else open.delete(id);
    if (on) settle(open.get(id));
    redraw(id);
  }

  function drawOwner(v) {
    if (v.licence.ok === false) return null;
    if (v.owner === 'me')
      return (
        v.canSayMine &&
        h(
          'p',
          { class: 'small muted' },
          'You made this one. ',
          btn('Change', () => change(v.id, { owner: null }), 'quiet skill-pack-inline'),
        )
      );
    const credit = h('input', {
      type: 'text',
      value: v.credit,
      maxLength: 120,
      'aria-label': 'Who made it',
      autocomplete: 'off',
    });
    const name = v.found.name;
    return h(
      'div',
      { class: 'stack' },
      h('h4', {}, name ? `Its files name ${name}. Did you make it?` : 'Who made this one?'),
      h(
        'div',
        { class: 'row' },
        btn('I made it', () => change(v.id, { owner: 'me' }), '', { 'data-key': 'mine' }),
        v.owner !== 'other' && btn('Someone else did', () => change(v.id, { owner: 'other' }, 'credit')),
      ),
      v.owner === 'other' &&
        v.licence.ok &&
        h(
          'label',
          { class: 'field' },
          h('span', { class: 'small muted' }, `Its licence, ${v.licence.name}, lets you share it. The credit goes to`),
          h(
            'span',
            { class: 'skill-pack-credit' },
            credit,
            btn('Save', () => change(v.id, { credit: credit.value }), '', { 'data-key': 'credit' }),
          ),
          v.licence.note && h('span', { class: 'small muted' }, v.licence.note),
        ),
    );
  }

  function drawFindings(v) {
    const waiting = v.findings.filter((f) => !f.fine && !f.out);
    const fine = v.findings.filter((f) => f.fine && !f.out);
    const byFile = Map.groupBy
      ? Map.groupBy(waiting, (f) => f.file)
      : waiting.reduce((m, f) => m.set(f.file, [...(m.get(f.file) ?? []), f]), new Map());
    const must = (name) => v.files.find((f) => f.name === name)?.must;
    return [
      waiting.length > 0 &&
        h(
          'div',
          { class: 'stack' },
          h('h4', {}, 'Would you be happy for friends to see this?'),
          h(
            'ul',
            { class: 'skill-pack-found' },
            [...byFile].map(([file, list]) =>
              h(
                'li',
                { class: 'stack tight' },
                h('code', { class: 'skill-pack-file' }, file),
                h(
                  'ul',
                  {},
                  list.map((f) =>
                    h(
                      'li',
                      {},
                      h(
                        'span',
                        { class: 'skill-pack-what' },
                        h('span', { class: f.secret ? 'bad' : '' }, f.kind),
                        f.line && h('span', { class: 'label' }, `line ${f.line}${f.more ? ` and ${f.more} more` : ''}`),
                        f.hint && h('code', {}, f.hint),
                      ),
                      btn(
                        'It’s fine',
                        () => (f.secret ? sure(v, f) : change(v.id, { fine: { add: [f.key] } })),
                        'skill-pack-tiny',
                        {
                          'aria-label': `It’s fine: ${f.kind} in ${file}`,
                        },
                      ),
                    ),
                  ),
                ),
                !must(file) &&
                  h(
                    'div',
                    {},
                    btn('Leave this file out', () => change(v.id, { out: { add: [file] } }), 'skill-pack-tiny'),
                  ),
              ),
            ),
          ),
          h(
            'p',
            { class: 'small muted' },
            'You can also fix it in the file, then ',
            btn('check again', () => show(v.id, true), 'quiet skill-pack-inline'),
            '. The skill is in ',
            h('code', {}, v.folder),
          ),
        ),
      fine.length > 0 &&
        h(
          'p',
          { class: 'small muted' },
          `You said ${fine.length === 1 ? 'one thing is' : `${fine.length} things are`} fine to share. `,
          btn(
            'Ask me again',
            () => change(v.id, { fine: { remove: fine.map((f) => f.key) } }),
            'quiet skill-pack-inline',
          ),
        ),
    ];
  }
  async function sure(v, f) {
    const yes = await app.confirm({
      title: 'Send this to friends?',
      text: `${f.kind}${f.hint ? ` (${f.hint})` : ''} in ${f.file}. Anyone who gets the page can read it and use it.`,
      yes: 'It isn’t a real one',
    });
    if (yes) await change(v.id, { fine: { add: [f.key] } });
  }

  function drawFiles(v) {
    const box = (f) => {
      const input = h('input', { type: 'checkbox', checked: !f.out, disabled: f.must });
      input.addEventListener('change', () =>
        change(v.id, { out: input.checked ? { remove: [f.name] } : { add: [f.name] } }).catch((err) => {
          input.checked = !input.checked;
          app.toast(err.message);
        }),
      );
      return h(
        'li',
        {},
        h(
          'label',
          { class: 'tick' },
          input,
          h('code', {}, f.name),
          h('span', { class: 'label' }, f.must ? 'always goes in' : size(f.size)),
        ),
      );
    };
    const going = v.files.filter((f) => !f.out).length;
    return h(
      'details',
      { open: v.filesOpen, onToggle: (e) => (v.filesOpen = e.target.open) },
      h('summary', {}, `${going} of ${v.files.length} ${v.files.length === 1 ? 'file goes' : 'files go'} in`),
      h('ul', { class: 'skill-pack-files' }, v.files.map(box)),
      v.skipped.length > 0 &&
        h(
          'p',
          { class: 'small muted' },
          `Skipped: ${v.skipped.map((s) => `${s.name} (${s.why.toLowerCase()})`).join(', ')}.`,
        ),
    );
  }

  function drawInside(v) {
    if (v.state === 'no' && v.licence.ok === false)
      return h('div', { class: 'skill-pack-inside stack' }, h('p', {}, v.why));
    const blurb = h('textarea', { value: v.blurb, maxLength: 400, rows: 2 });
    blurb.addEventListener('change', () =>
      app.api(`POST /skills/${encodeURIComponent(v.id)}`, { blurb: blurb.value }).then(
        (next) => {
          v.blurb = next.blurb;
          blurb.value = next.blurb;
        },
        (err) => app.toast(err.message),
      ),
    );
    return h(
      'div',
      { class: 'skill-pack-inside stack loose' },
      v.state === 'no' && h('p', {}, v.why),
      drawOwner(v),
      v.state !== 'no' &&
        v.owner && [
          ...drawFindings(v).filter(Boolean),
          h('label', { class: 'field' }, h('h4', {}, 'What friends will read'), blurb),
          drawFiles(v),
        ],
    );
  }

  function drawSkill(s) {
    const on = picked.has(s.id);
    const details = open.get(s.id);
    const id = `skill-pack-${s.id.replace(/[^\w-]/g, '_')}`;
    const box = h('input', { type: 'checkbox', id, checked: on, disabled: s.state === 'no' });
    box.addEventListener('change', async () => {
      if (box.checked) picked.add(s.id);
      else picked.delete(s.id);
      drawFoot();
      li.classList.toggle('is-on', box.checked);
      // What still needs an answer opens by itself.
      if (box.checked && s.state !== 'ready' && !open.has(s.id))
        await show(s.id, true).catch((err) => app.toast(err.message));
    });
    const credit =
      s.owner === 'other' && s.credit && s.state !== 'no' ? `Made by ${s.credit}, ${s.licence} licence. ` : '';
    const li = h(
      'li',
      { class: `skill-pack-skill${on ? ' is-on' : ''}${s.state === 'no' ? ' is-no' : ''}`, 'data-id': s.id },
      h(
        'div',
        { class: 'skill-pack-head' },
        box,
        h(
          'label',
          { htmlFor: id, class: 'stack tight' },
          h('h3', {}, s.label),
          h('span', { class: 'skill-pack-about small muted' }, s.description || 'It has no description.'),
          credit && h('span', { class: 'small muted' }, credit),
        ),
        h(
          'div',
          { class: 'skill-pack-side' },
          h('span', { class: `small skill-pack-state is-${s.state}` }, STATES[s.state]),
          btn(details ? 'Close' : 'Look inside', () => show(s.id), 'skill-pack-tiny quiet', {
            'aria-expanded': String(Boolean(details)),
            'aria-label': `${details ? 'Close' : 'Look inside'} ${s.label}`,
            'data-key': 'open',
          }),
        ),
      ),
      details && drawInside(details),
    );
    return li;
  }

  function redraw(id, focus) {
    const old = root.querySelector(`[data-id="${CSS.escape(id)}"]`);
    const s = skills.find((x) => x.id === id);
    if (!old || !s) return;
    const had = old.contains(document.activeElement);
    const next = drawSkill(s);
    old.replaceWith(next);
    if (had || focus)
      (
        next.querySelector(focus === 'credit' ? '.skill-pack-credit input' : `[data-key="${focus ?? 'open'}"]`) ??
        next.querySelector('[data-key="open"]')
      )?.focus({ preventScroll: true });
    drawFoot();
  }

  // The label and the button

  const foot = h('div', { class: 'stack' });
  function drawFoot() {
    const list = skills.filter((s) => picked.has(s.id));
    const held = list.filter((s) => s.state !== 'ready');
    const fields = foot.querySelector('.skill-pack-label') ?? drawLabel();
    const inside = fields.querySelector('[data-inside]');
    inside.textContent = list.length ? list.map((s) => s.label).join(', ') : 'Nothing yet. Tick a skill above.';
    const go = btn('Make the page', make, 'primary');
    if (!list.length || held.length) go.disabled = true;
    foot.replaceChildren(
      fields,
      h(
        'div',
        { class: 'row' },
        go,
        held.length > 0 &&
          h(
            'p',
            { class: 'small' },
            btn(
              held.length === 1 ? `“${held[0].label}” needs you first` : `${held.length} of these need you first`,
              async () => {
                await show(held[0].id, true);
                const at = root.querySelector(`[data-id="${CSS.escape(held[0].id)}"]`);
                at.scrollIntoView({ block: 'start', behavior: app.reduced ? 'auto' : 'smooth' });
                at.querySelector('.skill-pack-inside button, .skill-pack-inside input')?.focus({ preventScroll: true });
              },
              'quiet skill-pack-inline',
            ),
          ),
      ),
    );
  }
  function drawLabel() {
    const field = (key, name, placeholder, tag = 'input') => {
      const input = h(tag, {
        value: words[key],
        placeholder,
        maxLength: { title: 80, from: 60, note: 600 }[key],
        ...(tag === 'input' ? { type: 'text', autocomplete: 'off' } : { rows: 2 }),
      });
      input.addEventListener('input', () => (words[key] = input.value));
      return h('label', {}, h('span', {}, name), input);
    };
    return h(
      'div',
      { class: 'skill-pack-label' },
      field('title', 'Title', 'Skills for Claude'),
      field('from', 'From', 'Your name, if you like'),
      field('note', 'Note', 'A line or two for your friends', 'textarea'),
      h('div', {}, h('span', {}, 'Inside'), h('strong', { 'data-inside': '' })),
    );
  }

  async function make() {
    if (making) return;
    making = true;
    try {
      last = await app.api('POST /pack', {
        ...words,
        ids: skills.filter((s) => picked.has(s.id)).map((s) => s.id),
      });
      if (!gone) drawMade();
    } catch (err) {
      await load();
      if (!gone) drawPick();
      throw err;
    } finally {
      making = false;
    }
  }

  // The two views

  function drawPick() {
    if (!skills.length) {
      root.replaceChildren(
        h(
          'div',
          { class: 'stack' },
          h('h2', {}, 'No skills to send yet'),
          h(
            'p',
            { class: 'muted' },
            'Skills you’ve added to Claude Code on this PC show up here. You can make your first one from the taste test.',
          ),
          h(
            'div',
            { class: 'row' },
            btn('Make my own skill', () => app.open('my-skill'), 'primary'),
          ),
        ),
      );
      return;
    }
    const order = { ready: 0, look: 0, ask: 0, no: 1 };
    const list = [...skills].sort((a, b) => order[a.state] - order[b.state]);
    const describe = btn(
      'Write plain descriptions for me',
      async () => {
        await app.api('POST /blurbs', { ids: [...picked] });
        for (const id of picked) if (open.has(id)) await show(id, true);
        app.toast('Written. Look inside a skill to read or change it.');
      },
      'quiet skill-pack-tiny skill-pack-end',
    );
    describe.addEventListener('pointerenter', () => (describe.title = picked.size ? '' : 'Pick a skill first.'));
    root.replaceChildren(
      h(
        'header',
        { class: 'stack' },
        h('h2', {}, 'Pick what to send'),
        h(
          'p',
          { class: 'muted' },
          'You get one page to send to friends. Each skill is inside it, with how to add it to their Claude.',
        ),
        last &&
          h(
            'div',
            {},
            btn(`Go to the last page: ${last.title}`, () => drawMade(), 'quiet skill-pack-inline'),
          ),
      ),
      h('ul', { class: 'skill-pack-list' }, list.map(drawSkill)),
      h(
        'section',
        { class: 'stack', 'aria-label': 'The page' },
        h('div', { class: 'row apart' }, h('h3', {}, 'What goes on the front'), describe),
        foot,
      ),
    );
    drawFoot();
  }

  function drawMade() {
    const save = async () => {
      const { html } = await app.api(`GET /pages/${last.name}`);
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      h('a', { href: url, download: last.name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      app.toast('Saved to your downloads.');
    };
    const look = () => app.api(`POST /pages/${last.name}/open`);
    const heading = h('h2', { tabIndex: -1 }, 'It’s packed');
    root.replaceChildren(
      h(
        'header',
        { class: 'stack' },
        heading,
        h('p', { class: 'muted' }, 'Send it like any other file. It works offline and sends nothing anywhere.'),
      ),
      last.picture &&
        h(
          'figure',
          { class: 'skill-pack-shot' },
          h('img', {
            src: app.file(last.picture),
            alt: `The top of the page: ${last.title}`,
            width: 1280,
            height: 860,
          }),
        ),
      h(
        'p',
        {},
        h('code', {}, last.name),
        h(
          'span',
          { class: 'muted' },
          ` ${size(last.size)}, with ${last.ids.length} ${last.ids.length === 1 ? 'skill' : 'skills'} inside`,
        ),
      ),
      h(
        'div',
        { class: 'row' },
        btn('Save the page', save, 'primary'),
        btn('Open it', look),
        btn(
          'Change it',
          async () => {
            await load();
            Object.assign(words, { title: last.title, from: last.from, note: last.note });
            picked.clear();
            for (const id of last.ids) if (skills.some((s) => s.id === id && s.state !== 'no')) picked.add(id);
            foot.replaceChildren();
            drawPick();
          },
          'quiet',
        ),
      ),
    );
    el.closest('.panel-body, [data-scroll]')?.scrollTo?.({ top: 0 });
    heading.focus({ preventScroll: true });
  }

  root.append(h('p', { class: 'muted busy' }, 'Reading your skills…'));
  load().then(
    () => !gone && drawPick(),
    (err) => root.replaceChildren(h('p', { class: 'bad' }, err.message)),
  );
  return { destroy: () => (gone = true) };
}
