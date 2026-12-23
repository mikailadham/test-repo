/** One page made in the style they chose: their colours, type, movement, video and way of talking. */
import { makeClip } from './clips.js';
import { el, fit, img, settled, stage } from './scenes.js';
import { reply } from './talk.js';

const up = (y) => [
  { transform: `translateY(${y})`, opacity: 0 },
  { opacity: 1, offset: 0.4 },
  { transform: 'none', opacity: 1 },
];

export async function makeSample(host, result, { reduced }) {
  const { style } = result;
  const { root, show } = await stage(host, 'sample', style);
  const screen = Object.assign(document.createElement('canvas'), { width: 960, height: 540 });
  const h1 = el('h1', 'Cars, after dark.');
  const hero = el(
    '.hero',
    el('.say', h1, el('p.quiet', 'Night drives, filmed and cut by one person.'), el('b.button', 'Watch the reel')),
    el('figure.screen', screen),
  );
  const cards = el(
    '.cards',
    ...[
      ['Edits', 'Cut to the music, never slowed down.'],
      ['Sites', 'Pages that move when you do.'],
      ['Stills', 'One frame from every night out.'],
    ].map(([a, b]) => el('.card', el('h2', a), el('p.quiet', b))),
  );
  const wall = el(
    '.wall',
    ...[
      ['ridge', 'Before the sun'],
      ['stair', 'Way up'],
      ['dune', 'Far side'],
    ].map(([n, t]) => el('figure', img(n), el('figcaption', t))),
  );
  root.append(
    el('nav', el('b', 'Halfmoon'), el('span', 'Films'), el('span', 'Builds'), el('b.link', 'Say hello')),
    hero,
    cards,
    wall,
    el(
      '.chat',
      el('p.quiet.said', 'And how Claude would answer you'),
      el('.me', el('p', result.talk.ask)),
      reply(result.talk.reply),
    ),
  );
  const [clip] = await Promise.all([makeClip('road', { ...style, music: null }), settled(root)]);
  show();
  fit([root]);

  const ctx = screen.getContext('2d');
  let frame = 0;
  const begun = performance.now();
  const paint = (now) => {
    clip.draw(ctx, Math.max(0, (now - begun) / 1000));
    if (!reduced) frame = requestAnimationFrame(paint);
  };
  paint(begun + 400);

  /** Everything arriving, at the speed and bounce they chose. */
  const arrive = () => {
    const all = [...hero.querySelectorAll('.say > *'), hero.lastChild, ...cards.children, ...wall.children];
    const moving = { lots: all, mid: [h1, hero.lastChild, ...cards.children], little: [hero.lastChild] }[style.amount];
    moving.forEach((n, i) =>
      n.animate(up('2.6em'), {
        duration: style.ms,
        delay: i * Math.min(80, style.ms * 0.1),
        easing: style.ease,
        fill: 'backwards',
      }),
    );
  };
  if (!reduced) arrive();
  return { arrive, destroy: () => cancelAnimationFrame(frame) };
}
