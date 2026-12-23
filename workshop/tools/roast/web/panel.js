import { markPlaces, PEN, ringBox, ringPath, together } from './ring.js';
import { drawPicture } from './save.js';

const day = (at) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const LETTERS = 'ABCDEFGH';

export function mount(el, app) {
  const { h } = app;
  let state = { roasts: [], job: null };
  let roast = null;
  /** The problem whose circle is showing, or null to show every problem's. */
  let picked = null;
  let view = 'desktop';
  let chosen = new Set();
  let gone = false;

  const input = h('input', {
    type: 'text',
    inputMode: 'url',
    name: 'address',
    placeholder: 'https://example.com or localhost:3000',
    autocomplete: 'off',
    spellcheck: false,
    'aria-label': 'Link to roast',
    value: app.data?.url ?? '',
  });
  const go = h('button', { class: 'btn primary', type: 'submit' }, 'Roast it');
  const bar = h('form', { class: 'roast-bar', onSubmit: (e) => (e.preventDefault(), start(input.value)) }, input, go);
  const note = h(
    'p',
    { class: 'muted small' },
    'Opens it in a hidden browser with no logins, and only looks. The pictures and the words on the page go to Claude.',
  );
  const problem = h('p', { class: 'bad', role: 'alert', hidden: true });
  const main = h('div', { class: 'stack loose' });
  el.append(h('div', { class: 'stack loose' }, h('div', { class: 'stack' }, bar, note, problem), main));

  const say = (text) => {
    problem.textContent = text ?? '';
    problem.hidden = !text;
  };
  /** Runs something that can fail, and shows why when it does. */
  const attempt = async (fn) => {
    say('');
    try {
      return await fn();
    } catch (err) {
      say(err.message);
      problem.scrollIntoView({ block: 'nearest' });
      return null;
    }
  };

  const start = (url) =>
    attempt(async () => {
      const { id } = await app.api('POST /roasts', { url });
      state.job = { id, url: url.trim(), text: 'Starting', count: null };
      roast = null;
      draw();
    });

  async function show(id, { focus = true } = {}) {
    const got = await attempt(() => app.api(`GET /roasts/${id}`));
    if (!got || gone) return;
    roast = got;
    picked = null;
    view = 'desktop';
    chosen = new Set([...(roast.opinion?.problems ?? []), ...roast.facts].map((p) => p.id));
    input.value = roast.url;
    draw();
    if (focus) main.querySelector('.roast-verdict')?.focus({ preventScroll: true });
  }

  async function refresh() {
    state = await app.api('GET /state');
  }

  /* While it works */
  let clock = null;
  const words = h('p', { class: 'busy', role: 'status' });
  const meter = h('progress', { class: 'roast-meter', max: 1 });
  const since = h('span', { class: 'label' });
  function working() {
    const from = Date.now();
    clearInterval(clock);
    clock = setInterval(() => (since.textContent = `${Math.round((Date.now() - from) / 1000)}s`), 1000);
    since.textContent = '0s';
    step(state.job);
    return h(
      'section',
      { class: 'card stack roast-working' },
      h('div', { class: 'row apart' }, words, since),
      meter,
      h(
        'div',
        { class: 'row apart' },
        h('span', { class: 'muted small' }, `${state.job.url}. Usually one to three minutes.`),
        h('button', { class: 'btn', type: 'button', onClick: () => attempt(() => app.api('DELETE /job')) }, 'Stop'),
      ),
    );
  }
  function step(job) {
    words.textContent = `${job.text}${job.count ? ` (${job.count.done + 1} of ${job.count.of})` : '…'}`;
    if (job.count) meter.value = job.count.done / job.count.of;
    else meter.removeAttribute('value');
  }

  /* The result */
  const thing = (n) => roast.things.find((t) => t.n === n);
  const law = (id) => roast.laws.find((l) => l.id === id);
  /** Every point that can be circled, with the mark it wears. */
  const points = () => [
    ...(roast.opinion?.problems ?? []).map((p, i) => ({ ...p, kind: 'problem', mark: String(i + 1), tone: 'accent' })),
    ...roast.facts.map((f, i) => ({
      ...f,
      items: f.items.map((x) => x.n),
      kind: 'fact',
      mark: LETTERS[i],
      tone: 'fg',
    })),
    ...(roast.opinion?.good ?? []).map((g, i) => ({ ...g, id: `g${i + 1}`, kind: 'good', mark: '✓', tone: 'good' })),
  ];
  /** The circles to draw now: one point's, or the first of every problem's. */
  function rings(only = picked) {
    const all = points();
    const show = only ? all.filter((p) => p.id === only) : all.filter((p) => p.kind === 'problem');
    return show.flatMap((p) => {
      const here = p.items.map(thing).filter((t) => t && t.view === view);
      const loops = together(
        here.slice(0, 14).map((t) => ({ ...t.box, screen: t.screen })),
        roast.views[view],
        // Measured things are only wrong one by one, so don't rope in what lies between them.
        p.kind === 'fact' ? 1.3 : undefined,
      );
      return loops
        .slice(0, only ? 14 : 1)
        .map((box, i) => ({ ...p, box, screen: box.screen, seed: here[0].n + i, first: !i }));
    });
  }

  const stage = h('div', { class: 'roast-stage', tabIndex: 0, role: 'group', 'aria-label': 'Pictures of the page' });
  const tabs = h('div', { class: 'roast-tabs', role: 'group', 'aria-label': 'Width' });

  function drawStage() {
    const v = roast.views[view];
    const svg = 'http://www.w3.org/2000/svg';
    tabs.replaceChildren(
      ...['desktop', 'phone'].map((name) =>
        h(
          'button',
          { type: 'button', 'aria-pressed': String(name === view), onClick: () => setView(name) },
          name === 'desktop' ? 'Desktop' : 'Phone',
        ),
      ),
    );
    stage.dataset.view = view;
    const drawn = markPlaces(rings(), v);
    stage.replaceChildren(
      ...v.screens.map((s, i) => {
        const loops = drawn
          .filter((r) => r.screen === i)
          .map((r) => {
            const b = ringBox(r.box, v);
            const pct = (n, of) => `${(n / of) * 100}%`;
            const art = document.createElementNS(svg, 'svg');
            art.setAttribute('viewBox', `0 0 ${b.w} ${b.h}`);
            art.setAttribute('aria-hidden', 'true');
            for (const [cls, width] of [
              ['halo', PEN[view] * 1.9],
              ['pen', PEN[view]],
            ]) {
              const path = document.createElementNS(svg, 'path');
              path.setAttribute('d', ringPath(b.w, b.h, r.seed));
              path.setAttribute('pathLength', '1');
              path.setAttribute('stroke-width', width);
              path.setAttribute('class', `roast-${cls}`);
              art.append(path);
            }
            const ring = h(
              'button',
              {
                class: `roast-ring ${r.tone}`,
                type: 'button',
                'aria-label': `${r.kind === 'good' ? 'Good' : `Problem ${r.mark}`}: ${r.title ?? r.text}`,
                style: {
                  left: pct(b.x, v.width),
                  top: pct(b.y, v.height),
                  width: pct(b.w, v.width),
                  height: pct(b.h, v.height),
                },
                onClick: () => pick(r.id, 'ring'),
              },
              h('span', { class: 'roast-mark', style: { marginLeft: `${r.along * 1.7}rem` } }, r.mark),
            );
            ring.prepend(art);
            ring.dataset.id = r.id;
            if (r.first) ring.dataset.first = '';
            return ring;
          });
        return h(
          'figure',
          { class: 'roast-screen' },
          h(
            'div',
            { class: 'roast-shot', style: { aspectRatio: `${v.width} / ${v.height}` } },
            h('img', { src: app.file(s.file), alt: `The page at ${view} width, screen ${i + 1}`, draggable: false }),
            loops,
          ),
          h('figcaption', { class: 'label' }, `${i + 1} of ${v.screens.length}`),
        );
      }),
    );
  }

  const closeUp = h('div', { class: 'roast-close', 'aria-hidden': 'true', hidden: true });
  /** The circled thing at a size you can read. */
  function drawCloseUp() {
    const ring = picked && rings()[0];
    closeUp.hidden = !ring;
    stage.classList.toggle('with-close', Boolean(ring));
    if (!ring) return;
    const v = roast.views[view];
    const b = ringBox(ring.box, v);
    const [w, tall] = [closeUp.clientWidth, closeUp.clientHeight];
    const fits = Math.min(1.6, w / (b.w + 40), tall / (b.h + 24));
    const zoom = Math.max(0.5, w / v.width, fits);
    const place = (at, size, room, whole) =>
      Math.min(0, Math.max(room - whole * zoom, room / 2 - (at + size / 2) * zoom));
    closeUp.replaceChildren(
      h('img', {
        src: app.file(v.screens[ring.screen].file),
        alt: '',
        style: {
          width: `${v.width * zoom}px`,
          left: `${place(b.x, b.w, w, v.width)}px`,
          top: `${place(b.y, b.h, tall, v.height)}px`,
        },
      }),
    );
  }

  function toRing(how) {
    const ring = picked && stage.querySelector('.roast-ring[data-first]');
    if (!ring) return stage.scrollTo({ top: 0 });
    const top =
      ring.closest('.roast-screen').offsetTop + ring.offsetTop + ring.offsetHeight / 2 - stage.clientHeight / 2;
    stage.scrollTo({ top: Math.max(0, top), ...how });
  }

  function setView(name) {
    view = name;
    // Nothing of the chosen point shows at this width: go back to showing them all.
    if (picked && !rings().length) picked = null;
    drawStage();
    drawCloseUp();
    mark();
    toRing();
  }

  const smooth = () => ({ behavior: app.reduced ? 'auto' : 'smooth' });
  function pick(id, from) {
    picked = picked === id ? null : id;
    if (picked && !rings().length) {
      view = view === 'desktop' ? 'phone' : 'desktop';
      if (!rings().length) view = view === 'desktop' ? 'phone' : 'desktop';
    }
    drawStage();
    drawCloseUp();
    mark();
    if (!picked) return;
    if (from === 'ring') {
      const row = main.querySelector(`.roast-point[data-id="${id}"]`);
      row?.scrollIntoView({ block: 'nearest', ...smooth() });
      stage.querySelector(`.roast-ring[data-id="${id}"]`)?.focus({ preventScroll: true });
    } else toRing(smooth());
  }
  function mark() {
    for (const row of main.querySelectorAll('.roast-point')) {
      const on = row.dataset.id === picked;
      row.classList.toggle('on', on);
      row.querySelector('.roast-open')?.setAttribute('aria-pressed', String(on));
    }
  }

  const count = h('span', { class: 'muted small' });
  const promptButton = h(
    'button',
    { class: 'btn primary', type: 'button', onClick: makePrompt },
    'Make the fix prompt',
  );
  function counted() {
    const total = (roast.opinion?.problems.length ?? 0) + roast.facts.length;
    count.textContent = `${chosen.size} of ${total} picked`;
    promptButton.disabled = !chosen.size;
  }

  function pointRow(p) {
    const rule = p.kind === 'problem' && law(p.law);
    const words = [];
    if (p.kind === 'problem') words.push(p.roast && h('p', {}, p.roast));
    if (p.kind === 'fact') words.push(h('p', {}, p.rule));
    const items = p.kind === 'fact' ? roast.facts.find((f) => f.id === p.id).items : [];
    const tick =
      p.kind !== 'good' &&
      h('input', {
        type: 'checkbox',
        checked: chosen.has(p.id),
        'aria-label': `Put in the fix prompt: ${p.title}`,
        onChange: (e) => (e.target.checked ? chosen.add(p.id) : chosen.delete(p.id), counted()),
      });
    const row = h(
      'li',
      { class: `roast-point ${p.tone}` },
      h(
        'button',
        { class: 'roast-open', type: 'button', disabled: !p.items.length, onClick: () => pick(p.id, 'list') },
        h('span', { class: 'roast-mark' }, p.mark),
        h('span', { class: p.kind === 'good' ? '' : 'roast-title' }, p.title ?? p.text),
      ),
      tick,
      p.kind !== 'good' &&
        h(
          'div',
          { class: 'roast-more' },
          words,
          rule &&
            h(
              'p',
              { class: 'small' },
              'Breaks ',
              h('b', {}, rule.name),
              h('span', { class: 'muted' }, `. ${rule.principle}`),
            ),
          h('p', { class: 'roast-fix' }, h('b', {}, 'Fix: '), p.fix),
          items.length > 0 &&
            h(
              'details',
              { class: 'small' },
              h('summary', {}, 'Where'),
              h(
                'ul',
                {},
                items.map((i) => {
                  const t = thing(i.n);
                  return h(
                    'li',
                    {},
                    `${t.text || `A ${t.kind} with no words`} `,
                    h('span', { class: 'muted' }, `${t.view === 'phone' ? 'Phone' : 'Desktop'}, ${i.note}`),
                  );
                }),
              ),
            ),
        ),
    );
    row.dataset.id = p.id;
    return row;
  }

  /** What changed since the last roast of the same page. The measured numbers are the fair ones to compare. */
  function changes() {
    const last = roast.last;
    if (!last) return null;
    const names = {
      broken: 'Pictures that didn’t load',
      sideways: 'Slides sideways',
      contrast: 'Hard to read',
      taps: 'Hard to tap',
      tiny: 'Tiny text',
      alt: 'No description',
      'phone-setup': 'Shrunk on phones',
    };
    const now = Object.fromEntries(roast.facts.map((f) => [f.id, f.count]));
    const moved = Object.keys(names)
      .map((id) => ({ id, was: last.facts[id] ?? 0, is: now[id] ?? 0 }))
      .filter((c) => c.was !== c.is);
    const before = roast.opinion?.before ?? [];
    return h(
      'section',
      { class: 'card stack roast-changes' },
      h('h3', {}, `Since ${day(last.at)}`),
      moved.length
        ? h(
            'ul',
            { class: 'roast-moves' },
            moved.map((c) =>
              h(
                'li',
                {},
                h('span', { class: 'muted' }, names[c.id]),
                h('b', { class: c.is < c.was ? 'good' : 'bad' }, `${c.was} → ${c.is}`),
              ),
            ),
          )
        : h('p', { class: 'muted' }, 'Everything we can measure is the same as last time.'),
      before.length > 0 &&
        h(
          'ul',
          { class: 'roast-before' },
          before.map((b) =>
            h(
              'li',
              {},
              h(
                'span',
                { class: `chip roast-${b.now === 'fixed' ? 'fixed' : b.now === 'better' ? 'better' : 'same'}` },
                b.now,
              ),
              h('span', {}, b.title),
            ),
          ),
        ),
    );
  }

  const promptBox = h('section', { class: 'card stack', hidden: true });
  const makePromptBox = (made) => {
    const box = h('textarea', {
      class: 'roast-prompt',
      value: made.prompt,
      spellcheck: false,
      'aria-label': 'The fix prompt',
    });
    promptBox.replaceChildren(
      h('h3', {}, 'Your fix prompt'),
      h('p', { class: 'muted small' }, 'Paste this where Claude can change your site. You can edit it first.'),
      box,
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn primary', type: 'button', onClick: () => app.copy(box.value) }, 'Copy'),
        h(
          'button',
          {
            class: 'btn',
            type: 'button',
            // Night shift asks its own questions before it starts, so the last line stays behind.
            onClick: () =>
              app.open('night-shift', {
                title: made.title,
                prompt:
                  box.value === made.prompt
                    ? made.job
                    : box.value.replace(made.prompt.slice(made.job.length), '').trim(),
              }),
          },
          'Give it to Night shift',
        ),
      ),
    );
    promptBox.hidden = false;
    promptBox.scrollIntoView({ block: 'nearest', ...smooth() });
    box.focus({ preventScroll: true });
  };
  async function makePrompt() {
    const made = await attempt(() => app.api(`POST /roasts/${roast.id}/prompt`, { picks: [...chosen] }));
    if (made) makePromptBox(made);
  }

  async function savePicture(e) {
    const button = e.currentTarget;
    button.disabled = true;
    await attempt(async () => {
      // Every problem, whichever one is picked now.
      const shown = rings(null);
      const ids = new Set(shown.map((r) => r.id));
      const blob = await drawPicture({
        view: roast.views[view],
        title: roast.opinion?.verdict || roast.title,
        address: roast.host + new URL(roast.url).pathname.replace(/\/$/, ''),
        date: day(roast.at),
        rings: shown,
        notes: points()
          .filter((p) => ids.has(p.id))
          .map((p) => ({ ...p, title: p.title ?? 'Good', text: p.kind === 'good' ? p.text : p.fix })),
        file: app.file,
      });
      const url = URL.createObjectURL(blob);
      h('a', { href: url, download: `roast-${roast.host.replace(/[^a-z0-9.-]/gi, '-')}-${view}.png` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    });
    button.disabled = false;
  }

  function result() {
    const o = roast.opinion;
    const all = points();
    const group = (kind) => all.filter((p) => p.kind === kind).map(pointRow);
    const skipped = Object.values(roast.views).filter((v) => v.skipped);
    const history = roast.history.length > 1;
    closeUp.hidden = true;
    drawStage();
    counted();
    promptBox.hidden = true;
    return [
      h(
        'header',
        { class: 'stack' },
        h('h2', { class: 'roast-verdict', tabIndex: -1 }, o?.verdict ?? 'Here is what we measured'),
        h(
          'p',
          { class: 'muted small' },
          h(
            'a',
            { href: roast.url, target: '_blank', rel: 'noreferrer' },
            roast.host + new URL(roast.url).pathname.replace(/\/$/, ''),
          ),
          `, ${day(roast.at)}`,
        ),
        roast.message &&
          h(
            'div',
            { class: 'card row apart' },
            h('p', {}, `${roast.message} The pictures and measurements are safe.`),
            h('button', { class: 'btn', type: 'button', onClick: askAgain }, 'Ask Claude again'),
          ),
      ),
      changes(),
      h(
        'div',
        { class: 'roast-split' },
        h(
          'div',
          { class: 'roast-look' },
          h(
            'div',
            { class: 'row apart' },
            tabs,
            h('button', { class: 'btn', type: 'button', onClick: savePicture }, 'Save picture'),
          ),
          stage,
          closeUp,
          skipped.length > 0 &&
            h(
              'p',
              { class: 'muted small' },
              'This page is very long. The middle was left out, and the start and end were kept.',
            ),
          roast.signIn &&
            h(
              'p',
              { class: 'muted small' },
              'There is a sign-in box here. Only what shows before signing in was looked at.',
            ),
        ),
        h(
          'div',
          { class: 'stack loose' },
          o?.good.length > 0 &&
            h(
              'section',
              { class: 'stack' },
              h('h3', {}, 'What is good'),
              h('ul', { class: 'roast-list' }, group('good')),
            ),
          o &&
            h(
              'section',
              { class: 'stack' },
              h('h3', {}, 'What is wrong'),
              o.problems.length
                ? h('ol', { class: 'roast-list' }, group('problem'))
                : h('p', { class: 'muted' }, 'Claude found nothing worth complaining about.'),
              o.dropped > 0 &&
                h(
                  'p',
                  { class: 'muted small' },
                  `${o.dropped} ${o.dropped === 1 ? 'point was' : 'points were'} thrown away for not matching the page.`,
                ),
            ),
          h(
            'section',
            { class: 'stack' },
            h('h3', {}, 'Measured'),
            h('p', { class: 'muted small' }, 'Not an opinion. These are read straight from the page.'),
            roast.facts.length
              ? h('ol', { class: 'roast-list' }, group('fact'))
              : h('p', { class: 'good' }, 'Everything we measure passed.'),
          ),
        ),
      ),
      chosen.size + (o?.problems.length ?? 0) + roast.facts.length > 0 &&
        h('div', { class: 'roast-actions' }, count, promptButton),
      promptBox,
      history &&
        h(
          'section',
          { class: 'stack' },
          h('h3', {}, 'This page over time'),
          h(
            'ol',
            { class: 'roast-history' },
            roast.history.map((r) => {
              const measured = Object.values(r.facts).reduce((a, b) => a + b, 0);
              return h(
                'li',
                {},
                h(
                  'button',
                  {
                    class: 'card',
                    type: 'button',
                    'aria-current': r.id === roast.id ? 'true' : null,
                    onClick: () => show(r.id),
                  },
                  h('span', { class: 'label' }, day(r.at)),
                  h('b', {}, String(measured)),
                  h('span', { class: 'muted small' }, 'measured'),
                  h('span', { class: 'muted small' }, r.problems === null ? 'no roast' : `${r.problems} roasted`),
                ),
              );
            }),
          ),
        ),
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn', type: 'button', onClick: () => start(roast.url) }, 'Roast it again'),
        h('button', { class: 'btn quiet', type: 'button', onClick: () => ((roast = null), draw()) }, 'All roasts'),
        h('button', { class: 'btn quiet', type: 'button', onClick: () => remove(roast) }, 'Delete this one'),
      ),
    ];
  }

  const askAgain = () =>
    attempt(async () => {
      const { id } = await app.api(`POST /roasts/${roast.id}/ask`);
      state.job = { id, url: roast.url, text: 'Asking Claude again', count: null };
      roast = null;
      draw();
    });

  async function remove(r) {
    const yes = await app.confirm({ title: 'Delete this roast?', text: 'Its pictures go too.', yes: 'Delete' });
    if (!yes) return;
    await attempt(async () => {
      await app.api(`DELETE /roasts/${r.id}`);
      await refresh();
      roast = null;
      draw();
    });
  }

  function past() {
    if (!state.roasts.length)
      return h(
        'div',
        { class: 'roast-empty muted' },
        h('p', {}, 'You get one honest line, what is good, and what is wrong with a circle round each thing.'),
        h('p', {}, 'It works on a site running on this PC too, so you can roast it before anyone else sees it.'),
      );
    const pages = Map.groupBy
      ? Map.groupBy(state.roasts, (r) => r.key)
      : new Map(state.roasts.map((r) => [r.key, [r]]));
    return h(
      'section',
      { class: 'stack' },
      h('h3', {}, 'Past roasts'),
      h(
        'ul',
        { class: 'roast-past' },
        [...pages].map(([key, [r, ...more]]) =>
          h(
            'li',
            {},
            h(
              'button',
              { class: 'card', type: 'button', onClick: () => show(r.id) },
              h('img', { src: app.file(r.picture), alt: '', loading: 'lazy' }),
              h(
                'span',
                { class: 'stack tight' },
                h('b', {}, key),
                h('span', {}, r.verdict ?? 'Measured only'),
                h(
                  'span',
                  { class: 'muted small' },
                  `${day(r.at)}${more.length ? `, roasted ${more.length + 1} times` : ''}`,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  function draw() {
    clearInterval(clock);
    go.disabled = Boolean(state.job);
    main.replaceChildren(...(state.job ? [working()] : roast ? result() : [past()]).filter(Boolean));
  }

  app.on('step', (job) => {
    if (!state.job) {
      state.job = job;
      draw();
    }
    state.job = job;
    step(job);
  });
  app.on('done', async ({ id }) => {
    state.job = null;
    await attempt(refresh);
    if (!gone) show(id);
  });
  app.on('failed', async ({ message, stopped }) => {
    state.job = null;
    await attempt(refresh);
    if (gone) return;
    draw();
    if (stopped) app.toast('Stopped.');
    else say(message);
  });

  attempt(async () => {
    await refresh();
    if (gone) return;
    draw();
    if (app.data?.url && !state.job) go.focus();
  });

  return {
    destroy() {
      gone = true;
      clearInterval(clock);
    },
  };
}
