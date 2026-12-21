# 45 · Video ribbon

A short video plays along a long ribbon that curves and twists through 3D space. Scrolling makes the video flow along it and the ribbon twist further; the pointer bends it a little where it passes; a sheen of light rolls over each twist. It plays only while on screen. Variants: a hero ribbon flowing behind a headline; a film strip curling down the page with several frames and sprocket holes; a ring wrapping round a heading like a ticker, front half over the words and back half behind; a thin divider ribbon that only moves when you scroll.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import VideoRibbon from '../components/video-ribbon/VideoRibbon';
const reel = {
  webm: '/media/video-ribbon/reel.webm',
  mp4: '/media/video-ribbon/reel.mp4',
  poster: '/media/video-ribbon/poster.webp',
  width: 1600,
  height: 400,
};
---

<VideoRibbon client:visible video={reel} dim={0.88}>
  <h1>Stories that move like water.</h1>
</VideoRibbon>
<VideoRibbon client:visible video={reel} shape="film" width={0.3} twist={0.7} />
<VideoRibbon client:visible video={reel} shape="ring" width={0.13} twist={0.25} scrollTwist={0} target=".copy">
  <div class="copy">
    <h2>Now showing</h2>
  </div>
</VideoRibbon>
```

The element's height is `--vr-height` (default `min(86svh, 50rem)`). Any video works: a wide strip (about 4 : 1) suits the ribbon best, and one that tiles left to right flows without a seam. Without React, `mount(el, options)` from `video-ribbon.ts` works on the same markup and returns `{ tier, setPlaying(on), destroy }`.

## Props

| Prop          | Default    | What it does                                                                                            |
| ------------- | ---------- | ------------------------------------------------------------------------------------------------------- |
| `video`       | (required) | `{ mp4, webm?, poster, width, height }`. The WebM is offered first when given.                          |
| `shape`       | `wave`     | `wave` (across the element), `film` (a strip curling down it, with frames) or `ring` (round a heading). |
| `width`       | `0.2`      | Ribbon width as a share of the element's height (of its width on narrow screens).                       |
| `twist`       | `1.2`      | How far it twists, in half-turns either way. 0 is flat.                                                 |
| `scrollTwist` | `1.5`      | Extra twist, in half-turns, by the time you've scrolled past it.                                        |
| `flow`        | `0.35`     | How fast the video flows along on its own, in ribbon widths per second (0: only when scrolled).         |
| `scrollFlow`  | `0.8`      | How far it flows per pixel scrolled (1: as fast as the page).                                           |
| `bend`        | `0.6`      | How much the pointer bends it (0–1).                                                                    |
| `cells`       | `4`        | Film only: how many frames the video is cut into; each frame on the strip shows the next part.          |
| `target`      | `h1, h2`   | Ring only: the element inside to wrap round (its text, not its box).                                    |
| `dim`         | `1`        | Brightness of the ribbon. Lower it a little behind text.                                                |
| `webgl`       | `true`     | `false` always uses the flat strip.                                                                     |
| `maxDpr`      | `2`        | Highest pixel density it renders at.                                                                    |

`children` are shown over the ribbon (or, for a ring, between its two halves); `className` and `style` go on the outer element.

## How it works

- **three.js**, through the site's `createGLView` (it holds a WebGL context only near the view and draws only while on screen). The ribbon is one long strip of 520 segments (1,042 points), rebuilt on the CPU each frame it changes: a centre line for the shape, a width direction that rotates round it by a travelling sine (the twist), and the pointer's bend added on top. The camera is set so one unit is one CSS pixel at the element's depth, so the ribbon is laid out in page sizes.
- **The video** is a `VideoTexture` (three.js updates it on each new video frame), repeated along the ribbon by its length ÷ width and shifted by the flow. Until the first frame arrives it shows the poster, so there is no blank moment.
- **Light:** a soft diffuse term and a sharp sheen (a Blinn highlight, power 48) on the strip's normal, so a bright line slides over each twist as it turns towards you; the back face is darker. The ends fade out (wave and film) and edges are antialiased in the shader.
- **Film:** the video is cut into `cells` frames, each drawn with a dark base and rounded sprocket holes cut out along both edges.
- **Ring:** a tilted loop round the target's text, passing under it at the front and over it at the back. One WebGL context draws it twice each frame: the back half into the canvas behind the heading, then the front half, copied into a 2D canvas above it. The ring turns clockwise as seen from the front, so the video reads the right way round.
- **Scroll:** how far the element has travelled through the view drives the extra twist; how fast the page moves drives extra flow and the sound. **Pointer:** points near the pointer bulge towards you and ease aside, smoothly to nothing a little way out; the bend eases in and springs back when the pointer leaves.
- **Playing:** the video is `muted`, `playsinline`, `loop`, `preload="none"`. It plays only while the element is on screen and the tab is visible, and the ribbon redraws only when something moved. The **Pause video** button stops the video and the ribbon's own flow; if the browser refuses to autoplay, the button reads **Play video**.
- **The video itself** is our own: a 10 s, 24 fps, 1600 × 400 loop made in code from the lab's hero artwork (`src/assets/demo/hero-ocean`, `-dunes`, `-landscape`, `-city`): the four scenes are blended into one panorama that pans one full width per loop, two serif words drift across at twice the speed, the colour warms and cools and a band of light sweeps through twice. It tiles seamlessly in both space and time. Frames were drawn with numpy and Pillow and encoded with ffmpeg: H.264 MP4 (CRF 27, 797 KB) and VP9 WebM (CRF 46, 428 KB), plus a WebP poster (31 KB), in `public/media/video-ribbon/`. No sound track.

## Behaviour

- **Reduced motion:** a still ribbon on the poster, shaped and lit as usual but not flowing, twisting with the scroll or bending. The video is paused; **Play video** starts it (the ribbon still doesn't move).
- **No WebGL:** a flat strip, gently rotated and skewed, playing the video behind the content (dimmed behind text; with sprocket edges for the film), drifting a little with the scroll. Same button.
- **No JS:** the flat strip with the poster, and the content.
- **Touch:** scrolling works as usual over it; a finger held on it bends it. Nothing depends on hover.
- **Keyboard and screen readers:** the canvases and the video are `aria-hidden`; the pause/play button is a real button. The headings are plain HTML.
- `destroy()` stops the frame loop, frees the WebGL context, geometry, material and textures, removes the front canvas, the listeners and the sound, pauses the video and hides the button.

## Sound

Off until the visitor taps the site's speaker button. A soft airy rush (`components/air-loop`, low-passed) rises with scroll speed, and a little with a fast pointer over the ribbon, opening up brighter the faster it goes; a fast flick of the page adds a whoosh (`components/whoosh-1` or `-2`). It stops when the ribbon leaves the screen. All are existing files in `public/sound/lib/`; nothing new.
