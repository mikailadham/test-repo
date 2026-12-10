# 11 · Liquid cursor reveal

Two pictures, one on top of the other. Move over them and the one underneath shows through a liquid trail that follows the cursor and closes up behind it. After the helmet reveal on landonorris.com (OFF+BRAND). The demo uses our own skyline and its blueprint, drawn to line up exactly.

## Use it

```astro
---
import LiquidReveal from '../components/liquid-cursor-reveal/LiquidReveal';
// cover / hidden: { src, alt, width, height }, ideally the same size and framing
---

<LiquidReveal client:visible cover={city} hidden={blueprint} />
<LiquidReveal client:visible cover={a} hidden={b} radius={0.24} wobble={1} rim="#ff5c39" />
```

## Props

| Prop         | Default                    | What it does                                                  |
| ------------ | -------------------------- | ------------------------------------------------------------- |
| `cover`      | (required)                 | The picture you see.                                          |
| `hidden`     | (required)                 | The one the cursor reveals.                                   |
| `radius`     | `0.21`                     | Brush size, as a share of the height. Fast moves paint wider. |
| `close`      | `1.1`                      | Seconds for the trail to close up.                            |
| `wobble`     | `0.6`                      | How liquid the edge is (0 = a clean blob).                    |
| `lens`       | `0.5`                      | How much the hidden picture bends at the edge.                |
| `rim`        | none                       | A ring of colour along the edge, e.g. `#ff5c39`.              |
| `swapLabels` | `Show the other picture` … | Text on the swap button.                                      |
| `caption`    |                            | A line in the bottom-left corner.                             |
| `webgl`      | `true`                     | `false` forces the CSS version.                               |

## How it works

- **The trail** is a 256 × 256 texture, drawn back and forth between two render targets. Every frame it fades, spreads a little into its neighbours (so nearby blobs run together like a liquid), and the brush paints a capsule from the last cursor position to this one, so fast moves leave no gaps.
- **The edge**: the display shader adds moving noise to the trail value, then cuts it with a narrow `smoothstep` around 0.5. The noise is what makes it liquid instead of a soft circle.
- **The lens**: the slope of the trail points across the edge; the hidden picture is shifted along it, so it bends near the rim.
- When nothing has moved for a while, the trail is cleared and the plain cover drawn once; the canvas then stops drawing.
- Both pictures are real `<img>` elements in the HTML. The canvas draws over them, and gives its WebGL context back when the element is far off screen (shared `createGLView`).

## Behaviour

- **Touch:** dragging reveals; a tap (or click) leaves a splash that closes.
- **Keyboard / reduced motion:** the button swaps the two pictures with a fade. With reduced motion that's all there is: nothing follows the cursor.
- **No WebGL:** a CSS mask, a soft circle that follows the pointer and shrinks when it stops.
- **No JS:** the cover picture.
