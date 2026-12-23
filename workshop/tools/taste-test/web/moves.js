/** Small pieces of interface that play the same moment again and again. Only their speed, bounce or how
 *  much moves is different. Built on the browser's own animations, so they start only when asked. */
import { drawScene, el, fit, img, settled, stage } from './scenes.js';

/** How long one round of each movement lasts, whatever its speed. */
export const TURN = 3200;

/** A real spring, as a list of points. Older browsers get a curve that overshoots once. */
function spring(damping) {
  const pts = [];
  const w = 15;
  const d = w * Math.sqrt(1 - damping * damping);
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    pts.push((1 - Math.exp(-damping * w * t) * (Math.cos(d * t) + ((damping * w) / d) * Math.sin(d * t))).toFixed(4));
  }
  pts[40] = '1';
  return `linear(${pts.join(', ')})`;
}
const SPRING = spring(0.32);
const CAN = CSS.supports('transition-timing-function', 'linear(0, 1)');

/** The same feel in milliseconds and a curve. A spring needs longer to settle, not to arrive. */
function feel(style) {
  if (style.bounce === 'springy' && CAN) return { ease: SPRING, ms: style.ms * 1.9 };
  return { ease: style.ease, ms: style.ms };
}

const scenes = {
  /** A home page arriving. */
  async site(host, style) {
    const root = await drawScene(host, 'photo', { ...style, layout: 'calm', size: Math.min(style.size, 3.6) });
    const h1 = root.querySelector('h1');
    const words = h1.textContent.split(' ').map((w) => el('span.word', w));
    h1.replaceChildren(...words.flatMap((w) => [w, ' ']));
    const up = (y) => [
      { transform: `translateY(${y})`, opacity: 0 },
      { opacity: 1, offset: 0.35 },
      { transform: 'none', opacity: 1 },
    ];
    const pic = [
      { transform: 'translateY(45%) scale(0.72)', opacity: 0 },
      { opacity: 1, offset: 0.3 },
      { transform: 'none', opacity: 1 },
    ];
    const figure = root.querySelector('figure.main');
    const all = [
      ...[...root.querySelectorAll('nav > *')].map((n) => [n, up('-1.4em')]),
      ...words.map((n) => [n, up('1.1em')]),
      [figure, pic],
      ...[...root.querySelectorAll('.foot > *')].map((n) => [n, up('1.4em')]),
    ];
    const some = [
      [h1, up('0.7em')],
      [figure, pic],
    ];
    return { root, plan: { lots: all, mid: some, little: [[figure, pic]] }[style.amount], back: true };
  },

  /** A panel sliding up over an app. */
  async sheet(host, style) {
    const root = await drawScene(host, 'app', { ...style, space: Math.min(style.space, 1) });
    const rows = ['Old ferry car park', 'The view at mile nine', 'Night market'].map((t, i) =>
      el('.stop', el('span', t), el(i ? 'i.dot' : 'i.dot.on')),
    );
    const sheet = el('.sheet', el('i.grip'), el('h2', 'Where to stop?'), ...rows);
    const under = el('.under.app', ...root.childNodes);
    root.classList.add('covered');
    root.append(under, sheet);
    const rise = [{ transform: 'translateY(102%)' }, { transform: 'none' }];
    const step = [
      { transform: 'translateY(2.4em)', opacity: 0 },
      { opacity: 1, offset: 0.4 },
      { transform: 'none', opacity: 1 },
    ];
    const away = [
      { transform: 'none', opacity: 1 },
      { transform: 'scale(0.9) translateY(-3%)', opacity: 0.45 },
    ];
    const dots = rows.map((r) => [r.lastChild, [{ transform: 'scale(0)' }, { transform: 'none' }]]);
    const lots = [[sheet, rise], [under, away], ...rows.flatMap((r, i) => [[r, step], dots[i]])];
    return {
      root,
      plan: {
        lots,
        mid: [
          [sheet, rise],
          [under, away],
        ],
        little: [[sheet, rise]],
      }[style.amount],
      back: true,
    };
  },

  /** A stack of pictures being flicked through. */
  async deck(host, style) {
    const { root, show } = await stage(host, 'deck', style);
    const names = ['dune', 'stair', 'ridge'];
    const titles = ['Far side', 'Way up', 'Layers'];
    const cards = names.map((n) => el('figure', img(n)));
    const title = el('h2', titles[0]);
    const pips = names.map(() => el('i'));
    root.append(el('.pile', ...cards), el('.name', title, el('.pips', ...pips)));
    await settled(root);
    show();
    const lots = style.amount === 'lots';
    const some = style.amount === 'mid';
    const place = (k) =>
      lots
        ? `translate(${k * 7}%, ${k * -5}%) rotate(${k * 5}deg) scale(${1 - k * 0.07})`
        : some
          ? `translate(0, ${k * -6}%) scale(${1 - k * 0.07})`
          : 'none';
    let top = 0;
    const lay = () =>
      cards.forEach((c, i) => {
        const k = (i - top + 3) % 3;
        c.style.transform = place(k);
        c.style.zIndex = 3 - k;
        pips[i].className = k ? '' : 'on';
      });
    lay();
    return {
      root,
      step(run) {
        const from = top;
        top = (top + 1) % 3;
        title.textContent = titles[top];
        const last = cards[from];
        cards.forEach((c, i) => {
          if (i === from) return;
          const k = (i - top + 3) % 3;
          run(c, [{ transform: place(k + 1) }, { transform: place(k) }]);
        });
        lay();
        last.style.zIndex = 4;
        const gone = run(last, [
          { transform: place(0), opacity: 1 },
          { opacity: 1, offset: 0.5 },
          { transform: `translate(-118%, ${lots ? '-6%' : '0'}) rotate(${lots ? -12 : 0}deg)`, opacity: lots ? 1 : 0 },
        ]);
        gone.finished.then(lay, () => {});
        if (lots)
          run(title, [
            { transform: 'translateY(1.1em)', opacity: 0 },
            { transform: 'none', opacity: 1 },
          ]);
      },
    };
  },
};

/** Draws a movement, resting. `turn()` plays it once. */
export async function makeMove(host, scene, style) {
  const made = await scenes[scene](host, style);
  const { ease, ms } = feel(style);
  let live = [];
  const run = (node, frames, delay = 0) => {
    const a = node.animate(frames, { duration: ms, delay, easing: ease, fill: 'backwards' });
    live.push(a);
    return a;
  };
  return {
    root: made.root,
    fit: () => scene === 'site' && fit([made.root]),
    turn() {
      live.forEach((a) => a.cancel());
      live = [];
      if (made.step) return made.step(run);
      const gap = made.plan.length > 2 ? Math.min(90, ms * 0.12) : 0;
      made.plan.forEach(([node, frames], i) => {
        const a = run(node, frames, 120 + i * gap);
        // What goes away (the page behind the panel) has to stay away until the panel leaves.
        if (frames.at(-1).transform !== 'none') a.effect.updateTiming({ fill: 'both' });
      });
      // Everything leaves quietly before the next turn.
      for (const [node, frames] of made.plan) {
        const fades = node.animate(
          [frames.at(-1), frames[0]].map(({ transform, opacity = 1 }) => ({ transform, opacity })),
          {
            duration: 260,
            delay: TURN - 320,
            easing: 'ease-in',
            fill: 'forwards',
          },
        );
        live.push(fades);
      }
    },
    rest() {
      live.forEach((a) => a.cancel());
      live = [];
    },
  };
}
