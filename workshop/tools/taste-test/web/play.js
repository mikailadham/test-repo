/** The taste test itself. The same on the PC and on a phone, and either can carry on from the other. */
import { makeClip } from './clips.js';
import { makeMove, TURN } from './moves.js';
import { makeSample } from './sample.js';
import { drawScene, fit } from './scenes.js';
import * as sound from './sound.js';
import { drawTalk } from './talk.js';

const ASK = {
  look: 'Which one do you like more?',
  move: 'Which one moves the way you like?',
  video: 'Which edit do you like more?',
  talk: 'Which answer would you rather get?',
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function mount(el, app) {
  const { h } = app;
  const root = h('div', { class: 'taste-test' });
  el.append(root);
  let state = null;
  let screen = null;
  let gone = false;
  let sending = 0; // While this page is sending, its own answer brings the news.

  const button = (text, onClick, kind = '', props = {}) =>
    h('button', { class: `btn ${kind}`, type: 'button', onClick, ...props }, text);

  /** Runs something that may fail, and says so if it does. */
  async function attempt(fn) {
    try {
      return await fn();
    } catch (err) {
      if (!gone) app.toast(err.message);
      return null;
    }
  }

  function show(next) {
    if (gone || !next) return;
    state = next;
    const kind = next.stage;
    if (screen?.kind !== kind) {
      screen?.destroy();
      screen = { start: startScreen, going: roundScreen, done: resultScreen }[kind]();
      screen.kind = kind;
      root.replaceChildren(screen.node);
    }
    screen.update?.();
  }
  async function post(route, body) {
    sending += 1;
    try {
      return await attempt(() => app.api(route, body));
    } finally {
      sending -= 1;
    }
  }
  const send = async (route, body) => show(await post(route, body));

  // ---------------------------------------------------------------- before it starts

  function startScreen() {
    const begin = button('Start', () => send('POST /start'), 'primary');
    const peeks = [1, 2, 3].map((n) =>
      h('div', { class: `taste-test-stage taste-test-peek taste-test-peek${n}`, 'aria-hidden': 'true' }),
    );
    attempt(async () => {
      const looks = await app.api('GET /looks');
      await Promise.all(looks.map((l, i) => drawScene(peeks[i], l.scene, l.style).then((r) => fit([r]))));
      peeks.forEach((p) => p.classList.add('taste-test-on'));
    });
    return {
      node: h(
        'div',
        { class: 'taste-test-start' },
        h(
          'div',
          { class: 'stack' },
          h('h2', { class: 'taste-test-big' }, 'Two at a time. Tap the one you like.'),
          h(
            'p',
            {},
            'Each pair is the same thing with one difference. At the end you see your style, and Claude can use it.',
          ),
          h('p', { class: 'muted' }, `${state.total} taps, about five minutes. You can stop and carry on later.`),
          h('div', { class: 'row' }, begin),
        ),
        h('div', { class: 'taste-test-peeks' }, peeks),
      ),
      destroy() {},
    };
  }

  // ---------------------------------------------------------------- a pair at a time

  function roundScreen() {
    let busy = false;
    let drawn = null; // Which pair is on screen,
    let drawing = null; // and which one is on its way.
    let ticker = 0;
    let playing = null; // Redraws the pair that is on screen, or null when it stands still.
    let hears = [];

    const parts = state.parts.map((p) => h('i', { style: { flexGrow: p.size } }, h('b')));
    const where = h('p', { class: 'label' });
    const ask = h('h2', { class: 'taste-test-ask', tabIndex: -1 });
    const said = h('p', { hidden: true });
    const note = h('p', { class: 'taste-test-note small muted', role: 'status' });
    const sides = ['a', 'b'].map((pick, i) => {
      const frame = h('div', { class: 'taste-test-frame' });
      const tap = h('button', { class: 'taste-test-pick', type: 'button', onClick: () => choose(pick) });
      return { pick, frame, tap, box: h('div', { class: 'taste-test-side' }, frame, tap), name: ['left', 'right'][i] };
    });
    const neither = button([h('kbd', {}, '↑'), 'Neither'], () => choose('neither'));
    const cant = button([h('kbd', {}, '↓'), 'Can’t tell'], () => choose('cant'));
    const undo = button('Undo', () => goBack(), 'quiet');
    const tell = button('Hint', () => (note.textContent = state.round.hint), 'quiet', {
      'aria-label': 'Hint: what is different?',
    });
    const again = button('Play', () => playing?.once(), '', { hidden: true });
    const leave = button('Keep my old result', leaveIt, 'quiet', { hidden: true });

    async function leaveIt() {
      const yes = await app.confirm({
        title: 'Keep your old result?',
        text: 'This stops the new test and drops its answers. Your last finished result comes back.',
        yes: 'Keep the old one',
      });
      if (yes) send('POST /keep');
    }

    async function choose(pick) {
      if (busy || drawn !== key()) return;
      busy = true;
      const { run, n } = state;
      const side = sides.find((s) => s.pick === pick);
      side?.box.classList.add('taste-test-chosen');
      node.classList.add(side ? 'taste-test-one' : 'taste-test-none');
      sound.stop();
      const [next] = await Promise.all([post('POST /answer', { pick, run, n }), wait(app.reduced ? 0 : 240)]);
      if (gone) return;
      show(next);
      if (drawn === key()) {
        clear();
        busy = false;
      }
    }
    async function goBack() {
      if (busy || !state.n) return;
      sound.stop();
      const { run, n } = state;
      await send('POST /undo', { run, n });
    }
    const clear = () => {
      node.classList.remove('taste-test-one', 'taste-test-none');
      sides.forEach((s) => s.box.classList.remove('taste-test-chosen'));
    };
    const key = () => `${state.run}:${state.n}`;

    async function load() {
      const mine = key();
      try {
        await draw();
      } catch (err) {
        console.error(err);
        if (gone || mine !== key()) return;
        drawing = null;
        busy = false;
        note.replaceChildren('That pair didn’t load. ', button('Try again', load, 'quiet'));
      }
    }

    /** Draws both sides out of sight, then swaps them in together so neither gets a head start. */
    async function draw() {
      const { round } = state;
      const mine = (drawing = key());
      const hosts = sides.map((s) => {
        const host = h('div', { class: 'taste-test-stage', 'aria-hidden': round.kind === 'talk' ? undefined : 'true' });
        s.frame.append(host);
        return host;
      });
      const looks = [round.left, round.right];
      let still = null;
      if (round.kind === 'look') {
        fit(await Promise.all(hosts.map((host, i) => drawScene(host, round.scene, looks[i]))));
      } else if (round.kind === 'talk') {
        await Promise.all(hosts.map((host, i) => drawTalk(host, looks[i], round.talk[['left', 'right'][i]])));
      } else if (round.kind === 'move') {
        const moves = await Promise.all(hosts.map((host, i) => makeMove(host, round.scene, looks[i])));
        moves.forEach((m) => m.fit());
        still = turner(
          () => moves.forEach((m) => m.turn()),
          () => moves.forEach((m) => m.rest()),
        );
      } else {
        const clips = await Promise.all(
          looks.map((l) => makeClip(round.scene, round.sound ? { ...l, captions: 'none' } : { ...l, music: null })),
        );
        const pens = hosts.map((host) => {
          const scale = Math.min(devicePixelRatio, 2);
          const canvas = h('canvas', { width: host.clientWidth * scale, height: host.clientHeight * scale });
          host.append(canvas);
          return canvas.getContext('2d');
        });
        still = film((t) => clips.forEach((c, i) => c.draw(pens[i], t)));
      }
      if (gone || mine !== key()) return hosts.forEach((host) => host.remove());
      playing?.stop();
      playing = still;
      sides.forEach((s, i) => {
        for (const old of [...s.frame.children]) if (old !== hosts[i]) old.remove();
        hosts[i].classList.add('taste-test-on');
      });
      again.hidden = !still || !app.reduced;
      hears.forEach((b) => b.remove());
      hears = round.sound ? sides.map((s, i) => hear(s, looks[i].music)) : [];
      drawn = mine;
      drawing = null;
      busy = false;
      clear();
      if (still && !app.reduced) still.start();
    }

    /** Plays a movement over and over, both sides at the same moment. */
    function turner(turn, rest) {
      const stop = () => {
        clearInterval(ticker);
        rest();
      };
      return {
        start() {
          turn();
          ticker = setInterval(turn, TURN);
        },
        once: turn,
        stop,
      };
    }
    /** Runs a clip. Both sides share one clock, and sound sets it back to the first beat. */
    function film(paint) {
      let frame = 0;
      let zero = performance.now();
      const tick = (now) => {
        paint(Math.max(0, (now - zero) / 1000));
        frame = requestAnimationFrame(tick);
      };
      paint(0.35);
      const start = () => {
        cancelAnimationFrame(frame);
        zero = performance.now();
        tick(zero);
      };
      return {
        start,
        reset: () => (zero = performance.now()),
        stop: () => cancelAnimationFrame(frame),
        once() {
          start();
          setTimeout(() => cancelAnimationFrame(frame), sound.LOOP * 1000);
        },
      };
    }

    function hear(side, kind) {
      const b = button('Hear it', toggle, 'taste-test-hear', { 'aria-label': `Hear the ${side.name} one` });
      async function toggle() {
        const on = b.getAttribute('aria-pressed') === 'true';
        hears.forEach(quiet);
        if (on) {
          if (app.reduced) playing?.stop();
          return sound.stop();
        }
        b.setAttribute('aria-pressed', 'true');
        b.textContent = 'Stop';
        const started = await attempt(() => sound.play(kind));
        if (started) app.reduced ? playing?.start() : playing?.reset();
        else if (started === null) quiet(b);
      }
      side.box.append(b);
      return b;
    }
    const quiet = (b) => {
      b.setAttribute('aria-pressed', 'false');
      b.textContent = 'Hear it';
    };

    function onKey(e) {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
      const act = {
        ArrowLeft: () => choose('a'),
        ArrowRight: () => choose('b'),
        ArrowUp: () => choose('neither'),
        ArrowDown: () => choose('cant'),
        Backspace: goBack,
      }[e.key];
      if (!act) return;
      e.preventDefault();
      if (!e.repeat) act();
    }
    document.addEventListener('keydown', onKey);
    const onSize = () => {
      if (state.round?.kind !== 'look') return;
      const shown = sides.map((s) => s.frame.lastChild?.shadowRoot?.querySelector('.s')).filter(Boolean);
      if (shown.length === 2) fit(shown);
    };
    addEventListener('resize', onSize);

    const node = h(
      'div',
      { class: 'taste-test-round' },
      h('div', { class: 'taste-test-top' }, h('div', { class: 'taste-test-bar', 'aria-hidden': 'true' }, parts), where),
      ask,
      said,
      h(
        'div',
        { class: 'taste-test-pair' },
        sides.map((s) => s.box),
      ),
      h(
        'div',
        { class: 'taste-test-foot' },
        h('div', { class: 'row' }, neither, cant, again),
        h('div', { class: 'row' }, tell, undo),
      ),
      h('div', { class: 'row apart' }, note, leave),
    );
    return {
      node,
      update() {
        const { round, n, total, last } = state;
        let left = n;
        state.parts.forEach((p, i) => {
          const full = Math.max(0, Math.min(1, left / p.size));
          parts[i].firstChild.style.transform = `scaleX(${full})`;
          left -= p.size;
        });
        where.textContent = `${round.part.name}, ${n + 1} of ${total}`;
        ask.textContent = ASK[round.kind];
        said.hidden = !round.talk;
        said.textContent = round.talk ? `You say: “${round.talk.ask}”` : '';
        note.textContent = last ? `That one was about: ${last.toLowerCase()}.` : 'One thing is different in each pair.';
        if (round.sound) note.textContent = 'Tap “Hear it” on each one first.';
        undo.disabled = n === 0;
        leave.hidden = !state.keep;
        node.dataset.kind = round.kind;
        const across = matchMedia('(min-width: 44rem)').matches;
        sides.forEach((s, i) => {
          s.name = (across ? ['left', 'right'] : ['top', 'bottom'])[i];
          s.tap.setAttribute('aria-label', `Pick the ${s.name} one`);
        });
        if (drawn !== key() && drawing !== key()) load();
      },
      destroy() {
        sound.stop();
        playing?.stop();
        document.removeEventListener('keydown', onKey);
        removeEventListener('resize', onSize);
      },
    };
  }

  // ---------------------------------------------------------------- the result

  function resultScreen() {
    const node = h('div', { class: 'taste-test-result' });
    let sample = null;
    let shown = null;

    const group = (title, text, list) =>
      list.length > 0 &&
      h(
        'section',
        { class: 'taste-test-group' },
        h('h3', {}, title),
        text && h('p', { class: 'muted small' }, text),
        h(
          'ul',
          {},
          list.map((t) =>
            h(
              'li',
              {},
              h('span', {}, t.words ? t.words[0].toUpperCase() + t.words.slice(1) : t.name),
              h('span', { class: 'muted small' }, t.why),
            ),
          ),
        ),
      );

    async function retake() {
      const yes = await app.confirm({
        title: 'Take it again?',
        text: 'Your result stays until you finish the new one. Rules you wrote yourself are never touched.',
        yes: 'Take it again',
      });
      if (yes) send('POST /start');
    }

    function update() {
      const { result: r, sent, themed, run } = state;
      const by = (s) => r.topics.filter((t) => t.state === s);
      const [clear, lean, open] = ['clear', 'lean', 'open'].map(by);
      const steadyText =
        r.twice > 1
          ? `${r.twice} pairs came back a second time, and you gave the same answer to ${r.same} of them.`
          : '';
      const title = r.unclear
        ? r.steady
          ? 'Not enough to go on yet'
          : 'Your answers pulled both ways'
        : 'This is your style';
      const about = r.unclear
        ? `${steadyText} So this is a loose guess, and I haven’t given it to Claude.`
        : `${clear.length} things came out clear and ${lean.length} are leaning one way. ${steadyText}`;

      const host = h('div', {
        class: 'taste-test-stage taste-test-sample',
        'data-kind': 'sample',
        role: 'img',
        'aria-label': 'A sample page made in your style',
      });
      const actions = h(
        'div',
        { class: 'row' },
        sent
          ? app.phone
            ? h('p', { class: 'good' }, 'Your Claude skill has this now. Open it on your PC to install it.')
            : button('See it in your Claude skill', () => app.open('my-skill'), 'primary')
          : button(
              r.unclear ? 'Give it to my Claude skill anyway' : 'Put it in my Claude skill',
              () => send('POST /use'),
              r.unclear ? '' : 'primary',
            ),
        !app.phone && themed !== run && button('Make Workshop look like this', () => look(true)),
        !app.phone && themed && button('Put Workshop’s look back', () => look(false)),
        !app.reduced && button('Play it again', () => sample?.arrive(), 'quiet'),
      );
      const parts = [
        h(
          'div',
          { class: 'stack tight' },
          h('h2', { class: 'taste-test-big' }, title),
          h('p', { class: 'muted' }, about),
        ),
        shown === run ? node.querySelector('.taste-test-sample') : host,
        actions,
        h(
          'div',
          { class: 'taste-test-groups' },
          group('Clear', 'You picked these more than once, in different places.', clear),
          group('Leaning', 'You picked these, but not enough to be sure.', lean),
          group('Too close to call', 'Claude won’t assume anything here.', open),
        ),
        h(
          'div',
          { class: 'row' },
          button('Take it again', retake),
          button('Undo the last tap', () => send('POST /undo', { run: state.run, n: state.n }), 'quiet'),
          state.keep && button('Go back to my earlier result', () => send('POST /keep'), 'quiet'),
        ),
      ];
      node.replaceChildren(...parts);
      if (shown !== run) {
        shown = run;
        sample?.destroy();
        sample = null;
        attempt(async () => {
          const made = await makeSample(host, r, { reduced: app.reduced });
          if (gone || shown !== run) return made.destroy();
          sample = made;
          host.classList.add('taste-test-on');
        });
      }
    }
    async function look(on) {
      await send('POST /look', { on });
      if (!gone) app.toast(on ? 'Workshop has your style now.' : 'Workshop looks like it did before.');
    }
    return { node, update, destroy: () => sample?.destroy() };
  }

  // ----------------------------------------------------------------

  root.append(h('p', { class: 'muted busy' }, 'Opening…'));
  attempt(async () => show(await app.api('GET /state')));
  app.on('changed', ({ run, n }) => {
    // Tapped somewhere else: on the phone, or in another window.
    if (!state || sending) return;
    if (run === undefined ? state.stage === 'done' : run !== (state.run ?? null) || n !== (state.n ?? null))
      attempt(async () => show(await app.api('GET /state')));
  });
  return {
    destroy() {
      gone = true;
      screen?.destroy();
      sound.stop();
    },
  };
}
