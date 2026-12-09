# 05 · Rift transition

A panel (or a whole page) tears open along a jagged line, and the two halves pull apart to show what's underneath. Going back runs it in reverse: the halves come together and seal shut. The line is different every time.

_This is my reading of the name; check it against the video._

Two parts, used separately:

- **`RiftPanels`**: full-width panels you step through on one page.
- **`enableRiftPageTransitions()`**: the same tear between pages, using Astro's `<ClientRouter />` (View Transitions).

## Panels

```astro
---
import RiftPanels from '../components/rift-transition/RiftPanels';
// panels: { title, kicker?, text?, image?: { src, alt, width, height }, href?, linkText? }[]
---

<RiftPanels client:visible panels={chapters} label="Case study" />
<RiftPanels client:visible panels={chapters} duration={0.9} loop={false} line={{ jag: 8, points: 24 }} />
```

| Prop       | Default    | What it does                                                    |
| ---------- | ---------- | --------------------------------------------------------------- |
| `panels`   | (required) | The panels, in order.                                           |
| `label`    | `Panels`   | Name of the set for screen readers.                             |
| `duration` | `1.2`      | Seconds for one tear.                                           |
| `loop`     | `true`     | After the last panel comes the first again (and the other way). |
| `line`     | `{}`       | Shape of the tear: see below.                                   |

CSS custom properties: `--rp-height` (default `min(78svh, 46rem)`), `--rp-accent` (colour of the glowing rip).

### How the panels work

- **The halves are copies.** At the start of a tear the current panel is cloned twice, and each copy is cut with a `clip-path: polygon()` along a new random line (`rift-line.ts`). The real panel underneath is already swapped for the next one, so anything inside a panel tears the same way: text, images, links (copies are `inert` and hidden from screen readers).
- **One GSAP timeline:** the rip draws across as a glowing SVG line (`stroke-dashoffset` with `pathLength="1"`), then the halves pull up and down, turning slightly, far enough that the lowest point of the top half leaves the frame. The next panel settles from a little larger and darker.
- **Back** builds the same timeline for the earlier panel and plays it backwards from the end, so the halves close over the current panel.
- A click mid-tear finishes the current tear at once and starts the next one.

### Panel behaviour

- **Buttons:** Previous and Next. They're disabled until the script is ready (and at the ends when `loop` is off).
- **Keyboard:** Left/Right arrows and Page Up/Down while focus is inside.
- **Touch:** swipe left or right. Vertical swipes still scroll the page.
- **Screen readers:** a region with `aria-roledescription="carousel"`; each panel is a slide named “2 of 4: title”; the status line (“2 / 4: title”) is a polite live region. Panels not showing are `inert`.
- **Reduced motion:** a 0.3 s crossfade instead of the tear.
- **No JS:** the panels show one after another as a plain list.
- `data-animating` on the element during a change.

## Between pages

```astro
---
// src/layouts/Base.astro
import { ClientRouter } from 'astro:transitions';
---

<head>
  <ClientRouter />
</head>

<script>
  import { enableRiftPageTransitions } from '../components/rift-transition/rift-page';
  enableRiftPageTransitions(); // or ({ duration: 1200, line: { jag: 7 } })
</script>
```

Then opt in:

- **A link:** add `data-rift`: `<a href="/work/next" data-rift>Next project</a>`.
- **Back and forward:** browser back/forward tear (backwards: the earlier page seals over the current one) when either page has an element with `data-rift-page`.
- **A “back” link** that should seal rather than tear: make it go `history.back()` when there's history to go back to. The demo's second page does this (`src/pages/c/rift-transition/next.astro`).

| Option     | Default | What it does                  |
| ---------- | ------- | ----------------------------- |
| `duration` | `950`   | Milliseconds for the tear.    |
| `line`     | `{}`    | Shape of the tear: see below. |

### How the page tear works

- On `astro:before-swap` it adds a `<style>` with freshly generated keyframes to the incoming document's `<head>` and sets `data-rift="forward"` or `"back"` on its `<html>`. Astro keeps both through the swap, so they're in place while the View Transition runs, and they're removed when it finishes.
- The keyframes animate `clip-path` on `::view-transition-old(root)`: one polygon with a gap along the line that opens from one side across, like a rip running. Forward, the old page tears open over the new one, which settles from slightly larger and darker. Back, the new (earlier) page's halves close over the old one.
- No JavaScript runs during the animation: it's all CSS in the browser's View Transition.

### Page behaviour

- Only for links with `data-rift`, and back/forward between pages marked `data-rift-page`. Every other navigation keeps Astro's normal fade.
- **Reduced motion**, or a browser without View Transitions (Astro then swaps the page without one): the normal navigation, no tear.

## The line

| Option   | Default | What it does                                                     |
| -------- | ------- | ---------------------------------------------------------------- |
| `points` | `16`    | Corners along the tear.                                          |
| `tilt`   | `14`    | Height difference between the two ends, in % (random direction). |
| `jag`    | `5`     | Largest step up or down between corners, in %.                   |
| `middle` | `50`    | Middle height of the tear, in % from the top.                    |

## Known limits

- The panel copies are real DOM, so a panel with video or a canvas shows a frozen or blank copy while it tears. Use images there.
- The page tear needs View Transitions in the browser (Chrome, Edge, Safari 18+, Firefox 144+). Elsewhere it falls back as above.
- The page tear covers the whole page, header included. Elements with their own `view-transition-name` animate separately, outside the tear.
