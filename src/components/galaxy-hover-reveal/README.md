# 43 · Galaxy hover reveal

A dark card, headline or button that opens onto a live galaxy under the cursor: spiral arms of thousands of stars, glowing dust along the arms, a bright core, field stars that twinkle, all turning slowly. The window follows the pointer with a little lag, has a soft edge that wobbles with noise and a faint rim of light, grows the longer you stay, and closes when you leave. Each element can have its own colours, number of arms and winding.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import GalaxyReveal from '../components/galaxy-hover-reveal/GalaxyReveal';
---

<!-- A project card -->
<GalaxyReveal client:visible as="a" href="/work/low-orbit" className="card" arms={2}>
  <span class="card-title">Low Orbit</span>
</GalaxyReveal>

<!-- Through the letters only: give the heading a black background and light text -->
<GalaxyReveal client:visible as="h2" through="text" space="#3a2a78" stars={14000}>
  Look up.
</GalaxyReveal>

<!-- A button: hovering opens a small window, pressing bursts it open -->
<GalaxyReveal client:visible as="button" radius={1.1}>
  Get the letter
</GalaxyReveal>
```

The element keeps its own content and styles; give it a dark background. The galaxy layer goes in as its first child, under the content (`through="surface"`) or over the text, multiplied (`through="text"`).

## Props

| Prop         | Default                             | What it does                                                                               |
| ------------ | ----------------------------------- | ------------------------------------------------------------------------------------------ |
| `as`         | `div`                               | The element: `a`, `button`, `h2`, `div`… (`href` and `type` go with `a` and `button`).     |
| `palette`    | `['#fff1d6', '#ff8fd8', '#6d6bff']` | Star colours from the core out to the tips of the arms.                                    |
| `nebula`     | `#8b5cf6`                           | The glowing dust along the arms, and the rim of the window.                                |
| `space`      | `#05040d`                           | Deep space behind it. Make it brighter for `through="text"`, so the letters stay readable. |
| `arms`       | `3`                                 | Number of spiral arms.                                                                     |
| `twist`      | `0.55`                              | How far the arms wind round, in turns from the core to the edge.                           |
| `stars`      | `6000`                              | Stars in the galaxy (a tenth of them are field stars spread over the element).             |
| `spin`       | `0.9`                               | Turns per minute. The core turns a little faster.                                          |
| `tilt`       | `52`                                | Degrees from face-on.                                                                      |
| `roll`       | `-18`                               | Degrees the tilted disc is turned on the screen.                                           |
| `size`       | `0.62`                              | Galaxy radius as a share of the element's longer side.                                     |
| `center`     | `[0.5, 0.5]`                        | Where the core sits, as shares of the width and height.                                    |
| `radius`     | `0.42`                              | Size of the window when the pointer arrives, as a share of the shorter side.               |
| `grow`       | `2.1`                               | How much bigger it grows while the pointer stays.                                          |
| `growTime`   | `3`                                 | Seconds to grow to full size.                                                              |
| `lag`        | `0.13`                              | About how many seconds the window takes to catch up with the pointer.                      |
| `edge`       | `0.6`                               | How wobbly the edge is (0 = a clean soft circle).                                          |
| `through`    | `surface`                           | `surface` fills the element; `text` shows only through light text on a black background.   |
| `tapToggle`  | `true`                              | Touch: a tap opens the whole element (not on buttons).                                     |
| `clickBurst` | buttons only                        | A click opens the whole element for a moment.                                              |
| `webgl`      | `true`                              | `false` forces the 2D canvas version.                                                      |

## How it works

- **WebGL (three.js)**: one `Points` draw for the stars, made once on the CPU in spiral arms (more of them near the core, spread wider further out, a dense bulge in the middle, 12% hot blue-white). The vertex shader turns, tilts and rolls the disc; a sine per star makes it twinkle. Before the stars, a full-screen pass draws deep space, the dust (a cosine around each arm times two layers of noise, turning with the disc), the core glow and the halo.
- **The window** is computed in both shaders from the pixel's distance to the pointer, with noise on the angle round it so the edge wobbles slowly. The space pass writes the window as alpha; the stars add light on top and leave the alpha alone, so the canvas is transparent everywhere else.
- **Lazy context**: a canvas and WebGL context are only made when the pointer, a finger or focus arrives, and given back three seconds after the window has closed, or as soon as the element leaves the screen. A grid of twelve cards never holds more than the few you touched. No frame loop runs while it's closed.
- **Through the letters**: the layer sits over the text with `mix-blend-mode: multiply`. On black, multiplying gives black; on light letters it gives the galaxy.

## Behaviour

- **Touch:** press and hold to look through at your finger (follows it while held; the page still scrolls if you drag). A quick tap opens the whole element; on a link, a second tap follows it. A tap elsewhere closes it. Long-pressing doesn't bring up the link menu.
- **Keyboard:** focusing it with Tab opens the whole element from the middle; leaving closes it. On a button, Enter or Space bursts it open as a click does.
- **Reduced motion:** a still galaxy (no turning, no twinkle); the window jumps to the pointer and fades in and out instead of growing and trailing.
- **No WebGL:** a 2D canvas: the disc is drawn once into a sprite (dust blobs on the spiral, a third of the stars, the core) and turned each frame; field stars twinkle; the window is a soft wobbly blob cut with `destination-in`.
- **No JS:** the element as it is, dark, with its content.

## Sound

Opening plays a soft rising shimmer (`tools/swell`); while it's open a low space drone (`tools/drone`, low-passed) and a faint glitter (`backgrounds/shimmer`, high-passed) rise and brighten with the size of the window; closing gives a short breath of air (`tools/whoosh-2`). A tap-open, a keyboard focus or a button press adds a sparkle (`components/shimmer`). Sweeping over a grid doesn't stack up the opening sound: it plays at most every 160 ms across the page.
