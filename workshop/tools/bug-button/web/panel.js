import { makeEditor } from './editor.js';
import { fromKeyPress, shortcutName, shortcutProblem } from './keys.js';

const FRESH = 3 * 60_000;
const when = (at) =>
  new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function mount(el, app) {
  const { h } = app;
  let state = { shortcut: null, bugs: [] };
  let open = null;
  let editor = null;
  let typed = '';
  let busy = false;
  let gone = false;
  let ticking = null;

  const problem = h('p', { class: 'bad', role: 'alert', hidden: true });
  const main = h('div', { class: 'stack loose' });
  el.append(h('div', { class: 'stack' }, problem, main));
  const say = (text) => {
    problem.textContent = text ?? '';
    problem.hidden = !text;
    if (text) problem.scrollIntoView({ block: 'nearest' });
  };
  const attempt = async (fn) => {
    say('');
    try {
      return await fn();
    } catch (err) {
      if (!gone) say(err.message);
      return null;
    }
  };
  async function refresh() {
    state = await app.api('GET /state');
  }
  const show = (bug) => {
    open = bug;
    editor = null;
    typed = bug?.draft?.words ?? bug?.words ?? '';
    draw();
    el.closest('.panel')?.scrollTo?.({ top: 0 });
  };

  /* Getting a picture */
  async function send(blob, from) {
    if (busy) return;
    if (!/^image\//.test(blob.type)) return say('That isn’t a picture. Try a PNG or a JPG.');
    busy = true;
    const bug = await attempt(() => app.api(`POST /pictures?from=${from}`, blob));
    busy = false;
    if (!bug || gone) return;
    state.bugs = [bug, ...state.bugs];
    show(bug);
  }

  const face = h('span', { class: 'bug-button-face' });
  const big = h(
    'button',
    { type: 'button', class: 'bug-button-big', onClick: () => (ticking ? stopCount() : press()) },
    face,
  );
  const under = h('p', { class: 'muted', role: 'status' });
  function rest() {
    clearInterval(ticking);
    ticking = null;
    face.textContent = 'Press';
    big.setAttribute('aria-label', 'Take a picture of the screen');
    const helper = ready();
    under.textContent = helper
      ? 'Press it, then go to the window with the problem. It takes the screen your mouse is on.'
      : 'Press it, then choose the window with the problem.';
  }
  const ready = () => ['on', 'off', 'taken'].includes(state.shortcut?.status);
  function count(seconds) {
    let left = seconds;
    const tick = () => {
      face.textContent = left > 0 ? String(left) : '…';
      if (left < -8) rest();
      left--;
    };
    tick();
    big.setAttribute('aria-label', 'Stop the countdown');
    under.textContent = 'Go to the window with the problem now. Then come back here. Press again to stop.';
    ticking = setInterval(tick, 1000);
  }
  const stopCount = () => {
    rest();
    attempt(() => app.api('DELETE /snap'));
  };
  async function press() {
    if (!ready()) return fromBrowser();
    const got = await attempt(() => app.api('POST /snap', { seconds: 4 }));
    if (got) count(got.seconds);
  }
  /** Where the Windows part isn't there, the browser can take the picture. It asks which window first. */
  async function fromBrowser() {
    if (!navigator.mediaDevices?.getDisplayMedia)
      return say('This browser can’t take a picture. Paste or drop one in instead.');
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    } catch (err) {
      if (err.name === 'NotAllowedError') return; // They changed their mind.
      return say('This browser couldn’t take a picture. Paste or drop one in instead.');
    }
    try {
      const video = h('video', { muted: true, playsInline: true });
      video.srcObject = stream;
      await video.play();
      await wait(400);
      const canvas = h('canvas', { width: video.videoWidth, height: video.videoHeight });
      canvas.getContext('2d').drawImage(video, 0, 0);
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
      await send(blob, 'screen');
    } finally {
      stream.getTracks().forEach((t) => t.stop());
    }
  }

  const picker = h('input', {
    type: 'file',
    accept: 'image/*',
    hidden: true,
    onChange: () => (picker.files[0] && send(picker.files[0], 'file'), (picker.value = '')),
  });
  const onPaste = (e) => {
    const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
    if (!file) return;
    e.preventDefault();
    send(file, 'paste');
  };
  const over = (e) => {
    if (![...(e.dataTransfer?.types ?? [])].includes('Files')) return;
    e.preventDefault();
    el.classList.toggle('bug-button-over', e.type !== 'dragleave' || el.contains(e.relatedTarget));
  };
  const onDrop = (e) => {
    el.classList.remove('bug-button-over');
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    e.preventDefault();
    send(file, 'drop');
  };
  document.addEventListener('paste', onPaste);
  for (const name of ['dragenter', 'dragover', 'dragleave']) el.addEventListener(name, over);
  el.addEventListener('drop', onDrop);

  /* The shortcut */
  const shortcutBox = h('section', { class: 'card bug-button-shortcut' });
  function drawShortcut() {
    const s = state.shortcut;
    if (!s) return;
    const keys = h(
      'span',
      { class: 'bug-button-keys', 'aria-label': s.name },
      s.name.split(' + ').map((k) => h('kbd', {}, k)),
    );
    const trouble = ['taken', 'blocked', 'stopped'].includes(s.status);
    const set = (body) =>
      attempt(async () => {
        state.shortcut = await app.api('POST /settings', body);
        drawShortcut();
      });
    shortcutBox.replaceChildren(
      h(
        'div',
        { class: 'stack tight' },
        s.status !== 'none' && keys,
        h('p', { class: trouble ? 'bad' : 'muted' }, s.message),
      ),
      ...(['none', 'blocked'].includes(s.status)
        ? []
        : [
            h(
              'div',
              { class: 'row' },
              s.status === 'stopped'
                ? h('button', { class: 'btn', type: 'button', onClick: () => set({}) }, 'Start it again')
                : h('button', { class: 'btn', type: 'button', onClick: listen }, 'Change'),
              ['on', 'taken'].includes(s.status) &&
                h('button', { class: 'btn quiet', type: 'button', onClick: () => set({ on: false }) }, 'Turn off'),
              s.status === 'off' &&
                h('button', { class: 'btn', type: 'button', onClick: () => set({ on: true }) }, 'Turn on'),
            ),
          ]),
    );
  }
  /** Hears the next key press, in this box only, and tries it as the shortcut. */
  function listen() {
    const hint = h(
      'p',
      { class: 'muted', role: 'status' },
      'Hold Ctrl and Alt, then press a letter. Esc leaves it as it was.',
    );
    const box = h(
      'div',
      { class: 'bug-button-listen', tabIndex: 0, role: 'textbox', 'aria-label': 'New shortcut' },
      'Press the new keys',
    );
    box.addEventListener('keydown', async (e) => {
      if (e.key === 'Tab') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') return drawShortcut();
      const next = fromKeyPress(e);
      if (!next) return;
      const wrong = shortcutProblem(next);
      hint.className = wrong ? 'bad' : 'muted';
      if (wrong) return void (hint.textContent = wrong);
      box.textContent = shortcutName(next);
      hint.textContent = 'Trying it…';
      try {
        state.shortcut = await app.api('POST /settings', next);
        drawShortcut();
        app.toast(`${state.shortcut.name} is ready.`);
      } catch (err) {
        hint.textContent = err.message;
        hint.className = 'bad';
        box.textContent = 'Press other keys';
      }
    });
    shortcutBox.replaceChildren(
      h('div', { class: 'stack tight' }, box, hint),
      h('button', { class: 'btn quiet', type: 'button', onClick: drawShortcut }, 'Cancel'),
    );
    box.focus();
  }

  /* Pictures of pictures: a copy the clipboard and other apps can read */
  async function png(name) {
    const img = new Image();
    img.src = app.file(name);
    await img.decode();
    const canvas = h('canvas', { width: img.naturalWidth, height: img.naturalHeight });
    canvas.getContext('2d').drawImage(img, 0, 0);
    return new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No picture'))), 'image/png'),
    );
  }
  async function copyPicture() {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png(open.circled) })]);
      app.toast('Picture copied.');
    } catch {
      app.toast('Couldn’t copy it. Right-click the picture and choose Copy image.');
    }
  }
  const savePicture = () =>
    attempt(async () => {
      const url = URL.createObjectURL(await png(open.circled));
      h('a', { href: url, download: `problem-${open.id}.png` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    });

  /** Keeps what was drawn and typed, so stopping half-way loses nothing. */
  function keep() {
    if (!editor || busy) return null;
    const draft = { marks: editor.marks(), covers: editor.covers(), words: typed };
    return app.api(`POST /bugs/${open.id}/draft`, draft);
  }
  /** The same when the tab is closed. Only a request marked `keepalive` outlives the page. */
  const onClose = () => {
    if (!editor || busy || !open || open.message) return;
    fetch(`/api/bug-button/bugs/${open.id}/draft`, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', 'X-Workshop': '1' },
      body: JSON.stringify({ marks: editor.marks(), covers: editor.covers(), words: typed }),
    }).catch(() => {});
  };
  window.addEventListener('pagehide', onClose);
  const later = () =>
    attempt(async () => {
      await keep();
      await refresh();
      show(null);
    });

  /* Screens */
  function home() {
    rest();
    drawShortcut();
    return [
      h(
        'section',
        { class: 'bug-button-start' },
        big,
        h(
          'div',
          { class: 'stack' },
          under,
          h(
            'p',
            { class: 'muted' },
            'Or paste a picture, drop one in, or ',
            h('button', { type: 'button', class: 'bug-button-link', onClick: () => picker.click() }, 'choose a file'),
            '.',
          ),
          picker,
        ),
      ),
      shortcutBox,
      state.bugs.length > 0 &&
        h(
          'section',
          { class: 'stack' },
          h('h3', {}, 'Earlier'),
          h(
            'ul',
            { class: 'bug-button-earlier' },
            state.bugs.map((b) =>
              h(
                'li',
                {},
                h(
                  'button',
                  { type: 'button', class: 'card', onClick: () => show(b) },
                  h('img', { src: app.file(b.message ? b.circled : b.picture), alt: '', loading: 'lazy' }),
                  h('b', {}, b.title ?? 'Not finished'),
                  h('span', { class: 'muted small' }, when(b.at)),
                ),
              ),
            ),
          ),
          state.bugs.some((b) => !b.message) &&
            h('p', { class: 'muted small' }, 'Pictures you don’t finish are deleted after a week.'),
        ),
    ];
  }

  function editing() {
    editor = makeEditor({
      h,
      src: app.file(open.picture),
      width: open.width,
      height: open.height,
      marks: open.draft?.marks ?? open.marks,
      onChange: privacy,
    });
    const words = h('textarea', {
      class: 'bug-button-words',
      value: typed,
      placeholder: 'The menu jumps when I point at it',
      onInput: () => (typed = words.value),
    });
    const note = h('p', { class: 'small bug-button-private' });
    function privacy() {
      const n = editor?.covers().length ?? 0;
      note.classList.toggle('sent', Boolean(open.sent));
      const now = open.sent
        ? 'This picture was sent to Claude before. It goes again when you press the button'
        : 'This picture is only on this PC. Claude gets it when you press the button';
      note.textContent = `${now}${
        n ? `, with ${n === 1 ? 'the covered part' : `the ${n} covered parts`} painted over for good` : ''
      }.`;
    }
    privacy();
    const go = h(
      'button',
      { type: 'button', class: 'btn primary', onClick: () => write() },
      'Send to Claude and write it',
    );
    const stop = h(
      'button',
      { type: 'button', class: 'btn', hidden: true, onClick: () => app.api(`DELETE /bugs/${open.id}/write`) },
      'Stop',
    );
    const plain = h(
      'button',
      { type: 'button', class: 'btn', hidden: true, onClick: () => write('plain') },
      'Use my words without Claude',
    );
    const away = h('button', { type: 'button', class: 'btn quiet', onClick: () => remove() }, 'Throw it away');
    const after = h('button', { type: 'button', class: 'btn quiet', onClick: later }, 'Later');
    const status = h(
      'p',
      { class: 'busy', role: 'status', hidden: true },
      'Claude is writing it. About half a minute.',
    );
    async function write(how = 'write') {
      const body = { marks: editor.marks(), covers: editor.covers(), words: words.value };
      const id = open.id;
      say('');
      busy = true;
      for (const b of [go, plain, away, after]) b.disabled = true;
      stop.hidden = status.hidden = how === 'plain';
      if (how !== 'plain')
        note.textContent = `Claude has the picture now${body.covers.length ? ', without what you covered' : ''}.`;
      screen.inert = true;
      let bug = null;
      let wrong = null;
      try {
        bug = await app.api(`POST /bugs/${id}/${how}`, body);
      } catch (err) {
        wrong = err.message;
      }
      busy = false;
      await refresh().catch(() => {});
      if (gone) return;
      // It may have been painted over already, even if Claude then couldn't answer.
      show(bug ?? state.bugs.find((b) => b.id === id) ?? open);
      if (wrong) {
        say(wrong);
        main.querySelector('.bug-button-plain')?.removeAttribute('hidden');
      }
    }
    plain.classList.add('bug-button-plain');
    const screen = h(
      'div',
      { class: 'stack' },
      editor.el,
      h('label', { class: 'field' }, h('span', {}, 'What is wrong? A few words is enough.'), words),
    );
    return [
      h('section', { class: 'stack' }, screen, note, status, h('div', { class: 'row' }, go, stop, plain, away, after)),
    ];
  }

  function done() {
    const box = h('textarea', {
      class: 'bug-button-message',
      value: open.message,
      spellcheck: false,
      'aria-label': 'The message',
    });
    return [
      h(
        'section',
        { class: 'bug-button-done' },
        h(
          'div',
          { class: 'stack' },
          h('img', {
            class: 'bug-button-shot',
            src: app.file(open.circled),
            alt: 'Your picture with the problem circled',
          }),
          h(
            'div',
            { class: 'row' },
            h('button', { type: 'button', class: 'btn', onClick: copyPicture }, 'Copy picture'),
            h('button', { type: 'button', class: 'btn quiet', onClick: savePicture }, 'Save picture'),
          ),
        ),
        h(
          'div',
          { class: 'stack' },
          box,
          h(
            'div',
            { class: 'row' },
            h('button', { type: 'button', class: 'btn primary', onClick: () => app.copy(box.value) }, 'Copy message'),
            h('button', { type: 'button', class: 'btn', onClick: () => show({ ...open, message: null }) }, 'Change it'),
          ),
          h('p', { class: 'muted small' }, 'Paste the message and the picture into Claude, one after the other.'),
        ),
      ),
      h(
        'div',
        { class: 'row' },
        h('button', { type: 'button', class: 'btn', onClick: () => show(null) }, 'Another one'),
        h('button', { type: 'button', class: 'btn quiet', onClick: () => remove() }, 'Delete this one'),
      ),
    ];
  }

  async function remove() {
    const id = open.id;
    const yes = await app.confirm({
      title: 'Delete this picture?',
      text: open.message ? 'The message goes too.' : null,
      yes: 'Delete',
    });
    if (!yes) return;
    await attempt(async () => {
      await app.api(`DELETE /bugs/${id}`);
      await refresh();
      show(null);
    });
  }

  function draw() {
    clearInterval(ticking);
    ticking = null;
    main.replaceChildren(...(!open ? home() : open.message ? done() : editing()).filter(Boolean));
  }

  app.on('shortcut', (s) => {
    state.shortcut = s;
    if (open || shortcutBox.querySelector('.bug-button-listen')) return;
    drawShortcut();
    if (!ticking) rest();
  });
  app.on('picture', async ({ id }) => {
    // Tells Workshop we are in sight, so it doesn't open another tab.
    if (document.visibilityState === 'visible') app.api('POST /here', { id }).catch(() => {});
    await attempt(refresh);
    const bug = state.bugs.find((b) => b.id === id);
    if (gone || !bug) return;
    // Don't take away something they are in the middle of.
    const working = open && !open.message && (busy || typed || editor?.marks().length || editor?.covers().length);
    if (working) return app.toast('Another picture arrived. It’s under Earlier.');
    show(bug);
  });
  app.on('missed', ({ message }) => {
    if (!open) rest();
    say(message);
  });

  attempt(async () => {
    await refresh();
    if (gone) return;
    const [newest] = state.bugs;
    // Opened by the shortcut: go straight to the picture it took, unless they already put it off.
    const fresh =
      newest &&
      ['shortcut', 'button'].includes(newest.from) &&
      !newest.message &&
      !newest.draft &&
      Date.now() - newest.at < FRESH;
    if (fresh) app.api('POST /here', { id: newest.id }).catch(() => {});
    show(fresh ? newest : null);
  });

  return {
    destroy() {
      if (open && !open.message) keep()?.catch(() => {});
      gone = true;
      clearInterval(ticking);
      document.removeEventListener('paste', onPaste);
      window.removeEventListener('pagehide', onClose);
      el.classList.remove('bug-button-over');
      for (const name of ['dragenter', 'dragover', 'dragleave']) el.removeEventListener(name, over);
      el.removeEventListener('drop', onDrop);
    },
  };
}
