/**
 * Setting up "Send to Workshop" in the iPhone's Share menu, in Apple's Shortcuts app.
 *
 * Each step says where it comes from. Steps marked `guide` match Apple's own Shortcuts guide. The rest
 * are how Shortcuts is known to work, but nobody has tried them on a real iPhone with Workshop yet.
 */
import { call } from '/web/app.js';
import { when } from './shared.js';

const HEADERS = (key) => [
  ['Authorization', `Bearer ${key}`],
  ['X-Workshop', '1'],
];

export function mountShortcut(el, app) {
  const { h } = app;
  let at = 0;
  let state = null;
  let clock = null;
  let gone = false;

  const btn = (text, onClick, kind = '') => h('button', { class: `btn ${kind}`, type: 'button', onClick }, text);
  const act = async (work) => {
    try {
      await work();
      await load();
    } catch (err) {
      app.toast(err.message);
    }
  };

  // ---- Pieces of the little iPhone ---------------------------------------------------------------

  const slot = (text) => h('span', { class: 'reels-slot' }, text);
  const action = (now, title, ...rest) =>
    h('div', { class: `reels-action${now ? ' now' : ''}` }, h('p', {}, title), ...rest);
  const line = (name, value) => h('div', { class: 'reels-line' }, h('span', {}, name), h('span', {}, value));
  const actions = {
    receive: (now) => action(now, ['Receive ', slot('Images'), ' input from ', slot('Share Sheet')]),
    repeat: (now) => action(now, ['Repeat with each item in ', slot('Shortcut Input')]),
    get: (now, { more, headers, body } = {}) =>
      h(
        'div',
        { class: 'reels-inside' },
        action(
          now,
          ['Get contents of ', slot(state.short)],
          more && line('Method', 'POST'),
          headers && line('Headers', '2 items'),
          headers && h('div', { class: 'reels-lines' }, line('Authorization', 'Bearer …'), line('X-Workshop', '1')),
          body && line('Request Body', 'File'),
          body && line('File', slot('Repeat Item')),
        ),
      ),
    show: (now) => h('div', { class: 'reels-inside' }, action(now, ['Show notification ', slot('Contents of URL')])),
    end: () => action(false, 'End Repeat'),
  };
  const all = { more: true, headers: true, body: true };

  const STEPS = [
    {
      title: 'Start a new shortcut',
      guide: true,
      text: [
        'Open the Shortcuts app and tap the + button. Tap New Shortcut at the top, tap Rename and call it Send to Workshop.',
      ],
      screen: () => [h('p', { class: 'reels-hollow' }, 'Add Action')],
    },
    {
      title: 'Put it in the Share menu',
      guide: true,
      text: ['Tap the ⓘ button, turn on Show in Share Sheet and tap Done.'],
      screen: () => [
        h(
          'div',
          { class: 'reels-setting' },
          h('span', {}, 'Show in Share Sheet'),
          h('span', { class: 'reels-switch' }),
        ),
      ],
    },
    {
      title: 'Let it take pictures only',
      guide: true,
      text: ['A box has appeared at the top. Tap Any, tap Clear, then turn on Images.'],
      screen: () => [actions.receive(true)],
    },
    {
      title: 'Go through them one by one',
      guide: true,
      text: [
        'Tap Add Action, find Repeat with Each and add it. It should say Shortcut Input. This lets you share a few screenshots at once.',
      ],
      screen: () => [actions.receive(), actions.repeat(true), actions.end()],
    },
    {
      title: 'Add your PC’s address',
      guide: true,
      text: [
        'Find the action Get Contents of URL and add it. It has to sit between Repeat and End Repeat, so drag it there if it doesn’t. Then paste the address into it.',
      ],
      copy: () => [['Address', state.fresh?.url]],
      screen: () => [actions.receive(), actions.repeat(), actions.get(true), actions.end()],
    },
    {
      title: 'Set it to send, with your key',
      text: [
        'Tap Show More and change Method to POST. Under Headers, add two. For each one, the name goes on the left and its value on the right.',
      ],
      copy: () =>
        HEADERS(state.fresh?.key ?? '').flatMap(([name, value], i) => [
          [`Header ${i + 1}`, name],
          ['its value', state.fresh && value],
        ]),
      screen: () => [
        actions.receive(),
        actions.repeat(),
        actions.get(true, { more: true, headers: true }),
        actions.end(),
      ],
    },
    {
      title: 'Put the picture in it',
      guide: true,
      text: ['Set Request Body to File. Tap the File line and choose Repeat Item.'],
      screen: () => [actions.receive(), actions.repeat(), actions.get(true, all), actions.end()],
    },
    {
      title: 'Let it tell you it worked',
      text: [
        'Find the action Show Notification and add it under Get Contents of URL, still inside the repeat. Clear its text and choose Contents of URL. It then shows what your PC answered.',
      ],
      screen: () => [actions.receive(), actions.repeat(), actions.get(false, all), actions.show(true), actions.end()],
    },
    {
      title: 'Try it',
      text: [
        'Open a screenshot in Photos, tap Share and pick Send to Workshop. The first time, your iPhone may ask if Shortcuts can use your network and send to this address. Allow both.',
      ],
      screen: () => [
        h('div', { class: 'reels-shot', 'aria-hidden': 'true' }),
        h(
          'div',
          { class: 'reels-share' },
          h('span', {}, 'Copy'),
          h('span', {}, 'Save to Files'),
          h('span', { class: 'now' }, 'Send to Workshop'),
        ),
      ],
    },
  ];

  const phone = (i) =>
    h(
      'div',
      {
        class: 'reels-phone',
        role: 'img',
        'aria-label': `What the iPhone looks like after this step: ${STEPS[i].title}`,
      },
      h('p', { class: 'reels-phone-title' }, 'Send to Workshop'),
      h('div', { class: 'reels-phone-screen' }, STEPS[i].screen()),
    );

  const copyRow = ([name, value]) =>
    h(
      'div',
      { class: 'reels-copy' },
      h('span', { class: 'label' }, name),
      h('code', {}, value ?? 'Make a key first'),
      value && btn('Copy', () => app.copy(value)),
    );

  function guide() {
    return h(
      'ol',
      { class: 'reels-steps' },
      STEPS.map((s, i) => {
        const open = i === at;
        return h(
          'li',
          { class: open ? 'open' : '' },
          h(
            'button',
            { type: 'button', class: 'reels-step', 'aria-expanded': String(open), onClick: () => go(i) },
            h('span', { class: 'reels-step-number' }, i + 1),
            s.title,
          ),
          open &&
            h(
              'div',
              { class: 'reels-step-body' },
              h(
                'div',
                { class: 'stack' },
                s.text.map((t) => h('p', {}, t)),
                s.copy?.().map(copyRow),
                h(
                  'p',
                  { class: 'muted small' },
                  s.guide
                    ? 'Matches Apple’s own guide. A button can look a little different on your iPhone.'
                    : 'Not tried on a real iPhone yet, so the words on screen may differ.',
                ),
                h(
                  'div',
                  { class: 'row' },
                  i > 0 && btn('Back', () => go(i - 1)),
                  i < STEPS.length - 1 && btn('Next', () => go(i + 1), 'primary'),
                ),
              ),
              phone(i),
            ),
        );
      }),
    );
  }
  function go(i) {
    at = i;
    show();
    el.querySelectorAll('.reels-step')[i]?.focus();
  }

  // ---- Keys ----------------------------------------------------------------------------------------

  async function cancel(key) {
    const ok = await app.confirm({
      title: 'Cancel this key?',
      text: 'The shortcut on your iPhone stops working straight away. You can make a new key any time.',
      yes: 'Cancel the key',
      no: 'Keep it',
    });
    if (!ok) return;
    await act(async () => {
      await app.api(`DELETE /shortcut/${key.id}`);
      app.toast('Cancelled. That shortcut can’t send anything now.');
    });
  }

  function keys() {
    const now = state.phones.url;
    return state.keys.map((k) => {
      const old = new URL(k.url);
      const moved = now && old.origin !== now;
      const fixed = moved && k.url.replace(old.origin, now);
      return h(
        'div',
        { class: 'card stack' },
        h(
          'div',
          { class: 'row apart' },
          h(
            'div',
            {},
            h('p', {}, 'Your iPhone key'),
            h(
              'p',
              { class: 'muted small' },
              `Made ${when(k.at)}. ${k.used ? `Last used ${when(k.used)}.` : 'Not used yet.'} It can only send pictures here.`,
            ),
          ),
          btn('Cancel this key', () => cancel(k)),
        ),
        moved &&
          h(
            'div',
            { class: 'reels-unsure' },
            h(
              'p',
              {},
              h('strong', {}, 'Your PC’s address has changed. '),
              'Open the shortcut and paste this over the old address. The key is still good.',
            ),
            copyRow(['Address', fixed]),
          ),
      );
    });
  }

  function intro() {
    if (!state.phones.on)
      return h(
        'div',
        { class: 'card stack' },
        h('h3', {}, 'Turn phones on first'),
        h(
          'p',
          { class: 'muted' },
          'Your iPhone reaches this PC over your home Wi-Fi, and that is off right now. It goes off again each time Workshop closes. Windows may ask if Node.js can use your network. Allow it on private networks only.',
        ),
        h(
          'div',
          {},
          btn('Turn phones on', () => act(() => call('_', 'POST /phones', { on: true })), 'primary'),
        ),
      );
    if (state.fresh) {
      const mins = Math.max(1, Math.round((state.fresh.ends - Date.now()) / 60_000));
      return h(
        'div',
        { class: 'card stack' },
        h('h3', {}, 'Your key is ready'),
        h(
          'p',
          {},
          'On your iPhone, open Reel catcher in Workshop. The address and key are there with a Copy button each, so you don’t have to type them. Then follow the steps.',
        ),
        h(
          'p',
          { class: 'muted small' },
          `They stay there for about ${mins} more ${mins === 1 ? 'minute' : 'minutes'}. After that, make a new key.`,
        ),
      );
    }
    return h(
      'div',
      { class: 'card stack' },
      h('h3', {}, state.keys.length ? 'Set up another iPhone' : 'Send from the Share menu'),
      h(
        'p',
        { class: 'muted' },
        'Take a screenshot, tap Share, tap Send to Workshop. You set it up once. First make a key, which lets that shortcut send pictures here and do nothing else.',
      ),
      h(
        'div',
        {},
        btn('Make a key', () => act(() => app.api('POST /shortcut')), state.keys.length ? '' : 'primary'),
      ),
    );
  }

  function show() {
    if (gone || !state) return;
    el.replaceChildren(
      h(
        'div',
        { class: 'stack loose' },
        intro(),
        ...keys(),
        guide(),
        h(
          'div',
          { class: 'stack tight' },
          h('h3', {}, 'If it stops working'),
          h(
            'ul',
            { class: 'reels-notes' },
            h(
              'li',
              {},
              'Workshop has to be open on your PC with phones turned on, and your iPhone has to be on the same Wi-Fi.',
            ),
            h(
              'li',
              {},
              'Your router can give your PC a new address. This page tells you when it has, and what to paste. Many routers can keep the address the same: look for “address reservation” in the router’s settings.',
            ),
            h(
              'li',
              {},
              'Lost your phone, or shared the shortcut by mistake? Cancel the key above. The key is inside the shortcut, so don’t send the shortcut to anyone.',
            ),
          ),
        ),
        h(
          'p',
          { class: 'muted small' },
          'Android can’t share straight into a page like this one. On Android, open Reel catcher and tap Pick screenshots.',
        ),
      ),
    );
  }

  async function load() {
    const [mine, phones] = await Promise.all([app.api('GET /shortcut'), call('_', 'GET /phones')]);
    // A key can also be cancelled in Set up, so only show the ones that still work.
    const working = new Set(phones.devices.map((d) => d.id));
    const url = mine.fresh?.url ?? mine.keys.at(-1)?.url;
    state = {
      phones,
      fresh: mine.fresh,
      keys: mine.keys.filter((k) => working.has(k.id)),
      short: url ? new URL(url).host : 'your PC’s address',
    };
    clearTimeout(clock);
    if (state.fresh) clock = setTimeout(reload, Math.min(60_000, state.fresh.ends - Date.now() + 500));
    show();
  }
  const reload = () => load().catch((err) => app.toast(err.message));
  const stop = app.on('changed', (d) => d.shortcut && reload());
  el.replaceChildren(h('p', { class: 'muted busy' }, 'Opening…'));
  reload();
  return {
    destroy() {
      gone = true;
      clearTimeout(clock);
      stop();
    },
  };
}
