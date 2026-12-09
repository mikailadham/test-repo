# 07 · Grid collage

Images start as a messy collage (overlapping, tilted) and snap into a clean grid as you scroll, or with a button. Click an image to open it full screen.

## Use it

```astro
---
import GridCollage from '../components/grid-collage/GridCollage';
import { getImage } from 'astro:assets';
// images: { src, full?, width, height, alt }[]
---

<GridCollage client:visible images={images} mode="scroll" />
<GridCollage client:visible images={images} mode="toggle" />
```

## Props

| Prop                 | Default    | What it does                                                        |
| -------------------- | ---------- | ------------------------------------------------------------------- |
| `images`             | (required) | `{ src, full?, width, height, alt }[]`. `full` is used full screen. |
| `mode`               | `scroll`   | `scroll` or `toggle`.                                               |
| `start`              | `collage`  | Toggle mode's starting layout.                                      |
| `cols` / `colsSmall` | `4` / `3`  | Columns on desktop / below 700px.                                   |
| `scrollLength`       | `260`      | Scroll mode: section height in viewport heights.                    |
| `spread`             | `0.55`     | How far the collage spreads (0–1).                                  |
| `rotation`           | `14`       | Largest tilt in degrees.                                            |
| `seed`               | `3`        | Change for a different arrangement.                                 |
| `expandOnClick`      | `true`     | Click to open full screen.                                          |

## How it works

- The DOM is always the grid. The collage is a transform on each tile, stored as a **percentage of the tile's size**, so it survives resizing without measuring anything. It's only rebuilt when the column count changes.
- One GSAP timeline goes collage → grid. Scroll mode scrubs it with ScrollTrigger; toggle mode plays it forward or back.
- Scroll mode uses `position: sticky` instead of ScrollTrigger pinning. Pinning wraps the element in a new div, which breaks React when the island unmounts.
- Full screen uses GSAP Flip: the image flies from its tile (tilt included) to the centre, then back.

## Behaviour

- **Reduced motion:** scroll mode shows the plain grid. Toggle mode switches instantly. Full screen opens without animation.
- **Keyboard:** each image is a button. Escape closes full screen and focus returns to the image.
- **No JS:** the images show as a plain grid.
- **Page scroll** is locked while an image is open.
