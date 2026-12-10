# 13 · Object click momentum

A box of glossy 3D objects that behave like real things. Move through them and they get shoved aside; click and they're knocked flying, their colours change, and they drift back together (or, with gravity down, tumble back into a pile). After the objects on lusion.co (Lusion). The shapes, colours and physics here are our own.

## Use it

```astro
---
import ObjectMomentum from '../components/click-momentum/ObjectMomentum';
---

<ObjectMomentum client:visible />
<ObjectMomentum client:visible gravity="down" shapes={['jack']} count={40} knock={1.3} />
```

Set the height with `--om-height` on `.om` (default `min(80svh, 46rem)`).

## Props

| Prop          | Default                       | What it does                                             |
| ------------- | ----------------------------- | -------------------------------------------------------- |
| `count`       | `60`                          | How many objects.                                        |
| `shapes`      | `['jack', 'cube', 'capsule']` | Mixed evenly. Also `sphere`.                             |
| `palettes`    | four sets of three            | Colour sets (CSS colours); each click moves to the next. |
| `gravity`     | `center`                      | `center`: a floating cluster. `down`: a pile in a box.   |
| `knock`       | `1`                           | How hard a click hits.                                   |
| `label`       | (a description)               | What it is, for screen readers.                          |
| `buttonLabel` | `Knock them about`            | The button that knocks them from the keyboard.           |
| `webgl`       | `true`                        | `false` forces the 2D version.                           |

## How it works

- **Shapes** are built in code: a jack is three capsules and a ball merged into one geometry; the cube is a `RoundedBoxGeometry`. Each shape is one `InstancedMesh`, so 60 objects are three draw calls. They're lit by Three's `RoomEnvironment` (through `PMREMGenerator`) with a clear-coated `MeshPhysicalMaterial`, which gives the glossy look without any image files. Colours are per instance.
- **Physics, our own, about 100 lines.** Each object is one sphere for collisions. Every frame runs three substeps: a spring toward the middle (or gravity), drag, then every pair is pushed apart and bounced (restitution 0.35). The glancing part of a real hit sets them spinning. Speed is capped well under one radius per substep, so nothing passes through anything. 60 objects is 1,770 pairs, which is cheap. No physics library was needed.
- **The cursor** is an invisible ball that pushes without being pushed, and passes on its own speed. **A click** pushes every object away from the point, harder the closer it is, spins them, and fades to the next palette.
- **Sleeping:** once everything is nearly still (and the cursor isn't moving), the simulation and the drawing stop until something wakes them. Extra drag at low speed lets a pile actually come to rest. Off screen, nothing runs (shared `createGLView`).
- The starting arrangement is simulated before the first frame, so it never starts as an explosion.

## Behaviour

- **Touch:** drag sideways to push (up and down still scrolls the page); tap to knock.
- **Keyboard:** the button knocks them from the middle and changes the colours.
- **Reduced motion:** the objects sit still; a click or the button only changes the colours.
- **No WebGL:** the same physics drawn as shaded balls on a 2D canvas.
- **No JS:** the box and its description.
