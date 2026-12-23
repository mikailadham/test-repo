/** Your Claude skill: read the rules, change them, and put them where Claude will find them. */
export function mount(el, app) {
  const { h } = app;
  const root = h('div', { class: 'my-skill' }, h('p', { class: 'muted busy' }, 'Opening…'));
  el.append(root);
  let state = null;
  let gone = false;
  let editing = null; // The rule being reworded, or `new:<section>` while one is being added.
  let draft = '';

  const btn = (text, onClick, kind = '', props = {}) =>
    h('button', { class: `btn ${kind}`, type: 'button', onClick, ...props }, text);
  const when = (at) =>
    new Date(at).toLocaleString([], { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

  async function run(route, body, done) {
    try {
      const next = await app.api(route, body);
      if (gone) return null;
      state = next;
      draw();
      if (done) app.toast(done);
      return next;
    } catch (err) {
      if (!gone) app.toast(err.message);
      return null;
    }
  }
  const refresh = () => run('GET /state');

  // ---------------------------------------------------------------- putting it where Claude looks

  async function install() {
    const { installed: now, folder } = state;
    const ask = {
      none: {
        title: 'Install your skill?',
        text: `This puts one file in ${folder}. Claude Code on this PC reads it from then on.`,
        yes: 'Install it',
      },
      old: {
        title: 'Update your skill?',
        text: 'This replaces the version Claude has now. The old one is kept here, so you can put it back.',
        yes: 'Update it',
      },
      edited: {
        title: 'Replace the changed file?',
        text: 'The file in Claude’s folder isn’t the one Workshop put there. Someone changed it. If you replace it, those changes only stay in the older version kept here.',
        yes: 'Replace it',
      },
      other: {
        title: 'Replace a skill Workshop didn’t make?',
        text: `There is already a skill called my-style in ${folder}, and it isn’t Workshop’s. Its SKILL.md would be replaced. A copy is kept here first, and any other files in that folder stay as they are.`,
        yes: 'Replace it',
      },
    }[now.state];
    if (!ask || !(await app.confirm(ask))) return;
    await run('POST /install', { seen: now.seen }, 'Installed. Start a new Claude chat to use it.');
  }
  async function collect() {
    const got = await run('POST /collect', { seen: state.installed.seen });
    if (got)
      app.toast(
        got.count
          ? `Brought in ${got.count} ${got.count === 1 ? 'change' : 'changes'}.`
          : 'The rules in it are the same as here.',
      );
  }
  async function zip() {
    try {
      const { name, data } = await app.api('GET /zip');
      const bytes = Uint8Array.from(atob(data), (x) => x.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
      h('a', { href: url, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      help.hidden = false;
    } catch (err) {
      app.toast(err.message);
    }
  }
  const help = h(
    'p',
    { class: 'small muted', hidden: true, role: 'status' },
    'In the Claude app, open Customize, then Skills. Press the plus button, choose “Upload a skill” and pick the zip. If you can’t see Customize, look for Plugins and press Add.',
  );

  function top() {
    const { installed: now, taste } = state;
    const say = {
      none: ['Claude doesn’t have this yet', 'Install it once and Claude Code on this PC follows it.'],
      same: ['Claude has this', `Installed ${now.at ? when(now.at) : ''}. Nothing has changed since.`],
      old: ['Your rules have changed', 'Claude still has the older version. Update it when you’re ready.'],
      edited: [
        'The installed file was changed',
        'Someone edited it outside Workshop. Bring those changes in, or replace them.',
      ],
      other: [
        'There’s already a my-style skill',
        'Workshop didn’t make it. You can copy its rules in here, or replace it.',
      ],
      link: [
        'Workshop can’t install here',
        'The my-style folder is a shortcut to somewhere else, so it was left alone.',
      ],
    }[now.state];
    const main = { none: 'Install it', old: 'Update it', edited: 'Replace it', other: 'Replace it' }[now.state];
    return h(
      'section',
      { class: 'my-skill-top' },
      taste ? card(taste) : null,
      h(
        'div',
        { class: 'stack' },
        h('div', { class: 'stack tight' }, h('h2', {}, say[0]), h('p', { class: 'muted' }, say[1])),
        h(
          'div',
          { class: 'row' },
          ['edited', 'other'].includes(now.state) &&
            btn(now.state === 'edited' ? 'Bring the changes in' : 'Copy its rules in here', collect, 'primary'),
          main && btn(main, install, ['none', 'old'].includes(now.state) ? 'primary' : ''),
          btn('Download for the Claude app', zip),
        ),
        help,
      ),
    );
  }

  /** Their colours and heading font at a glance, from the taste test. */
  function card({ style }) {
    const k = style.colours;
    return h(
      'div',
      {
        class: 'my-skill-card',
        role: 'img',
        'aria-label': `Your colours, with headings in ${style.heading.name}`,
        style: { background: k.bg, color: k.fg, borderColor: k.line, borderRadius: `${style.radius}px` },
      },
      h(
        'b',
        {
          style: {
            fontFamily: style.heading.family,
            fontWeight: style.heading.weight,
            letterSpacing: style.heading.track,
            textTransform: style.heading.caps ? 'uppercase' : 'none',
          },
        },
        'Yours',
      ),
      h('i', { style: { background: k.accent, borderRadius: `${style.radius}px` } }),
      h(
        'span',
        {},
        [k.raised, k.line, k.muted, k.fg].map((x) => h('i', { style: { background: x } })),
      ),
    );
  }

  // ---------------------------------------------------------------- the rules

  /** Shows colour codes with a dab of the colour, and other code as code. */
  function words(text) {
    return text.split(/(`[^`]+`)/).map((part) => {
      if (!/^`[^`]+`$/.test(part)) return part;
      const code = part.slice(1, -1);
      const hex = /^#[0-9a-f]{6}$/i.test(code);
      return h('code', {}, hex && h('i', { style: { background: code } }), code);
    });
  }

  function editor(value, { save, label }) {
    const box = h('textarea', { value, 'aria-label': label, maxLength: 600, rows: 2 });
    const size = () => {
      box.style.height = 'auto';
      box.style.height = `${box.scrollHeight + 2}px`;
    };
    const stop = () => {
      const back = editing;
      editing = null;
      draw();
      root.querySelector(`[data-key="${CSS.escape(back)}"]`)?.focus();
    };
    box.addEventListener('input', () => {
      draft = box.value;
      size();
    });
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        stop();
      } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        save(box.value);
      }
    });
    queueMicrotask(() => {
      size();
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    });
    return h(
      'div',
      { class: 'my-skill-edit' },
      box,
      h(
        'div',
        { class: 'row' },
        btn('Save', () => save(box.value), 'primary'),
        btn('Cancel', stop, 'quiet'),
      ),
    );
  }

  async function saveRule(route, body) {
    const was = editing;
    editing = null;
    if (!(await run(route, body)) && !gone) {
      editing = was; // Keep what they typed.
      draw();
    }
  }

  function row(r) {
    if (editing === r.key)
      return h(
        'li',
        {},
        editor(draft, { label: 'Reword this rule', save: (text) => saveRule(`POST /rules/${r.key}`, { text }) }),
      );
    const tag =
      r.from === 'you'
        ? 'Your words'
        : r.from === 'start'
          ? r.guess
            ? 'Suggested'
            : 'You told me'
          : r.sure === 'clear'
            ? 'Clear in the test'
            : 'Leaning in the test';
    const change = () => {
      editing = r.key;
      draft = r.text;
      draw();
    };
    return h(
      'li',
      { class: r.on ? '' : 'my-skill-off' },
      h('input', {
        type: 'checkbox',
        checked: r.on,
        'aria-label': `Use this rule: ${r.text}`,
        onChange: (e) => run(`POST /rules/${r.key}`, { on: e.target.checked }),
      }),
      h(
        'div',
        { class: 'stack tight' },
        h('p', { class: 'my-skill-words' }, words(r.text)),
        r.note && r.on && h('p', { class: 'small muted' }, r.note),
        r.now &&
          h(
            'div',
            { class: 'my-skill-now' },
            h('p', { class: 'small' }, h('span', { class: 'muted' }, 'Your new test says: '), words(r.now)),
            h(
              'div',
              { class: 'row' },
              btn('Use the new one', () => run(`POST /rules/${r.key}`, { reset: true, on: true }), 'quiet'),
              btn('Keep mine', () => run(`POST /rules/${r.key}`, { seen: true }), 'quiet'),
            ),
          ),
        h(
          'div',
          { class: 'my-skill-tools small' },
          h('span', { class: 'muted' }, r.on ? tag : 'Turned off'),
          h('button', { type: 'button', onClick: change, 'data-key': r.key }, 'Reword'),
          r.note &&
            r.other &&
            h(
              'button',
              { type: 'button', onClick: () => run(`POST /rules/${r.key}`, { text: r.other }) },
              'Switch to the other one',
            ),
          r.edited &&
            r.auto !== null &&
            !r.now &&
            h(
              'button',
              { type: 'button', onClick: () => run(`POST /rules/${r.key}`, { reset: true }) },
              'Undo my change',
            ),
          (r.mine || r.auto === null) && h('button', { type: 'button', onClick: () => remove(r) }, 'Delete'),
        ),
      ),
    );
  }
  async function remove(r) {
    if (await app.confirm({ title: 'Delete this rule?', text: r.text, yes: 'Delete it' }))
      run(`DELETE /rules/${r.key}`);
  }

  function group(s) {
    const mine = state.rules.filter((r) => r.section === s.id);
    const key = `new:${s.id}`;
    const add = () => {
      editing = key;
      draft = '';
      draw();
    };
    const hint = {
      talk: 'to talk to me',
      look: 'websites and apps',
      move: 'movement',
      video: 'video edits',
      prompts: 'prompts',
      always: 'everything',
    }[s.id];
    return h(
      'section',
      { class: 'my-skill-group' },
      h('h3', {}, s.name),
      h(
        'div',
        { class: 'stack tight' },
        mine.length > 0 && h('ul', {}, mine.map(row)),
        editing === key
          ? editor(draft, {
              label: `New rule about ${hint}`,
              save: (text) => saveRule('POST /rules', { section: s.id, text }),
            })
          : h(
              'div',
              {},
              btn('Add a rule', add, 'quiet my-skill-add', {
                'data-key': key,
                'aria-label': `Add a rule about ${hint}`,
              }),
            ),
      ),
    );
  }

  function test() {
    const t = state.taste;
    const text = !t
      ? 'These are the things you’ve told me so far, and a few suggestions. Untick any you don’t want. The taste test adds your colours, fonts, movement and editing style.'
      : `Your taste test from ${when(t.at)} added what was clear, and “usually” where you only leaned that way. Taking it again never changes your own words.`;
    return h(
      'div',
      { class: 'my-skill-test' },
      h('p', { class: 'muted' }, text),
      btn(t ? 'Open the taste test' : 'Take the taste test', () => app.open('taste-test'), t ? 'quiet' : ''),
    );
  }

  let shown = false; // Whether each of these two is open.
  let shownOlder = false;
  function whole() {
    const on = state.rules.filter((r) => r.on).length;
    const long = on > 40 || state.size > 900;
    const details = h(
      'details',
      { class: 'my-skill-file', open: shown, onToggle: () => (shown = details.open) },
      h('summary', {}, 'The file Claude reads'),
      h(
        'p',
        { class: long ? 'bad' : 'muted small' },
        long
          ? `${on} rules and ${state.size} words is a lot. Claude follows a short list better, so turn off what matters least.`
          : `${on} rules, ${state.size} words. Short enough for Claude to follow.`,
      ),
      h('pre', { class: 'text', tabIndex: 0 }, state.text),
      h(
        'div',
        { class: 'row' },
        btn('Copy', () => app.copy(state.text)),
      ),
    );
    return details;
  }

  function older() {
    if (!state.backups.length) return null;
    const details = h(
      'details',
      { class: 'my-skill-file', open: shownOlder, onToggle: () => (shownOlder = details.open) },
      h('summary', {}, 'Older versions'),
      h('p', { class: 'muted small' }, 'Each one was in Claude’s folder until Workshop replaced it.'),
      h(
        'ul',
        {},
        state.backups.map((b) => {
          const place = h('div');
          return h(
            'li',
            { class: 'my-skill-older' },
            h('span', {}, when(b.at)),
            btn(
              'Read it',
              async () => {
                if (place.firstChild) return place.replaceChildren();
                try {
                  place.append(h('pre', { class: 'text' }, (await app.api(`GET /backups/${b.id}`)).text));
                } catch (err) {
                  app.toast(err.message);
                }
              },
              'quiet',
            ),
            state.installed.state !== 'link' && btn('Put it back', () => putBack(b), 'quiet'),
            place,
          );
        }),
      ),
    );
    return details;
  }
  async function putBack(b) {
    const { seen } = state.installed;
    if (
      await app.confirm({
        title: 'Put this older version back?',
        text: 'It replaces what Claude has now. What’s there now is kept in this list. Your rules here stay as they are.',
        yes: 'Put it back',
      })
    )
      run('POST /restore', { id: b.id, seen }, 'Put back.');
  }

  function draw() {
    if (gone || !state) return;
    const focus = document.activeElement?.dataset?.key;
    root.replaceChildren(
      ...[
        top(),
        test(),
        h('div', { class: 'my-skill-groups' }, state.sections.map(group)),
        h('div', { class: 'stack tight' }, whole(), older()),
      ].filter(Boolean),
    );
    if (focus && !editing) root.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.focus();
  }

  refresh();
  app.on('changed', () => editing === null && refresh());
  // Coming back from an editor, the installed file may have changed.
  const look = () => editing === null && document.visibilityState === 'visible' && refresh();
  document.addEventListener('visibilitychange', look);
  return {
    destroy() {
      gone = true;
      document.removeEventListener('visibilitychange', look);
    },
  };
}
