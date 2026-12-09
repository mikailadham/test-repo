# 04 · Record wall

A wall of record sleeves, one per project. Hover pulls the vinyl out of its sleeve and spins it, and the sleeve tilts toward the pointer. Clicking opens the project. Can also be a single draggable shelf.

> My reading of the name from the reel. Check it against the video.

## Use it

```astro
---
import RecordWall from '../components/record-wall/RecordWall';
// records: { cover: { src, width, height, alt }, title, subtitle?, href }[]
---

<RecordWall client:visible records={records} />
<RecordWall client:visible records={records} layout="row" />
```

## Props

| Prop        | Default    | What it does                                                       |
| ----------- | ---------- | ------------------------------------------------------------------ |
| `records`   | (required) | `{ cover, title, subtitle?, href }[]`                              |
| `layout`    | `wall`     | `wall` wraps into rows. `row` is one long shelf you drag sideways. |
| `pullOut`   | `0.5`      | How far the vinyl slides out (share of the sleeve's width).        |
| `spinSpeed` | `1.8`      | Seconds per turn.                                                  |
| `tilt`      | `10`       | Largest sleeve tilt in degrees. `0` turns it off.                  |
| `draggable` | for `row`  | Drag the shelf sideways with momentum.                             |

## How it works

- No WebGL. The vinyl is CSS gradients (grooves, label from the cover, a light sheen that stays still while the disc turns).
- GSAP slides the disc out, then spins it up and down smoothly. Only the active record animates.
- The vinyl slides left instead of right when it would go past the edge.
- The shelf uses GSAP Draggable with inertia. A drag never opens a link.

## Behaviour

- **Touch:** the first tap pulls the record out, the second opens it. Tapping elsewhere puts it back.
- **Keyboard:** focusing a record pulls it out. Enter opens it. On the shelf, focus moves the shelf so the record is in view.
- **Reduced motion:** the vinyl appears without sliding or spinning, no tilt.
- **No JS:** the shelf scrolls natively.

## Known limits

- With the keyboard on the shelf, the vinyl's direction is chosen before the shelf finishes moving, so it can slide toward the edge.
- The audio preview from the plan isn't built.
