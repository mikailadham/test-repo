# 55 · Shape transition

A shape grows out of the button you pressed (a circle, a rounded square, a star or a blob) until it fills the screen, and becomes the next screen. Going back shrinks it into the button it came from, and focus goes back there too. Everything in the new screen is real HTML from the first frame.

_This is my reading of the name; check it against the video._

Four parts that share one grower (`grow.ts`) and one set of shapes (`shapes.ts`):

- **`ShapeTransition`**: a grid of cards. Tapping one grows its picture's shape into the detail view, and back.
- **`ShapeMenu`**: a round menu button that grows into a full-screen menu.
- **`ShapeTheme`**: a panel with a light/dark switch. The new theme grows out of the switch as a circle; switching back shrinks it in.
- **`enableShapePageTransitions()`**: the same between pages, with Astro's `<ClientRouter />` (View Transitions).

## Use it

```astro
---
import ShapeTransition from '../components/shape-transition/ShapeTransition';
import ShapeMenu from '../components/shape-transition/ShapeMenu';
import ShapeTheme from '../components/shape-transition/ShapeTheme';
// cards: { title, meta?, shape?: 'circle' | 'rounded' | 'star' | 'blob', image: { src, alt, width, height },
//          color, ink?, kicker?, text?, facts?: string[] }[]
---

<ShapeTransition client:visible cards={projects} label="Projects" idPrefix="project" />

<ShapeMenu client:visible links={[{ href: '#work', label: 'Work' }]} buttonLabel="Open the menu" color="#d9cefa" />

<ShapeTheme client:visible title="Night sky" switchLabel="Dark mode">
  <article>…</article>
</ShapeTheme>
```

## Props

Shared by the three components:

| Prop       | Default | What it does                                                       |
| ---------- | ------- | ------------------------------------------------------------------ |
| `duration` | `0.85`  | Seconds to grow from the button to full size. Shrinking takes 85%. |
| `spin`     | `40`    | Degrees the star and the rounded square turn as they grow.         |

`ShapeTransition`:

| Prop       | Default    | What it does                                                                   |
| ---------- | ---------- | ------------------------------------------------------------------------------ |
| `cards`    | (required) | The cards. Each card's `shape` is the shape of its picture and of the grow.    |
| `label`    | `Cards`    | Name of the set for screen readers.                                            |
| `idPrefix` | `sx`       | Prefix for the detail views' ids (the cards link to them). Unique on the page. |

`ShapeMenu`:

| Prop                 | Default    | What it does                                                 |
| -------------------- | ---------- | ------------------------------------------------------------ |
| `links`              | (required) | `{ href, label }[]`                                          |
| `buttonLabel`        | `Menu`     | The button's accessible name (the button itself shows dots). |
| `label`              | `Menu`     | Accessible name of the menu.                                 |
| `title`, `footer`    |            | A small line at the top and a line at the bottom.            |
| `color`, `textColor` |            | The menu's colour, and the text on it.                       |
| `shape`              | `circle`   | The shape that grows.                                        |

`ShapeTheme`:

| Prop          | Default     | What it does                                                                |
| ------------- | ----------- | --------------------------------------------------------------------------- |
| `children`    |             | The panel's content.                                                        |
| `title`       |             | A name in the panel's top bar.                                              |
| `switchLabel` | `Dark mode` | The switch's label.                                                         |
| `initial`     | `light`     | The theme it starts in.                                                     |
| `shape`       | `circle`    | The shape that grows.                                                       |
| `duration`    | `0.9`       |                                                                             |
| `shrinkBack`  | `true`      | Back to light shrinks the dark into the switch (otherwise light grows out). |

CSS custom properties: `--sx-color` / `--sx-ink` on each detail (set from `color` / `ink`), `--sxm-bg` / `--sxm-fg` (set from `color` / `textColor`), and the theme panel's `--sxt-bg`, `--sxt-fg`, `--sxt-muted`, `--sxt-card`, `--sxt-accent`, set per `[data-theme]`.

## Between pages

