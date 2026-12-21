# 46 · Swimming pixel animals

A little sea of pixel-art creatures swims behind your content: schools of small fish that swim together, turn smoothly and scatter from the cursor (or a finger) before drifting back; lilac moonfish, pulsing jellyfish, a turtle, crabs walking the sand and, now and then, a small whale gliding past and blowing bubbles. Click or tap the water to drop food and the nearest fish race to it; bubbles rise from the seaweed. Variants: a full hero sea with seaweed and light rays; a small tank in a card; a night sea lit by glowing jellyfish; a strip aquarium along a footer.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import PixelSea from '../components/pixel-animals/PixelSea';
---

<PixelSea client:visible creatures={{ darter: 16, stripe: 8, moon: 2, jelly: 2, turtle: 1, crab: 1, whale: 1 }} surface>
  <h1>Down where it's quiet.</h1>
</PixelSea>
<PixelSea client:visible palette="night" creatures={{ jelly: 5, darter: 9, moon: 2, crab: 1 }} rays={false} />
<PixelSea
  client:visible
  pixel={3}
  creatures={{ darter: 9, stripe: 4, crab: 2 }}
  feedLabel="Feed"
  style="--ps-height: 9.5rem"
/>
```

The element's height is `--ps-height` (default `24rem`); the content sits over the sea. Without React, `mount(el, options)` from `pixel-animals.ts` works on the same markup and returns `{ feed(x?, y?), destroy }` (`feed()` with no point drops food at a random spot at the surface).

## Props

| Prop        | Default                                                 | What it does                                                                        |
| ----------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `creatures` | `{ darter: 12, stripe: 6, moon: 2, jelly: 1, crab: 1 }` | How many of each: `darter`, `stripe`, `moon`, `jelly`, `turtle`, `crab`, `whale`.   |
| `palette`   | `day`                                                   | `day` (sunlit water) or `night` (dark water, glowing jellyfish, drifting plankton). |
| `pixel`     | 4 (3 under 640 px wide)                                 | CSS pixels per art pixel.                                                           |
| `seaweed`   | `6`                                                     | Strands of seaweed (fewer on narrow screens).                                       |
| `rays`      | `true`                                                  | Shafts of light from the surface (day only).                                        |
| `sand`      | `true`                                                  | A sandy bottom with rocks. Crabs need it.                                           |
| `surface`   | `false`                                                 | A rippling surface line along the top.                                              |
| `phoneCap`  | `22`                                                    | Most creatures at once on a phone.                                                  |
| `seed`      | `7`                                                     | Where everything starts (the same seed gives the same sea).                         |
| `feedLabel` | `Feed the fish`                                         | Text of the Feed button.                                                            |

`children` are shown over the sea; `className` and `style` go on the outer element.

## How it works

- **Pixel art in code.** Every creature is an original sprite drawn as a grid of characters in `sprites.ts`, one letter per colour, facing right, with 2–4 frames: tails and fins swish, jellyfish squeeze and open, the turtle rows its flippers, crabs walk and snap their claws, the whale moves its fluke. Each sprite has a day and a night palette. The frames are baked once into small canvases and flipped for swimming left.
- **Crisp at any size.** The sea is drawn into a low-resolution canvas, one canvas pixel per art pixel, and scaled up with `image-rendering: pixelated`. The scale is rounded so each art pixel covers a whole number of the screen's own pixels (on a 2.625× phone, 8 device pixels rather than 7.875), so no pixel is ever blurred or uneven. The water is a dithered gradient (a 4 × 4 Bayer pattern), baked once with the sand and rocks.
- **Schooling** (boids) for the small fish: each one steers towards the middle of its neighbours of the same kind, lines up with their heading, and keeps a little space; it looks ahead for the walls and turns before it gets there, keeps to its own depth band and wanders a little. A turn flips the sprite through a squash, so it turns rather than snaps.
- **The others:** moonfish cruise slowly on their own; jellyfish drift and pulse upwards; the turtle glides; crabs walk the sand, rest, snap and pick at food that lands; the whale passes now and then and goes away again for a while.
- **Clear of the words.** The lines of text in the content are measured (in art pixels, merged into blocks) on resize and when the fonts load. Creatures start away from them, and a fish about to swim into a block is steered over or under it, whichever its depth band allows, so the school doesn't settle on the headline. The whale picks a depth for each pass that misses the words if there is one. Food and the pointer come first.
- **Scatter:** the pointer is a threat with a radius that grows with its speed (a held finger on a touch screen). Fish inside it bolt away at top speed, then calm down and rejoin the school.
- **Food:** a click or tap in the water (or the Feed button) drops a handful of pellets that sink, wobbling, and settle on the sand, dissolving after a while. Each hungry fish within range races to the nearest pellet and eats it at its mouth.
- **Bubbles** rise from the seaweed and the whale's blowhole, wobble and pop at the surface.
- **Cheap:** it runs on the site's shared frame loop only while on screen and the tab is visible. On a phone (under 640 px wide, or a coarse pointer) the small fish are thinned out and the total is capped at `phoneCap`, taking from the biggest school first.

## Behaviour

- **Reduced motion:** the creatures are placed in a calm scene and stay still: no swimming, no bubbles. The Feed button still works: it drops the food and shows the scene a moment later, with the fish gathered round it and some eaten.
- **No JS:** the content over plain water (a CSS gradient).
- **No WebGL:** not used; it's a 2D canvas.
- **Touch:** a tap drops food; a finger drawn sideways through the water scatters the fish (the sea has `touch-action: pan-y pinch-zoom`, so the browser doesn't take that for a sideways scroll). Up-and-down swipes scroll the page as usual, and pinch-zoom works.
- **Keyboard and screen readers:** the **Feed** button drops food (Enter or Space), and a polite live line says "Food dropped." and, later, "All the food is gone." The canvas is `aria-hidden`. Clicks on links, buttons and form fields in the content don't drop food, and nor does selecting text.
- `destroy()` stops the frame loop, removes the canvas, the listeners, the resize observer and the sound, and hides the Feed button.

## Sound

Off until the visitor taps the site's speaker button. While the sea is on screen: a soft underwater wash (`components/water-loop`, low-passed; slower and quieter at night) with a quiet bed of bubbles (`tools/bubbles`). Bubbles popping at the surface give the odd drip (`backgrounds/drip-1` to `-3`); food landing in the water plops (`components/water-drop-1`, `-2`); a fish eating gives a tiny bite (`anima/bind`; a crab, a click, `components/tick-2`); fish scattering from the cursor give a small blip (`anima/step`). All are existing files in `public/sound/lib/`; nothing new.
