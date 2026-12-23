/** Reel catcher on the PC: what's new in the last screenshots, the wish list, and the iPhone shortcut. */
import { asJob, asWords, makeSender, plural, showSending, siteLink, when } from './shared.js';
import { mountShortcut } from './shortcut.js';

const GROUPS = [
  { match: 'new', title: 'New' },
  { match: 'close', title: 'Close to it' },
  { match: 'have', title: 'You have it' },
];
const YES = { new: 'Yes, it’s new', close: 'Yes, it’s close', have: 'Yes, I have it' };
const TYPES = 'image/png,image/jpeg,image/webp,image/gif,image/avif';

export function mount(el, app) {
  const { h } = app;
  const off = new AbortController();
  const ui = { tab: 'caught', chosen: new Set(), editing: null, allFor: new Set() };
  let data = null;
  let shortcut = null;

  const top = h('div', { class: 'reels-top' });
  const sending = h('div', { class: 'reels-sent' });
  const tabs = h('div', { class: 'reels-tabs', role: 'tablist', 'aria-label': 'Reel catcher' });
  const main = h('div', { class: 'reels-main', role: 'tabpanel' });
  const bar = h('div', { class: 'reels-bar', hidden: true });
  const foot = h('div', { class: 'reels-foot' });
  const hint = h('div', { class: 'reels-hint', hidden: true }, h('p', {}, 'Drop to catch them'));
  el.replaceChildren(h('div', { class: 'reels' }, tabs, top, sending, main, bar, foot, hint));

  const sender = makeSender(app, () => showSent());
  /** Once a batch is on the page it speaks for itself, so only problems and repeats stay up. */
  function showSent() {
    const quiet = !sender.busy && sender.items.every((i) => i.state === 'sent');
    const shown = data?.batches.some((b) => b.id === sender.items[0]?.batch);
    sending.hidden = ui.tab !== 'caught';
    sending.replaceChildren(...(quiet && shown ? [] : [showSending(app, sender, jump)].filter(Boolean)));
  }
  /** Brings a batch into view, for a picture that was here already. */
  function jump(id) {
    if (!cards.has(id)) ui.all = true;
    showMain();
    const node = cards.get(id)?.node;
    node?.scrollIntoView({ block: 'start', behavior: app.reduced ? 'auto' : 'smooth' });
    node?.focus({ preventScroll: true });
  }
  const pick = h('input', { type: 'file', accept: TYPES, multiple: true, hidden: true });
  pick.addEventListener('change', () => {
    take(pick.files);
    pick.value = '';
  });
  const choose = () => pick.click();
  function take(files) {
    if (!sender.add(files)) return app.toast('That isn’t a picture. Drop a screenshot.');
    if (ui.tab !== 'caught') openTab('caught');
  }

  /** Runs something from a button and says so when it fails. */
  const act = async (work) => {
    try {
      return await work();
    } catch (err) {
      app.toast(err.message);
    }
  };
  const btn = (text, onClick, kind = '') => h('button', { class: `btn ${kind}`, type: 'button', onClick }, text);
  const effect = (id) => data.effects.find((e) => e.id === id);

  // ---- The answer at the top ------------------------------------------------------------------

  function showTop() {
    const last = data.batches[0];
    const zone = h(
      'div',
      { class: 'reels-zone' },
      h('p', {}, 'Drop screenshots here'),
      h('div', { class: 'row' }, btn('Choose files', choose, last ? '' : 'primary'), pick),
      h('p', { class: 'muted small' }, 'Or copy a picture and press Ctrl + V.'),
    );
    top.classList.toggle('first', !last);
    top.replaceChildren(answer(last), zone);
  }

  function answer(last) {
    const say = (big, small) =>
      h(
        'div',
        { class: 'reels-answer', role: 'status' },
        h('p', { class: 'reels-big' }, big),
        h('p', { class: 'muted' }, small),
      );
    if (!last)
      return say(
        'What’s new in that reel?',
        `Send a screenshot of a video that lists website effects. Claude checks each one against the ${data.effects.length} on your site and tells you which are new.`,
      );
    if (last.state === 'waiting') return say('Pictures coming in…', 'Claude starts when the last one is here.');
    if (last.state === 'reading')
      return say(`Reading ${plural(last.pictures.length, 'picture')}…`, 'You can carry on with something else.');
    if (last.state === 'failed') return say('That one didn’t get read', last.error);
    const n = (match) =>
      last.found.filter((f) => data.known[f.known]?.match === match && !data.known[f.known].skip).length;
    const [fresh, close, have] = [n('new'), n('close'), n('have')];
    if (!last.found.length)
      return say('No effects in that one', 'Claude couldn’t see any website effects in your last pictures.');
    const rest = [
      have && `${have === 1 ? '1 is' : `${have} are`} on your site already`,
      close && `${close === 1 ? '1 is' : `${close} are`} close`,
    ];
    const words = rest.filter(Boolean).join(' and ');
    return say(
      fresh
        ? [h('span', { class: 'reels-count' }, fresh), fresh === 1 ? ' new effect' : ' new effects']
        : 'Nothing new',
      `In your last ${last.pictures.length === 1 ? 'picture' : `${last.pictures.length} pictures`}.${words ? ` ${words[0].toUpperCase()}${words.slice(1)}.` : ''}`,
    );
  }

  // ---- Tabs -----------------------------------------------------------------------------------

  function showTabs() {
    const tab = (id, name, count) =>
      h(
        'button',
        {
          type: 'button',
          role: 'tab',
          value: id,
          tabIndex: ui.tab === id ? 0 : -1,
          'aria-selected': String(ui.tab === id),
          onClick: () => openTab(id),
          onKeydown: (e) => {
            const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
            if (!step) return;
            const all = [...tabs.children];
            const next = all[(all.indexOf(e.currentTarget) + step + all.length) % all.length].value;
            openTab(next);
            tabs.querySelector(`[value="${next}"]`).focus();
          },
        },
        name,
        count ? h('span', { class: 'reels-tab-count' }, count) : null,
      );
    tabs.replaceChildren(
      tab('caught', 'Caught'),
      tab('wishes', 'Wish list', data.wishes.filter((id) => !data.known[id].skip).length),
      tab('shortcut', 'iPhone Share menu'),
    );
  }
  function openTab(id) {
    ui.tab = id;
    ui.editing = null;
    render();
  }

  // ---- One effect -----------------------------------------------------------------------------

  function save(k, match, id) {
    return act(async () => {
      await app.api(`POST /known/${k.id}`, { match, effect: id });
      ui.editing = null;
      if (match === 'have') ui.chosen.delete(k.id);
      await load();
      app.toast('Saved. It will stay that way when this one turns up again.');
    });
  }

  function editor(k, where) {
    const e = ui.editing;
    const name = `reels-match-${k.id}`;
    const which = h(
      'select',
      { 'aria-label': 'Which effect on your site', onChange: () => (e.effect = which.value) },
      h('option', { value: '', disabled: true, selected: !effect(e.effect) }, 'Which one on your site?'),
      data.effects
        .toSorted((a, b) => a.name.localeCompare(b.name))
        .map((x) => h('option', { value: x.id, selected: x.id === e.effect }, x.name)),
    );
    which.hidden = e.match === 'new';
    return h(
      'fieldset',
      { class: 'reels-edit' },
      h('legend', {}, `What is ${k.name}?`),
      h(
        'div',
        { class: 'reels-choices' },
        [
          ['have', 'I have it'],
          ['close', 'Close to one I have'],
          ['new', 'New'],
        ].map(([match, text]) =>
          h(
            'label',
            {},
            h('input', {
              type: 'radio',
              name,
              checked: e.match === match,
              onChange: () => {
                e.match = match;
                which.hidden = match === 'new';
              },
            }),
            text,
          ),
        ),
      ),
      which,
      h(
        'div',
        { class: 'row' },
        btn('Save', () => (e.match !== 'new' && !e.effect ? which.focus() : save(k, e.match, e.effect)), 'primary'),
        btn('Cancel', () => change(null, where)),
      ),
    );
  }
  /** Opens or closes the editor for one effect in one place, and keeps the keyboard there. */
  function change(k, where) {
    const was = ui.editing;
    ui.editing = k && { id: k.id, where, match: k.match, effect: k.effect };
    showMain();
    if (k) main.querySelector('.reels-edit input:checked')?.focus();
    else if (was) main.querySelector(`[data-change="${was.where}:${was.id}"]`)?.focus();
  }

  function row(k, { where, found, onLook, extra = [] }) {
    const mine = effect(k.effect);
    const canPick = k.match !== 'have';
    const id = `reels-${where}-${k.id}`;
    const open = ui.editing?.id === k.id && ui.editing.where === where;
    const changeIt = (text, kind) =>
      !open &&
      h(
        'button',
        {
          class: kind,
          type: 'button',
          'data-change': `${where}:${k.id}`,
          'aria-label': `${text}: ${k.name}`,
          onClick: () => change(k, where),
        },
        text,
      );
    const place = [
      found?.number && `no. ${found.number}`,
      found?.pictures.length && found.of > 1 && `picture ${found.pictures.join(' and ')}`,
    ]
      .filter(Boolean)
      .join(', ');
    return h(
      'li',
      { class: `reels-effect is-${k.match}`, onMouseenter: onLook, onFocusin: onLook },
      canPick
        ? h('input', {
            type: 'checkbox',
            id,
            checked: ui.chosen.has(k.id),
            'data-pick': k.id,
            onChange: (e) => {
              if (e.target.checked) ui.chosen.add(k.id);
              else ui.chosen.delete(k.id);
              showBar();
            },
          })
        : h('span', { class: 'reels-mark', 'aria-hidden': 'true' }),
      h(
        'div',
        { class: 'stack tight' },
        h(
          'div',
          { class: 'reels-name' },
          h(
            'div',
            {},
            canPick ? h('label', { htmlFor: id }, k.name) : h('strong', {}, k.name),
            place && h('span', { class: 'label' }, place),
          ),
          k.sure || k.fixed ? changeIt('Change', 'reels-link reels-change') : null,
        ),
        found?.as && h('p', { class: 'muted small' }, `This one calls it “${found.as}”.`),
        k.plain && h('p', {}, k.plain),
        k.match !== 'new' &&
          h(
            'p',
            {},
            k.match === 'have' ? 'On your site as ' : 'Close to ',
            mine ? siteLink(h, data.site, mine) : 'an effect that isn’t on your site any more',
            '.',
          ),
        !open &&
          (k.sure || k.fixed
            ? (k.fixed || k.why) && h('p', { class: 'muted small' }, k.fixed ? 'You decided this.' : k.why)
            : h(
                'div',
                { class: 'reels-unsure' },
                h('p', { class: 'small' }, h('strong', {}, 'Claude isn’t sure. '), k.why),
                h(
                  'div',
                  { class: 'row' },
                  btn(YES[k.match], () => save(k, k.match, k.effect)),
                  changeIt('Change it', 'btn'),
                ),
              )),
        open && editor(k, where),
        extra,
      ),
    );
  }

  // ---- Batches --------------------------------------------------------------------------------

  function look(src, alt) {
    const box = h(
      'dialog',
      { class: 'reels-look', onClose: () => box.remove(), onClick: () => box.close() },
      h('img', { src, alt }),
      h('button', { class: 'btn', type: 'button' }, 'Close'),
    );
    document.body.append(box);
    box.showModal();
  }

  function batchCard(b) {
    const order = new Map(b.pictures.map((p, i) => [p.id, i + 1]));
    const alt = (n) => (b.pictures.length > 1 ? `Screenshot ${n} of ${b.pictures.length}` : 'The screenshot');
    const big = h('img', {});
    const thumbs = h('div', { class: 'reels-strip' });
    const show = (id) => {
      const p = b.pictures.find((x) => x.id === id) ?? b.pictures[0];
      if (!p || big.dataset.id === p.id) return;
      Object.assign(big, { src: app.file(p.file), alt: alt(order.get(p.id)), width: p.width, height: p.height });
      big.dataset.id = p.id;
      for (const t of thumbs.children) t.setAttribute('aria-pressed', String(t.value === p.id));
    };
    if (b.pictures.length > 1)
      thumbs.append(
        ...b.pictures.map((p) =>
          h(
            'button',
            {
              type: 'button',
              value: p.id,
              'aria-label': `Show ${alt(order.get(p.id)).toLowerCase()}`,
              onClick: () => show(p.id),
            },
            h('img', { src: app.file(p.file), alt: '' }),
          ),
        ),
      );
    show();

    const items = b.found
      .map((f) => ({ f, k: data.known[f.known] }))
      .filter(({ k }) => k)
      .sort((x, y) => (x.f.number ?? 999) - (y.f.number ?? 999));
    const group = ({ match, title }) => {
      const inIt = items.filter(({ k }) => k.match === match && !(match === 'new' && k.skip));
      if (!inIt.length) return null;
      return h(
        'section',
        { class: `reels-group is-${match}` },
        h('h4', {}, title, h('span', {}, inIt.length)),
        h(
          'ul',
          {},
          inIt.map(({ f, k }) =>
            row(k, {
              where: b.id,
              found: { ...f, of: b.pictures.length, pictures: f.pictures.map((id) => order.get(id)).filter(Boolean) },
              onLook:
                b.pictures.length > 1 && f.pictures.length
                  ? () => !f.pictures.includes(big.dataset.id) && show(f.pictures[0])
                  : null,
            }),
          ),
        ),
      );
    };
    const skipped = items.filter(({ k }) => k.match === 'new' && k.skip).length;
    const busy = b.state === 'reading' || b.state === 'waiting';
    return h(
      'article',
      { class: `reels-batch${busy ? ' busy-now' : ''}`, tabIndex: -1 },
      h(
        'header',
        { class: 'row apart' },
        h('p', { class: 'label' }, `${when(b.at)} · from ${b.from} · ${plural(b.pictures.length, 'picture')}`),
        h(
          'div',
          { class: 'row' },
          b.state === 'reading' && btn('Stop', () => act(() => app.api(`POST /batches/${b.id}/stop`)), 'quiet small'),
          !busy && btn('Read again', () => act(() => app.api(`POST /batches/${b.id}/again`)), 'quiet small'),
          !busy && btn('Remove', () => remove(b), 'quiet small'),
        ),
      ),
      h(
        'div',
        { class: 'reels-pair' },
        h(
          'div',
          { class: 'reels-pics' },
          h(
            'button',
            {
              class: 'reels-pic',
              type: 'button',
              'aria-label': 'Show the picture bigger',
              onClick: () => look(big.src, big.alt),
            },
            big,
          ),
          thumbs,
        ),
        h(
          'div',
          { class: 'stack loose' },
          busy &&
            h(
              'p',
              { class: 'busy muted' },
              b.state === 'reading'
                ? 'Claude is reading. This usually takes under a minute.'
                : 'Waiting for the last picture…',
            ),
          b.state === 'failed' &&
            h(
              'div',
              { class: 'stack' },
              h('p', { class: 'bad' }, b.error),
              h(
                'div',
                {},
                btn('Read it again', () => act(() => app.api(`POST /batches/${b.id}/again`)), 'primary'),
              ),
            ),
          b.state === 'ready' &&
            !items.length &&
            h('p', { class: 'muted' }, 'Claude saw no website effects here. If there are some, read it again.'),
          GROUPS.map(group),
          skipped > 0 &&
            h(
              'p',
              { class: 'muted small' },
              `${plural(skipped, 'new one')} you said no to. You can bring ${skipped === 1 ? 'it' : 'them'} back in the wish list.`,
            ),
        ),
      ),
    );
  }

  async function remove(b) {
    const ok = await app.confirm({
      title: 'Remove this batch?',
      text: 'Its pictures and list go away, and effects found only here leave your wish list. Your corrections are kept.',
      yes: 'Remove it',
    });
    if (ok) await act(() => app.api(`DELETE /batches/${b.id}`));
  }

  // A card is only drawn again when something in it changed, so pictures don't blink.
  const cards = new Map();
  function card(b) {
    const about = b.found.map((f) => data.known[f.known]);
    const editing = ui.editing?.where === b.id ? ui.editing.id : null;
    const mark = JSON.stringify([b, about, editing, data.site]);
    if (cards.get(b.id)?.mark !== mark) cards.set(b.id, { mark, node: batchCard(b) });
    return cards.get(b.id).node;
  }

  // ---- Wish list ------------------------------------------------------------------------------

  function showWishes() {
    const all = data.wishes.map((id) => data.known[id]);
    const want = all.filter((k) => !k.skip);
    const skipped = all.filter((k) => k.skip);
    const picture = (k) => {
      for (const b of data.batches) {
        const f = b.found.find((x) => x.known === k.id);
        const p = f && b.pictures.find((x) => x.id === f.pictures[0]);
        if (p) return p;
      }
      return null;
    };
    const times = (k) => data.batches.filter((b) => b.found.some((f) => f.known === k.id)).length;
    const item = (k) => {
      const p = picture(k);
      const node = row(k, {
        where: 'wish',
        extra: h(
          'div',
          { class: 'row small muted' },
          k.sent &&
            h(
              'span',
              { class: 'chip' },
              `Sent to ${k.sent.to === 'ramble' ? 'Rambling to prompt' : 'Night shift'}, ${when(k.sent.at)}`,
            ),
          times(k) > 1 && h('span', {}, `Seen in ${times(k)} batches`),
          h('button', { class: 'reels-link', type: 'button', onClick: () => skip(k, true) }, 'Not for me'),
        ),
      });
      if (p)
        node.append(
          h(
            'button',
            {
              class: 'reels-peek',
              type: 'button',
              'aria-label': `Show the picture with ${k.name}`,
              onClick: () => look(app.file(p.file), `The screenshot with ${k.name}`),
            },
            h('img', { src: app.file(p.file), alt: '' }),
          ),
        );
      return node;
    };
    return [
      !want.length &&
        h(
          'p',
          { class: 'muted reels-empty' },
          'Nothing here yet. New effects you catch are kept here, once each, until you build them.',
        ),
      want.length > 0 &&
        h(
          'div',
          { class: 'row apart' },
          h('p', { class: 'muted' }, 'Every new effect you’ve caught, once each. Tick the ones you want to build.'),
          btn('Tick all', () => {
            for (const k of want) ui.chosen.add(k.id);
            ticks();
          }),
        ),
      want.length > 0 && h('ul', { class: 'reels-wishes' }, want.map(item)),
      skipped.length > 0 &&
        h(
          'details',
          { class: 'reels-more' },
          h('summary', {}, `Not for me (${skipped.length})`),
          h(
            'ul',
            {},
            skipped.map((k) =>
              h(
                'li',
                { class: 'row apart' },
                h('span', {}, k.name),
                btn('Bring it back', () => skip(k, false)),
              ),
            ),
          ),
        ),
    ];
  }
  const skip = (k, on) =>
    act(async () => {
      ui.chosen.delete(k.id);
      await app.api(`POST /known/${k.id}/skip`, { skip: on });
    });

  // ---- Sending the chosen ones on --------------------------------------------------------------

  function ticks() {
    for (const box of main.querySelectorAll('[data-pick]')) box.checked = ui.chosen.has(box.dataset.pick);
    showBar();
  }
  function showBar() {
    for (const id of ui.chosen) if (!data.known[id] || data.known[id].match === 'have') ui.chosen.delete(id);
    const n = ui.chosen.size;
    bar.hidden = !n || ui.tab === 'shortcut';
    if (!n) return;
    const send = (to) =>
      act(async () => {
        const chosen = [...ui.chosen].map((id) => data.known[id]);
        await app.api('POST /sent', { to, ids: chosen.map((k) => k.id) });
        app.open(to, to === 'ramble' ? { text: asWords(chosen, data.effects) } : asJob(chosen, data.effects));
      });
    bar.replaceChildren(
      h('p', {}, h('strong', {}, n), ' chosen'),
      h(
        'div',
        { class: 'row' },
        btn(
          'Clear',
          () => {
            ui.chosen.clear();
            ticks();
          },
          'quiet',
        ),
        data.can.nightShift && btn('Give to Night shift', () => send('night-shift')),
        data.can.ramble && btn('Make a prompt', () => send('ramble'), 'primary'),
        !data.can.ramble &&
          !data.can.nightShift &&
          h('p', { class: 'muted small' }, 'Rambling to prompt and Night shift aren’t ready yet.'),
      ),
    );
  }

  // ---- The site's address -----------------------------------------------------------------------

  function showFoot() {
    if (foot.contains(document.activeElement)) return;
    const box = h('input', { type: 'url', value: data.site, 'aria-label': 'Your site’s address' });
    const form = h(
      'form',
      {
        class: 'row',
        onSubmit: (e) => {
          e.preventDefault();
          act(async () => {
            box.value = (await app.api('POST /settings', { site: box.value })).site;
            app.toast('Saved. Links go there now.');
          });
        },
      },
      box,
      h('button', { class: 'btn', type: 'submit' }, 'Save'),
    );
    foot.replaceChildren(
      h(
        'details',
        { class: 'reels-more' },
        h('summary', {}, 'Your site’s address'),
        h('p', { class: 'muted small' }, 'Links to effects you have go here.'),
        form,
      ),
    );
  }

  // ---- All of it --------------------------------------------------------------------------------

  function showMain() {
    if (ui.tab !== 'shortcut') {
      shortcut?.destroy();
      shortcut = null;
    }
    if (ui.tab === 'shortcut') {
      if (!shortcut) shortcut = mountShortcut(main, app);
    } else if (ui.tab === 'wishes') main.replaceChildren(...showWishes().filter(Boolean));
    else {
      const many = data.batches.slice(0, ui.all ? undefined : 8);
      main.replaceChildren(
        ...many.map(card),
        ...(many.length < data.batches.length
          ? [
              h(
                'div',
                {},
                btn(`Show ${data.batches.length - many.length} older`, () => {
                  ui.all = true;
                  showMain();
                }),
              ),
            ]
          : []),
      );
    }
  }
  function render() {
    if (!data) return;
    top.hidden = ui.tab !== 'caught';
    showTop();
    showSent();
    showTabs();
    showMain();
    showBar();
    showFoot();
  }

  let asked = 0;
  async function load() {
    const mine = ++asked;
    try {
      const next = await app.api('GET /items');
      if (mine !== asked || off.signal.aborted) return;
      data = next;
      render();
    } catch (err) {
      if (!data) top.replaceChildren(h('p', { class: 'bad' }, err.message));
    }
  }

  // ---- Dropping and pasting ----------------------------------------------------------------------

  const area = el.closest('.panel-body') ?? el;
  const holds = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  const listen = (target, name, fn) => target.addEventListener(name, fn, { signal: off.signal });
  let depth = 0;
  const over = (on) => {
    depth = on ? depth : 0;
    hint.hidden = !on;
  };
  listen(area, 'dragenter', (e) => holds(e) && (depth++, over(true)));
  listen(area, 'dragleave', (e) => holds(e) && --depth <= 0 && over(false));
  listen(area, 'dragover', (e) => holds(e) && e.preventDefault());
  listen(area, 'drop', (e) => {
    if (!holds(e)) return;
    e.preventDefault();
    over(false);
    take(e.dataTransfer.files);
  });
  listen(document, 'paste', (e) => {
    const files = [...(e.clipboardData?.files ?? [])];
    // Leave it alone when the person is working in another tool.
    const at = document.activeElement?.closest?.('.panel-body');
    if (!files.length || e.defaultPrevented || (at && at !== area)) return;
    e.preventDefault();
    take(files);
  });

  app.on('changed', load);
  load();
  return {
    destroy() {
      off.abort();
      shortcut?.destroy();
      sender.clear();
    },
  };
}
