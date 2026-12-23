/**
 * Turns the two looks at the page into one numbered list, and measures what can be measured.
 * Nothing here is an opinion: every fact is a number read from the page or its picture.
 */
import sharp from 'sharp';
import { contrast } from '../../core/theme.mjs';

const hex = (c) =>
  `#${c
    .map((n) =>
      Math.round(Math.min(255, Math.max(0, n)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mix = (top, alpha, under) => top.map((v, i) => v * alpha + under[i] * (1 - alpha));
const round = (n) => Math.round(n * 10) / 10;

/**
 * How well some text stands out, from the colours the page asked for and the pixels it really drew.
 * Null when the two don't add up, for example while text is still fading in: then we can't say.
 * @param {{ fg: number[] | null, alpha: number, bg: number[] | null }} run
 * @param {number[][]} pixels  colours sampled from where the text is
 */
export function readability(run, pixels) {
  if (!run.fg || pixels.length < 12) return null;
  const near = (c, d) => pixels.filter((p) => far(p, c) < d).length / pixels.length;
  if (run.bg && near(run.bg, 34) > 0.3) {
    const fg = mix(run.fg, run.alpha, run.bg);
    const gap = far(fg, run.bg);
    // The letters have to be there too. Thin ones never quite reach their full colour.
    if (gap > 24 && !pixels.some((p) => far(p, fg) < gap * 0.55)) return null;
    return { ratio: contrast(hex(fg), hex(run.bg)), fg: hex(fg), bg: hex(run.bg), about: false };
  }
  // Over a picture or a blend: compare with what is really behind it, and only trust a clear result.
  if (run.alpha < 0.95) return null;
  if (near(run.fg, 60) < 0.02) return null;
  const rest = pixels.filter((p) => far(p, run.fg) >= 60);
  if (rest.length < pixels.length * 0.3) return null;
  const seen = rest.map((p) => ({ p, ratio: contrast(hex(run.fg), hex(p)) })).sort((a, b) => a.ratio - b.ratio);
  const middle = seen[Math.floor(seen.length / 2)];
  return { ratio: middle.ratio, fg: hex(run.fg), bg: hex(middle.p), about: true };
}

/** Colours from an evenly spaced grid over a box. */
function sample({ data, info }, box, k) {
  const left = Math.max(0, Math.floor(box.x * k));
  const top = Math.max(0, Math.floor(box.y * k));
  const right = Math.min(info.width, Math.ceil((box.x + box.w) * k));
  const bottom = Math.min(info.height, Math.ceil((box.y + box.h) * k));
  const step = Math.max(1, Math.floor(Math.sqrt(((right - left) * (bottom - top)) / 6000)));
  const out = [];
  for (let y = top; y < bottom; y += step)
    for (let x = left; x < right; x += step) {
      const i = (y * info.width + x) * info.channels;
      out.push([data[i], data[i + 1], data[i + 2]]);
    }
  return out;
}

const READING_ORDER = (a, b) => a.screen - b.screen || a.box.y - b.box.y || a.box.x - b.box.x;

/** One numbered list for both widths. Each thing is kept from the screen that shows most of it. */
export async function number(views) {
  const things = [];
  for (const view of Object.values(views)) {
    const best = new Map();
    view.screens.forEach((s, screen) => {
      for (const t of s.things) if (!(best.get(t.id)?.shown >= t.shown - 0.02)) best.set(t.id, { ...t, screen });
    });
    const k = view.shrunk;
    const mine = [...best.values()].sort(READING_ORDER).map(({ id, box, whole, shown: _shown, ...t }) => ({
      ...t,
      id,
      view: view.name,
      box: { x: Math.round(box.x * k), y: Math.round(box.y * k), w: Math.round(box.w * k), h: Math.round(box.h * k) },
      whole: { w: Math.round(whole.w * k), h: Math.round(whole.h * k) },
      size: round(t.size * k),
      tap: t.tap && { w: Math.round(t.tap.w * k), h: Math.round(t.tap.h * k) },
    }));

    for (const [i, screen] of view.screens.entries()) {
      const here = new Map(mine.filter((t) => t.screen === i).map((t) => [t.id, t]));
      const runs = screen.runs.filter((r) => here.has(r.of) && !here.get(r.of).moving);
      if (!runs.length) continue;
      const raw = await sharp(screen.picture).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const zoom = raw.info.width / (view.width / k);
      for (const run of runs) {
        const t = here.get(run.of);
        const size = round(run.size * k);
        if (run.letters > 2) t.small = Math.min(t.small ?? Infinity, size);
        const seen = readability(run, sample(raw, run.box, zoom));
        if (!seen) continue;
        const need = size >= 24 || (size >= 18.6 && run.weight >= 700) ? 3 : 4.5;
        t.color ??= seen.fg;
        t.behind ??= seen.bg;
        const bad = !run.off && seen.ratio < (seen.about ? need * 0.85 : need);
        // A thing can hold several bits of text. Keep the one that is hardest to read.
        if (bad && !(t.contrast?.ratio / t.contrast?.need <= seen.ratio / need))
          t.contrast = { ...seen, ratio: Math.floor(seen.ratio * 10) / 10, need };
      }
    }
    things.push(...mine);
  }
  return things.map(({ id: _id, ...t }, i) => ({ n: i + 1, ...t }));
}

/** What each measurement means and how to put it right, in the order people should fix them. */
const KINDS = [
  {
    id: 'broken',
    title: (n) => (n === 1 ? 'A picture didn’t load' : `${n} pictures didn’t load`),
    rule: 'A visitor sees a gap or a torn-page icon here.',
    fix: 'Check the file is there and its address is spelled right.',
    law: 'aesthetic-usability',
    pick: (t) => t.broken && { note: 'did not load', bad: 1 },
  },
  {
    id: 'sideways',
    title: () => 'The page slides sideways',
    rule: 'Pages should only scroll up and down.',
    fix: 'Give the wide part a max-width of 100%, or let it wrap or shrink on small screens.',
    law: 'cognitive-load',
    pick: (t) => t.sideways && { note: 'sticks out past the edge', bad: t.whole.w },
  },
  {
    id: 'contrast',
    title: (n) => (n === 1 ? 'One bit of text is hard to read' : `${n} bits of text are hard to read`),
    rule: 'Text needs a contrast of 4.5 to 1 with what is behind it, or 3 to 1 when it is big.',
    fix: 'Make the text darker or lighter until it passes. Over a picture, put a solid or shaded layer behind it.',
    law: 'aesthetic-usability',
    pick: ({ contrast: c }) =>
      c && {
        note: `${c.about ? 'about ' : ''}${c.ratio} to 1, needs ${c.need}. ${c.fg} on ${c.about ? 'about ' : ''}${c.bg}`,
        bad: c.need / c.ratio,
      },
  },
  {
    id: 'taps',
    title: (n) => (n === 1 ? 'One thing is hard to tap' : `${n} things are hard to tap`),
    rule: 'Aim for 44 by 44. Anything under 32 is easy to miss with a thumb.',
    fix: 'Add padding so the tappable area grows. The text or icon can stay the same size.',
    law: 'aesthetic-usability',
    pick: (t) =>
      t.view === 'phone' &&
      t.tap &&
      !t.inSentence &&
      Math.min(t.tap.w, t.tap.h) < 32 && {
        note: `${t.tap.w} by ${t.tap.h}`,
        bad: 32 / Math.max(1, Math.min(t.tap.w, t.tap.h)),
      },
  },
  {
    id: 'tiny',
    title: (n) => (n === 1 ? 'One bit of text is tiny' : `${n} bits of text are tiny`),
    rule: 'Text under 12 pixels is a strain for most people.',
    fix: 'Use 12 as the smallest size, and 16 for anything longer than a line.',
    law: 'aesthetic-usability',
    pick: (t) => t.small < 12 && { note: `${t.small} pixels`, bad: 12 / t.small },
  },
  {
    id: 'alt',
    title: (n) => (n === 1 ? 'A picture has no description' : `${n} pictures have no description`),
    rule: 'People who use a screen reader, and search engines, only get the alt text.',
    fix: 'Add alt text that says what the picture shows, or alt="" if it is only decoration.',
    law: null,
    pick: (t) => t.noAlt && { note: 'no alt text', bad: 1 },
  },
];

/** @returns {{ id: string, title: string, rule: string, fix: string, law: string | null, count: number, items: { n: number, note: string }[] }[]} */
export function measure(views, things) {
  const facts = [];
  const ready = views.phone?.facts.phoneReady ?? true;
  if (!ready)
    facts.push({
      id: 'phone-setup',
      title: 'Phones show it shrunk',
      rule: `The page never says it is ready for phones, so they draw it wide and shrink it to ${Math.round(views.phone.shrunk * 100)}%.`,
      fix: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the head, then check the layout at phone width.',
      law: 'cognitive-load',
      count: 1,
      items: [],
    });
  for (const { pick, title, ...kind } of KINDS) {
    const items = [];
    for (const t of things) {
      // A shrunken page makes everything on it small. That is one fault, not fifty.
      if (!ready && t.view === 'phone' && (kind.id === 'taps' || kind.id === 'tiny')) continue;
      const hit = pick(t);
      if (hit) items.push({ n: t.n, note: hit.note, bad: hit.bad, key: `${t.hint}|${t.text}` });
    }
    const slides = kind.id === 'sideways' && Math.max(...Object.values(views).map((v) => v.sideways));
    if (!items.length && !(slides > 0)) continue;
    // The same thing at both widths counts once.
    const count = kind.id === 'sideways' ? 1 : new Set(items.map((i) => i.key)).size;
    items.sort((a, b) => b.bad - a.bad);
    facts.push({
      ...kind,
      title: title(count),
      ...(slides && { rule: `${kind.rule} This one slides by ${slides} pixels.` }),
      count,
      items: items.map(({ n, note }) => ({ n, note })),
    });
  }
  return facts;
}
