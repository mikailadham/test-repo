# 16 · 3D product flip

A 3D drinks can that travels beside the story as you scroll: it swaps sides with every step, turning over as it goes, lies down on its side, and ends facing you. The arrows spin it a full turn to another flavour, and the page takes on that flavour's colours. After the cans on manayerbamate.com (MANA). The drink here, Tidewell, is made up, and its label is drawn in code.

## Use it

```astro
---
import ProductFlip, { type Flavour } from '../components/product-flip/ProductFlip';
const flavours: Flavour[] = [
  { name: 'Yuzu & Ginger', color: '#f4c430', accent: '#ff6b35', ink: '#2b1d0e', background: '#f6e7b8' },
  // …
];
---

<ProductFlip client:visible={{ rootMargin: '400px' }} flavours={flavours} brand="Tidewell" tagline="Sparkling tea">
  <div class="pc-step">
    <div>
      <h2>Tea that went to the seaside.</h2>
      <p>…</p>
    </div>
  </div>
  <div class="pc-step">
    <div>
      <h2>Twelve hours, cold.</h2>
    </div>
  </div>
</ProductFlip>
```

Each child with class `pc-step` is one step of the story and gets about a screen of scrolling. The text alternates sides and the can takes the other side. (The class has to be on the children themselves: Astro hands an island its children as one piece of HTML.)

## Props

| Prop        | Default         | What it does                                                                                                |
| ----------- | --------------- | ----------------------------------------------------------------------------------------------------------- |
| `flavours`  | (required)      | `{ name, note?, color, accent, ink, background }`: label colours and the page colours.                      |
| `brand`     | `Tidewell`      | The wordmark on the label.                                                                                  |
| `tagline`   | `Sparkling tea` | The small line on the label.                                                                                |
| `keyframes` | swaps and flips | One `{ x, y, rotX, rotY, rotZ, scale }` per step. Turns add up, so `rotY` going from 0 to π is a half flip. |
| `webgl`     | `true`          | `false` forces the flat picture.                                                                            |

## How it works

- **The can** is built in code: the metal ends are `LatheGeometry` turned from an outline (the domed bottom, the neck and the rim), the body is an open cylinder carrying the label, and the tab is a flat rounded box. Metal and label are lit by Three's `RoomEnvironment` for reflections without image files. The label is clear-coated.
- **The label** is drawn on a 2048 × 1024 canvas (`label.ts`): wordmark, sun, flavour name, the brand running up the sides, small print and a barcode on the back. It wraps all the way round, with its middle at the front. It uses the page's own fonts, and is redrawn once they've loaded. Anisotropic filtering keeps it sharp at an angle.
- **The story:** scroll progress through the section picks two neighbouring keyframes and blends them. The can holds still around each step (the middle 70 % of the way between steps does the moving), and the blend is eased. Rotations add up, so each step can flip it half or fully round.
- **Flavours:** a full turn over 1.1 s. The label is redrawn at the halfway point, when it's spinning fastest, so you never see it swap. The section's background and text colours change with a CSS transition.
- On tall screens the can stays in the middle, above the text, smaller, and never lies all the way down. The step text gets a tinted backing there.

## Behaviour

- **Keyboard:** the arrows are buttons; with one focused, ← and → also change flavour. The flavour name is announced (`aria-live`).
- **Reduced motion:** the can stays still in its first pose. Scrolling changes only the copy; the arrows change the label and colours at once.
- **No WebGL:** a flat picture of the front of the can on a 2D canvas, which still changes with the flavour.
- **No JS:** the story text on the first flavour's colours.
