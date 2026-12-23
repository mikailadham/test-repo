/** Rambling to prompt: a page to talk or type on, and the prompt that comes out of it. */

const BACKUP = 'workshop-ramble';
/** Words that haven't reached the PC yet, kept on this device too. */
const backup = {
  read() {
    try {
      return JSON.parse(localStorage.getItem(BACKUP));
    } catch {
      return null;
    }
  },
  write(value) {
    try {
      if (value) localStorage.setItem(BACKUP, JSON.stringify(value));
      else localStorage.removeItem(BACKUP);
    } catch {
      // Private browsing can refuse. The PC still has everything up to the last save.
    }
  },
};

function when(ms) {
  const d = new Date(ms);
  const now = new Date();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === now.toDateString()
    ? `Today, ${time}`
    : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

function talkTip() {
  const ua = navigator.userAgent;
  if (/iphone|ipad/i.test(ua))
    return 'To talk: tap the page, then tap the microphone at the bottom of your keyboard. If it stops listening, tap it again.';
  if (/android/i.test(ua))
    return 'To talk: tap the page, then tap the microphone at the top of your keyboard. If it stops listening, tap it again.';
  if (/windows/i.test(ua))
    return 'To talk: click on the page and press Windows + H. Windows sends your voice to Microsoft to turn it into words.';
  return 'Talk with your computer’s own dictation, or type.';
}

export function mount(el, app) {
  const { h } = app;
  let r = null; // The open ramble as the PC has it, or null for a new page.
  let view = 'write';
  let gone = false;
  let editing = false;
  /** Which page the words kept on this device belong to, until the PC has them. */
  let held = null;

  const btn = (text, onClick, kind = '', props = {}) =>
    h('button', { class: `btn ${kind}`, type: 'button', onClick, ...props }, text);
  const act = async (work) => {
    try {
      return await work();
    } catch (err) {
      app.toast(err.message);
    }
  };
  const get = (id) => app.api(`GET /rambles/${id}`);
  const post = (what, body) => app.api(`POST /rambles/${r.id}/${what}`, body);

  const root = h('div', { class: `ramble${app.phone ? ' ramble-onphone' : ''}` });
  el.replaceChildren(root);

  // ---- The page they write on --------------------------------------------------------------------

  // Made once and never drawn again, so nothing can interrupt someone who is talking.
  const page = h('textarea', {
    class: 'ramble-page',
    'aria-label': 'Your ramble',
    placeholder: 'What do you want to make? Say it however it comes out. You can change your mind halfway.',
    spellcheck: false,
    onInput: () => {
      backup.write({ ...(held ?? { id: r?.id ?? null, rev: r?.rev ?? null }), text: page.value });
      status.textContent = 'Saving…';
      status.classList.remove('bad');
      clearTimeout(timer);
      timer = setTimeout(saveWords, 400);
      go.disabled = !page.value.trim();
      lost.hidden = true;
    },
  });
  const status = h('p', { class: 'muted small', role: 'status' });
  const note = h('p', { class: 'ramble-note', hidden: true });
  const lost = h('p', { class: 'small', hidden: true });
  const go = btn('Turn it into a prompt', () => start(), 'primary');
  let timer = null;
  let saving = null;

  /** Saves what is on the page. One at a time, and again if more came in meanwhile. */
  async function saveWords() {
    clearTimeout(timer);
    if (held) return begin();
    if (saving) return saving.then(saveWords);
    const text = page.value;
    if (text === (r?.text ?? '')) return settle();
    saving = (async () => {
      try {
        if (!r) {
          r = await app.api('POST /rambles', { text });
        } else {
          const got = await post('text', { text, rev: r.rev });
          if (got.copied) {
            r = await get(got.id);
            app.toast('This was changed on another device too, so both are kept. The other one is in your past ones.');
          } else {
            Object.assign(r, { rev: got.rev, text: got.text ?? text });
            if (got.text !== undefined && page.value === text) page.value = got.text;
          }
        }
        if (page.value === r.text) settle();
      } catch {
        unsaved();
      } finally {
        saving = null;
      }
    })();
    await saving;
    if (!gone && !status.classList.contains('bad') && page.value !== (r?.text ?? '')) return saveWords();
  }
  function unsaved() {
    status.textContent = `Not on your PC yet, but kept on this ${app.phone ? 'phone' : 'page'}. Trying again…`;
    status.classList.add('bad');
    clearTimeout(timer);
    if (!gone) timer = setTimeout(saveWords, 4000);
  }
  /** Before going to another page: is everything on this one safe? */
  async function safe() {
    await saveWords();
    if (page.value === (r?.text ?? '')) return true;
    app.toast('Your PC isn’t answering, so these words are only on this page. Wait until it says Saved.');
    return false;
  }
  function settle() {
    if (held || page.value !== (r?.text ?? '')) return;
    backup.write(null);
    status.classList.remove('bad');
    status.textContent = page.value.trim() ? 'Saved' : '';
  }

  function showWrite({ focus = true } = {}) {
    view = 'write';
    go.disabled = !page.value.trim();
    go.textContent = r?.prompt ? 'Update the prompt' : 'Turn it into a prompt';
    note.hidden = !(r?.from === 'another tool' && !r.prompt) && !r?.error;
    note.className = `ramble-note${r?.error ? ' bad' : ''}`;
    note.textContent = r?.error ?? 'These words came from another tool. Change them or add your own.';
    lost.hidden = !(r?.lost && page.value.length < r.lost.length / 2);
    lost.replaceChildren(
      'This page used to be longer. ',
      h(
        'button',
        {
          class: 'ramble-link',
          type: 'button',
          onClick: () => {
            page.value = r.lost;
            page.dispatchEvent(new Event('input'));
          },
        },
        'Bring it back',
      ),
    );
    settle();
    root.replaceChildren(
      head(h('p', { class: 'muted small ramble-tip' }, talkTip())),
      note,
      h('label', { class: 'ramble-sheet' }, page),
      lost,
      h('div', { class: 'ramble-foot' }, status, go),
    );
    if (focus && !app.phone) {
      page.focus({ preventScroll: true });
      page.setSelectionRange(page.value.length, page.value.length);
    }
  }

  function head(left) {
    return h(
      'div',
      { class: 'ramble-head' },
      left,
      h(
        'div',
        { class: 'row' },
        (r || page.value.trim()) && btn('New page', fresh, 'quiet'),
        btn('Past ones', showPast, 'quiet'),
      ),
    );
  }

  async function fresh() {
    if (!(await safe())) return;
    r = null;
    page.value = '';
    editing = false;
    showWrite();
  }

  async function start() {
    await act(async () => {
      go.disabled = true;
      try {
        if (!(await safe())) return;
        await post('write');
        r = await get(r.id);
        showResult();
      } finally {
        go.disabled = false;
      }
    });
  }

  // ---- The prompt, next to their words -------------------------------------------------------------

  const ORIGIN = {
    answer: 'From your answer',
    style: 'From your style file',
    before: 'From the prompt before this',
  };

  /** Their words, with the pieces that made it into the prompt underlined. */
  function words() {
    const text = r.used ?? r.text;
    const cuts = new Set([0, text.length]);
    const ranges = r.marks.flatMap((m, i) => (m.ranges ?? []).map(([a, b]) => ({ a, b, i })));
    for (const { a, b } of ranges) cuts.add(a).add(b);
    const at = [...cuts].sort((x, y) => x - y);
    return h(
      'p',
      { class: 'ramble-words' },
      at.slice(0, -1).map((a, n) => {
        const piece = text.slice(a, at[n + 1]);
        const by = ranges.filter((x) => x.a <= a && x.b >= at[n + 1]).map((x) => x.i);
        return by.length ? h('mark', { 'data-by': by.join(' ') }, piece) : piece;
      }),
    );
  }
  function light(i, on) {
    const all = root.querySelectorAll('.ramble-words mark');
    let first = true;
    for (const m of all) {
      const hit = on && m.dataset.by.split(' ').includes(String(i));
      m.classList.toggle('lit', hit);
      if (hit && first) {
        first = false;
        const box = m.closest('.ramble-words');
        // Only the box with their words scrolls, never the whole page.
        if (box.scrollHeight > box.clientHeight) box.scrollTop = m.offsetTop - box.clientHeight / 3;
      }
    }
  }

  /** The prompt as something nice to read. Each line can show where it came from. */
  function reading() {
    const lines = r.prompt.split('\n');
    const last = lines.findLastIndex((x) => x.trim());
    const out = [];
    let list = null;
    let part = '';
    const said = (m) => m.ranges.map(([a, b]) => `“${(r.used ?? r.text).slice(a, b).trim()}”`).join(' … ');
    const body = (text) => {
      const i = r.marks.findIndex((m) => m.line === text);
      const m = r.marks[i];
      if (!m) return h('span', {}, text);
      if (!m.from)
        return h(
          'span',
          { class: 'ramble-odd' },
          text,
          h(
            'span',
            { class: 'small' },
            h('strong', {}, 'I can’t find this in your words. '),
            h('button', { class: 'ramble-link', type: 'button', onClick: () => takeOut(text) }, 'Take it out'),
          ),
        );
      const from = h(
        'span',
        { class: 'ramble-from small', hidden: true },
        m.ranges ? `You said ${said(m)}` : ORIGIN[m.from],
      );
      const line = h(
        'button',
        {
          type: 'button',
          class: 'ramble-line',
          'aria-expanded': 'false',
          onMouseenter: () => light(i, true),
          onMouseleave: () => light(i, false),
          onFocus: () => light(i, true),
          onBlur: () => light(i, false),
          onClick: () => {
            from.hidden = !from.hidden;
            line.setAttribute('aria-expanded', String(!from.hidden));
          },
        },
        text,
      );
      return [line, from];
    };
    lines.forEach((raw, i) => {
      const text = raw.trim();
      if (!text) return;
      if (text.startsWith('- ')) {
        if (!list) out.push((list = h('ul', { class: part === 'Not decided yet' ? 'open' : '' })));
        list.append(h('li', {}, body(text.slice(2))));
        return;
      }
      list = null;
      if (text.startsWith('# ')) out.push(h('h3', {}, text.slice(2)));
      else if (text.startsWith('## ')) out.push(h('h4', {}, (part = text.slice(3))));
      else out.push(h('p', { class: i === last ? 'muted' : '' }, i === last ? text : body(text)));
    });
    return h('div', { class: 'ramble-prompt' }, out);
  }
  const takeOut = (text) =>
    act(async () => {
      const lines = r.prompt.split('\n').filter((x) => x.trim().replace(/^- /, '') !== text);
      await post('prompt', { prompt: lines.join('\n').replace(/^## .+\n+(?=## |$)/gm, '') });
      await refresh();
    });

  function editor() {
    let wait = null;
    const box = h('textarea', {
      class: 'ramble-edit',
      value: r.prompt,
      'aria-label': 'Your prompt',
      onInput: () => {
        clearTimeout(wait);
        wait = setTimeout(() => act(() => post('prompt', { prompt: box.value })), 700);
      },
    });
    const done = async () => {
      clearTimeout(wait);
      await act(async () => {
        await post('prompt', { prompt: box.value });
        editing = false;
        await refresh();
      });
    };
    queueMicrotask(() => box.focus({ preventScroll: true }));
    return h(
      'div',
      { class: 'stack' },
      box,
      h(
        'p',
        { class: 'muted small' },
        'The last line is put back if you take it out. It makes Claude ask you before it starts.',
      ),
      h('div', {}, btn('Done', done, 'primary')),
    );
  }

  /** One question at a time, so the prompt stays in sight. */
  let asking = 0;
  function questions() {
    const all = r.questions;
    let wait = null;
    asking = Math.min(asking, all.length - 1);
    const answers = () => Object.fromEntries(all.map((q) => [q.id, q.answer]));
    const box = h('input', {
      type: 'text',
      id: 'ramble-answer',
      'aria-describedby': 'ramble-question',
      placeholder: 'Your answer',
      enterKeyHint: 'next',
      onInput: () => {
        all[asking].answer = box.value;
        clearTimeout(wait);
        wait = setTimeout(() => act(() => post('answers', { answers: answers() })), 500);
        show();
      },
      onKeydown: (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (asking < all.length - 1) step(1);
        else if (!update.disabled) update.focus();
      },
    });
    const label = h('label', { class: 'ramble-question', id: 'ramble-question', htmlFor: 'ramble-answer' });
    const place = h('p', { class: 'label', role: 'status' });
    const back = btn('Back', () => step(-1), 'quiet');
    const next = btn('Next', () => step(1), 'quiet');
    const update = btn(
      'Update the prompt',
      () =>
        act(async () => {
          clearTimeout(wait);
          await post('answers', { answers: answers() });
          await post('write');
          asking = 0;
          await refresh();
        }),
      'primary',
    );
    function show() {
      const done = all.filter((q) => q.answer.trim()).length;
      label.textContent = all[asking].q;
      place.textContent = `Question ${asking + 1} of ${all.length}${done ? `, ${done} answered` : ''}`;
      if (box.value !== all[asking].answer) box.value = all[asking].answer;
      back.disabled = asking === 0;
      next.disabled = asking === all.length - 1;
      update.disabled = !done;
    }
    function step(by) {
      asking = Math.max(0, Math.min(all.length - 1, asking + by));
      show();
      box.focus({ preventScroll: true });
    }
    show();
    return h(
      'section',
      { class: 'ramble-questions', 'aria-label': 'What I wasn’t sure about' },
      h('div', { class: 'row apart' }, place, h('div', { class: 'row' }, back, next)),
      label,
      h(
        'div',
        { class: 'ramble-answer' },
        box,
        btn('You decide', () => {
          box.value = 'You decide';
          box.dispatchEvent(new Event('input'));
          if (asking < all.length - 1) step(1);
          else update.focus();
        }),
      ),
      h(
        'div',
        { class: 'row' },
        update,
        h(
          'p',
          { class: 'muted small' },
          'Skip any you don’t care about. They stay in the prompt as “Not decided yet”.',
        ),
      ),
    );
  }

  function changes() {
    return h(
      'section',
      { class: 'stack tight' },
      h('h4', {}, 'Where you changed your mind'),
      h(
        'ul',
        { class: 'ramble-changes' },
        r.changes.map((c) => h('li', {}, h('s', {}, c.first), h('span', { 'aria-label': 'became' }, ' → '), c.last)),
      ),
    );
  }

  function showResult() {
    view = 'result';
    const busy = r.state === 'writing';
    const back = btn(r.prompt ? 'Add more' : 'Back', () => showWrite(), 'quiet');
    const mine = h(
      'section',
      { class: 'ramble-mine' },
      h('div', { class: 'row apart' }, h('h4', {}, 'What you said'), !busy && back),
      words(),
      r.prompt &&
        !busy &&
        h(
          'p',
          { class: 'muted small' },
          'Underlined words are in the prompt. Check the rest to see if anything got lost.',
        ),
    );
    const sheet = busy
      ? h(
          'section',
          { class: 'ramble-out' },
          h(
            'div',
            { class: 'stack' },
            h('p', { class: 'busy' }, r.prompt ? 'Claude is updating your prompt…' : 'Claude is writing it up…'),
            h(
              'p',
              { class: 'muted' },
              'Mostly under a minute. You can close this. It will be here when you come back.',
            ),
            h(
              'div',
              {},
              btn('Stop', () => act(async () => (await post('stop'), await refresh()))),
            ),
          ),
        )
      : h(
          'section',
          { class: 'ramble-out' },
          h(
            'div',
            { class: 'row apart' },
            h('h4', {}, 'Your prompt'),
            h(
              'div',
              { class: 'row' },
              r.before && !editing && btn('Undo', undo, 'quiet', { title: 'Go back to the prompt before this one' }),
              !editing && btn('Edit', () => ((editing = true), showResult()), 'quiet'),
            ),
          ),
          editing ? editor() : reading(),
        );
    const changed = !busy && r.used !== null && r.text !== r.used;
    root.replaceChildren(
      ...[
        head(h('p', { class: 'label' }, when(r.at))),
        r.error && h('p', { class: 'ramble-note bad' }, r.error),
        changed &&
          h(
            'div',
            { class: 'ramble-note row apart' },
            h('p', {}, 'Your words have changed since this was written.'),
            btn('Update the prompt', () => act(async () => (await post('write'), await refresh())), 'primary'),
          ),
        !busy && r.questions.length > 0 && !editing && questions(),
        h(
          'div',
          { class: 'ramble-pair' },
          sheet,
          h('div', { class: 'stack loose' }, mine, !busy && r.changes.length > 0 && changes()),
        ),
        !busy && !editing && bar(),
      ].filter(Boolean),
    );
  }
  const undo = () => act(async () => (await post('undo'), await refresh()));

  function bar() {
    return h(
      'div',
      { class: 'ramble-bar' },
      h(
        'p',
        { class: 'muted small' },
        r.sent ? `Given to Night shift, ${when(r.sent)}.` : r.style ? 'Written with your style file.' : '',
      ),
      h(
        'div',
        { class: 'row' },
        !app.phone &&
          r.can.nightShift &&
          btn('Give to Night shift', () =>
            act(async () => {
              await post('sent');
              app.open('night-shift', r.job);
            }),
          ),
        btn('Copy the prompt', () => app.copy(r.prompt), 'primary'),
      ),
    );
  }

  // ---- Past ones -------------------------------------------------------------------------------------

  async function showPast() {
    if (!(await safe())) return;
    const all = await act(() => app.api('GET /rambles'));
    if (!all || gone) return;
    view = 'past';
    const list = h('ul', { class: 'ramble-past' });
    const show = (find = '') => {
      const hits = all.filter((x) => `${x.title ?? ''} ${x.start}`.toLowerCase().includes(find.toLowerCase()));
      list.replaceChildren(
        ...hits.map((x) =>
          h(
            'li',
            {},
            h(
              'button',
              { type: 'button', class: 'ramble-open', onClick: () => act(() => open(x.id)) },
              h('span', { class: 'ramble-past-title' }, x.title ?? x.start),
              x.title && h('span', { class: 'muted small' }, x.start),
              h(
                'span',
                { class: 'label' },
                [
                  `${when(x.updated)}, from ${x.from}`,
                  x.state === 'writing'
                    ? 'being written'
                    : x.ready
                      ? x.open
                        ? `${x.open} still to answer`
                        : 'prompt ready'
                      : 'not a prompt yet',
                  x.sent && 'given to Night shift',
                ]
                  .filter(Boolean)
                  .join(' · '),
              ),
            ),
            !app.phone && btn('Remove', () => remove(x), 'quiet', { 'aria-label': `Remove ${x.title ?? x.start}` }),
          ),
        ),
      );
    };
    show();
    root.replaceChildren(
      h('div', { class: 'row apart' }, h('h3', { tabIndex: -1 }, 'Past ones'), btn('New page', fresh)),
      all.length > 6
        ? h('input', {
            type: 'search',
            placeholder: 'Find one',
            'aria-label': 'Find one',
            onInput: (e) => show(e.target.value),
          })
        : '',
      all.length ? list : h('p', { class: 'muted' }, 'Nothing here yet. Everything you say or type is kept here.'),
    );
  }
  async function remove(x) {
    const ok = await app.confirm({
      title: 'Remove this one?',
      text: 'Your words and the prompt both go. This can’t be undone.',
      yes: 'Remove it',
    });
    if (!ok) return;
    await act(() => app.api(`DELETE /rambles/${x.id}`));
    if (r?.id === x.id) {
      r = null;
      page.value = '';
    }
    showPast();
  }

  async function open(id) {
    r = await get(id);
    editing = false;
    asking = 0;
    page.value = r.text;
    if (r.prompt || r.state === 'writing') showResult();
    else showWrite();
  }
  /** Gets the open one again and shows it where they are. */
  async function refresh() {
    if (!r) return;
    const next = await get(r.id);
    if (gone || next.id !== r.id) return;
    r = next;
    if (view === 'result') showResult();
  }

  // ---- Starting ---------------------------------------------------------------------------------------

  async function begin() {
    const kept = backup.read();
    if (typeof kept?.text === 'string' && kept.text.trim()) {
      // Words this device had but the PC never got. Show them first, then try to hand them over.
      held = { id: kept.id ?? null, rev: kept.rev ?? null };
      if (page.value !== kept.text) page.value = kept.text;
      if (!page.isConnected) showWrite();
      try {
        const all = await app.api('GET /rambles');
        r = all.some((x) => x.id === held.id) ? { ...(await get(held.id)), rev: held.rev } : null;
      } catch {
        return unsaved();
      }
      held = null;
      await saveWords();
      if (page.value !== r?.text) return; // It says so, and keeps trying.
      r = await get(r.id);
      if (!app.data?.text) {
        // Drawing it again would cut off someone who is talking.
        if (!gone && view === 'write' && document.activeElement !== page) showWrite();
        return;
      }
    }
    if (typeof app.data?.text === 'string' && app.data.text.trim()) {
      r = await app.api('POST /rambles', { text: app.data.text, handed: true });
      app.data = null;
    } else if (!r) {
      const [last] = await app.api('GET /rambles');
      const recent = last && Date.now() - last.updated < 60 * 60_000;
      if (last && (!last.ready || last.state === 'writing' || recent)) r = await get(last.id);
    }
    if (gone) return;
    page.value = r?.text ?? '';
    if (r?.prompt || r?.state === 'writing') showResult();
    else showWrite();
  }

  const leaving = () => {
    if (document.visibilityState === 'hidden') saveWords();
    else if (view === 'result' && r?.state === 'writing') act(refresh);
  };
  document.addEventListener('visibilitychange', leaving);

  app.on('changed', async ({ id, rev, state, gone: removed }) => {
    if (gone || id !== r?.id || removed) return;
    if (view === 'write' && (saving || (rev === r.rev && state === r.state))) return;
    const next = await get(id).catch(() => null);
    if (!next || gone || r?.id !== id) return;
    if (view === 'write') {
      // Someone is adding to it on another device. Follow along, unless there is something unsaved here.
      if (!saving && page.value === r.text) {
        r = next;
        if (page.value !== r.text) page.value = r.text;
      }
      return;
    }
    // Don't redraw while they are typing an answer or editing the prompt.
    if (
      next.state === r.state &&
      root.contains(document.activeElement) &&
      /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)
    )
      return;
    if (editing && next.state !== 'writing') return;
    r = next;
    if (view === 'result') showResult();
  });

  root.append(h('p', { class: 'muted busy' }, 'Opening…'));
  begin().catch((err) => {
    if (gone) return;
    showWrite();
    status.textContent = err.message;
    status.classList.add('bad');
  });

  return {
    destroy() {
      if (view === 'write') saveWords();
      gone = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', leaving);
    },
  };
}
