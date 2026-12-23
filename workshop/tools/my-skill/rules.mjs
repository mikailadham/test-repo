/**
 * Turns the person's own rules and their taste test into one SKILL.md. No files are touched here.
 *
 * Every rule has a key, and what the person did to it (reworded it, turned it off) is kept against that
 * key. So a new taste test can change what Workshop suggests, but never what they wrote.
 */
export const SECTIONS = [
  { id: 'talk', name: 'How to talk to me' },
  { id: 'look', name: 'Websites and apps' },
  { id: 'move', name: 'Movement' },
  { id: 'video', name: 'Video edits' },
  { id: 'prompts', name: 'Prompts' },
  { id: 'always', name: 'Always' },
];
const HAS = new Set(SECTIONS.map((s) => s.id));

export const NAME = 'my-style';
export const MARK = 'made-with: workshop';
const DESCRIPTION =
  'My design and video editing style, and how to talk to me. Use it for every website, page, app, animation, video edit, reel or prompt you make for me.';

/**
 * Where it starts, before any taste test. `topic` and `value` say which test answer a rule agrees with.
 * `guess` marks the ones they never said themselves. The page calls those suggestions.
 */
const START = [
  { key: 'length', section: 'talk', guess: true, topic: 'length', value: 'short', text: 'Keep replies short.' },
  {
    key: 'plain',
    section: 'talk',
    guess: true,
    text: 'Use plain words. If you need a technical one, say what it means in a few words.',
  },
  {
    key: 'asks',
    section: 'talk',
    topic: 'asks',
    value: 'asks',
    text: 'Ask what I want before you build anything. Ask it all in one go, in questions I can answer in a few words.',
  },
  {
    key: 'generic',
    section: 'look',
    guess: true,
    text: 'Never use the usual AI look: purple gradients, glowing blobs, emoji as icons, or rows of identical cards with an icon on top.',
  },
  { key: 'slowmo', section: 'video', text: 'Never use slow motion.' },
  {
    key: 'audio',
    section: 'video',
    text: 'The audio never drops out. It runs without a gap from the first frame to the last.',
  },
  {
    key: 'ending',
    section: 'prompts',
    text: 'End every prompt you write for me with this line: “Ask me what you need to put for each prompt and kit.”',
  },
  { key: 'merge', section: 'always', guess: true, text: 'Never merge anything until I tell you to.' },
];

/** Shadows, middles and highlights of each grade. The same ones the taste test shows. */
const GRADES = {
  night: ['Grade it like a cold, blue night', '#020914', '#34688e', '#def2ff', ' Keep brake lights red.'],
  golden: ['Grade it warm, like the last hour of sun', '#0e0f1a', '#ca7e3a', '#ffe6b2', ''],
  silver: ['Grade it in silver black and white, with deep blacks', '#050506', '#7e7f80', '#fcfcfa', ''],
};

const c = (hex) => `\`${hex}\``;

