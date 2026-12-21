# 53 · Glitch

Text and pictures that break for a moment: they split into horizontal slices that jump sideways, the red, green and blue pull apart, scanlines show through and a few letters turn into wrong characters. Then it all snaps back. It can fire when you point at it, every few seconds on its own, or with the scroll speed, at an intensity you choose. Four kinds: a headline, a picture, a "signal lost" 404 panel with live static, and a button.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import Glitch from '../components/glitch/Glitch';
import { getHero } from '../data/demo-images';
const city = await getHero('city', 1600);
---

<Glitch client:visible kind="text" as="h2" text="Signal and noise" />
<Glitch client:visible kind="picture" image={city} scroll intensity={0.8} style={{ aspectRatio: '16 / 10' }} />
<Glitch
  client:visible
  kind="panel"
  code="Error 404"
  text="Signal lost"
  message="The page you were tuned to has stopped broadcasting."
  action={{ label: 'Back to the start', href: '/' }}
  interval={2.6}
  hover={false}
/>
<Glitch client:visible kind="button" text="Reconnect" intensity={1} />
```

Size and colour the headline with your own CSS: the glitch layers copy the element's font and colour. The button's colours are `--gl-bg` and `--gl-fg`.

## Props

| Prop        | Default | What it does                                                                                           |
| ----------- | ------- | ------------------------------------------------------------------------------------------------------ |
| `kind`      | `text`  | `text`, `picture`, `panel` or `button`.                                                                |
| `text`      | `''`    | The headline, the panel's heading or the button's label.                                               |
| `as`        | `h2`    | `text`: the tag.                                                                                       |
| `image`     | none    | `picture`: `{ src, alt, width, height }`.                                                              |
| `href`      | none    | `button`: makes it a link.                                                                             |
| `code`      | none    | `panel`: the small line above the heading.                                                             |
| `message`   | none    | `panel`: the sentence under the heading.                                                               |
| `action`    | none    | `panel`: `{ label, href }`, a way out.                                                                 |
| `intensity` | `0.6`   | How hard it breaks (0–1): how far the slices jump, how wide the colours split, how long a burst lasts. |
| `hover`     | `true`  | Glitch when pointed at (and again every second or so while the pointer stays), tapped, or tabbed to.   |
| `interval`  | `0`     | Seconds between glitches on their own, each wait varied by ±40% (`0`: never).                          |
| `scroll`    | `false` | Glitch with the scroll speed: the faster the page moves, the harder it tears.                          |
| `maxSpeed`  | `4000`  | Scroll speed (px per second) that gives the full glitch.                                               |
| `scramble`  | `true`  | Swap a few characters for wrong ones during a burst.                                                   |
| `webgl`     | `true`  | `picture`: `false` uses the 2D canvas version.                                                         |

The core is `mount(el, options)` in `glitch-core.ts` and returns `{ tier, glitch(), destroy() }`.

## How it works

- **Text (CSS).** While a burst runs, the text is drawn as 7 horizontal slices (`clip-path: inset(…)`), each made of three copies in pure red, green and blue that add back up to the real colour (`mix-blend-mode: screen` on light text, `multiply` with the opposite channels on dark text). Each slice and each colour gets its own sideways shift, so at rest they line up exactly and during a burst they tear and fringe. A scanline overlay darkens every other line, and a few letters are swapped for characters like `#`, `/` or `▓`. The real text stays in place (made transparent for the burst), so nothing reflows and screen readers read it as written.
- **Pictures (WebGL).** A small fragment shader (`src/lib/gl/shader.ts`, WebGL2 without Three.js) draws the `<img>` in bands that jump sideways, with blocks out of place, the colour channels sampled apart and darkening scanlines. It draws only during a burst and one frame after, then hands back to the plain `<img>`.
- **Pictures without WebGL.** A 2D canvas draws the same idea: the picture is split into red, green and blue copies added together, and slices of it are drawn shifted, with scanlines. `data-tier` says which one runs: `webgl`, `canvas`, `css` (text) or `still`.
- **The panel** has fine grey static (a small canvas of random grain scaled up, redrawn 15 times a second at 11% opacity) with a soft band rolling down it. During a glitch some strips of the static slide sideways and the content jolts. A "Stop the static" button stops the static, the hum and the glitches.
- **The button** glitches its label like the text, and a band of its own box jumps sideways with red and cyan edges.
- **Scroll** speed is measured from the page's scroll position, so it works with Lenis and with native touch scrolling. It tears harder the faster you go, with a new set of slices at most every 340 ms, and settles when you stop.
- **One loop, only when needed.** Bursts, scroll tearing and the static run on the site's one animation loop (`onFrame`), only while on screen; the loop stops when nothing is happening.

## Photosensitivity

- A burst breaks once, decays and snaps back. It lasts at most 0.3 s.
- **Never more than three bursts in any second across the whole page** (WCAG 2.3.1), however many glitches there are and whatever triggers them. Scroll tearing counts against the same limit. `data-glitches` counts the bursts that happened.
- Nothing gets brighter: slices move the same pixels, the scanlines only darken, and the colour split adds up to the original colours. Everything stays inside its own box: no full-screen flashes. The panel's static is faint grain, and it can be stopped.

## Behaviour

- **Reduced motion:** no glitching at all. Text keeps a fixed, faint red and blue offset; the panel shows one still frame of static; pictures are the plain image. `data-tier="still"`.
- **No JS:** the plain text, image, panel and button.
- **No WebGL:** the 2D canvas version (also if the WebGL context is lost).
- **Touch:** a tap glitches it, as pointing does with a mouse. The picture tears with native touch scrolling.
- **Keyboard:** focusing it with the keyboard (`:focus-visible`) glitches it. The button and the panel's link and Stop button work as normal.
- **Screen readers:** the slices, canvases and static are `aria-hidden`; the real text and the `<img>` with its `alt` stay in the page.

## Sound

Off until the visitor taps the site's speaker button.

- Headline and picture: a short digital crackle per burst, one of three (`glitch/data-scramble`, `glitch/glitch-hit`, `glitch/digital-tear`), cut to the burst's length.
- Picture with the scroll: a data chatter whose level and pitch follow the scroll speed (`backgrounds/data-chatter`, existing), and a tear each time the slices change.
- Panel: a quiet static hum while it's on screen and running (`glitch/static-loop`), and a tear when it glitches.
- Button: a short glitch hit.

New recordings, all from OpenGameArt and credited in `public/sound/credits/glitch.json`:

- `glitch/data-scramble`, `glitch/glitch-hit`, `glitch/digital-tear`: from the Packsmithy SFX sampler (30 synthesised sound effects) by Packsmithy on OpenGameArt (CC BY 4.0), levelled.
- `glitch/static-loop`: from "Frequency static sound effects" by bretbernhoft (CC0), a 3.5 s cut looped with a crossfade, low-passed and levelled.
