# 56 · Motion trail

Something moving leaves fading copies of itself behind, so you can see where it has been and how fast it went. Four ways of doing it: a glowing comet that follows the cursor (or finger) with a smooth tail on a canvas; a bouncing ball with onion-skin ghosts spaced evenly in time, so they bunch up at the top of a bounce and spread out where it falls fastest; a logo you drag and throw that leaves real DOM copies of itself; and light painting, where a moving light draws twisting ribbons that fade after a few seconds.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import MotionTrail from '../components/motion-trail/MotionTrail';
---

<MotionTrail client:visible mode="comet" title="Follow the light" hint="Move the pointer over here." />

<MotionTrail client:visible mode="onion" copies={8} spacing={60} hint="Click anywhere to throw the ball there." />

<MotionTrail client:visible mode="echo" color="rainbow" blend="screen" objectLabel="Our mark. Drag it.">
  <svg viewBox="0 0 160 160" role="img" aria-label="Our mark">
    …
  </svg>
</MotionTrail>

<MotionTrail client:visible mode="paint" title="Long exposure" hint="Move the pointer to paint with light." />
```

Without React, `mount(el, options)` from `motion-trail.ts` returns `{ mode, destroy }`; the markup it expects is described at the top of `mount()`.

## Props

| Prop          | Default (comet / onion / echo / paint)              | What it does                                                                                                            |
| ------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `mode`        | `comet`                                             | `comet`, `onion`, `echo` or `paint`.                                                                                    |
| `copies`      | `40` / `7` / `10` / `220`                           | How many copies. Onion: the number of ghosts. Echo: the most clones on screen. Comet and paint: tail length in samples. |
| `spacing`     | `16` / `55` / `40` / `16`                           | Milliseconds between copies. Comet and paint tails last `copies × spacing`.                                             |
| `fade`        | `1` / `0.85` / `1` / `1`                            | 0–1: how much the oldest copy has faded. 0 keeps every copy as strong as the object.                                    |
| `blend`       | `add` / `normal` / `normal` / `add`                 | `normal`, `add` (light adds up), `screen`, `multiply` or `difference`.                                                  |
| `color`       | `#ffb347` / `#ff5c39` / the thing's own / `rainbow` | Any CSS colour, or `rainbow` to walk round the colour wheel copy by copy.                                               |
| `title`       | none                                                | Big text in the stage, behind the moving object (comet, paint).                                                         |
| `hint`        | none                                                | A line for mouse users…                                                                                                 |
| `touchHint`   | `hint`                                              | …and the one shown on touch screens instead.                                                                            |
| `playLabel`   | `Fly a loop` / `Paint a loop`                       | The replay button (comet, paint).                                                                                       |
| `objectLabel` | a sentence on the keys                              | Accessible name of the moving thing's button (onion, echo).                                                             |
| `children`    | none                                                | Echo: the thing that gets dragged and copied, e.g. an SVG logo. Its colour follows `currentColor`.                      |
| `className`   | none                                                | Extra classes. The stage reads `--mt-stage-bg`, `--mt-height` and `--mt-ink`.                                           |

## How it works

- **One frame loop, only while something moves.** Each mode registers on the site's shared ticker (`onFrame`) when it wakes and drops off once everything has settled (it sets `data-settled` then), or when the stage scrolls out of view. Physics runs in small sub-steps (5 ms), so a slow frame still gives a smooth curve, not a polygon.
- **Comet:** the head follows the pointer on a damped spring. The tail is a list of recent positions; it's drawn by stamping a soft round sprite every few pixels along it, smaller and fainter with age, with `lighter` compositing for `add`. Shown with a figure-of-eight flight the first time it scrolls into view; the button flies it again.
- **Onion skin:** a ball with gravity, bounces that lose energy, rolling friction and spin, squashing when it lands and stretching along its speed. Its pose is recorded every frame; ghosts are drawn at `now − k × spacing`, oldest first, so their spacing shows speed. Click the stage to throw it so the top of its arc lands where you clicked; drag the ball and let go to fling it.
- **Echo:** the thing is a real button you drag (pointer capture) and throw (it keeps its speed, slows with friction and bounces off the walls). While it moves fast enough, a clone of its markup (ids removed) is added every `spacing` ms behind it and faded out with the Web Animations API, then removed. Clones use `mix-blend-mode` for `blend`, and get their own hue with `rainbow`.
- **Light painting:** the light follows the pointer with a little lag. Each stroke is a ribbon whose width twists (`cos` of a slowly turning angle) and shrinks with speed, so slow strokes come out wide and bright and fast ones thin. Ribbons are batched into a few `Path2D`s by age and hue and drawn with a glow, a face, bright edges and a white core. A 3:2 figure draws itself the first time it's seen.
- Canvases are `aria-hidden`, sized with a `ResizeObserver`, and draw at the screen's pixel density up to 2.

## Behaviour

- **Reduced motion:** no trails, just the object. The comet's glow jumps straight to the pointer; the ball moves to where you tap and sits on the floor; the mark moves without echoes or lean; the paint light follows the pointer and leaves nothing. The replay buttons are hidden.
- **No JS:** the titles and hints are in the HTML; the onion ball and the echo mark show where they rest.
- **No WebGL:** not used; comet, onion and paint are 2D canvas, echo is plain DOM.
- **Touch:** comet and paint follow a dragging finger (the stage doesn't scroll while you draw on it); tap to throw the ball, drag it or the mark to fling them. The hint text switches to the touch line on screens without hover.
- **Keyboard:** the ball is a button: Enter throws it up, arrow keys throw it left, right or up. The mark is a button: arrow keys push it, Enter tosses it, Home or Escape bring it back, and so does "Back to the middle". Comet and paint have their replay buttons.
- `destroy()` removes the canvas, every clone and listener, the frame loop and the sound.

## Sound

Off until the visitor taps the site's speaker button. All existing files in `public/sound/lib/`:

- Comet: a soft rush of air (`components/air-loop`) whose loudness, pitch and brightness follow the head's speed, and a swish (`components/swish-1`, `-2`) when it flicks past a fast speed.
- Onion: a bounce knock (`components/impact-4`, `components/knock`) as loud as the landing, a swish (`components/swish-1` to `-3`) on a throw, and the air rush while it flies.
- Echo: the air rush by speed, swishes on throws, and a knock when it hits a wall.
- Paint: a high shimmer (`backgrounds/shimmer`) while the light is on, brighter as it moves faster, plus the air rush.