/** The rule each answer turns into. Written so that "Usually" can go in front when it was close. */
const FROM_TASTE = {
  accent: (v, s) =>
    v === 'none'
      ? `Use no accent colour. Main buttons are ${c(s.colours.accent)} with ${c(s.colours.onAccent)} text.`
      : `Use one accent colour, ${c(s.colours.accent)}, for the main button, links and small details. Text on it is ${c(s.colours.onAccent)}. Never fill big areas with it.`,
  heading: (v, s) =>
    `Set headings in ${s.heading.name}, weight ${s.heading.weight}${s.heading.caps ? ', in capitals' : ''}, with line height ${s.heading.lead}. Set everything else in Inter. Both are free on Google Fonts.`,
  size: (v) =>
    v === 'big'
      ? 'Make the main heading fill the space: 80 to 130px on a PC and 44 to 60px on a phone. Body text stays at 16 to 18px.'
      : 'Keep headings modest: 34 to 44px on a PC and 28 to 32px on a phone. Body text is 16 to 18px.',
  space: (v) =>
    v === 'airy'
      ? 'Leave lots of empty space: 100 to 160px between sections and about 32px inside panels.'
      : 'Pack things close: 40 to 64px between sections and 12 to 16px inside panels.',
  corners: (v) =>
    ({
      sharp: 'Keep every corner square: 0px on panels, pictures and buttons.',
      soft: 'Round corners slightly: 8px on panels, pictures and buttons.',
      round: 'Round corners a lot: 22px on panels and pictures, and fully round buttons.',
    })[v],
  surface: (v, s) =>
    ({
      flat: `Set panels apart with a flat block of ${c(s.colours.raised)}. Leave out outlines and shadows.`,
      lines: `Set panels apart with a 1px line in ${c(s.colours.line)}. Leave out fills and shadows.`,
      lift: 'Lift panels off the page with a soft shadow, about `0 12px 32px -8px rgb(0 0 0 / 0.35)`. Leave out outlines.',
    })[v],
  layout: (v) =>
    v === 'calm'
      ? 'Line everything up on a simple grid. Nothing overlaps and nothing runs off the edge.'
      : 'Break the grid: run pictures off the edge, use columns of different widths, and let things sit off centre.',
  speed: (v) =>
    v === 'quick'
      ? 'Make movement quick: 200 to 300ms for things arriving and about 120ms for hovers.'
      : 'Make movement slow and heavy: 900 to 1200ms for things arriving and about 300ms for hovers.',
  bounce: (v, s) =>
    v === 'springy'
      ? `Let things overshoot a little and settle, like a spring. In CSS, ${c(s.ease)}.`
      : `Slow things to a stop with no bounce at all. In CSS, ${c(s.ease)}.`,
  amount: (v) =>
    ({
      lots: 'Move lots of things: headings word by word, and panels and pictures one after another, 60 to 90ms apart.',
      little: 'Move one thing at a time, such as the main picture. Text and buttons stay still.',
    })[v],
  pace: (v) =>
    v === 'fast'
      ? 'Cut fast, on every beat. No shot lasts longer than a second.'
      : 'Hold each shot for four beats or more, about 2 seconds, and cut on the first beat of a bar.',
  grade: (v) => {
    if (v === 'natural') return 'Leave colours natural. Fix the brightness and white balance, and add no tint.';
    const [what, low, mid, high, more] = GRADES[v];
    return `${what}: shadows ${c(low)}, middles ${c(mid)}, highlights ${c(high)}.${more}`;
  },
  captions: (v) =>
    v === 'punch'
      ? 'Show captions one big word at a time, in the middle, changing on the beat. White Anton in capitals.'
      : 'Show captions as one small, quiet line near the bottom. White Inter, weight 500, in normal sentence case.',
  music: (v) =>
    v === 'hard'
      ? 'Pick hard, driving music with heavy bass, around 140 beats a minute.'
      : 'Pick soft, dreamy music with wide, slow chords, around 70 beats a minute.',
  length: (v) =>
    v === 'short'
      ? 'Keep replies to one to three sentences, unless I ask for more.'
      : 'Explain the reason as well as the answer. A few short paragraphs or a list is fine.',
  asks: (v) =>
    v === 'asks'
      ? 'Ask before you build: up to three short questions, all in one go.'
      : 'Make a first version straight away. Then list what you guessed, so I can put it right.',
  tone: (v) =>
    v === 'mate'
      ? 'Talk like a mate: relaxed and warm, and a joke is fine.'
      : 'Be straight and calm. No jokes, no filler and no praise.',
};

const lower = (text) => text[0].toLowerCase() + text.slice(1);
const join = (list) => (list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);

