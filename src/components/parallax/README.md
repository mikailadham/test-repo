# 52 · Parallax

Layers of a scene move at different speeds, so a flat picture gets depth: near things slide fast, far things barely move. Four uses: a tall scroll-driven hero (a valley drawn as eight SVG layers that holds still while the near hills climb past the far ones, birds cross and trees close over it); a postcard that tilts toward the pointer while its layers slide by depth; a text section where big words and small pictures run at their own speeds; and a horizontal strip, the view from a train window that slides sideways as you scroll. All the scenes are drawn here in SVG.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import Parallax from '../components/parallax/Parallax';
---

<!-- A hero that stays on screen for 2.4 screens of scrolling. -->
<Parallax client:visible kind="scroll" scene="valley" label="A valley at dawn…">
  <h2>Into the valley</h2>
</Parallax>

<!-- A card that tilts toward the pointer. -->
<Parallax client:visible kind="pointer" scene="lake" label="Postcard of a lake at night…">
  <p>Hollow Lake</p>
</Parallax>

<!-- Anything at its own speed. -->
<Parallax client:visible kind="speeds">
  <h2>
    <span data-speed="1.1" data-drift="-0.2">
      Near things
    </span>{' '}
    <span data-speed="0.9">take their time.</span>
  </h2>
  <img data-speed="1.4" src="…" alt="…" />
</Parallax>

<!-- A sideways strip. -->
<Parallax client:visible kind="strip" scene="coast" label="The view from a train window…" />
```

Without React, `mount(el, options)` from `parallax-core.ts` returns `{ kind, destroy }`; it reads the markup `Parallax.tsx` renders (`.px-stage` with `.px-layer[data-depth]` children).

## Props

| Prop        | Default                                             | What it does                                                                                                                                                                        |
| ----------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`      | `scroll`                                            | `scroll`, `pointer`, `speeds` or `strip`.                                                                                                                                           |
| `scene`     | `valley`                                            | The drawn scene for `scroll`, `pointer` and `strip`: `valley`, `lake` or `coast` (in `scenes.ts`).                                                                                  |
| `length`    | `2.4`                                               | `scroll`: how tall the section is, in screens. The scene is sticky for that long.                                                                                                   |
| `strength`  | `0.6` scroll, `0.5` strip, `22` pointer, `1` speeds | How far a depth-1 layer moves: a share of the stage height (scroll) or width (strip) over the whole scroll; pixels each way (pointer); a multiplier on every `data-speed` (speeds). |
| `tilt`      | `9`                                                 | `pointer`: how far the card turns at its edge, in degrees.                                                                                                                          |
| `label`     | none                                                | Accessible description of the picture (the drawing itself is `aria-hidden`).                                                                                                        |
| `children`  | none                                                | `scroll`, `pointer`: the text that sits in the scene, at its own depth. `speeds`: the whole content.                                                                                |
| `className` | none                                                | Extra classes.                                                                                                                                                                      |

In `speeds`, `data-speed="1.4"` runs ahead of the page and `0.7` lags behind it (1 is normal scrolling); `data-drift` moves it sideways as it passes, in px per px scrolled.

A scene is a list of layers (`SceneLayer` in `scenes.ts`): an SVG body, a `depth` (0 still, 1 moves the full `strength`, above 1 faster than that), where it sits (`top`, `height` in % of the stage), an optional colour to fill below it, an optional sideways `drift`, and for the strip a `beat` (the gap between poles, for the sound).

## How it works

- **Transforms only.** Every layer is an absolutely placed `div` holding one SVG; only its `transform` changes (`translate3d`), so nothing is laid out again while you scroll. Sizes use container query units (`cqh`, `cqw`) of the stage, so a scene fits any screen.
- **Scroll and strip** read progress from a GSAP ScrollTrigger on the site's Lenis scroll (`src/lib/scroll.ts`). The hero is `length` screens tall (in CSS, from the first paint) with a `position: sticky` stage inside, so it holds still while the layers move `−progress × strength × height × depth`. The strip runs from when it enters to when it leaves, sideways. The birds' wings flap with the scroll.
- **Pointer** eases toward where the pointer is on the card (or the finger, while dragging), turns the card a few degrees in 3D (`rotateX`/`rotateY` with perspective), and slides each layer the other way by its depth, plus a soft glare.
- **Speeds** measures where each item sits without an offset and moves it by `(its centre − the middle of the screen) × (speed − 1)`. If the section hasn't room for the full movement while the item is on screen, the movement is scaled down to fit, so nothing leaves its section and nothing stops dead at an edge.
- **One frame loop, only while something changes.** Each instance registers on the site's shared ticker (`onFrame`) when the scroll or pointer moves and drops off half a second after everything is still. Nothing runs while it's off screen.

## Behaviour

- **Reduced motion:** the layers stay still. The hero is one screen tall (a `prefers-reduced-motion` media query, so also before JS) with the scene as drawn; the card doesn't tilt; the words and pictures scroll normally; the strip doesn't slide.
- **No JS:** the scenes and their text are in the HTML as still pictures. The hero is already `length` screens tall in CSS, so nothing below it jumps when it starts; without JS its still scene simply stays pinned while you scroll past.
- **No WebGL:** not used; it's SVG and CSS transforms.
- **Touch:** the scroll versions follow the page scroll. The card follows a dragging finger; sideways drags stay on the card while up and down still scroll the page (`touch-action: pan-y`), and it settles back when you let go.
- **Keyboard:** the card is focusable; arrow keys tilt it, Escape or Home (or leaving it) settle it back. The rest follows the page scroll, so keys that scroll work.
- `destroy()` kills the ScrollTriggers, removes every transform and listener, the frame loop and the sound.

## Sound

Off until the visitor taps the site's speaker button. All existing files in `public/sound/lib/`:

- Hero: birdsong (`backgrounds/birds`) loud at the top that fades as you go down into the valley, and wind (`backgrounds/wind`) that grows stronger and darker with depth, and gusts with fast scrolling.
- Card: crickets by the lake at night (`backgrounds/crickets`), louder while you're on it and panned with the tilt, and a breath of wind (`backgrounds/wind`) on fast turns.
- Speeds: a soft rush of air (`components/air-loop`) with the scroll speed.
- Strip: the same rush, louder with speed, and a swish (`components/swish-1` to `-3`) each time a pole passes the middle of the window.
