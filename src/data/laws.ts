/**
 * Set 8: twenty design laws, after the reel "20 Design Laws to Give Claude" (@charles.unemployed).
 * Each has a page with two small working versions of the same screen: one that breaks the law and one
 * that follows it. The wording here is ours; `rule` is what goes into the file you can give Claude.
 */
export interface Law {
  number: number;
  slug: string;
  name: string;
  /** What the law says, in a sentence. */
  principle: string;
  /** The instruction to give Claude when it designs a screen. */
  rule: string;
  /** What the left-hand version does wrong. */
  breaks: string;
  /** What the right-hand version does instead. */
  follows: string;
}

export const laws: Law[] = [
  {
    number: 1,
    slug: 'aesthetic-usability',
    name: 'Aesthetic-usability effect',
    principle: 'People find a good-looking interface easier to use, and forgive it small problems.',
    rule: 'Get the visual basics right before shipping: consistent spacing, a clear type scale, alignment, contrast and one corner radius. A tidy screen reads as one that works.',
    breaks: 'The same sign-up form with browser defaults, uneven gaps and mixed sizes.',
    follows: 'The same fields and steps, with even spacing, one type scale and calm colour.',
  },
  {
    number: 2,
    slug: 'proximity',
    name: 'Law of proximity',
    principle: 'Things that sit close together are seen as a group.',
    rule: 'Put related items close together and leave more space between groups than inside them. Reach for space before lines and boxes.',
    breaks: 'Every heading, label, field, hint and error spaced evenly, so nothing seems to belong to anything.',
    follows: 'Labels hug their fields and each group has room around it.',
  },
  {
    number: 3,
    slug: 'von-restorff',
    name: 'Von Restorff effect',
    principle: 'The one thing that looks different is the one people notice and remember.',
    rule: 'Make the single most important action or fact visually distinct, and only that one. If everything is highlighted, nothing is.',
    breaks: 'Every button and badge shouts in the same bright colour.',
    follows: 'One primary action stands out; the rest step back.',
  },
  {
    number: 4,
    slug: 'zeigarnik',
    name: 'Zeigarnik effect',
    principle: 'People remember unfinished tasks better than finished ones, and want to complete them.',
    rule: 'Show what is done and what is left (a checklist or a progress bar), so people want to come back and finish.',
    breaks:
      'A profile setup that asks one thing at a time, never says how much is left, and vanishes when you skip it.',
    follows: "A short checklist of what's left, ticking off as you go, that stays as a reminder if you leave.",
  },
  {
    number: 5,
    slug: 'tesler',
    name: "Tesler's law",
    principle: 'Every task has some complexity that cannot be removed; the only question is who carries it.',
    rule: 'Move unavoidable complexity from the person into the system: detect, infer and fill in what you can, and let people correct it.',
    breaks: 'The person types every part of an address and picks their own time zone.',
    follows: 'A postcode finds the street and the time zone comes from the device, with a way to change both.',
  },
  {
    number: 6,
    slug: 'pragnanz',
    name: 'Law of Prägnanz',
    principle: 'People see complex things in their simplest form.',
    rule: 'Use simple, clear shapes and layouts. Avoid overlapping, ambiguous forms that make people work out what they are looking at.',
    breaks: 'A cluttered chart and icon set with overlapping, decorated shapes.',
    follows: 'The same information in plain shapes that read at a glance.',
  },
  {
    number: 7,
    slug: 'serial-position',
    name: 'Serial position effect',
    principle: 'People remember the first and last items in a series best, and the middle least.',
    rule: 'Put the most important items at the start and end of lists and navigation. The middle is where things get forgotten.',
    breaks: 'The two buttons people press most sit in the middle of the toolbar.',
    follows: 'They sit at the two ends, where they are easiest to find and remember.',
  },
  {
    number: 8,
    slug: 'progressive-disclosure',
    name: 'Progressive disclosure',
    principle: 'Show what most people need first, and the rest only when they ask for it.',
    rule: 'Start with the essential options. Put advanced ones behind a clear "More options" or a later step, never in the way.',
    breaks: 'An export dialog with every setting shown at once.',
    follows: 'Three choices most people need, and the rest a tap away.',
  },
  {
    number: 9,
    slug: 'common-region',
    name: 'Law of common region',
    principle: 'Things inside the same boundary are seen as a group.',
    rule: 'Use cards, panels or a shared background to group related content: one region per idea.',
    breaks: 'A long settings list where every row sits on the same plain background.',
    follows: 'The same rows grouped into panels by topic.',
  },
  {
    number: 10,
    slug: 'goal-gradient',
    name: 'Goal-gradient effect',
    principle: 'People speed up the closer they get to a goal.',
    rule: 'Show how close people are to finishing, and where it is honest, count the work they have already done as progress.',
    breaks: 'A reading challenge that starts at zero with no sense of distance.',
    follows: 'The same challenge that counts the book you have already finished and shows the finish line.',
  },
  {
    number: 11,
    slug: 'similarity',
    name: 'Law of similarity',
    principle: 'Things that look alike are seen as related, and as doing the same kind of thing.',
    rule: 'Style things that do the same job the same way, and make different things look different: links, buttons, tags and labels each get their own look.',
    breaks: 'Tags, links and buttons that share one look, so you cannot tell what is clickable.',
    follows: 'Each kind of thing has its own consistent style.',
  },
  {
    number: 12,
    slug: 'recognition-over-recall',
    name: 'Recognition over recall',
    principle: 'It is easier to recognise something than to remember it.',
    rule: 'Show options, recent items and examples instead of making people remember and type them.',
    breaks: 'An empty search box that waits for you to remember what to type.',
    follows: 'The same box with recent searches and suggestions to pick from.',
  },
  {
    number: 13,
    slug: 'pareto',
    name: 'Pareto principle',
    principle: 'Roughly 80% of the use comes from 20% of the features.',
    rule: 'Find the few actions most people use and make them the fastest to reach. Put the rest one step away.',
    breaks: 'A toolbar of sixteen equal buttons.',
    follows: 'The three that get most use up front, the others in a "More" menu.',
  },
  {
    number: 14,
    slug: 'occams-razor',
    name: "Occam's razor",
    principle: 'Of two designs that both work, the simpler one is better.',
    rule: 'Remove every element, step and option that does not earn its place. Prefer the simplest design that does the job.',
    breaks: 'A sign-in screen with extra fields, options and banners.',
    follows: 'Email, password and one button, with a way back in if you forget.',
  },
  {
    number: 15,
    slug: 'parkinsons-law',
    name: "Parkinson's law",
    principle: 'Work expands to fill the time available.',
    rule: 'Make tasks quicker than people expect: say how long they take, fill in what you know, and keep them short.',
    breaks: 'A survey with no sense of length and every answer typed out.',
    follows: '"Three questions, about 30 seconds", with quick answers to tap.',
  },
  {
    number: 16,
    slug: 'uniform-connectedness',
    name: 'Uniform connectedness',
    principle: 'Things joined by a line or a shared colour are seen as related, more strongly than by closeness alone.',
    rule: 'Connect related steps or items visually, with a line or a shared background, to show they belong together.',
    breaks: 'The steps as separate cards in a grid, with nothing to show which comes after which.',
    follows: 'The same steps joined by a line that fills in as you go.',
  },
  {
    number: 17,
    slug: 'active-user',
    name: 'Paradox of the active user',
    principle: 'People do not read instructions; they start using things straight away.',
    rule: 'Design for learning by doing. Put help in context, at the moment it is needed, not in a manual up front.',
    breaks: 'A five-screen tour to read before you can do anything.',
    follows: 'You start straight away, with a hint where you need it.',
  },
  {
    number: 18,
    slug: 'cognitive-load',
    name: 'Cognitive load',
    principle: 'Every screen costs mental effort; too much and people make mistakes or give up.',
    rule: 'Cut what people have to hold in their heads: fewer choices at once, information in chunks, and sensible defaults.',
    breaks: 'A dense page asking for everything at once.',
    follows: 'The same questions in short, clear steps.',
  },
  {
    number: 19,
    slug: 'default-effect',
    name: 'Default effect',
    principle: 'Most people keep whatever is already selected.',
    rule: 'Choose defaults that serve the person, and be honest about them. Never preselect something they would regret.',
    breaks: 'Every sharing and email option switched on before you look.',
    follows: 'Private, sensible defaults, with clear switches to opt in.',
  },
  {
    number: 20,
    slug: 'peak-end',
    name: 'Peak-end rule',
    principle: 'People judge an experience by its best or worst moment and by how it ends.',
    rule: 'Make the high point and the last screen good: a clear, warm finish with what happens next beats a plain "Submitted".',
    breaks: 'Finishing a task ends on a grey "Submitted."',
    follows: 'It ends with a clear summary, a small moment of delight and what happens next.',
  },
];

export const lawHref = (law: Law) => `/laws/${law.slug}`;

export function getLaw(slug: string): Law {
  const law = laws.find((l) => l.slug === slug);
  if (!law) throw new Error(`Unknown law: ${slug}`);
  return law;
}

/** The file to give Claude: every law as a rule to follow when designing. Also used as a Claude Code skill. */
export function lawsMarkdown(): string {
  const lines = [
    '---',
    'name: design-laws',
    'description: Twenty design laws to follow when designing or reviewing any interface (web pages, apps, forms, dashboards). Use when building or critiquing UI.',
    '---',
    '',
    '# Design laws',
    '',
    'Follow these when you design or review an interface. Each law says what people do, then what to do about it. When two pull against each other, favour the one that makes the task easier for the person using it.',
    '',
  ];
  for (const law of laws) {
    lines.push(`## ${law.number}. ${law.name}`, '', law.principle, '', `**Do:** ${law.rule}`, '');
  }
  lines.push(
    '## Checking a design',
    '',
    'Before you finish, go through the list and ask of each law: does this screen break it? Fix what it breaks, and say which laws you applied.',
    '',
  );
  return lines.join('\n');
}
