# 03 · Particle morph

Thousands of particles form a word, a 3D shape or an image, fly apart and re-form as the next one. The cursor pushes them aside as it passes.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import ParticleMorph from '../components/particle-morph/ParticleMorph';
---

<ParticleMorph
  client:visible
  label="Particles forming words and shapes"
  autoplay={3.5}
  shapes={[
    { type: 'text', text: 'Hello', color: ['#ff5c39', '#ffd8a8'] },
    { type: 'model', model: 'torusKnot', label: 'Knot' },
    { type: 'image', src: cover.src, label: 'Cover no. 1' },
  ]}
/>
```

## Shapes

| Type    | Fields                                                                              | Notes                                                                                                   |
| ------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `text`  | `text`, `label?`, `font?`, `color?`                                                 | Drawn on a canvas and sampled. `font` is a CSS font family (default Instrument Serif). Keep it short.   |
| `image` | `src`, `label`, `color?`                                                            | Brighter areas get more particles; brightness also lifts them toward you a little. Same-origin or CORS. |
| `model` | `model`: `torusKnot`, `sphere`, `torus`, `icosahedron` or `wave`; `label`, `color?` | Points spread evenly over the surface. Slowly turns while idle.                                         |

`color` is one CSS colour, a pair `[bottom, top]` for a gradient, or `'image'` (an image's own colours, the default for images). The label is what the button and the “Now showing” line say.

## Props

| Prop       | Default     | What it does                                                                                               |
| ---------- | ----------- | ---------------------------------------------------------------------------------------------------------- |
| `shapes`   | (required)  | The shapes, in order.                                                                                      |
| `label`    | `Particles` | Name of the whole figure for screen readers.                                                               |
| `count`    | `0`         | Number of particles. `0` picks for the device: 36,000, or 12,000 on phones.                                |
| `duration` | `2`         | Seconds for one morph.                                                                                     |
| `autoplay` | `0`         | Seconds between shapes when it plays by itself. `0` = only on click. Stops for good after the first click. |
| `size`     | `0.016`     | Particle size (the shapes are about 3.4 units wide).                                                       |
| `swirl`    | `0.6`       | How far particles fly out mid-morph (0–1).                                                                 |
| `repel`    | `0.5`       | How strongly the cursor pushes particles away (0–1).                                                       |
| `float`    | `true`      | Particles drift and the shape sways while idle (keeps a frame loop running while on screen).               |
| `maxDpr`   | `2`         | Highest pixel density to render at.                                                                        |

CSS custom properties: `--pm-height` (default `min(70svh, 40rem)`). The background is transparent, so put it on something dark; the particles are added together (additive blending), which glows on dark and washes out on light.

## How it works

- **Sampling.** Every shape becomes the same number of points. Text and images are drawn to a canvas and sampled by pixel (alpha for text, brightness for images). 3D shapes use Three.js's `MeshSurfaceSampler`. Points are centred and scaled to fit the same box. The first shape is sampled at once; the rest when the browser is idle, so the first frame isn't held up.
- **One draw call.** A single `Points` object. Each particle has a start position, an end position, a start and end colour and four random numbers. A morph only changes one uniform (`uProgress`, tweened by GSAP); everything else happens in the vertex shader.
- **The morph.** Each particle starts a little after the one to its left (with randomness), eases between its two positions, and is pushed out and around (the swirl) by `sin(t·π)`, so it's furthest out halfway. At the end, the end positions become the new start positions.
- **Cursor.** The pointer is turned into a point on the shape's plane, and particles near it are pushed away with a Gaussian falloff.
- **Clicks during a morph** are queued: it finishes, then goes to the last one asked for.
- **Canvas** and context handling are shared with liquid distortion (`src/lib/gl/view.ts`): one canvas inside the element, created near the screen and freed far from it, drawn only while visible.

## Behaviour

- **Keyboard and screen readers:** the shapes are a group of buttons (`aria-pressed` on the current one) and the “Now showing” line says what's shown. The canvas is hidden from screen readers.
- **Autoplay** runs only while the figure is on screen, and stops once someone picks a shape.
- **Reduced motion:** shapes switch instantly, with no swirl, drift or sway. Autoplay still changes shapes (without motion).
- **No WebGL:** a 2D canvas draws the current shape as dots, and the buttons still switch it.
- **No JS:** the buttons show disabled and the label shows the first shape.
- `data-shape` (current index), `data-morphing` (while moving) and `data-gl` (`ready`, `released`, `failed`) on the element.

## Known limits

- Particle count is the main cost. 36,000 is smooth on a laptop's integrated GPU; lower `count` if you put several on one page.
- Long text gets thin, because the same number of particles is spread over more letters. One or two short words work best.
- The 3D shapes are built in. To add your own model, sample its mesh with `MeshSurfaceSampler` the same way `shapes.ts` does for the built-in ones.
