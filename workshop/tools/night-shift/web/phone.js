import { clock, pictures, points, results, span, timeline, VERDICTS } from './shared.js';

/** The morning page in your hand. A phone can only look. */
export function mount(el, app) {
  const { h } = app;
  const box = h('div', { class: 'night-shift stack loose' });
  el.append(box);

  function result(job) {
    const r = job.result;
    const [verdict, tone] = VERDICTS[r.verdict] ?? VERDICTS.failed;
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
        ),
        h('h3', {}, job.title),
        h(
          'p',
          { class: 'muted small' },
          `${job.place?.kind === 'copy' ? `Copy of ${job.place.name}` : 'New project'} · ${clock(job.started)}, took ${span(job.ended - job.started)}`,
        ),
        r.why && h('p', {}, r.why),
      ),
      pictures(app, r),
      r.done?.length > 0 &&
        h('section', { class: 'stack tight' }, h('h4', {}, 'What Claude says it did'), points(app, r.done)),
      r.leftOut?.length > 0 &&
        h('section', { class: 'stack tight' }, h('h4', {}, 'What was left out'), points(app, r.leftOut)),
      r.checks?.length > 0 &&
        h(
          'section',
          { class: 'stack tight' },
          h('h4', {}, 'What Workshop checked'),
          r.checks.map((c) =>
            h(
              'p',
              { class: 'night-shift-checked' },
              h(
                'span',
                { class: c.ok === null ? 'muted' : c.ok ? 'good' : 'bad' },
                c.ok === null ? 'Didn’t run' : c.ok ? 'Passed' : 'Failed',
              ),
              h('span', {}, c.name),
            ),
          ),
        ),
      r.upload &&
        (r.upload.url
          ? h(
              'a',
              { class: 'btn', href: r.upload.url, target: '_blank', rel: 'noreferrer' },
              r.upload.state === 'draft' ? 'Open the draft on GitHub' : 'See the branch on GitHub',
            )
          : h('p', { class: 'muted' }, r.upload.why)),
    );
  }

  async function load() {
    const { jobs, shift } = await app.api('GET /jobs');
    const now = jobs.find((j) => j.state === 'running');
    const ready = jobs.filter((j) => j.state === 'ready').length;
    const asking = jobs.filter((j) => ['questions', 'place'].includes(j.state)).length;
    const ended = results({ jobs, shift });
    const latest = ended.filter((j) => shift.jobs.includes(j.id));
    const good = latest.filter((j) => j.result.verdict === 'checked').length;
    const hello = new Date().getHours() < 12 ? 'Good morning' : 'What night shift made';
    const waits = [
      ready && (ready === 1 ? '1 job is ready' : `${ready} jobs are ready`),
      asking && (asking === 1 ? '1 needs an answer on your PC' : `${asking} need answers on your PC`),
    ]
      .filter(Boolean)
      .join(', ');
    box.replaceChildren(
      ...[
        h(
          'header',
          { class: 'stack' },
          h('h1', {}, shift.on ? 'Working' : ended.length ? hello : 'Night shift'),
          now
            ? h('p', { class: 'busy' }, h('span', {}, `${now.title}, since ${clock(now.started)}`))
            : h(
                'p',
                {},
                latest.length
                  ? `${good} of ${latest.length} passed ${latest.length === 1 ? 'its' : 'their'} checks. ${shift.why ?? ''}`
                  : (shift.why ?? 'Nothing has run yet.'),
              ),
          waits && h('p', { class: 'muted small' }, `${waits}.`),
          timeline(app, shift, jobs),
        ),
        ...ended.map(result),
        h('p', { class: 'muted small' }, 'You can only look from here. Start, stop and answer on your PC.'),
      ].filter(Boolean),
    );
  }
  const failed = (err) => box.replaceChildren(h('p', { class: 'bad' }, err.message));
  app.on('changed', () => load().catch(failed));
  load().catch(failed);
  return {};
}
