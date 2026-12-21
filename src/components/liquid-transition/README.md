# 49 · Liquid transition

The next screen floods in as a wave of liquid. Its front rolls and wobbles, has a glassy meniscus along the edge, throws drips ahead of it and settles with a small slosh. Going back drains it out the way it came and leaves drops that dry up. The edge is drawn with a WebGL shader, or with an SVG gooey filter when there's no WebGL. The new screen is real HTML the whole time.

_This is my reading of the name; check it against the video._

Three parts that share one liquid (`flood.ts`):

- **`LiquidTransition`**: screens you step through (an artwork slideshow, onboarding steps). Buttons, arrow keys or a swipe.
- **`LiquidMenu`**: a menu button that pours colour down the screen into a full-screen menu.
- **`LiquidTheme`**: a panel with a light/dark switch. The dark theme pours down the panel; switching back drains it away.

## Use it

```astro
---
import LiquidTransition from '../components/liquid-transition/LiquidTransition';
import LiquidMenu from '../components/liquid-transition/LiquidMenu';
import LiquidTheme from '../components/liquid-transition/LiquidTheme';
// screens: { title, kicker?, text?, image?: { src, alt, width, height }, color?, ink?, href?, linkText? }[]
---

<LiquidTransition client:visible screens={artworks} label="Four artworks" />
<LiquidTransition client:visible screens={steps} from="bottom" duration={1.6} wobble={1.6} drips={1.8} loop={false} />

<LiquidMenu client:visible links={[{ href: '#work', label: 'Work', note: 'Recent things' }]} color="#ff5c39" />

<LiquidTheme client:visible title="Field notes" switchLabel="Dark mode">
  <article>…</article>
</LiquidTheme>
```

A screen with an `image` is made of that picture: the liquid that floods in is the next artwork, bent by the meniscus. A screen without one is its `color`.

## Props

Shared by all three:

| Prop       | Default   | What it does                                                         |
| ---------- | --------- | -------------------------------------------------------------------- |
| `duration` | see below | Seconds for the liquid to cross.                                     |
| `wobble`   | `1`       | How much the front rolls and wobbles, 0–2.                           |
| `drips`    | `1`       | How many drips fly off it, 0–2 (0 = none).                           |
| `voice`    | see below | `wave` (washing across, running water) or `pour` (a stream pouring). |
| `webgl`    | `true`    | Draw the edge with WebGL when it can. `false` uses the SVG version.  |
| `maxDpr`   | `2`       | Highest pixel ratio for the canvas.                                  |
| `from`     | see below | The edge it floods in from: `top`, `bottom`, `left` or `right`.      |

`LiquidTransition`:

| Prop       | Default    | What it does                                                           |
| ---------- | ---------- | ---------------------------------------------------------------------- |
| `screens`  | (required) | The screens, in order.                                                 |
| `label`    | `Screens`  | Name of the set for screen readers.                                    |
| `from`     | `right`    | Next floods in from here; back drains out the same way.                |
| `duration` | `1.3`      |                                                                        |
| `voice`    | `wave`     |                                                                        |
| `loop`     | `true`     | After the last screen comes the first again (and the other way).       |
| `scrim`    | `0.7`      | Darkening toward the bottom of picture screens, matched by the liquid. |

`LiquidMenu`:

| Prop                 | Default    | What it does                                  |
| -------------------- | ---------- | --------------------------------------------- |
| `links`              | (required) | `{ href, label, note? }[]`                    |
| `buttonLabel`        | `Menu`     | Text on the button.                           |
| `label`              | `Menu`     | Accessible name of the menu.                  |
| `title`              |            | A small line at the top of the menu.          |
| `footer`             |            | A line at the bottom of the menu.             |
| `color`, `textColor` |            | The colour that pours in, and the text on it. |
| `from`               | `top`      |                                               |
| `duration`           | `1.15`     |                                               |
| `voice`              | `pour`     |                                               |

`LiquidTheme`:

