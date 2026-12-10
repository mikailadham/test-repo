# 20 · Agentic build

The page builds itself. A swarm of coloured cursors gathers round the logo, then spreads out and builds each section: dragging out frames with live `W × H` labels, typing the text, dropping red ruler guides along the headings. Sections further down build when you scroll to them. After the Swarm site (Joel Califa), as shown on saai.pro. Written from scratch.

## Use it

Write the page as normal HTML inside it. Everything is in the server HTML from the start.

```astro
---
import AgenticBuild from '../components/agentic-build/AgenticBuild';
---

<AgenticBuild client:visible cursors={12}>
  <header>
    <svg data-ab-logo …></svg>
    <a class="btn" href="/start">
      Get started
    </a>
  </header>
  <section>
    <h2>Everything in one place</h2>
    <article data-ab-block>
      <h3>…</h3>
      <p>…</p>
    </article>
  </section>
</AgenticBuild>
```

## What gets built

| Marked by                                                                                      | Job                                          |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `header`, `section`, `footer`, `[data-ab-section]`                                             | A section: builds once it scrolls into view. |
| `img`, `picture`, `video`, `svg`, `button`, `.btn`, `hr`, `[data-ab-block]`                    | A frame is dragged out, then it fades in.    |
| `h1`–`h6`, `p`, `li`, `blockquote`, `figcaption`, `dt`, `dd`, `pre`, `label`, `[data-ab-text]` | Typed out letter by letter.                  |
| The first heading in each section                                                              | Ruler guides along its left and top edges.   |
| `[data-ab-logo]`                                                                               | The swarm gathers round a copy of it.        |
| `[data-ab-skip]`                                                                               | Left alone.                                  |

Text inside a block waits for the block. Anything inside a button, link-block, image or SVG appears with it.

## Props

| Prop                          | Default     | What it does                                              |
| ----------------------------- | ----------- | --------------------------------------------------------- |
| `cursors`                     | `12`        | How many cursors.                                         |
| `speed`                       | `1`         | 2 builds twice as fast.                                   |
| `colors`                      | 12 colours  | Cursor colours, used in turn.                             |
| `names`                       | `agent 01`… | Name tags, used in turn.                                  |
| `intro`                       | `true`      | Gather round the logo first.                              |
| `rulers`                      | `true`      | Design-tool rulers along the top and left while building. |
| `controls`                    | `true`      | The status bar with Skip and Build again.                 |
| `sections` / `text` / `block` | see above   | CSS selectors, to change what counts as what.             |

## How it works

- `plan.ts` walks the page once and turns it into jobs per section, in reading order, each waiting for the box it sits in.
- Free cursors take the next ready job; the **nearest** free cursor gets it, so the swarm spreads out on its own. Idle cursors drift about the part of the page that's on screen.
- **Typing never touches the DOM.** It measures where each character ends (a `Range` per character), then clips the element with a staircase `clip-path`: every line above, plus the current line up to the caret. No spans, no reflow, no layout shift, and screen readers always get the real text.
- Blocks are hidden with `opacity`, text with `clip-path`. Both leave the layout exactly as it is, and both are removed once built, so a built (or skipped) page is the page you wrote.
- Cursors, frames, labels, guides and rulers live in one `aria-hidden`, `pointer-events: none` layer, so links work and the page scrolls the whole time.
- Cursor flights tween x and y with different eases, which bends the path a little.

## Behaviour

- **Skip** finishes everything at once. **Build again** hides the page and starts over.
- **Reduced motion:** the page shows straight away and there's no status bar.
- **No JS:** the page shows as normal.
- If the layout changes mid-build, the guides follow their headings. Frames already drawn don't.
