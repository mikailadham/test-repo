# 02 · Liquid distortion

An image that ripples like liquid where the cursor moves through it, with a little colour fringing, then settles back to the exact original. On touch, a tap sends out a ripple.

## Use it

```astro
---
import LiquidDistortion from '../components/liquid-distortion/LiquidDistortion';
import { getImage } from 'astro:assets';
import hero from '../assets/hero.jpg';
const img = await getImage({ src: hero, width: 1600, format: 'webp' });
---

<LiquidDistortion client:visible image={{ src: img.src, alt: '…', width: 1600, height: 1000 }} />
<LiquidDistortion client:visible image={cover} trigger="scroll" rgbSplit={1} style={{ aspectRatio: '1' }} />
```

The element takes the image's shape unless you give it one (`aspect-ratio` or a height); the image then fills it like `object-fit: cover`. Anything passed as children (a caption) sits on top of the effect.

## Props

| Prop          | Default    | What it does                                                                                           |
| ------------- | ---------- | ------------------------------------------------------------------------------------------------------ |
| `image`       | (required) | `{ src, alt, width, height }`                                                                          |
| `strength`    | `0.1`      | How far the image can be pushed, as a share of its size.                                               |
| `radius`      | `0.28`     | Size of the cursor's brush, as a share of the image height.                                            |
| `settle`      | `1.4`      | Seconds the liquid takes to settle once the cursor stops.                                              |
| `frequency`   | `2.5`      | Size of the ripples in the liquid. Higher means smaller, busier ripples.                               |
| `rgbSplit`    | `0.5`      | Colour fringing where the image moves. `0` for none.                                                   |
| `trigger`     | `hover`    | The cursor always stirs it. `always` adds a slow invisible brush; `scroll` wobbles it while scrolling. |
| `ripple`      | `true`     | A ripple spreads from every tap or click.                                                              |
| `webgl`       | `true`     | `false` forces the SVG version.                                                                        |
| `maxDpr`      | `2`        | Highest pixel density to render at.                                                                    |
| `crossOrigin` | none       | Set to `anonymous` for images on another domain (see limits).                                          |
| `loading`     | `lazy`     | Passed to the `<img>`.                                                                                 |

## How it works

- **WebGL (Three.js).** Two shader passes on a single full-screen triangle:
  1. A 128 × 128 _flow map_ remembers which way the liquid moves. Each frame it fades a little, and the cursor paints its velocity into it (only while moving, so a cursor that stops lets the liquid settle on its own). Velocity is measured relative to the image, so scrolling under a still cursor stirs it too.
  2. The image is drawn with its pixels pushed along the flow, plus simplex-noise wobble where it's stirred, plus tap ripples. Red and blue are sampled a little apart along the push for the colour fringe.
- **Exact rest state.** Tiny leftovers in the flow map are ignored, and once everything has settled the flow map is cleared and the plain image is drawn once. The test checks the settled frame is pixel-identical to the untouched one.
- **No idle work.** It only draws while something is moving; a canvas you don't redraw keeps its last frame. `data-active` is on the element while it's drawing.
- **Canvas.** Each instance has its own canvas inside its element, so it scrolls with the page and can't drift out of line (even with native touch scrolling). The WebGL context is created when the element comes within a screen height of the viewport and freed when it leaves that range. That keeps the number of live contexts low, well under the browser's limit of about 16. See `src/lib/gl/view.ts`.
- **SVG fallback.** Without WebGL, an SVG `feTurbulence` + `feDisplacementMap` filter is applied to the `<img>` while hovered or tapped, with its noise drifting. It's simpler (no cursor trail, no colour split) and is only switched on while in use, because SVG filters are slow to repaint.

## Behaviour

- **Reduced motion:** the plain image. Nothing moves.
- **No JS / load failure:** the plain image.
- **No WebGL, or the context is lost twice:** the SVG version.
- **Screen readers:** the `<img>` and its `alt` stay in the page. The canvas is `aria-hidden`.
- `data-tier` on the element says which version is running: `webgl`, `svg` or `static`.

## Known limits

- Images on another domain (a CDN) need `crossOrigin="anonymous"` and CORS headers from that server, or WebGL can't read them. In that case the WebGL setup fails, and the component falls back to the SVG version. Astro's own images are same-origin, so they're fine.
- Images should be opaque: the canvas covers the `<img>`, and transparent areas would show it through.
- Three.js adds about 130 kB gzipped, loaded only on pages that use a WebGL component.
