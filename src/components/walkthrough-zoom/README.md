# 10 · Walkthrough zoom

Scenes inside scenes. Each one holds a small window with the next scene in it; scrolling zooms through the window until the next scene fills the screen, and its window leads on to the one after.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import WalkthroughZoom from '../components/walkthrough-zoom/WalkthroughZoom';
// scenes: { title, kicker?, text?, image: { src, alt, width, height }, href?, linkText?, zoomAt? }[]
---

<WalkthroughZoom client:visible scenes={rooms} label="Studio tour" />
<WalkthroughZoom client:visible scenes={rooms} windowSize={0.4} snap={false} style={{ '--wz-step': '70svh' }} />
```

`zoomAt` is where the next scene's window sits in this one: its centre, as `[x%, y%]` from the top left (default `[50, 50]`). It's kept inside the scene. Keep it clear of the text, which sits bottom left.

## Props

| Prop           | Default             | What it does                                                                                 |
| -------------- | ------------------- | -------------------------------------------------------------------------------------------- |
| `scenes`       | (required)          | The scenes, in order.                                                                        |
| `label`        | `Walkthrough`       | Name of the section for screen readers.                                                      |
| `headingLevel` | `2`                 | Heading level of the scene titles (`2`, `3` or `4`).                                         |
| `hint`         | `Scroll to walk in` | Text in the top corner, gone once you start scrolling.                                       |
| `windowSize`   | `0.3`               | Size of each window as a share of the screen (0.15–0.6). Smaller is a deeper zoom per scene. |
| `radius`       | `18`                | Corner radius of a window, in pixels. Goes square as it fills the screen.                    |
| `snap`         | `true`              | After scrolling stops between two scenes, glide to one of them.                              |

CSS custom properties on the element: `--wz-step` (scroll distance per scene, default `100svh`), `--wz-accent` (progress bar).

## How it works

- **Layout.** The section is as tall as the walk (`100svh` plus one step per scene) and the stage inside it is `position: sticky`, so the page keeps its normal scroll and the stage lets go at the end. No pinning.
- **One number.** ScrollTrigger turns the scroll position into progress `p` from 0 to the last scene. Everything is placed from `p`; there's no timeline.
- **The zoom.** Between scene k and k + 1 the view scales by `1 / windowSize` around the one point that doesn't move (the window's centre divided by `1 − windowSize`). Scaling exponentially around that point makes the speed feel even all the way and lands the window exactly on the screen. Every other scene is placed relative to scene k, so windows inside windows line up at any depth. The maths is in `zoom-math.ts`.
- **DOM only.** Each scene is an element moved with `transform` (translate in %, so no measuring). Scenes behind the current one are covered, so they're hidden. Only values that changed are written each frame.
- **Details.** A window's corners, shadow and thin edge are drawn at a constant size on screen (divided by the scene's scale) and fade out as it fills the screen. The scene you're leaving darkens as its window closes in. Text shows only around its own scene.
- **First frame on the server.** The wrapper renders the starting positions into CSS variables, and the CSS sets up the sticky stage from the first paint (`@media (scripting: enabled)`), so nothing jumps when the script arrives.
- **Snap.** 160 ms after scrolling stops (and only once a finger has lifted), it glides to the scene you were heading for. It goes back only if you barely moved. Uses Lenis's `scrollTo` so it doesn't fight smooth scrolling.

## Behaviour

- **Keyboard:** the page scrolls as usual (Space, Page Down, arrows), and the snap rounds to a scene. Tabbing to a link in another scene walks to that scene.
- **Click** a window to walk into it.
- **Screen readers:** a named section with an ordered list of scenes (image alt text, title, text, link). All text stays readable whatever's on screen; the counter and progress bar are hidden from them.
- **Reduced motion / no JS / script failed:** the same scenes as a plain stacked list of images with their text. The page is no taller than the list.
- `data-scene` (current index) on the element, and `data-current` on the current scene. `data-static` when it shows the plain list.

## Known limits

- Images are scaled up about 3× as you zoom past them (they also darken then). For sharp edges at that moment, use images about 1.5× the screen width.
- Scroll-driven, so a very fast flick crosses several scenes at once (the snap then settles on the nearest one ahead).
- Every scene is the screen's shape, so a window is the screen's shape too (tall on a phone).
- Tested in Chromium (desktop and phone sizes). Check smoothness on a real phone; each scene is a large layer.