| Prop          | Default     | What it does                                                   |
| ------------- | ----------- | -------------------------------------------------------------- |
| `children`    |             | The panel's content.                                           |
| `title`       |             | A name in the panel's top bar.                                 |
| `switchLabel` | `Dark mode` | The switch's label.                                            |
| `initial`     | `light`     | The theme it starts in.                                        |
| `from`        | `top`       |                                                                |
| `duration`    | `1.2`       |                                                                |
| `voice`       | `pour`      |                                                                |
| `drainBack`   | `true`      | Back to light drains the dark away (otherwise light pours in). |

CSS custom properties: `--lq-height` (default `min(78svh, 46rem)`), `--lq-ink` (text on a screen, set from `ink`), `--lqm-bg` / `--lqm-fg` (set from `color` / `textColor`), and the theme panel's `--lqt-bg`, `--lqt-fg`, `--lqt-muted`, `--lqt-card`, `--lqt-accent`, set per `[data-theme]`.

## How it works

- **The front** (`liquid-front.ts`) is a sum of four sine waves whose phases drift, so it rolls and changes shape as it travels. Its height swells in the middle of the crossing and calms at the ends. Each frame the layer being revealed (the next screen, the menu, or the theme panel) is cut with `clip-path: polygon()` along that curve, so the content is live HTML: links work and focus can move into it while it's still pouring.
- **The edge** is drawn on a canvas over the stage (`liquid-gl.ts`, one fragment shader, WebGL 2). It works from a signed distance to the front, smoothly merged with the drops: refraction of the picture near the edge, a darker tinted band, a sharp highlight and a rim light along the meniscus, and a soft shadow on the dry side. Drawn in the same frame as the clip-path, so they never drift apart.
- **Drips** are flicked off the leading tips of the wave with gravity and a little drag, and rejoin the liquid when it catches them. Draining leaves drops on the dry side that shrink away.
- **Settle:** when the crossing is done the clip is removed, a bright ridge runs back across the screen once and the text bobs on an elastic ease.
- **Theme switch:** the real panel switches theme at once (so its switch, focus and state are right straight away). An inert, `aria-hidden` copy of the old theme lies on top while the liquid runs, then goes.
- A change asked for mid-flood finishes the current one at once and starts the next.
- The animation runs on the shared GSAP ticker only while liquid is moving. Nothing runs while idle.

## Reduced motion, no WebGL, touch, keyboard

- **Reduced motion:** no liquid, a 0.3 s crossfade. `data-tier="static"`.
- **No WebGL:** the same front and drops as an SVG path and circles through a gooey filter (blur plus an alpha threshold), with a shadow and a white shine line. `data-tier="svg"` (otherwise `webgl`).
- **Touch:** swipe left or right on the screens. Vertical swipes still scroll the page.
- **Keyboard:** Left/Right arrows and Page Up/Down while focus is in the screens. If focus was in the screen that leaves, it moves to the new one. The menu moves focus to Close when it opens, keeps Tab inside, closes on Escape and gives focus back to the button. A link to a place on the page drains the menu first, then goes there. The theme switch is a `role="switch"` button.
- **Screen readers:** the screens are a region with `aria-roledescription="carousel"`; each screen is a slide named "2 of 4: title" and the status line is a polite live region. Screens not showing are `inert`. Canvases and the SVG are `aria-hidden`.
- **No JS:** the screens show one after another, the menu as a plain list of links, the theme panel in its starting theme.
- `data-animating` on the element during a change.

## Sound

- **Flooding:** a wash of water (`liquid-transition/pour`), then running water while the front moves, louder and brighter the faster it goes (`components/water-loop` for `wave`, `teardown/juice-pour` for `pour`).
- **Drips:** a drop now and then as they fly off (`components/water-drop-1/2/3`).
- **Settling:** a soft slosh (`backgrounds/water-swish`).
- **Draining:** a gurgle down the drain (`liquid-transition/drain`).
- **Reduced motion:** one soft drop.

## Known limits

- One front at a time per component: a new change finishes the old one first.
- The screen's picture is drawn into the shader as a texture, so it has to be same-origin (or served with CORS). A picture the browser won't let it read makes it switch to the SVG edge, in the screen's `color` or background colour.