/** Colours depend on several answers at once, so they are one rule. */
function colours(found, s) {
  const { mood, temp, contrast } = found;
  if (!mood?.value && !temp?.value && !contrast?.value) return null;
  const say = [
    [mood, { dark: 'dark backgrounds', light: 'light backgrounds' }],
    [temp, { warm: 'warm colours', cool: 'cool colours' }],
    [contrast, { strong: 'strong contrast', gentle: 'gentle contrast' }],
  ].filter(([t]) => t?.value);
  const pick = (state) => say.filter(([t]) => t.state === state).map(([t, words]) => words[t.value]);
  const [firm, soft] = [pick('clear'), pick('lean')];
  const first = [
    firm.length && `Use ${join(firm)}.`,
    soft.length && `Usually ${firm.length ? '' : 'use '}${join(soft)}${firm.length ? ' too' : ''}.`,
  ];
  const k = s.colours;
  // Hex codes only mean something once light or dark is known.
  const codes =
    mood?.value &&
    `${mood.state === 'clear' ? 'Start from these' : 'If it suits, start from these'}: background ${c(k.bg)}, panels ${c(k.raised)}, text ${c(k.fg)}, quiet text ${c(k.muted)}, lines ${c(k.line)}.`;
  return { text: [...first, codes].filter(Boolean).join(' '), sure: firm.length ? 'clear' : 'lean' };
}

/** What the taste test alone would say: `{ key, section, topic, text, sure }`. */
export function tasteRules(result) {
  if (!result) return [];
  const found = Object.fromEntries(result.topics.map((t) => [t.id, t]));
  const out = [];
  const hues = colours(found, result.style);
  if (hues) out.push({ key: 'colours', section: 'look', ...hues });
  for (const t of result.topics) {
    if (!t.value || !FROM_TASTE[t.id]) continue;
    const text = FROM_TASTE[t.id](t.value, result.style);
    if (!text) continue;
    const firm = t.state === 'clear';
    out.push({
      key: t.id,
      section: t.part,
      value: t.value,
      sure: firm ? 'clear' : 'lean',
      text: firm ? text : `Usually ${lower(text)}`,
    });
  }
  return out;
}

/**
 * What Workshop would say before the person changes anything. When the test disagrees with something
 * they told us, a clear answer wins and a close one doesn't. Either way they get a note about it. A guess
 * of ours gives way to any answer.
 */
export function suggested(result) {
  const taste = new Map(tasteRules(result).map((r) => [r.key, r]));
  const out = [];
  for (const { topic: _topic, value, ...rule } of START) {
    const t = taste.get(rule.key);
    taste.delete(rule.key);
    if (t && rule.guess) {
      out.push({ ...rule, text: t.text, from: 'taste', sure: t.sure });
      continue;
    }
    if (!t || t.value === value) {
      out.push({ ...rule, from: 'start', sure: t?.sure ?? null });
      continue;
    }
    const note = 'You told me one thing and picked the other in the test. ';
    if (t.sure === 'clear')
      out.push({
        ...rule,
        text: t.text,
        from: 'taste',
        sure: 'clear',
        other: rule.text,
        note: `${note}You picked it more than once, so I went with that.`,
      });
    else
      out.push({
        ...rule,
        from: 'start',
        sure: null,
        other: t.text,
        note: `${note}It was close, so I kept what you told me.`,
      });
  }
  return [...out, ...[...taste.values()].map(({ value: _value, ...t }) => ({ ...t, from: 'taste' }))];
}

/** Tidies text someone typed into one line. */
export const clean = (text) =>
  String(text ?? '')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/^\s*[-*•]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Every rule as it stands, in the order it goes in the file.
 * @param {{ edits: Record<string, { text?: string, section?: string, off?: boolean, was?: string }>, mine: { id: string, section: string, text: string, off?: boolean }[] }} kept
 */
export function allRules(kept, result) {
  const auto = suggested(result);
  const keys = new Set(auto.map((r) => r.key));
  const rules = auto.map((r) => {
    const e = kept.edits[r.key];
    const edited = typeof e?.text === 'string';
    return {
      ...r,
      text: edited ? e.text : r.text,
      on: !e?.off,
      from: edited ? 'you' : r.from,
      edited,
      // What Workshop would say now, when that isn't what they changed or turned off.
      now: e && e.was !== undefined && e.was !== r.text ? r.text : null,
      auto: r.text,
    };
  });
  // A rule they reworded stays, even if the new test has nothing to say about it.
  for (const [key, e] of Object.entries(kept.edits))
    if (!keys.has(key) && typeof e.text === 'string' && HAS.has(e.section))
      rules.push({
        key,
        section: e.section,
        text: e.text,
        on: !e.off,
        from: 'you',
        sure: null,
        edited: true,
        now: null,
        auto: null,
      });
  for (const m of kept.mine)
    rules.push({
      key: m.id,
      section: m.section,
      text: m.text,
      on: !m.off,
      from: 'you',
      sure: null,
      edited: false,
      mine: true,
      now: null,
      auto: null,
    });
  const firm = (r) => (r.from !== 'you' && r.sure === 'lean' ? 1 : 0);
  return SECTIONS.flatMap((s) => rules.filter((r) => r.section === s.id).sort((a, b) => firm(a) - firm(b)));
}

