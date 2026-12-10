/** What a cursor does to an element: draw a box and fade it in, type it, or lay a ruler guide along its edge. */
export type JobKind = 'box' | 'type' | 'guide';

export interface Job {
  kind: JobKind;
  el: HTMLElement;
  /** Guides: `x` is a vertical line at the element's left edge, `y` a horizontal one at its top. */
  axis?: 'x' | 'y';
  /** The box this job sits inside, which has to be built first. */
  after?: Job;
  started: boolean;
  done: boolean;
}

export interface Section {
  el: HTMLElement;
  jobs: Job[];
  triggered: boolean;
}

export interface Selectors {
  /** The parts of the page that build one at a time, as they scroll into view. */
  sections: string;
  /** Elements that are typed out. */
  text: string;
  /** Elements that are drawn as a box, then appear. */
  block: string;
}

export const defaultSelectors: Selectors = {
  sections: 'header, section, footer, [data-ab-section]',
  text: 'h1, h2, h3, h4, h5, h6, p, li, blockquote, figcaption, dt, dd, pre, label, [data-ab-text]',
  block: 'img, picture, video, svg, button, .btn, hr, [data-ab-block]',
};

/** Blocks that appear whole: nothing inside them gets a job of its own. */
const ATOMIC = 'img, picture, video, svg, button, .btn, a, hr';

function outermost(list: HTMLElement[]): HTMLElement[] {
  return list.filter((el) => !list.some((other) => other !== el && other.contains(el)));
}

function documentOrder(a: Job, b: Job) {
  if (a.el === b.el) return 0;
  return a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

const make = (kind: JobKind, el: HTMLElement, axis?: 'x' | 'y'): Job => ({
  kind,
  el,
  axis,
  started: false,
  done: false,
});

/** Turn the page inside `root` into sections of jobs, in reading order. Elements marked `data-ab-skip` are left alone. */
export function plan(root: HTMLElement, selectors: Selectors): Section[] {
  const all = <T extends HTMLElement>(scope: HTMLElement, selector: string) =>
    [...scope.querySelectorAll<T>(selector)].filter((el) => !el.closest('[data-ab-skip]'));

  return outermost(all(root, selectors.sections)).map((section) => {
    const texts0 = outermost(all(section, selectors.text));
    let blocks = all(section, selectors.block)
      // An icon inside a list item is revealed with its text.
      .filter((b) => !texts0.some((t) => t.contains(b)));
    const atomic = blocks.filter((b) => b.matches(ATOMIC));
    blocks = blocks.filter((b) => !atomic.some((a) => a !== b && a.contains(b)));
    const texts = texts0.filter((t) => !atomic.some((a) => a.contains(t)));

    const jobs = [...blocks.map((el) => make('box', el)), ...texts.map((el) => make('type', el))].sort(documentOrder);

    // Each job waits for the innermost box around it.
    for (const job of jobs) {
      const containers = jobs.filter((j) => j.kind === 'box' && j !== job && j.el.contains(job.el));
      job.after = containers[containers.length - 1];
    }

    // Guides first: along the left and top edges of the section's first heading.
    const heading = texts.find((t) => /^H[1-6]$/.test(t.tagName));
    if (heading) jobs.unshift(make('guide', heading, 'x'), make('guide', heading, 'y'));

    return { el: section, jobs, triggered: false };
  });
}

/** Where one character ends, relative to its element's border box. */
export interface CharBox {
  right: number;
  top: number;
  bottom: number;
}

/** The position of every visible character in `el`, in reading order. Reads layout; changes nothing. */
export function measureChars(el: HTMLElement): CharBox[] {
  const base = el.getBoundingClientRect();
  const out: CharBox[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? '';
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code >= 0xdc00 && code <= 0xdfff) continue; // second half of an emoji or similar
      if (/\s/.test(text[i])) continue;
      const end = code >= 0xd800 && code <= 0xdbff ? i + 2 : i + 1;
      range.setStart(node, i);
      range.setEnd(node, Math.min(end, text.length));
      const rects = range.getClientRects();
      const r = rects[rects.length - 1];
      if (!r || (r.width === 0 && r.height === 0)) continue;
      out.push({ right: r.right - base.left, top: r.top - base.top, bottom: r.bottom - base.top });
    }
  }
  return out;
}

/** Hides everything. Same number of points as `typedClip`, though it's never tweened. */
export const HIDDEN_CLIP = 'polygon(0 0, 0 0, 0 0, 0 0, 0 0, 0 0)';

/**
 * Shows every line above `c`, and the line `c` is on up to its right edge: a staircase,
 * so text appears letter by letter without touching the DOM or the layout.
 */
export function typedClip(c: CharBox): string {
  const t = c.top.toFixed(1);
  const b = c.bottom.toFixed(1);
  const r = c.right.toFixed(1);
  return `polygon(-20px -20px, calc(100% + 20px) -20px, calc(100% + 20px) ${t}px, ${r}px ${t}px, ${r}px ${b}px, -20px ${b}px)`;
}
