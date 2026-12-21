# 58 · Light sweep

A band of light sweeps across a surface, like a sheen moving over glass, foil or metal. Five kinds: a holographic ticket that tilts with the pointer while its sheen and rainbow foil follow the angle; a call-to-action button that shines every few seconds and when you point at it; a heading with a highlight running through its letters; a loading skeleton with a shimmer; and a brushed-metal plaque whose streak of light follows the pointer.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import LightSweep from '../components/light-sweep/LightSweep';
---

<LightSweep client:visible kind="button" text="Plan your visit" href="#visit" interval={4} />
<LightSweep client:visible kind="button" text="See the programme" className="ls--glass" strength={0.35} />
<LightSweep client:visible kind="heading" as="h2" text="Light catches the edges" interval={6} duration={1.6} />
<LightSweep
  client:visible
  kind="card"
  ticket={{
    kicker: 'Admit one · Kestrel Yard',
    title: 'Open Studio Day',
    rows: [
      ['Date', 'Sat 14 June'],
      ['Doors', '10:00'],
    ],
    number: 'No. 0417',
  }}
/>
<LightSweep client:visible kind="plaque" plaque={['Hall B', 'The Long Room', 'Opened in spring 2019']} tilt={4} />
<LightSweep client:visible kind="skeleton" stories={stories} loadTime={2.4} />
```

`stories` is `{ title, meta, text, image: { src, alt, width, height } }[]`. The heading's colours are `--ls-base` and `--ls-hi` (gold by default); size it with your own CSS. `ls--glass` gives the button a dark glass look instead of orange.

## Props

| Prop       | Default  | What it does                                                                        |
| ---------- | -------- | ----------------------------------------------------------------------------------- |
| `kind`     | `button` | `button`, `heading`, `card`, `plaque` or `skeleton`.                                |
| `text`     | `''`     | `button` and `heading`: the words.                                                  |
| `as`       | `h2`     | `heading`: the tag.                                                                 |
| `href`     | none     | `button`: makes it a link.                                                          |
| `ticket`   | none     | `card`: `{ kicker, title, rows: [label, value][], number }`.                        |
| `plaque`   | none     | `plaque`: three lines, `[small, big, small]`.                                       |
| `stories`  | `[]`     | `skeleton`: the content that loads.                                                 |
| `duration` | `1.1`    | Seconds one sweep takes (and one shimmer pass on the skeleton).                     |
| `interval` | `0`      | Seconds between sweeps on their own while on screen, varied by ±15% (`0`: none).    |
| `hover`    | `true`   | Sweep when pointed at, tapped or tabbed to; the card and plaque follow the pointer. |
| `onView`   | `true`   | Sweep once when it first comes into view.                                           |
| `strength` | `0.6`    | How bright the light is (0–1).                                                      |
| `tilt`     | `12`     | `card` and `plaque`: how far it tilts towards the pointer, in degrees.              |
| `loadTime` | `2.4`    | `skeleton`: seconds of "loading" before the content shows.                          |

The core is `mount(el, options)` in `light-sweep.ts` and returns `{ sweep(), destroy() }`.

## How it works

- **Button:** a soft white band (`.ls-band`), skewed, is moved across the button once with the Web Animations API. The button clips it. `data-sweeping` is set while it runs.
- **Heading:** the text is filled with a wide gradient (gold, a narrow white highlight, gold) and clipped to the letters with `background-clip: text`. A sweep animates the gradient's position, so the highlight runs through the letters. The text stays real text.
- **Card:** the pointer's place over the ticket is eased into `--ls-x` and `--ls-y` (GSAP), which tilt it in 3D (`--ls-rx`, `--ls-ry`) and move two layers over it: a rainbow foil (`color-dodge`, strongest near the light) and a glare band whose position and angle follow the tilt. When the pointer leaves it settles flat. An automatic sweep moves the same light corner to corner.
- **Plaque:** the brushed metal is a texture of fine streaks drawn once on a canvas (a data URL, tiled), over a metal gradient; the lettering is engraved with two text shadows. An upright streak of light (`overlay`) follows the pointer, with a small tilt.
- **Skeleton:** the content is in the page from the start. While "loading", grey bones of the same layout cover it, with a shimmer (a CSS gradient animation), and it's hidden; then the content fades in. `aria-busy` is set on the list while loading and a hidden status line says "Loading stories…" and "Stories loaded." A "Load again" button replays it.
- **No idle work.** Sweeps are one-off animations; the card and plaque only animate while the pointer moves or during a sweep. Automatic sweeps and the skeleton only start on screen, and the interval timer stops off screen.

## Behaviour

- **Reduced motion:** no sweeps and no tilt. Each surface shows a still highlight part way across: the band sits still in the button, the heading's highlight rests in the middle, the ticket's foil and glare and the plaque's streak are fixed, and the skeleton's bones have a still highlight (the content still loads). `data-still` on the element.
- **No JS:** the plain button, heading, ticket and plaque, and the skeleton's real content (`@media (scripting: none)`).
- **Touch:** the button and heading sweep on tap. The ticket and plaque follow a finger dragged across them (sideways; vertical drags scroll the page), and a tap without moving runs one sweep. Automatic sweeps (`onView`, `interval`) need no pointer at all.
- **Keyboard:** the button sweeps when focused with the keyboard (`:focus-visible`). The ticket and plaque are not interactive. The skeleton's "Load again" is a real button.
- **Forced colours:** the heading drops its gradient and shows in the normal text colour.

## Sound

Off until the visitor taps the site's speaker button. All existing files in `public/sound/lib/`; nothing new was recorded for this one:

- Button, card and plaque sweeps: a soft shimmer (`components/shimmer`, lower and slower on the plaque).
- Heading: a soft rising swell (`tools/swell`, pitched up).
- Card and plaque under the pointer: a faint glass ring whose level follows how fast the light moves (`backgrounds/glass-ring`, band-passed). Tapping the plaque: a small metal tap (`components/can-tap`).
- Skeleton: a quiet glitter while loading (`backgrounds/shimmer`) and a tick when the content arrives (`components/tick-2`).
