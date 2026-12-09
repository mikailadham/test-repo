# 09 · Warped grid

An endless grid of images you drag (or throw) around. The middle bulges toward you like a lens, and the grid bends away while it moves. Click or tap an image to open it full screen.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import WarpedGrid from '../components/warped-grid/WarpedGrid';
// items: { src, full?, width, height, alt, title?, href? }[]
---

<WarpedGrid client:visible items={projects} label="Selected work" />
<WarpedGrid client:visible items={projects} lens={0} bend={0} style={{ '--wg-height': '60svh' }} />
```

`full` is a larger file for the full-screen view. With `href`, the full-screen view shows an “Open project” button.

## Props

| Prop       | Default      | What it does                                                               |
| ---------- | ------------ | -------------------------------------------------------------------------- |
| `items`    | (required)   | The images.                                                                |
| `label`    | `Image grid` | Name of the grid for screen readers.                                       |
| `columns`  | `8`          | Columns before the pattern repeats.                                        |
| `rows`     | `7`          | Rows before it repeats (raised if there are more images than cells).       |
| `tileSize` | `0.27`       | Tile width as a share of the grid's shorter side (kept within 110–340 px). |
| `gap`      | `0.12`       | Gap as a share of the tile width.                                          |
| `lens`     | `0.6`        | How much the middle bulges (0–1).                                          |
| `bend`     | `0.6`        | How much dragging bends the grid (0–1).                                    |
| `stagger`  | `true`       | Offset every other column by half a tile.                                  |
| `inertia`  | `true`       | Keep gliding after a throw.                                                |
| `maxDpr`   | `2`          | Highest pixel density to render at.                                        |

CSS custom properties on the element: `--wg-height` (default `min(80svh, 52rem)`), `--wg-accent` (focus ring), `--wg-placeholder` (tile colour before its image loads).

## How it works

- **Layout.** A repeating pattern of `columns × rows` cells. Each cell gets an image so no image touches itself, including across the seams, and all are used about equally. Only the cells on screen (plus a margin) are drawn, so the grid is endless and the cost doesn't grow as you drag.
- **WebGL (Three.js).** One instanced mesh per image (one draw call each). A subdivided plane per tile is pushed toward the camera in the vertex shader by a Gaussian of its distance from the centre (the lens, kept below the strength where it would fold over), and pushed away along the drag direction in proportion to drag speed (the bend). Rounded corners, edge shading and the keyboard focus ring are drawn in the fragment shader.
- **Drag.** GSAP Draggable (with InertiaPlugin for throws) moves an off-screen proxy; its x/y is the grid's offset.
- **Clicks.** The lens is inverted on the CPU to find which tile is under the pointer, so clicks land on what you see, not where the tile would be on a flat grid.
- **Images load lazily** when a cell using them first comes on screen, and fade in. Decoded images are kept, so a new WebGL context re-uploads them at once.
- **Full screen.** A DOM overlay grows from the tile's on-screen box to fit the window, swaps in the `full` file once loaded, and shrinks back on close. The tile is hidden while it's open.
- **Canvas** and context handling are shared with liquid distortion (`src/lib/gl/view.ts`): one canvas inside the element, context created near the screen and freed far from it.

## Behaviour

- **Keyboard:** the images are a list of links (hidden visually once WebGL runs). Tab moves through them; each one glides to the middle with an accent ring. Enter opens it. Escape closes and returns focus. Focus stays inside the open view.
- **Touch:** drag with one finger, tap to open.
- **Reduced motion:** no bend, no throw, and the full-screen view opens without animating. The lens stays, because it doesn't move.
- **No JS / no WebGL:** the list shows as a scrollable grid of images; without JS each links to its full image (or `href`). Without WebGL, clicking still opens the full-screen view.
- **Screen readers:** a named region with a short how-to, then the list of links with alt text.
- `data-gl` on the element: `ready`, `released` (far off screen) or `failed` (no WebGL).

## Known limits

- On touch screens the grid takes every drag, so the page can't be scrolled by swiping on it. Leave room above or below it to scroll past (the demo grid is 80% of the screen height), or use it as a whole page.
- All tiles are 4 : 5. Images of other shapes are cropped to fit, like `object-fit: cover`.
- Same CORS rule as liquid distortion for images on another domain.
