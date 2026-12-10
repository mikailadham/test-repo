# 14 · Particle disintegration

A 3D object breaks apart as you scroll: a glowing edge eats across it, and every piece that comes away is a speck of dust that drifts off on the wind. Halfway down, the dust gathers into a second object. Scroll back up and it all goes back together, exactly. After the dissolving scenes on igloo.inc (Abeto and Bureaux). The objects here are built in code, so the demo has no model files.

## Use it

```astro
---
import Disintegrate from '../components/particle-disintegration/Disintegrate';
---

<Disintegrate client:visible={{ rootMargin: '400px' }} shape="knot" next="sphere">
  <div class="pd-step">
    <div>
      <h2>Whole</h2>
      <p>…</p>
    </div>
  </div>
  <div class="pd-step">
    <div>
      <h2>Breaking</h2>
      <p>…</p>
    </div>
  </div>
  <div class="pd-step">
    <div>
      <h2>Something new</h2>
    </div>
  </div>
</Disintegrate>
```

Each child with class `pd-step` gets about a screen of scrolling; the object sticks to the screen beside them (above them on tall screens). The class has to be on the children themselves, because Astro hands an island its children as one piece of HTML.

Colours: `--pd-color` (the object), `--pd-edge` (the breaking edge and fresh sparks), `--pd-dust`.

## Props

| Prop        | Default  | What it does                                                         |
| ----------- | -------- | -------------------------------------------------------------------- |
| `shape`     | `knot`   | The object you start with: `knot`, `sphere`, `torus` or `box`.       |
| `next`      | `sphere` | What the dust re-forms as. `null`: it just blows away.               |
| `direction` | `up`     | The side that breaks first: `up`, `down`, `left`, `right`, or `out`. |
| `dust`      | `18000`  | Particles (60 % of that on small screens).                           |
| `webgl`     | `true`   | `false` forces the plain text.                                       |

## How it works

- **One number per point.** Every point on the object gets a "breaking moment" between 0 and 1: 3D simplex noise, mixed half and half with how far the point is along the break direction. The same GLSL function runs in the object's shader and in the dust's shader, so they always agree.
- **The object** is drawn with a shader that throws away every pixel whose moment has passed, and paints a hot rim just above the line. The inside shows, darker, through the holes.
- **The dust** is up to 18,000 points sampled on the surface with Three's `MeshSurfaceSampler` (with normals). Each point's age is how far the line has gone past its moment. Its position is a fixed function of that age: off along the surface normal, carried by a wind that speeds up, plus a swirl seeded per point. Nothing is simulated or random at run time, so scrubbing back and forth is exact.
- **Re-forming:** each speck is also paired with a point on the second object. In the second half the line runs backwards over that object, and each speck flies from where it drifted to its spot, landing just as the spot appears.
- The scroll position is eased a little. The object turns slowly on its own and with the scroll, which doesn't change what breaks (the moments are in the object's own space). Off screen, nothing runs (shared `createGLView`).

## Behaviour

- **Reduced motion:** no dust. The first object fades into the second halfway down (or fades away when there's no `next`). It doesn't turn.
- **No WebGL / no JS:** the steps as plain text, one after another.
