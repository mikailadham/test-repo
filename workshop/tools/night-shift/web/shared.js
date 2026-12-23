/** What the PC and the phone both show: how a job turned out, in words and pictures. */

export const VERDICTS = {
  checked: ['Built and checked', 'good'],
  unchecked: ['Built, not checked', ''],
  partly: ['Partly built', 'bad'],
  broken: ['Built, but it doesn’t work yet', 'bad'],
  nothing: ['Nothing changed', ''],
  failed: ['Failed', 'bad'],
  timeout: ['Ran out of time', 'bad'],
  stopped: ['Stopped', ''],
  interrupted: ['Interrupted', 'bad'],
  limit: ['Stopped at your plan’s limit', 'bad'],
  'signed-out': ['Claude was signed out', 'bad'],
};

export const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
export function span(ms) {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return minutes === 1 ? '1 minute' : `${minutes} minutes`;
  const rest = minutes % 60;
  const hours = Math.floor(minutes / 60);
  return `${hours} ${hours === 1 ? 'hour' : 'hours'}${rest ? ` ${rest} min` : ''}`;
}

/** The PC picture with the phone one leaning on it. */
export function pictures(app, result) {
  const { h } = app;
  const all = result.pictures ?? [];
  if (!all.length) return null;
  const pages = [...new Set(all.map((p) => p.page))];
  const image = (page, size) => {
    const p = all.find((x) => x.page === page && x.size === size);
    return (
      p &&
      h(
        'a',
        {
          class: `night-shift-shot is-${size.toLowerCase()}`,
          href: app.file(p.file),
          target: '_blank',
          rel: 'noreferrer',
        },
        h('img', {
          src: app.file(p.file),
          width: p.width,
          height: p.height,
          alt: `${page} on a ${size}`,
          loading: 'lazy',
        }),
      )
    );
  };
  return h(
    'div',
    { class: 'night-shift-shots' },
    pages.map((page) =>
      h(
        'figure',
        {},
        h('div', { class: 'night-shift-pair' }, image(page, 'PC'), image(page, 'phone')),
        pages.length > 1 && h('figcaption', { class: 'label' }, page),
      ),
    ),
  );
}

export const points = (app, items) =>
  app.h(
    'ul',
    { class: 'night-shift-points' },
    items.map((t) => app.h('li', {}, t)),
  );

/** Who did what and when, along one line. */
export function timeline(app, shift, jobs) {
  const { h } = app;
  const ran = (shift.jobs ?? []).map((id) => jobs.find((j) => j.id === id)).filter((j) => j?.started);
  if (!ran.length) return null;
  const from = shift.started;
  const to = shift.ended ?? Date.now();
  const all = Math.max(1, to - from);
  return h(
    'div',
    {
      class: 'night-shift-line',
      role: 'img',
      'aria-label': `From ${clock(from)} to ${clock(to)}, ${ran.length} ${ran.length === 1 ? 'job' : 'jobs'}`,
    },
    h('span', { class: 'label' }, clock(from)),
    h(
      'div',
      { class: 'night-shift-track' },
      ran.map((j) => {
        const tone = j.state === 'running' ? 'on' : (VERDICTS[j.result?.verdict]?.[1] ?? '') || 'plain';
        const el = h('span', { class: `is-${tone}`, title: j.title });
        el.style.left = `${((j.started - from) / all) * 100}%`;
        el.style.width = `${Math.max(1.5, (((j.ended ?? to) - j.started) / all) * 100)}%`;
        return el;
      }),
    ),
    h('span', { class: 'label' }, shift.on ? 'now' : clock(to)),
  );
}

/** The latest night in the order it ran, then older work. */
export function results({ jobs, shift }) {
  const at = (j) => (shift.jobs.includes(j.id) ? shift.jobs.indexOf(j.id) : shift.jobs.length + 1);
  return jobs.filter((j) => j.state === 'ended').sort((a, b) => at(a) - at(b) || b.ended - a.ended);
}