/** Things the test couldn't settle, so Claude knows not to guess. */
export const unsettled = (result) =>
  (result?.topics ?? [])
    .filter((t) => t.state === 'open' && t.id !== 'asks' && t.id !== 'length')
    .map((t) => t.name.toLowerCase());

/** The whole file. */
export function skillText(rules, result) {
  const on = rules.filter((r) => r.on);
  const usually = on.some((r) => /\bUsually\b/.test(r.text));
  const lines = [
    '---',
    `name: ${NAME}`,
    `description: ${DESCRIPTION}`,
    'metadata:',
    `  ${MARK}`,
    '---',
    '',
    '# My style',
    '',
    `Follow these every time. If I ask for something else, do what I ask.${usually ? ' “Usually” means I lean that way, so change it if the job needs it.' : ''}`,
  ];
  for (const s of SECTIONS) {
    const mine = on.filter((r) => r.section === s.id);
    if (mine.length) lines.push('', `## ${s.name}`, '', ...mine.map((r) => `- ${r.text}`));
  }
  const open = unsettled(result);
  if (open.length)
    lines.push(
      '',
      '## Not settled',
      '',
      `I have no strong view on these yet, so choose what suits the job: ${open.join(', ')}.`,
    );
  return `${lines.join('\n')}\n`;
}

/** The rules in a file, whoever wrote it: `[{ section, text }]`. */
export function readRules(text) {
  const body = String(text)
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/^---\n[\s\S]*?\n---\n/, '');
  const out = [];
  let section = null;
  let open = false; // Whether the next line carries on from the last one.
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    const head = /^#{1,6}\s+(.*)$/.exec(line);
    if (head) {
      const name = head[1].toLowerCase();
      section =
        name === 'my style'
          ? null
          : name === 'not settled'
            ? 'skip'
            : (SECTIONS.find((s) => s.name.toLowerCase() === name)?.id ?? 'always');
      open = false;
    } else if (!line) open = false;
    else if (section === 'skip' || (section === null && line.startsWith('Follow these every time.'))) open = false;
    else {
      const item = /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
      if (!item && open) out.at(-1).text = clean(`${out.at(-1).text} ${line}`);
      else out.push({ section: section ?? 'always', text: clean(item ? item[1] : line) });
      open = true;
    }
  }
  return out.filter((r) => r.text);
}

function alike(a, b) {
  const words = (t) => new Set(t.toLowerCase().match(/[\p{L}\p{N}#]+/gu) ?? []);
  const [x, y] = [words(a), words(b)];
  const both = [...x].filter((w) => y.has(w)).length;
  return both / Math.max(1, Math.min(x.size, y.size));
}

/**
 * What someone changed in the installed file, compared with what Workshop put there.
 * @param {string} text the file as it is now
 * @param {{ key: string, section: string, text: string }[]} before the rules it was made from
 */
export function changesIn(text, before) {
  const left = [...before];
  const fresh = [];
  for (const r of readRules(text)) {
    const at = left.findIndex((b) => b.text === r.text);
    if (at >= 0) left.splice(at, 1);
    else fresh.push(r);
  }
  const reworded = [];
  const added = [];
  for (const r of fresh) {
    const close = left
      .map((b, i) => ({ i, score: alike(b.text, r.text) + (b.section === r.section ? 0.1 : 0) }))
      .sort((a, b) => b.score - a.score)[0];
    if (close && close.score >= 0.6) reworded.push({ key: left.splice(close.i, 1)[0].key, text: r.text });
    else added.push(r);
  }
  return { reworded, added, removed: left.map((b) => b.key) };
}
