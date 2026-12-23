/** Draws the designs people choose between. Each lives in its own shadow root, so Workshop's look and
 *  the design's look never mix. The words and names are all made up. */

const HERE = new URL('.', import.meta.url);
const NS = 'http://www.w3.org/2000/svg';
export const art = (name) => new URL(`art/${name}.webp`, HERE).href;

let sheet = null;
/** The scenes' styles, loaded once. */
export function sceneStyles() {
  sheet ??= fetch(new URL('scenes.css', HERE))
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error('scenes.css'))))
    .then((text) => {
      const s = new CSSStyleSheet();
      s.replaceSync(text);
      return s;
    })
    .catch((err) => {
      sheet = null;
      throw err;
    });
  return sheet;
}

/** `el('p.quiet', 'Hello')`. Text only, never HTML. */
export function el(spec, ...children) {
  const [tag, ...classes] = spec.split('.');
  const node = document.createElement(tag || 'div');
  if (classes.length) node.className = classes.join(' ');
  node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
export const img = (name, spec = 'img') => Object.assign(el(spec), { src: art(name), alt: '', draggable: false });

function svg(tag, props, ...children) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(props)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

/** A lake with a road round it, as a map would draw it. */
export function lake() {
  const at = (a, scale, wobble) => {
    const r =
      scale *
      (1 +
        0.2 * Math.sin(2 * a + 0.6) +
        0.13 * Math.sin(3 * a + 2.1 + wobble) +
        0.05 * Math.sin(5 * a + 0.4 + wobble * 2));
    return [(200 + Math.cos(a) * r * 1.38).toFixed(1), (150 + Math.sin(a) * r * 0.98).toFixed(1)];
  };
  const shape = (scale, wobble) =>
    `M${Array.from({ length: 90 }, (_, i) => at((i / 90) * Math.PI * 2, scale, wobble).join(' ')).join('L')}Z`;
  const [cx, cy] = at(5.1, 108, 0);
  const lines = [0.86, 0.72, 0.57, 0.43, 0.3, 0.18].map((k, i) =>
    svg('path', { d: shape(108 * k, i * 0.22), class: 'contour' }),
  );
  return svg(
    'svg',
    { viewBox: '30 14 340 268', class: 'lake', 'aria-hidden': 'true' },
    ...lines,
    svg('path', { d: shape(108, 0), class: 'road' }),
    svg('circle', { cx, cy, r: 10, class: 'car' }),
  );
}

const parts = {
  photo: () => [
    el('nav', el('b', 'Slow Weather'), el('span', 'Work'), el('span', 'Journal'), el('span', 'About')),
    el('h1', 'Fog, salt, long roads.'),
    el('figure.main', img('ridge')),
    el('figure.second', img('sea')),
    el('.foot', el('span.quiet', 'Above the tree line, 5:40'), el('b.link', 'All 48 pictures')),
  ],
  poster: () => [
    el('.top', el('span', 'Saturday 14 June'), el('span', 'Dusk till late')),
    el('h1', 'Night Loop'),
    lake(),
    el(
      '.foot',
      el('p', 'One slow lap of the lake with the windows down.'),
      el('p.quiet', 'Meet at the old ferry car park.'),
    ),
  ],
  app: () => [
    el('.head', el('h2', 'Tonight'), el('span.quiet', 'Dry, 9°')),
    el(
      '.card.hero',
      el('.figure', el('span.big', '42'), el('span.quiet', 'km', el('span.more', ' round the lake'))),
      lake(),
      el('.track', el('i')),
      el('.row', el('span.quiet', 'Left at 19:40'), el('span.quiet', 'Back by 20:25')),
    ),
    el('.card.stat', el('span.quiet', 'Sunset'), el('b', '20:51')),
    el('.card.stat', el('span.quiet', 'Quiet roads'), el('span.toggle', el('i'))),
    el('button', 'Start the loop'),
  ],
  article: () => [
    el('.kicker', el('b.link', 'The coast'), el('span.quiet', '6 minute read')),
    el('h1', 'They moved the tower'),
    el('p.quiet.by', 'Words by Orla Fenwright'),
    el('figure', img('sea')),
    el(
      '.text',
      el(
        'p',
        'In the winter of the big storms the cliff lost nine metres. So the village put its lighthouse on rails, hitched it to forty horses, and pulled.',
      ),
      el('p', 'It took eleven days. The lamp stayed lit the whole way.'),
    ),
  ],
  gallery: () => [
    el('.head', el('h1', 'Quiet rooms'), el('span.quiet', 'Open till Sunday')),
    el(
      '.wall',
      ...[
        ['stair', 'Way up'],
        ['still', 'Four things'],
        ['dune', 'Far side'],
        ['ridge', 'Layers'],
      ].map(([name, title], i) => el(`figure.f${i + 1}`, img(name), el('figcaption', title))),
    ),
  ],
  lamp: () => [
    el('figure', img('lamp')),
    el(
      '.words',
      el('h1', 'Dusk on a stem.'),
      el('.buy', el('p.quiet', 'A desk lamp that fades with the light outside.'), el('button', 'See it lit')),
    ),
    el(
      '.points',
      ...[
        ['An hour', 'to fade out'],
        ['One knob', 'and no app'],
        ['Six screws', 'to mend it'],
      ].map(([a, b]) => el('.card', el('b', a), el('span.quiet', b))),
    ),
  ],
};
export const SCENES = Object.keys(parts);

/** Sets a style's values on an element, for scenes.css to use. */
export function wear(root, style) {
  const c = style.colours;
  const set = {
    bg: c.bg,
    raised: c.raised,
    fg: c.fg,
    muted: c.muted,
    line: c.line,
    accent: c.accent,
    on: c.onAccent,
    body: style.body,
    'h-font': style.heading.family,
    'h-weight': style.heading.weight,
    'h-track': style.heading.track,
    'h-lead': style.heading.lead,
    'h-size': style.size * style.heading.em,
    'h-even': style.heading.em,
    space: style.space,
    r: style.radius,
    ms: `${style.ms}ms`,
    ease: style.ease,
  };
  for (const [k, v] of Object.entries(set)) root.style.setProperty(`--${k}`, v);
  root.style.colorScheme = c.scheme;
  Object.assign(root.dataset, {
    scheme: c.scheme,
    surface: style.surface,
    layout: style.layout,
    size: style.size > 5 ? 'big' : style.size < 3 ? 'modest' : 'mid',
    space: style.space > 1.2 ? 'airy' : style.space < 0.9 ? 'tight' : 'mid',
    caps: style.heading.caps ? 'yes' : 'no',
  });
}

/** An empty scene inside `host`: `root` is where to put things. */
export async function stage(host, kind, style) {
  const css = await sceneStyles();
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  shadow.adoptedStyleSheets = [css];
  const root = el(`.s.${kind}`);
  if (style) wear(root, style);
  return { root, show: () => shadow.replaceChildren(root) };
}

/** Pictures are ready before a pair is shown, so neither side pops in late. */
export const settled = (root) =>
  Promise.all([...root.querySelectorAll('img')].map((i) => i.decode().catch(() => {}))).then(() => {});

/** Whether something is cut off or covered, or the picture has become too small to be seen. */
function crowded(root) {
  const page = root.getBoundingClientRect();
  const least = page.height * (root.matches('.gallery') ? 0.2 : root.matches('.lamp') ? 0.34 : 0.27);
  const box = (n) => n.getBoundingClientRect();
  const points = root.querySelector('.points');
  return [...root.querySelectorAll('h1, figure:not(.second), .lake, .foot, .points, .text, button')].some((n) => {
    const at = box(n);
    if (!at.width) return n.matches('figure, .lake') && getComputedStyle(n).display !== 'none';
    if (n.matches('figure, .lake')) return at.height < least;
    if (at.bottom > page.bottom - 4 || at.top < page.top) return true;
    if (n.matches('.text') && n.scrollHeight > n.clientHeight + 2) return true;
    if (points && n.matches('button') && at.bottom + 8 > box(points).top) return true;
    if (!n.matches('h1')) return false;
    // Letters don't fill the whole line box, so a heading may come a little closer than its box says.
    const slack = parseFloat(getComputedStyle(n).fontSize) * 0.02;
    const above = root.querySelector('.top, nav, .kicker');
    const below = root.querySelector('.foot');
    return (
      n.scrollWidth > n.clientWidth + 2 ||
      (above && at.left < box(above).right && at.top + slack < box(above).bottom) ||
      (below && at.top < box(below).top && at.bottom - slack > box(below).top)
    );
  });
}

/**
 * Shrinks headings that don't fit. Both sides get the same limit, so when a pair is about spacing, the
 * headings stay the same size in both.
 */
export function fit(roots) {
  let limit = 6;
  const set = () => roots.forEach((r) => r.style.setProperty('--limit', limit));
  set();
  while (limit > 1.9 && roots.some(crowded)) {
    limit *= 0.94;
    set();
  }
}

export async function drawScene(host, scene, style) {
  const { root, show } = await stage(host, scene, style);
  root.append(...parts[scene]());
  await settled(root);
  show();
  return root;
}
