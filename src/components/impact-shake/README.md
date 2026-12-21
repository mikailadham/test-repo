# 59 · Impact shake

Something lands hard and what it lands on shakes, dying away fast, so the hit has weight. Four uses: a rubber stamp ("ARRIVED", "APPROVED", "DEPARTED") slammed onto a passport page, with the ink spreading and a puff of dust; a heavy object dropped on a shelf that jumps and wobbles while everything else on it hops; the side-to-side "no" shake of a sign-in form when the code is wrong; and a strong hit that knocks a whole panel away from where you hit it, its loose parts rattling a moment later.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import ImpactShake from '../components/impact-shake/ImpactShake';
---

<ImpactShake client:visible kind="stamp" label="A passport page. Click it to stamp it.">
  <div class="page">…the page…</div>
</ImpactShake>

<ImpactShake client:visible kind="drop" />

<ImpactShake client:visible kind="error" code="482913" hint="For this demo the code is 482 913." />

<ImpactShake client:visible kind="hit" label="A panel. Click it to hit it.">
  <div class="panel">
    <h3>…</h3>
    <div data-jolt>…a loose part…</div>
  </div>
</ImpactShake>
```

The shake on its own is in `shake.ts`: `shake(el, { intensity, decay, direction, angle? })` shakes any element and resolves when it has settled; shakes on the same element add up. Without React, `mount(el, options)` from `impact-shake.ts` returns `{ kind, destroy }` for the markup `ImpactShake.tsx` renders.

## Props

| Prop        | Default (stamp / drop / error / hit)           | What it does                                                                                                                                                                                                        |
| ----------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`      | `stamp`                                        | `stamp`, `drop`, `error` or `hit`.                                                                                                                                                                                  |
| `intensity` | `0.55` / `0.9` / `0.75` / `1`                  | How hard things land; 1 is a solid hit (about 16 px at the start). Each demo scales it: a paperback lands softer than a pot, a huge hit harder than a light one, and each wrong code a little harder than the last. |
| `decay`     | `0.42` / `0.7` / `0.5` / `0.6`                 | Seconds the shake takes to die away. On the hit demo the Decay buttons change it.                                                                                                                                   |
| `direction` | `vertical` / `vertical` / `horizontal` / `all` | `vertical` (landed on), `horizontal` (the "no" shake) or `all` (pushed away from the hit, with a small turn). On the hit demo the Direction buttons change it.                                                      |
| `code`      | `482913`                                       | `error`: the code that signs in.                                                                                                                                                                                    |
| `hint`      | a line with the code                           | `error`: the line under the field.                                                                                                                                                                                  |
| `firstMark` | none                                           | `stamp`: a mark already on the page, server-rendered: `{ design, x, y, rotate }` (x and y in %).                                                                                                                    |
| `label`     | none                                           | Accessible name for the area that shakes.                                                                                                                                                                           |
| `children`  | none                                           | `stamp`: the page. `hit`: the panel; mark loose parts with `data-jolt`.                                                                                                                                             |
| `className` | none                                           | Extra classes.                                                                                                                                                                                                      |

## How it works

- **The shake** (`shake.ts`) is a damped wobble added to the element's `transform` on the site's shared ticker (`onFrame`), registered only while something shakes. Its size falls off as `e^(−4.6t/decay) × (1 − t/decay)`, so it stops cleanly at `decay`. `vertical` is a fast up-and-down bounce with a hint of sideways rock; `horizontal` a quick side-to-side; `all` starts with a push along `angle` (away from the hit) and adds jitter and a turn of up to 1.6°. While shaking the element has `data-shaking`; at the end its transform is removed.
- **Stamp:** a click on the page (or Stamp it) brings a wooden rubber stamp down fast with GSAP, its shadow closing in under it; on contact the page shakes, the mark goes in, and its ink lands slightly small and soft and spreads to full size and sharpness (Web Animations: scale, blur, opacity). Dust puffs out from under it. Then the stamp lifts away. Marks are SVG with an SVG ink filter (turbulence and displacement for a rough edge, grain for missing ink), in four designs that take turns; seven at most stay on the page. Clear the page fades them out.
- **Drop:** the chosen thing falls onto the shelf, squashes and springs back, the shelf shakes as hard as the thing is heavy, the others on it hop in turn, and heavy things raise dust. The previous one is lifted off first.
- **Error:** a real form. A wrong code shakes the card side to side, a little harder each miss, says what was wrong (too short, or doesn't match) and selects the field again; the right one shows a tick and "Signed in".
- **Hit:** the panel is pushed away from where you click and rattles, loose parts (`data-jolt`) shake a moment later and smaller, a ring spreads from the hit and the panel flashes. The three buttons hit light, hard and huge.

## Behaviour

- **Reduced motion:** nothing shakes or falls. Stamps appear on the page in place, the object appears on the shelf, the wrong code just shows its message, and a hit only flashes the panel. Sound and announcements stay.
- **No JS:** the page, shelf, form and panel are all in the HTML (the first stamp is already on the page); nothing shakes.
- **No WebGL:** not used; it's DOM, SVG, CSS transforms and the Web Animations API.
- **Touch:** a tap does what a click does. Nothing depends on hover.
- **Keyboard and screen readers:** every action has a button (Stamp it, Clear the page, the three drops, Sign in, the three hits), and the Decay and Direction choices are radio buttons. What happened is announced in a polite live region ("Stamped: Arrived, Port Alder.", "You dropped a cast-iron pot on the shelf."); the form's message is `role="alert"` and the field gets `aria-invalid`.
- `destroy()` stops every timeline, animation, shake and timer, removes added marks, tools and dust, and disposes the sound.

## Sound

Off until the visitor taps the site's speaker button. All existing files in `public/sound/lib/`:

- Stamp: a swish as it comes down (`components/swish-1`, `-2`), a heavy thud (`teardown/buffer-thud`) and the slap of the stamp on paper (`components/seal`). Clearing rustles paper (`backgrounds/paper-2`).
- Drop: a swish as it falls; a paperback lands with a light book slap (`components/book-close`), a dictionary with a heavier one plus a knock (`components/knock`) and a thud, the pot with a metal clank (`teardown/brake-drop`) and a deep thud. Heavy things make the shelf creak (`teardown/treadle-creak-1`), and the things on it rattle (`components/impact-2`, `-3`).
- Error: key ticks while typing (`components/key-1` to `-3`); a wrong code gives a short buzz (`factory/zap`) and an error tone (`seecode/timeout`); the right one a confirm chime (`seecode/confirm`).
- Hit: a punch (`components/impact-1`) and a thud (`teardown/buffer-thud`), a metal slam for a huge one (`factory/press`), and a rattle (`components/impact-2`, `-3`).
