import { clock, pictures, points, results, span, timeline, VERDICTS } from './shared.js';

const LIMITS = [
  [30, '30 minutes'],
  [60, '1 hour'],
  [120, '2 hours'],
  [240, '4 hours'],
];

export function mount(el, app) {
  const { h } = app;
  let state = null;
  let view = null;
  /** The job form that's open: `null`, `{}` for a new one, or the job being changed. */
  let form = app.data?.prompt || app.data?.title ? { ...app.data } : null;
  /** Answers that haven't been saved yet, so a redraw doesn't lose them. */
  const drafts = new Map();
  /** Jobs stay marked as new while this page is open, though the server knows they've been seen. */
  const wasNew = new Set();
  let ticking = null;
  let gone = false;

  const top = h('header', { class: 'night-shift-top stack' });
  const tabs = h('div', { class: 'night-shift-tabs', role: 'tablist' });
  const warn = h('p', { class: 'night-shift-warn bad', hidden: true });
  const main = h('div', { class: 'stack loose' });
  el.append(h('div', { class: 'night-shift stack loose' }, tabs, top, warn, main));

  /** Runs something the person pressed, and says so if it goes wrong. */
  const press = (fn) => async (e) => {
    const button = e?.currentTarget;
    if (button?.disabled) return;
    if (button) button.disabled = true;
    try {
      await fn();
    } catch (err) {
      app.toast(err.message);
    } finally {
      if (button) button.disabled = false;
    }
  };
  const btn = (label, fn, kind = '') =>
    h('button', { type: 'button', class: `btn ${kind}`, onClick: press(fn) }, label);

  // ---- The top ----

  function drawTop() {
    const { jobs, shift } = state;
    if (view === 'morning') return drawMorningTop();
    const ready = jobs.filter((j) => j.state === 'ready');
    const open = jobs.filter((j) => ['questions', 'place', 'asking'].includes(j.state));
    const now = jobs.find((j) => j.state === 'running');
    const count = (n, one, many) => (n === 1 ? one : many.replace('#', n));
    let title;
    let text;
    if (shift.on) {
      title = 'The night shift is on';
      text = `${state.windows ? (shift.awake ? 'This PC will stay awake until it’s done. ' : 'Waking the part that keeps this PC on. ') : ''}Leave the Workshop window open${state.windows ? ' and the PC plugged in' : ''}.`;
    } else if (ready.length) {
      title = count(ready.length, 'One job is ready', '# jobs are ready');
      text = open.length
        ? count(open.length, 'One more needs something from you first.', '# more need something from you first.')
        : 'Start before you go to bed. Each one works in its own copy.';
    } else if (open.length) {
      title = count(open.length, 'A job is waiting for you', '# jobs are waiting for you');
      text = 'Give it what it needs, and it’s ready for tonight.';
    } else {
      title = 'Nothing for tonight yet';
      text = 'Leave Claude a job. It works in a copy while you sleep, and you look in the morning.';
    }
    top.replaceChildren(
      h(
        'div',
        { class: 'stack' },
        h('div', { class: 'stack tight' }, h('h2', {}, title), h('p', { class: 'muted' }, text)),
        h(
          'div',
          { class: 'row' },
          shift.on ? btn('Stop now', stop) : ready.length > 0 && btn('Start the night shift', begin, 'primary'),
          !form && btn('Add a job', () => openForm({}), shift.on || ready.length || open.length ? '' : 'primary'),
        ),
      ),
    );
    if (now) ticking ??= setInterval(tick, 1000);
    else ticking = void clearInterval(ticking);
  }

  async function begin() {
    if (!state.agreed && !(await agree())) return;
    await app.api('POST /start', { agree: true });
    view = 'tonight';
    await load();
  }
  async function stop() {
    if (
      await app.confirm({
        title: 'Stop the night shift?',
        text: 'The job it’s on ends now. What’s been made so far is kept, and the other jobs stay on the list.',
        yes: 'Stop it',
      })
    )
      await app.api('POST /stop');
  }

  /** Said once, before the first night. */
  function agree() {
    return new Promise((resolve) => {
      const dialog = h(
        'dialog',
        { class: 'ask night-shift-agree', onClose: () => (resolve(dialog.returnValue === 'yes'), dialog.remove()) },
        h(
          'div',
          { class: 'stack' },
          h('h3', {}, 'Before your first night shift'),
          h(
            'p',
            {},
            'Claude will change files and run commands with nobody watching. This is what keeps that in check:',
          ),
          points(app, [
            'It works in a copy. Your own project stays as it is.',
            'It’s blocked from pushing, publishing, merging and browsing the web. It can only add packages and run the project’s own build and test commands.',
            'It isn’t signed in to GitHub or npm, and isn’t handed the keys in this PC’s settings.',
          ]),
          h(
            'p',
            {},
            h('strong', {}, 'What it can’t promise: '),
            'Windows has no way to lock Claude Code inside one folder. Building a project runs its code, including what Claude just wrote and any packages it added, and that code can do anything you can do on this PC, such as reading or deleting your files.',
          ),
          h('p', {}, 'So only give it projects you trust.'),
          h(
            'div',
            { class: 'row' },
            h(
              'button',
              { type: 'button', class: 'btn primary', onClick: () => dialog.close('yes') },
              'I understand, start',
            ),
            h('button', { type: 'button', class: 'btn', onClick: () => dialog.close('no') }, 'Not now'),
          ),
        ),
      );
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  // ---- Tabs ----

  function drawTabs() {
    const ended = state.jobs.filter((j) => j.state === 'ended');
    const fresh = ended.filter((j) => !j.seen).length;
    const waiting = state.jobs.length - ended.length;
    tabs.hidden = !ended.length;
    if (!ended.length) view = 'tonight';
    view ??= fresh && !state.shift.on && !form ? 'morning' : 'tonight';
    const tab = (id, label, extra) =>
      h(
        'button',
        {
          type: 'button',
          role: 'tab',
          id: `night-shift-tab-${id}`,
          'aria-selected': String(view === id),
          tabIndex: view === id ? 0 : -1,
          onClick: () => show(id),
          onKeydown: (e) => {
            if (!/^Arrow(Left|Right)$/.test(e.key)) return;
            show(id === 'tonight' ? 'morning' : 'tonight');
            tabs.querySelector('[aria-selected="true"]').focus();
          },
        },
        label,
        extra && h('span', { class: 'label' }, extra),
      );
    tabs.replaceChildren(
      tab('tonight', 'Tonight', waiting ? String(waiting) : null),
      tab('morning', 'Morning page', fresh ? `${fresh} new` : null),
    );
  }
  function show(id) {
    view = id;
    draw();
  }

  // ---- Adding a job ----

  function openForm(what) {
    form = what;
    view = 'tonight';
    draw();
    el.querySelector('.night-shift-form input')?.focus();
  }

  function drawForm() {
    const editing = Boolean(form.id);
    let place = form.place ?? null;
    const title = h('input', {
      type: 'text',
      maxLength: 80,
      value: form.title ?? '',
      placeholder: 'A page for my paper boats',
    });
    const prompt = h('textarea', {
      value: form.prompt ?? '',
      placeholder: 'Say it the way you’d say it to Claude. What should be there in the morning?',
    });
    const limit = h(
      'select',
      {},
      LIMITS.map(([v, label]) => h('option', { value: v, selected: v === (form.minutes ?? 60) }, label)),
    );
    const upload = h('input', { type: 'checkbox', checked: form.upload !== false });
    const uploadRow = h(
      'label',
      { class: 'night-shift-check' },
      upload,
      h(
        'span',
        {},
        'Upload it to GitHub as a draft',
        h(
          'span',
          { class: 'muted small' },
          'So you can look from your phone. It’s never merged. If the project is public there, other people can see the draft too.',
        ),
      ),
    );
    const keep = () =>
      Object.assign(form, {
        title: title.value,
        prompt: prompt.value,
        minutes: Number(limit.value),
        upload: upload.checked,
        place,
      });
    for (const input of [title, prompt, limit, upload]) input.addEventListener('input', keep);
    const where = h('div', {});
    const setPlace = (next) => {
      place = next;
      keep();
      uploadRow.hidden = !next?.github;
    };
    setPlace(place);
    placePicker(where, place, setPlace);

    const save = press(async () => {
      if (!place) throw new Error('Choose where it happens.');
      const body = {
        title: title.value,
        prompt: prompt.value,
        minutes: Number(limit.value),
        upload: upload.checked,
        place,
      };
      await app.api(editing ? `PUT /jobs/${form.id}` : 'POST /jobs', body);
      drafts.delete(form.id);
      form = null;
      await load();
      app.toast('Added. Claude is reading it now and may have questions.');
    });
    return h(
      'form',
      {
        class: 'night-shift-form card stack',
        onSubmit: (e) => (e.preventDefault(), save({ currentTarget: e.submitter })),
      },
      h('h3', {}, editing ? 'Change this job' : 'A new job'),
      h('label', { class: 'field' }, h('span', {}, 'A short name'), title),
      h('label', { class: 'field' }, h('span', {}, 'What should Claude do?'), prompt),
      h('fieldset', { class: 'night-shift-set' }, h('legend', {}, 'Where does it happen?'), where),
      uploadRow,
      h('label', { class: 'field night-shift-limit' }, h('span', {}, 'Stop it after'), limit),
      h(
        'div',
        { class: 'row' },
        h('button', { type: 'submit', class: 'btn primary' }, editing ? 'Save it' : 'Add it'),
        btn('Cancel', () => ((form = null), draw()), 'quiet'),
      ),
    );
  }

  /** Choosing between a new project and a copy, and then which project. */
  function placePicker(box, chosen, pick) {
    const name = `place-${Math.random()}`;
    const more = h('div', { class: 'stack' });
    const option = (kind, label, text) =>
      h(
        'label',
        { class: 'night-shift-choice' },
        h('input', { type: 'radio', name, checked: chosen?.kind === kind, onChange: () => choose(kind) }),
        h('span', {}, label, h('span', { class: 'muted small' }, text)),
      );
    async function choose(kind) {
      if (kind === 'new') {
        more.replaceChildren();
        pick({ kind: 'new' });
      } else {
        pick(null);
        await projects();
      }
    }
    const row = (f, onClick) =>
      h(
        'button',
        { type: 'button', class: 'night-shift-folder', onClick },
        h('span', {}, f.name),
        h('span', { class: 'muted small' }, f.where ?? (f.project ? 'project' : '')),
      );

    async function projects() {
      more.replaceChildren(h('p', { class: 'muted busy' }, 'Looking for your projects…'));
      const found = await app.api('GET /projects').then(
        (r) => r.projects,
        () => [],
      );
      more.replaceChildren(
        ...(found.length
          ? [
              h('p', { class: 'muted small' }, 'Projects on this PC, newest first'),
              h(
                'div',
                { class: 'night-shift-folders' },
                found.map((f) => row(f, () => use(f.folder))),
              ),
            ]
          : [h('p', { class: 'muted' }, 'No projects found near your home folder.')]),
        h(
          'div',
          {},
          btn('Look in other folders', () => look(), ''),
        ),
      );
    }
    async function look(at) {
      let got;
      try {
        got = await app.api(`GET /folders${at ? `?at=${encodeURIComponent(at)}` : ''}`);
      } catch (err) {
        return app.toast(err.message);
      }
      more.replaceChildren(
        h('p', { class: 'night-shift-path label' }, got.folder),
        h(
          'div',
          { class: 'row' },
          got.up && btn('Up', () => look(got.up)),
          got.drives.length > 1 && got.drives.map((d) => btn(d, () => look(d), 'quiet')),
          btn('Use this folder', () => use(got.folder), got.project ? 'primary' : ''),
          btn('Back to my projects', projects, 'quiet'),
        ),
        h(
          'div',
          { class: 'night-shift-folders' },
          got.folders.length
            ? got.folders.map((f) => row(f, () => look(f.folder)))
            : h('p', { class: 'muted small' }, 'No folders in here.'),
        ),
      );
    }
    async function use(folder) {
      more.replaceChildren(h('p', { class: 'muted busy' }, 'Having a look…'));
      try {
        const place = await app.api('POST /place', { kind: 'copy', folder });
        pick(place);
        summary(place);
      } catch (err) {
        app.toast(err.message);
        await projects();
      }
    }
    function summary(place) {
      const facts = [
        place.github
          ? `On GitHub as ${place.github}`
          : place.git
            ? 'Not on GitHub'
            : 'No git here, so Workshop copies the folder and leaves out passwords and keys',
        place.unsaved > 0 &&
          `${place.unsaved === 1 ? 'One file isn’t' : `${place.unsaved} files aren’t`} saved in git, so the copy won’t have ${place.unsaved === 1 ? 'it' : 'them'}. Commit first if you want ${place.unsaved === 1 ? 'it' : 'them'} in.`,
      ].filter(Boolean);
      more.replaceChildren(
        h(
          'div',
          { class: 'night-shift-picked' },
          h('div', { class: 'row apart' }, h('strong', {}, place.name), btn('Choose another', projects, 'quiet')),
          h('p', { class: 'label night-shift-path' }, place.folder),
          facts.map((f) => h('p', { class: 'small muted' }, f)),
        ),
      );
    }
    box.replaceChildren(
      h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'night-shift-choices' },
          option('new', 'A new project', 'Starts from an empty folder'),
          option('copy', 'A copy of my project', 'Yours stays as it is'),
        ),
        more,
      ),
    );
    if (chosen?.kind === 'copy') summary(chosen);
  }

  // ---- Tonight ----

  const placeText = (job) =>
    !job.place ? 'No place yet' : job.place.kind === 'new' ? 'New project' : `Copy of ${job.place.name}`;
  const limitText = (job) =>
    (LIMITS.find(([v]) => v === job.minutes)?.[1] ?? `${job.minutes} min`).replace(/^/, 'up to ');

  function drawTonight() {
    const list = state.jobs
      .filter((j) => j.state !== 'ended')
      .sort((a, b) => (b.state === 'running') - (a.state === 'running'));
    const cards = list.filter((j) => j.id !== form?.id).map(drawJob);
    main.replaceChildren(
      ...[
        form && drawForm(),
        cards.length > 0 && h('ol', { class: 'night-shift-list' }, cards),
        !form &&
          !cards.length &&
          h(
            'p',
            { class: 'muted' },
            state.shift.why && !state.shift.on ? `Last night: ${state.shift.why}` : 'The list is empty.',
          ),
      ].filter(Boolean),
    );
  }

  function drawJob(job) {
    const facts = h(
      'p',
      { class: 'muted small' },
      [
        placeText(job),
        limitText(job),
        job.place?.github && job.upload && 'draft on GitHub',
        job.from && `from ${job.from}`,
      ]
        .filter(Boolean)
        .join(' · '),
    );
    const change = btn('Change', () => openForm({ ...job }), 'quiet');
    const remove = btn(
      'Remove',
      async () => {
        if (await app.confirm({ title: `Remove “${job.title}”?`, text: 'It comes off the list.', yes: 'Remove it' }))
          await app.api(`DELETE /jobs/${job.id}`);
      },
      'quiet',
    );
    const says = {
      place: 'Needs a place',
      asking: 'Claude is thinking',
      questions: 'Has questions',
      ready: 'Ready',
      running: 'Working',
    }[job.state];
    const body = {
      place: () => {
        const box = h('div', {});
        placePicker(box, null, async (place) => {
          if (!place) return;
          await press(() => app.api(`PUT /jobs/${job.id}`, { ...job, place }))();
        });
        return [h('p', { class: 'night-shift-prompt' }, job.prompt), h('p', {}, 'Where should this happen?'), box];
      },
      asking: () => h('p', { class: 'muted busy' }, 'Reading the job, to see if anything needs asking'),
      questions: () => drawQuestions(job),
      ready: () =>
        job.choices.length > 0 &&
        h(
          'dl',
          { class: 'night-shift-choices-made' },
          job.choices.map((c) =>
            h(
              'div',
              {},
              h('dt', {}, c.question),
              h('dd', {}, c.answer, c.by === 'claude' && h('span', { class: 'muted' }, ' (Claude’s pick)')),
            ),
          ),
        ),
      running: () => drawRunning(job),
    }[job.state]();
    return h(
      'li',
      { class: `card stack is-${job.state}` },
      h(
        'div',
        { class: 'row apart night-shift-jobhead' },
        h('div', { class: 'stack tight' }, h('h3', {}, job.title), facts),
        h('span', { class: `chip${job.state === 'running' ? ' on' : ''}` }, says),
      ),
      body,
      job.state !== 'running' && h('div', { class: 'row night-shift-small' }, job.state !== 'place' && change, remove),
    );
  }

  function drawRunning(job) {
    const bar = h('div', { class: 'night-shift-bar' }, h('span', {}));
    bar.dataset.from = job.started;
    bar.dataset.ms = job.minutes * 60_000;
    const box = h(
      'div',
      { class: 'stack tight' },
      h('p', { class: 'busy night-shift-now' }, h('span', {}, job.now ?? 'Getting ready')),
      bar,
      h('p', { class: 'label', 'data-time': '' }),
    );
    requestAnimationFrame(tick);
    return box;
  }
  function tick() {
    for (const bar of el.querySelectorAll('.night-shift-bar')) {
      const spent = Date.now() - Number(bar.dataset.from);
      bar.firstChild.style.width = `${Math.min(100, (spent / Number(bar.dataset.ms)) * 100)}%`;
      bar.nextElementSibling.textContent = `${span(spent)} so far, ${span(Number(bar.dataset.ms))} at most`;
    }
  }

  function drawQuestions(job) {
    if (job.askProblem)
      return h(
        'div',
        { class: 'stack' },
        h('p', {}, job.askProblem),
        h(
          'div',
          { class: 'row' },
          btn('Ask again', () => app.api(`POST /jobs/${job.id}/ask`), 'primary'),
          btn('Let Claude decide', () => app.api(`POST /jobs/${job.id}/answers`, { decide: true })),
        ),
      );
    if (!drafts.has(job.id)) drafts.set(job.id, {});
    const draft = drafts.get(job.id);
    const save = btn(
      'Save my answers',
      async () => {
        const answers = Object.fromEntries(
          Object.entries(draft)
            .filter(([, d]) => d.kind !== 'you')
            .map(([id, d]) => [id, d.text]),
        );
        await app.api(`POST /jobs/${job.id}/answers`, {
          answers,
          leave: Object.keys(draft).filter((id) => draft[id].kind === 'you'),
        });
        drafts.delete(job.id);
      },
      'primary',
    );
    const check = () =>
      (save.disabled = !job.questions.every(
        (q) => draft[q.id] && (draft[q.id].kind === 'you' || draft[q.id].text?.trim()),
      ));
    const asked = job.questions.map((q) => {
      const own = h('input', {
        type: 'text',
        'aria-label': `Your own answer to: ${q.question}`,
        placeholder: 'Your own answer',
        value: draft[q.id]?.kind === 'own' ? draft[q.id].text : '',
        hidden: draft[q.id]?.kind !== 'own',
      });
      own.addEventListener('input', () => ((draft[q.id] = { kind: 'own', text: own.value }), check()));
      const option = (label, value, picked) =>
        h(
          'label',
          { class: 'night-shift-answer' },
          h('input', {
            type: 'radio',
            name: `${job.id}-${q.id}`,
            checked: picked,
            onChange: () => {
              draft[q.id] = value;
              own.hidden = value.kind !== 'own';
              if (value.kind === 'own') own.focus();
              check();
            },
          }),
          h('span', {}, label),
        );
      const now = draft[q.id];
      return h(
        'fieldset',
        { class: 'night-shift-set' },
        h('legend', {}, q.question),
        q.why && h('p', { class: 'muted small' }, q.why),
        h(
          'div',
          { class: 'row' },
          q.options.map((o) => option(o, { kind: 'pick', text: o }, now?.kind === 'pick' && now.text === o)),
          option('Something else', { kind: 'own', text: own.value }, now?.kind === 'own'),
          option('You decide', { kind: 'you' }, now?.kind === 'you'),
        ),
        own,
      );
    });
    check();
    return h(
      'div',
      { class: 'stack night-shift-questions' },
      asked,
      h(
        'div',
        { class: 'row' },
        save,
        btn('Let Claude decide everything', () => app.api(`POST /jobs/${job.id}/answers`, { decide: true })),
      ),
    );
  }

  // ---- The morning page ----

  function drawMorningTop() {
    const { jobs, shift } = state;
    const latest = results(state).filter((j) => shift.jobs.includes(j.id));
    const all = latest.length;
    const good = latest.filter((j) => j.result.verdict === 'checked').length;
    let title = 'What night shift made';
    if (all && good === all)
      title = all === 1 ? 'It’s built, and it passed its checks' : `All ${all} are built, and passed their checks`;
    else if (all) title = all === 1 ? 'One job ran, and it needs a look' : `${good} of ${all} passed their checks`;
    top.replaceChildren(
      ...[
        h('h2', {}, title),
        timeline(app, shift, jobs),
        shift.why && !shift.on && h('p', { class: 'muted' }, shift.why),
      ].filter(Boolean),
    );
  }

  function drawMorning() {
    const ended = results(state);
    const unread = ended.some((j) => !j.seen);
    for (const j of ended) if (!j.seen) wasNew.add(j.id);
    main.replaceChildren(...ended.map(drawResult));
    if (unread && !state.shift.on) app.api('POST /seen').catch(() => {});
  }

  function drawResult(job) {
    const r = job.result;
    const [verdict, tone] = VERDICTS[r.verdict] ?? VERDICTS.failed;
    const checks = r.checks ?? [];
    const made = Boolean(r.commit);
    const again = btn(
      'Put it back on the list',
      async () => {
        await app.api(`POST /jobs/${job.id}/again`);
        app.toast('It’s on the list again, with the same answers.');
      },
      made ? 'quiet' : '',
    );
    return h(
      'article',
      { class: 'night-shift-result' },
      h(
        'header',
        { class: 'stack tight' },
        h(
          'p',
          { class: `night-shift-verdict ${tone}` },
          h('span', { class: 'night-shift-dot', 'aria-hidden': 'true' }),
          verdict,
          wasNew.has(job.id) && h('span', { class: 'chip on' }, 'new'),
        ),
        h('h3', {}, job.title),
        h(
          'p',
          { class: 'muted small' },
          [placeText(job), job.started && `${clock(job.started)}, took ${span(job.ended - job.started)}`]
            .filter(Boolean)
            .join(' · '),
        ),
        r.why && h('p', {}, r.why),
      ),
      pictures(app, r),
      h(
        'div',
        { class: 'night-shift-columns' },
        r.done?.length > 0 &&
          h(
            'section',
            { class: 'stack tight' },
            h('h4', {}, 'What Claude says it did'),
            points(app, r.done),
            r.howToSee && h('p', { class: 'muted small' }, r.howToSee),
          ),
        (r.leftOut?.length > 0 || r.left?.length > 0) &&
          h(
            'section',
            { class: 'stack tight' },
            h('h4', {}, 'What was left out'),
            points(app, [...(r.leftOut ?? []), ...(r.left ?? [])]),
          ),
        h(
          'section',
          { class: 'stack tight' },
          h('h4', {}, 'What Workshop checked'),
          checks.length ? checks.map(drawCheck) : h('p', { class: 'muted' }, 'Nothing was checked.'),
        ),
        made &&
          h(
            'section',
            { class: 'stack tight' },
            h('h4', {}, r.fileCount === 1 ? '1 file changed' : `${r.fileCount} files changed`),
            drawFiles(r),
          ),
      ),
      r.refused?.length > 0 &&
        h(
          'details',
          {},
          h(
            'summary',
            {},
            r.refused.length === 1
              ? 'Claude tried one thing that isn’t allowed. It was refused.'
              : `Claude tried ${r.refused.length} things that aren’t allowed. They were refused.`,
          ),
          h('pre', { class: 'text' }, r.refused.join('\n')),
        ),
      drawUpload(job),
      drawBrought(job),
      h(
        'div',
        { class: 'row' },
        r.canLook && job.copy && btn('Open it', () => app.api(`POST /jobs/${job.id}/look`), 'primary'),
        made &&
          job.copy &&
          btn(
            job.place.kind === 'new' ? 'Keep it as a project' : 'Bring it into my project',
            () => bring(job),
            r.canLook || r.verdict === 'broken' ? '' : 'primary',
          ),
        !made && again,
      ),
      h(
        'div',
        { class: 'row night-shift-small' },
        job.copy && btn('Show the folder', () => app.api(`POST /jobs/${job.id}/folder`), 'quiet'),
        btn('Read the log', () => showLog(job), 'quiet'),
        made && r.verdict !== 'checked' && again,
        btn(
          'Throw it away',
          async () => {
            const text =
              r.brought || ['draft', 'pushed'].includes(r.upload?.state)
                ? 'The copy and its pictures are deleted. What you brought in or uploaded stays.'
                : 'The copy, its pictures and everything made in it are deleted.';
            if (await app.confirm({ title: `Throw “${job.title}” away?`, text, yes: 'Throw it away' }))
              await app.api(`DELETE /jobs/${job.id}`);
          },
          'quiet',
        ),
      ),
    );
  }

  const drawCheck = (c) => {
    const line = [
      h(
        'span',
        { class: c.ok === null ? 'muted' : c.ok ? 'good' : 'bad' },
        c.ok === null ? 'Didn’t run' : c.ok ? 'Passed' : 'Failed',
      ),
      h('span', {}, c.name),
    ];
    return c.out && c.ok !== true
      ? h(
          'details',
          { class: 'night-shift-checked', open: c.ok === false },
          h('summary', {}, line),
          h('pre', { class: 'text' }, c.out),
        )
      : h('p', { class: 'night-shift-checked' }, line);
  };
  function drawFiles(r) {
    const row = (f) => h('li', {}, h('span', { class: 'label' }, f.how), f.name);
    const few = r.files.slice(0, 6);
    return [
      h('ul', { class: 'night-shift-files' }, few.map(row)),
      r.files.length > few.length &&
        h(
          'details',
          {},
          h('summary', {}, `And ${r.fileCount - few.length} more`),
          h('ul', { class: 'night-shift-files' }, r.files.slice(few.length).map(row)),
        ),
      r.packages?.length > 0 && h('p', { class: 'small' }, `New packages: ${r.packages.join(', ')}`),
    ];
  }

  function drawUpload(job) {
    const up = job.result.upload;
    if (!up) return null;
    const send = (fine) => async () => {
      const got = await app.api(`POST /jobs/${job.id}/upload`, { fine });
      app.toast(['draft', 'pushed'].includes(got.state) ? 'It’s on GitHub.' : got.why);
    };
    const link = (label) => h('a', { class: 'btn', href: up.url, target: '_blank', rel: 'noreferrer' }, label);
    if (up.state === 'draft')
      return h(
        'div',
        { class: 'night-shift-note row apart' },
        h('p', {}, 'There’s a draft on GitHub to look at. Nothing is merged.'),
        link('Open the draft'),
      );
    if (up.state === 'pushed')
      return h('div', { class: 'night-shift-note row apart' }, h('p', {}, up.why), link('Open the draft yourself'));
    return h(
      'div',
      { class: 'night-shift-note stack' },
      h('p', {}, up.why),
      up.found &&
        h(
          'ul',
          { class: 'night-shift-files' },
          up.found.map((f) =>
            h(
              'li',
              {},
              h('span', { class: 'label' }, f.kind),
              `${f.file}${f.line ? `, line ${f.line}` : ''}`,
              f.hint && h('code', {}, f.hint),
            ),
          ),
        ),
      job.copy &&
        h(
          'div',
          { class: 'row' },
          up.state === 'blocked'
            ? btn('It’s fine, upload it', async () => {
                if (
                  await app.confirm({
                    title: 'Upload it anyway?',
                    text: 'Look at each line first. Once a real key is on GitHub, other people can use it.',
                    yes: 'I looked, upload it',
                  })
                )
                  await send(true)();
              })
            : btn('Try the upload again', send(false)),
        ),
    );
  }

  function drawBrought(job) {
    const b = job.result.brought;
    if (!b) return null;
    if (b.kind === 'folder')
      return h('p', { class: 'night-shift-note' }, 'It’s yours now, in ', h('span', { class: 'label' }, b.folder));
    if (b.kind === 'files')
      return h(
        'p',
        { class: 'night-shift-note' },
        `${b.count === 1 ? 'One file was' : `${b.count} files were`} put into your project.`,
        b.backup && [' The old ones are in ', h('span', { class: 'label' }, b.backup)],
      );
    const words = `Merge the branch ${b.branch} into ${job.place.branch ?? 'my main branch'}. Show me what changes first.`;
    return h(
      'div',
      { class: 'night-shift-note stack' },
      h(
        'p',
        {},
        b.switched
          ? 'Your project now shows this work. Nothing is merged, and you can switch back.'
          : 'It’s in your project as its own branch. Your files haven’t changed.',
        b.note && ` ${b.note}`,
      ),
      h('p', { class: 'muted small' }, 'To keep it, tell Claude Code in that project:'),
      h('p', { class: 'text' }, words),
      h(
        'div',
        { class: 'row' },
        btn('Copy that', () => app.copy(words)),
        b.switched && btn(`Switch back to ${b.from}`, () => app.api(`POST /jobs/${job.id}/back`)),
      ),
    );
  }

  async function bring(job) {
    if (job.place.kind === 'new') {
      if (
        await app.confirm({
          title: 'Keep it as a project?',
          text: 'It’s copied into “Workshop projects” in your home folder. Nothing there is replaced.',
          yes: 'Keep it',
        })
      )
        await app.api(`POST /jobs/${job.id}/bring`, { yes: true });
      return;
    }
    if (!job.place.git) {
      const n = job.result.fileCount;
      if (
        await app.confirm({
          title: 'Bring it into your project?',
          text: `${n === 1 ? 'One file' : `${n} files`} in ${job.place.folder} will be added, replaced or removed. The old ones are kept in a backup. If you changed any of them since, it stops and changes nothing.`,
          yes: 'Bring it in',
        })
      )
        await app.api(`POST /jobs/${job.id}/bring`, { yes: true });
      return;
    }
    const picked = await new Promise((resolve) => {
      const turn = h('input', { type: 'checkbox' });
      const dialog = h(
        'dialog',
        {
          class: 'ask',
          onClose: () => (resolve(dialog.returnValue === 'yes' ? { switch: turn.checked } : null), dialog.remove()),
        },
        h(
          'div',
          { class: 'stack' },
          h('h3', {}, 'Bring it into your project?'),
          h(
            'p',
            { class: 'muted' },
            `It’s added to ${job.place.name} as its own branch. Your files stay as they are, and nothing is merged.`,
          ),
          h(
            'label',
            { class: 'night-shift-check' },
            turn,
            h(
              'span',
              {},
              'Also switch my project to it',
              h('span', { class: 'muted small' }, 'So you see it in the folder. You can switch back.'),
            ),
          ),
          h(
            'div',
            { class: 'row' },
            h('button', { type: 'button', class: 'btn primary', onClick: () => dialog.close('yes') }, 'Bring it in'),
            h('button', { type: 'button', class: 'btn', onClick: () => dialog.close('no') }, 'Cancel'),
          ),
        ),
      );
      document.body.append(dialog);
      dialog.showModal();
    });
    if (picked) await app.api(`POST /jobs/${job.id}/bring`, { yes: true, switch: picked.switch });
  }

  async function showLog(job) {
    const { log } = await app.api(`GET /jobs/${job.id}/log`);
    const dialog = h(
      'dialog',
      { class: 'ask night-shift-log', onClose: () => dialog.remove() },
      h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'row apart' },
          h('h3', {}, job.title),
          h('button', { type: 'button', class: 'btn', onClick: () => dialog.close() }, 'Close'),
        ),
        h('pre', { class: 'text', tabIndex: 0 }, log || 'The log is empty.'),
      ),
    );
    document.body.append(dialog);
    dialog.showModal();
  }

  // ---- Keeping up ----

  function draw() {
    if (!state || gone) return;
    drawTabs();
    drawTop();
    if (view === 'morning') drawMorning();
    else drawTonight();
  }
  /** What's shown now, so a change elsewhere doesn't redraw a form while someone types in it. */
  let shown = '';
  async function load() {
    const next = await app.api('GET /jobs');
    if (gone) return;
    const line = JSON.stringify([next, view, Boolean(form)]);
    const typing =
      el.contains(document.activeElement) && document.activeElement.matches('input[type="text"], textarea');
    const quiet = state && typing;
    state = next;
    if (line === shown) return;
    shown = line;
    if (quiet) {
      drawTabs();
      drawTop();
    } else {
      const at = document.activeElement?.closest?.('.night-shift') && document.activeElement.textContent;
      draw();
      // Keep the keyboard where it was when the same button is still there.
      if (at) [...el.querySelectorAll('button')].find((b) => b.textContent === at)?.focus({ preventScroll: true });
    }
  }
  const failed = (err) => {
    if (!state) main.replaceChildren(h('p', { class: 'bad' }, err.message));
  };
  app.on('changed', () => load().catch(failed));
  load().catch(failed);
  app.api('GET /ready').then(
    (r) => {
      warn.textContent = r.message ?? '';
      warn.hidden = r.ok;
    },
    () => {},
  );

  return {
    destroy() {
      gone = true;
      clearInterval(ticking);
    },
  };
}
