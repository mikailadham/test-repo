# 47 · Season swap

One illustrated scene (a small house, a tree, a fence, hills and sky, drawn in SVG) through spring, summer, autumn and winter. Changing season blends the sky, the light, the hills and the house, the tree goes from blossom to green to orange to bare, the flowers, leaf piles and snowman come and go, and each season's particles arrive: blossom petals drifting from the tree, haze, dust and fireflies on a summer evening, leaves tumbling down, and snow that falls and settles on the roof, the fence, the bushes and the ground (and melts again).

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import SeasonSwap from '../components/season-swap/SeasonSwap';
---

<!-- The scene with season tabs -->
<SeasonSwap client:visible />

<!-- A tall section: the year passes as you scroll -->
<SeasonSwap client:visible mode="scroll" />

<!-- A small card: hover or tap for the next season -->
<SeasonSwap client:visible mode="card" start="autumn" card={{ title: 'Hollow Lane', lines: { spring: { big: '14°', small: 'Blossom showers' }, … } }} />
```

## Props

| Prop        | Default             | What it does                                                                             |
| ----------- | ------------------- | ---------------------------------------------------------------------------------------- |
| `mode`      | `tabs`              | `tabs`, `scroll` (a section four screens tall, the year passes as it scrolls) or `card`. |
| `start`     | `spring`            | The season it opens on (tabs and card).                                                  |
| `duration`  | `1.6`               | Seconds for one season to change into another.                                           |
| `particles` | `1`                 | How many petals, leaves, flakes and fireflies (scaled down in a small card). `0` = none. |
| `settle`    | `5`                 | Seconds the snow takes to settle fully once winter arrives.                              |
| `captions`  | one per season      | A line per season: under the scene (tabs) or the chapters that pass over it (scroll).    |
| `card`      | none                | Card mode: `{ title, lines: { spring: { big, small }, … } }`.                            |
| `alt`       | a short description | The scene's accessible description.                                                      |

## How it works

- **Everything in the scene is coloured by CSS variables** (`--ss-sky-top`, `--ss-roof`, `--ss-leaf-a`, `--ss-blossom`, `--ss-snow`…, about forty). `seasons.ts` holds each season's values. The core blends any two sets of numbers and writes only the variables that changed, so a change mid-change just starts from where it is.
- **Snow settles**: white overlays on the hills and ground fade in, and white strokes along the roof, chimney, window sills, fence posts and branches get thicker as `--ss-snow` grows, a few seconds after winter starts. A snowman appears once it's deep enough.
- **Particles** are a 2D canvas over the SVG, drawn in the scene's own units with the same "slice" fit, so they line up at any size. Petals and leaves spawn in the tree's canopy (a few on the breeze from the left), sway, flip and come to rest on the ground line, then fade; snowflakes fall across the whole width. Particles of a season that's going fade out where they are.
- **Scroll mode** reads how far the section has scrolled each frame: each season holds for a while, then blends into the next, and the month and a year bar show where you are. The four chapters are real text that scrolls over the sticky scene.
- The loop runs while the scene is on screen (a card only while it's hovered or for a few seconds after a change, until the last particle has gone), with `data-running` on the root while it does.

## Behaviour

- **Tabs** are radio buttons: Tab into them, arrow keys change season. **Without JavaScript** they still work: CSS `:has()` picks the season's colours and caption (with no blending and no particles).
- **Card:** hover with a mouse or tap for the next season; it's a real button, so Enter and Space work, and the arrow keys step forward and back.
- **Reduced motion:** no particles, no drifting clouds or smoke; a change is a quick crossfade (0.25 s), snow is simply there in winter, and the scroll mode switches season at each quarter instead of blending.
- **No JS:** the scene in its first season, with the caption (tabs) or the chapters (scroll).

## Sound

Each season has its ambience, crossfading with the scene: birds in spring (`backgrounds/birds`); cicadas and crickets on the summer evening (`visualize/cicadas`, `backgrounds/crickets`); wind and dry rustling in autumn (`backgrounds/wind`, `backgrounds/grass-rustle`); a muffled, low-passed wind in winter (`visualize/wind-loop`). They play while the scene is mostly on screen (a card only while it's in use) and fade out when it leaves. Changing season gives a soft swish (`components/swish-1`–`3`).
