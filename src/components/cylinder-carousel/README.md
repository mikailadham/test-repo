# 19 · Cylinder carousel

Cards curved round the inside of a cylinder, as if you're standing in the middle of it. It turns slowly on its own; drag or throw it, or scroll the page past it, to spin it. Click a card to open it. After the work carousel on outpacestudios.com (Outpace Studios). The demo uses our own covers and made-up project names.

## Use it

```astro
---
import CylinderCarousel from '../components/cylinder-carousel/CylinderCarousel';
// cards: { src, width, height, alt, title, href }[]
---

<CylinderCarousel client:visible cards={projects} label="Selected work" />
<CylinderCarousel client:visible cards={few} direction={-1} idleSpeed={0.1} />
```

Set the height with `--cc-height` on the element (default `min(80svh, 46rem)`), the focus-ring colour with `--cc-accent`, and the colour of a card still loading with `--cc-placeholder`.

## Props

| Prop           | Default        | What it does                                                |
| -------------- | -------------- | ----------------------------------------------------------- |
| `cards`        | (required)     | The cards. Any number; a few are repeated round the circle. |
| `label`        | `Projects`     | Name of the carousel for screen readers.                    |
| `cardsVisible` | 4.2 / 3 / 1.45 | Cards across the view on wide, square-ish and tall screens. |
| `cardAspect`   | `1.25`         | Card height ÷ width. Pictures are cropped to fit.           |
| `idleSpeed`    | `0.06`         | Radians per second it turns on its own (0 = still).         |
| `direction`    | `1`            | `-1` turns the other way (idle and scroll).                 |
| `scrollSpin`   | `0.0012`       | How much scrolling the page spins it (0 = off).             |
| `inertia`      | `true`         | Keep spinning after a throw.                                |
| `onFront`      |                | Called with the index of the card that comes to the front.  |
| `webgl`        | `true`         | `false` forces the plain row of cards.                      |

## How it works

- **One draw call.** All the cards are one `InstancedMesh` of a plane with 32 columns. The vertex shader turns each column's x into an angle round the cylinder (`rotation + slot × slotAngle + x × cardAngle`), so the cards really are curved, not flat panels turned to face you. The camera sits at the centre.
- **Pictures** come from one texture atlas (shared `createImageAtlas`). Until a picture loads, its card is a plain rounded shape.
- **Filling the circle.** The number of slots is worked out from the screen shape, then rounded to whole sets of cards, so six cards become 12 or 18 slots with no seam. The lens is then fitted so the right number of cards fit across.
- **Rounded corners and the focus ring** are a distance field in the fragment shader. Cards facing away from you are darker, which sells the depth. Spinning fast, they lean a little into the turn.
- **Drag** is GSAP `Draggable` with `InertiaPlugin` on an invisible proxy, scaled so dragging one card's width turns it by one card. A click (not a drag, and not a press to stop a spin) casts a ray from the centre onto the cylinder to find the card under the pointer, then clicks its real link.
- The links are real `<a>` elements in the HTML, in a list that's hidden when the cylinder is drawn. The canvas gives its WebGL context back when the carousel is far off screen (shared `createGLView`), and stops drawing when nothing moves.

## Behaviour

- **Touch:** a sideways swipe spins it; up and down still scrolls the page.
- **Keyboard:** Tab through the cards; each one turns to the front with an orange ring. Enter opens it. While a card has focus, it doesn't turn on its own.
- **Reduced motion:** it doesn't turn on its own or with scrolling, and focusing a card jumps to it. Dragging still works, without the throw.
- **No WebGL / no JS:** a row of cards that scrolls sideways and snaps.