```astro
<!-- the layout already has <ClientRouter /> -->
<script>
  import { enableShapePageTransitions } from '../components/shape-transition/shape-page';
  enableShapePageTransitions(); // or ({ duration: 1100 })
</script>

<a href="/work/kiln-week" data-shape-link="star">
  Kiln Week
</a>
```

- A link with `data-shape-link` (`circle`, `rounded`, `star` or `blob`) grows the next page out of itself.
- The browser's Back shrinks it into that link again; Forward grows it out again. The link's place is kept in `sessionStorage`, so this still works after a reload.
- A "back" link that should shrink rather than grow: make it call `history.back()` when there's history to go back to. The demo's second page does this (`src/pages/c/shape-transition/next.astro`).
- Every other navigation keeps Astro's normal fade.

| Option     | Default | What it does                                          |
| ---------- | ------- | ----------------------------------------------------- |
| `duration` | `900`   | Milliseconds to grow. Shrinking back takes 85% of it. |

## How it works

- **Shapes** (`shapes.ts`) are outlines of cubic Bézier curves around a centre, built for any size: a circle, a rounded square, a ten-point star, and a blob of eight points whose bumps drift as it grows and are back in place when it lands. Each is scaled so it fits the button at the start, and so that it covers the far corner of the screen at the end.
- **The grow** (`grow.ts`) animates `clip-path: path()` on the new screen with a GSAP tween, from the button's centre and size to covering the screen; the star and the rounded square turn a little on the way. When it's done the clip is removed. Turning round halfway (closing the menu while it's still growing) carries on smoothly from where it is.
- **Cards:** each card's picture is cut to its shape. Tapping it opens the detail view on top of the grid (the grid goes `inert`), focuses it and grows it out of the picture.
- **Theme switch:** the real panel changes theme at once, so the switch, focus and state are right straight away. An inert, `aria-hidden` copy of the old theme lies on top with a hole (`path(evenodd, …)`) that grows out of the switch. Switching back, the copy is the dark theme, shrinking into the switch.
- **Between pages:** on `astro:before-swap` it adds a `<style>` with keyframes for the grow (or shrink) to the incoming page and sets `data-shape-vt` on its `<html>`. The keyframes animate `clip-path` on `::view-transition-new(root)` (grow) or `::view-transition-old(root)` (shrink): `circle()` for the circle, `path()` for the others, with the easing baked into the steps. Both are removed when the transition has finished. No script runs during the animation.
- Nothing runs while idle: one tween per change, and a `ResizeObserver` that reshapes the card pictures when they change size.

## Reduced motion, touch, keyboard

- **Reduced motion:** a short crossfade instead of the shape. Between pages, Astro's normal fade.
- **No WebGL** isn't needed: it's all CSS `clip-path`.
- **Touch:** everything is a tap. There's no hover state to miss.
- **Keyboard:** cards are links: Enter opens the detail, Escape or its Back button closes it, and focus goes back to the card. The menu moves focus to Close when it opens, keeps Tab inside, closes on Escape and gives focus back to the button. A link to a place on the page shrinks the menu first, then goes there. The theme switch is a `role="switch"` button.
- **No JS:** the cards are links to their details, which show below the grid. The menu shows as a plain list of links, and the theme panel in its starting theme. Before the script is ready the pictures are shaped with CSS.
- `data-view="detail"` on the cards while a detail is open; `data-open` on the menu while it's open; `data-animating` on the theme panel during a change.

## Sound

- **Growing:** a soft pop (`ai-studio/pop`) with a short burst of air that dies away (`shape-transition/grow`).
- **Shrinking:** a rush of air swelling in, cut off as it lands (`shape-transition/shrink`), and a higher pop at the end.
- **Reduced motion:** a quiet tick (`components/tick-1`, `components/tick-2`).

## Known limits

- The page transition needs View Transitions in the browser (Chrome, Edge, Safari 18+, Firefox 144+). Elsewhere Astro swaps the page without it.
- The page transition covers the whole page. Elements with their own `view-transition-name` animate separately.
- The cards' detail view isn't in the browser history: the browser's Back leaves the page rather than closing it. (Adding history entries would fight `<ClientRouter />`.) Escape and the Back button close it.
