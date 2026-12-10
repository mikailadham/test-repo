# 17 · Hyperspace tunnel

At the very bottom of a page you fall into a tunnel lined with every project. Scrolling flies you down it, faster and faster, with the pictures blurring and light streaking past, until you come out into the light at the end, where a slowly turning object and your closing message wait. Scroll back up to fly back out. After the end of joshpuckett.me (Josh Puckett). The demo uses our own artwork and a made-up studio.

## Use it

```astro
---
import HyperspaceTunnel from '../components/hyperspace-tunnel/HyperspaceTunnel';
// projects: { src, width, height, alt, title, href }[]
---

<HyperspaceTunnel client:visible={{ rootMargin: '600px' }} projects={projects}>
  <h2>That's everything.</h2>
  <a href="/contact">Say hello</a>
</HyperspaceTunnel>
```

Mount it a little before it scrolls into view (`rootMargin`): it changes from a grid to a tall scroll track when it starts.

Colours are CSS custom properties on `.ht`: `--ht-bg` (the tunnel), `--ht-light` (what you come out into), `--ht-ink` (text at the end), `--ht-accent` and `--ht-shade` (the object), `--ht-streak`. `--ht-length` is how far you scroll from start to end (default `700svh`).

## Props

| Prop         | Default            | What it does                                                              |
| ------------ | ------------------ | ------------------------------------------------------------------------- |
| `projects`   | (required)         | The pictures on the walls (each also a real link).                        |
| `children`   |                    | What's at the end: a heading, a link.                                     |
| `label`      | `All projects`     | Name of the section for screen readers.                                   |
| `hint`       | `Keep scrolling ↓` | Shown at the start, fades as you go.                                      |
| `rings`      | `24`               | Rings of tiles down the tunnel.                                           |
| `perRing`    | `8`                | Tiles round each ring (24 × 8 = 192 tiles).                               |
| `twist`      | `0.2`              | Radians each ring is turned from the last, so the tiles spiral.           |
| `speedCurve` | `2.4`              | How hard it speeds up. 1 is steady; higher starts slower and ends faster. |
| `streaks`    | `320`              | Light streaks (0 = none).                                                 |
| `endObject`  | `true`             | The turning object in the light.                                          |
| `webgl`      | `true`             | `false` forces the grid.                                                  |

## How it works

- **A sticky stage in a tall track.** The section is `--ht-length` tall; the stage inside sticks to the screen, and the scroll position through the track (0 to 1) is turned into the camera's distance down the tunnel.
- **The speed curve.** For the first 86 % of the scroll, distance is `progress ^ speedCurve`, so every screen of scrolling takes you further than the last. The rest eases out into the light, so you arrive gently.
- **Tiles**: one `InstancedMesh`; each instance has an angle and a depth, and the vertex shader bends the plane round the tunnel wall. Pictures come from one atlas (shared `createImageAtlas`). The tops of the pictures point down the tunnel.
- **Speed you can see**: the fragment shader averages several samples along the tunnel for a motion blur that grows with speed. Streaks are thin quads that stretch and brighten with speed, and loop back to the far end once passed. Fog fades the far end into the background.
- **The light at the end** is a disc that glows brighter as you approach and fills the screen just before you pass through it; at that moment the HTML `.ht-light` behind the canvas switches on, so after it there's just the light, the object and your message.
- The canvas gives its WebGL context back when the section is far off screen (shared `createGLView`), and draws only while moving (and while the object is in view).

## Behaviour

- **Keyboard:** the project links are real links; a focused one shows as a label at the bottom. Tabbing into the message at the end jumps you to the end.
- **Mouse:** the pointer turns your head a little.
- **Reduced motion:** no tunnel. A grid of the projects, then the end, as normal content.
- **No WebGL / no JS:** the same grid and end.
