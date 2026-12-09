# 01 · Dot matrix reveal

An image or headline appears as a grid of dots that grow in a wave (bigger where the picture is brighter), then resolve into the real image or text. Or stay as dots, for an LED-sign look.

## Use it

```astro
---
import DotMatrixReveal from '../components/dot-matrix-reveal/DotMatrixReveal';
import { getImage } from 'astro:assets';
import hero from '../assets/hero.jpg';
const img = await getImage({ src: hero, width: 1600, format: 'webp' });
---

<DotMatrixReveal client:visible image={{ src: img.src, alt: '…', width: 1600, height: 1000 }} />
<DotMatrixReveal client:visible text="Open for work" as="h2" shape="square" keepDots />
```

## Props

| Prop              | Default        | What it does                                                         |
| ----------------- | -------------- | -------------------------------------------------------------------- |
| `image` or `text` | (one required) | The source. `as` sets the text tag.                                  |
| `cell`            | `10`           | Grid cell size in px. Smaller means more dots.                       |
| `shape`           | `circle`       | `circle` or `square`.                                                |
| `color`           | `image`        | `image` uses the picture's colours; any CSS colour gives one colour. |
| `origin`          | `[0.5, 0.5]`   | Where the wave starts, `[0, 0]` top left to `[1, 1]` bottom right.   |
| `spread`          | `0.55`         | How long the wave takes to cross (0–0.8).                            |
| `jitter`          | `0.1`          | Random variation per dot (0–0.2).                                    |
| `duration`        | `1.8`          | Seconds.                                                             |
| `keepDots`        | `false`        | Stay as dots.                                                        |
| `minDot`          | `0.12`         | Smallest dot, so dark areas still show a faint grid.                 |
| `invert`          | `false`        | Bigger dots for darker areas (light backgrounds).                    |
| `trigger`         | `view`         | `view`, `load` or `manual`.                                          |
| `showReplay`      | `false`        | Show a Replay button.                                                |

## How it works

- Canvas 2D. The source is drawn once at the element's size, then shrunk to one pixel per cell, so the browser averages each cell's colour and brightness.
- For text, each word is drawn where the browser laid it out (read with a DOM `Range`), so line breaks match exactly.
- Dots are grouped by colour (16 levels per channel), so each frame does one fill per colour instead of one per dot. A 1184 × 740 image at the default cell size is about 8,800 dots.
- The canvas is sized to the element at up to 2× pixel density, and re-sampled on resize.

## Behaviour

- **Reduced motion:** shows the image or text right away (or the finished dots with `keepDots`).
- **No JS / load failure:** shows the image or text.
- **Screen readers:** the image's `alt` and the real text stay in the DOM. The canvas is `aria-hidden`.

## Known limits

- Images must be same-origin or served with CORS, because the canvas reads their pixels. Astro's own images are fine.
- Very small text gives too few dots to read. Meant for headlines.
