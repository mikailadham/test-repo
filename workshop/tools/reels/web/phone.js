/** Reel catcher on a phone: pick screenshots, see them arrive, see what's new. */
import { makeSender, plural, showSending, siteLink, when } from './shared.js';

export function mount(el, app) {
  const { h } = app;
  const android = /android/i.test(navigator.userAgent);
  let data = null;
  let fresh = null;
  let gone = false;

  // Naming the kinds makes iPhones turn their own photo format into one everything can read.
  const pick = h('input', {
    type: 'file',
    id: 'reels-pick',
    accept: 'image/png,image/jpeg,image/webp',
    multiple: true,
  });
  pick.addEventListener('change', () => {
    if (pick.files.length) sender.add(pick.files);
    pick.value = '';
  });
  const drop = h(
    'label',
    { class: 'reels-pick', htmlFor: 'reels-pick' },
    h('span', { class: 'reels-pick-icon', 'aria-hidden': 'true' }),
    h('strong', {}, 'Pick screenshots'),
    h('span', { class: 'muted small' }, 'They send as soon as you’ve picked them.'),
  );
  const opened = new Set();
  const sending = h('div', { class: 'reels-sent stack' });
  const keys = h('div', { class: 'reels-sent' });
  const results = h('div', { class: 'stack loose' });
  el.replaceChildren(h('div', { class: 'reels reels-onphone' }, h('div', {}, pick, drop), sending, keys, results));

  const sender = makeSender(app, () => {
    drop.classList.toggle('small', sender.items.length > 0 || Boolean(data?.batches.length));
    sending.replaceChildren(
      ...[
        showSending(app, sender),
        sender.busy && h('p', { class: 'muted small' }, 'Keep this page open until it says done.'),
      ].filter(Boolean),
    );
  });

  function batch(b, first) {
    const all = b.found.map((f) => data.known[f.known]).filter(Boolean);
    const of = (match) => all.filter((k) => k.match === match && !(match === 'new' && k.skip));
    const [news, close, have] = ['new', 'close', 'have'].map(of);
    const effect = (k) => data.effects.find((e) => e.id === k.effect);
    const link = (k) => (effect(k) ? siteLink(h, data.site, effect(k)) : 'one that isn’t on your site any more');
    const note = (k) => !k.sure && !k.fixed && h('span', { class: 'chip' }, 'Not sure');
    const count = b.pictures.length;
    const head =
      b.state === 'ready'
        ? all.length
          ? [
              news.length && `${news.length} new`,
              close.length && `${close.length} close`,
              have.length && `${have.length} you have`,
            ]
              .filter(Boolean)
              .join(', ')
          : 'No effects found'
        : b.state === 'failed'
          ? 'Not read yet'
          : 'Claude is reading…';
    const body = h(
      'div',
      { class: 'stack' },
      h(
        'div',
        { class: 'reels-strip' },
        b.pictures.map((p, i) => h('img', { src: app.file(p.file), alt: `Screenshot ${i + 1} of ${count}` })),
      ),
      b.state === 'failed' && h('p', { class: 'muted' }, `${b.error} You can read it again on your PC.`),
      (b.state === 'reading' || b.state === 'waiting') &&
        h('p', { class: 'muted small' }, 'This usually takes under a minute. You can close this page now.'),
      news.length > 0 &&
        h(
          'ul',
          { class: 'reels-short' },
          news.map((k) =>
            h(
              'li',
              { class: 'is-new' },
              h('div', { class: 'row' }, h('strong', {}, k.name), note(k)),
              h('p', { class: 'muted small' }, k.plain),
            ),
          ),
        ),
      close.length > 0 &&
        h(
          'ul',
          { class: 'reels-short' },
          close.map((k) => h('li', {}, k.name, ': close to ', link(k), ' ', note(k))),
        ),
      have.length > 0 &&
        h(
          'ul',
          { class: 'reels-short' },
          have.map((k) => h('li', {}, k.name, ': you have it, as ', link(k), ' ', note(k))),
        ),
      news.length > 0 &&
        b.state === 'ready' &&
        h('p', { class: 'muted small' }, 'Pick which ones to build on your PC.'),
    );
    return h(
      'details',
      { class: 'reels-result', open: first },
      h(
        'summary',
        {},
        h('span', { class: 'reels-result-title' }, head),
        h('span', { class: 'label' }, `${when(b.at)} · ${plural(count, 'picture')}`),
      ),
      body,
    );
  }

  function showResults() {
    drop.classList.toggle('small', sender.items.length > 0 || data.batches.length > 0);
    const list = data.batches.slice(0, 6).map((b, i) => {
      const node = batch(b, i === 0 || opened.has(b.id));
      node.firstChild.addEventListener('click', () => (node.open ? opened.delete(b.id) : opened.add(b.id)));
      return node;
    });
    results.replaceChildren(
      ...list,
      ...(!data.batches.length
        ? [
            h(
              'p',
              { class: 'muted' },
              'Saw a video that lists website effects? Take screenshots of the list, then pick them here. Claude tells you which ones aren’t on your site yet.',
            ),
          ]
        : []),
      ...(android
        ? [
            h(
              'p',
              { class: 'muted small' },
              'Quicker next time: open the browser’s ⋮ menu and choose Add to Home screen. It opens right here.',
            ),
          ]
        : []),
    );
  }

  /** The address and key for the iPhone shortcut, for the few minutes the PC offers them. */
  function showKeys() {
    if (!fresh || android) return keys.replaceChildren();
    const row = (name, value) =>
      h(
        'div',
        { class: 'reels-copy' },
        h('span', { class: 'label' }, name),
        h('code', {}, value),
        h(
          'button',
          { class: 'btn', type: 'button', 'aria-label': `Copy ${name}`, onClick: () => app.copy(value) },
          'Copy',
        ),
      );
    keys.replaceChildren(
      h(
        'details',
        { class: 'card reels-keys', open: !sender.items.length },
        h('summary', {}, 'For your iPhone shortcut'),
        h(
          'p',
          { class: 'muted small' },
          'Follow the steps on your PC, and copy these when it asks. Don’t send them to anyone.',
        ),
        row('Address', fresh.url),
        row('Header 1', 'Authorization'),
        row('Header 1, its value', `Bearer ${fresh.key}`),
        row('Header 2', 'X-Workshop'),
        row('Header 2, its value', '1'),
      ),
    );
  }

  async function load() {
    try {
      const [items, shortcut] = await Promise.all([app.api('GET /items'), app.api('GET /shortcut')]);
      if (gone) return;
      data = items;
      fresh = shortcut.fresh;
      showResults();
      showKeys();
    } catch (err) {
      if (!gone && !data) results.replaceChildren(h('p', { class: 'bad' }, err.message));
    }
  }
  const back = () => document.visibilityState === 'visible' && load();
  document.addEventListener('visibilitychange', back);
  app.on('changed', load);
  load();
  return {
    destroy() {
      gone = true;
      document.removeEventListener('visibilitychange', back);
      sender.clear();
    },
  };
}
