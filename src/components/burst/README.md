# 54 · Burst

A click or tap sends a burst of sparks, dots, confetti or little shapes out from where you pressed, with a ring shockwave, falling under gravity and slowing in the air. Variants: a like (or favourite) button bursting hearts or stars; a checklist whose boxes burst confetti when ticked (and the whole list when it's done); a night sky that sets off a firework wherever you click; a Send button that bursts into paper bits.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import Burst from '../components/burst/Burst';
import { LikeButton, TaskList, SendButton } from '../components/burst/BurstButtons';
---

<LikeButton client:visible count={128} />
<LikeButton client:visible kind="star" count={36} label="Save to favourites" unit="saves" color="#f2b705" />
<TaskList client:visible tasks={['Water the plants', 'Return the books']} done={[1]} />
<SendButton client:visible to="Mira" message="See you at 8." />

<!-- Any area: a click inside bursts from the press point. -->
<Burst client:visible clip glow pulse={false} sound="firework" shapes={['spark', 'dot']} gravity={220} life={1.9}>
  <div class="sky">
    …
    <button type="button" data-burst-random>
      Launch one
    </button>
  </div>
</Burst>
```

On your own buttons, `useBurst(ref, options)` (in `Burst.tsx`) gives you the instance; call `burstFrom(node)` and `pulse(node)` from your click handler. Without React, `mount(el, options)` from `burst-core.ts` returns `{ burst(x, y, overrides?), burstFrom(node, overrides?), pulse(node?), destroy }` (points in viewport pixels).

## Props

`Burst` (and the options for `useBurst` and `mount`):

| Prop       | Default                      | What it does                                                                                             |
| ---------- | ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| `count`    | `28`                         | Particles per burst.                                                                                     |
| `shapes`   | `spark, dot, confetti, star` | Any of `spark`, `dot`, `confetti`, `star`, `heart`, `paper`, `triangle`. Repeat one to make it commoner. |
| `colors`   | five bright colours          | The colours.                                                                                             |
| `mix`      | `0`                          | How many of the colours one burst uses (0: all). Fireworks look best with one or two.                    |
| `speed`    | `520`                        | Launch speed in px per second (each particle gets 45–100% of it).                                        |
| `spread`   | `360`                        | Degrees of the cone they fly out in.                                                                     |
| `angle`    | `-90`                        | Direction of the cone's middle in degrees (-90 is up).                                                   |
| `gravity`  | `900`                        | px per second².                                                                                          |
| `drag`     | `3.2`                        | Air drag per second; paper and confetti get more and flutter.                                            |
| `life`     | `1.1`                        | Seconds a particle lives (each gets 65–115% of it).                                                      |
| `size`     | `7`                          | Particle size in px.                                                                                     |
| `ring`     | `true`                       | A ring shockwave from the point.                                                                         |
| `ringSize` | `64`                         | Ring radius in px.                                                                                       |
| `clip`     | `false`                      | Draw inside the element, clipped to it, instead of over the whole page.                                  |
| `glow`     | `false`                      | For dark backgrounds: sparks add light where they cross, twinkle as they burn out, and a second ring.    |
| `trigger`  | `click`                      | `click` or `manual` (only when `burst()` is called).                                                     |
| `origin`   | `pointer`                    | Where a click bursts from: the press point or the element's centre.                                      |
| `pulse`    | `true`                       | A springy scale pulse on the element.                                                                    |
| `sound`    | `sparkle`                    | `sparkle`, `firework`, `paper` or `none`.                                                                |

`LikeButton`: `count` (required), `kind` (`heart` or `star`), `label` (`Like`), `unit` (`likes`), `color`, `colors`. `TaskList`: `tasks` (required), `done` (indices ticked at first), `title`, `color`, `colors`. `SendButton`: `to`, `message`, `color`.

## How it works

- **One canvas, only while something flies.** Bursts that aren't clipped share one fixed, full-window canvas (in page coordinates, so particles stay put when the page scrolls); `clip` gives the element its own. A canvas is added on the first burst and taken out of the page when the last particle is gone, so idle pages have no canvas and no frame loop. It's `aria-hidden`, ignores the pointer, and draws at the screen's pixel density up to 2.
- **Physics:** each particle has a velocity spread evenly round the cone (with jitter, so bursts never clump), gravity, and air drag (`v *= e^(−drag·dt)`), so it shoots out and slows. Paper and confetti get extra drag, less gravity and a side-to-side flutter, and flip as they fall (drawn narrower as they turn). Sparks are drawn as streaks along their velocity. With `glow`, drawing uses additive blending (`lighter`).
- **Ring:** a circle that grows to `ringSize` with an ease-out and fades.
- **Pulse:** a Web Animations keyframe list sampled from a real spring (`../overshoot/spring.ts`), so the button squashes a little and springs back past its size.
- **Where from:** a mouse click or tap bursts from the press point; a keyboard "click" (Space or Enter, `event.detail === 0`) bursts from the centre of the button pressed. `[data-burst-random]` bursts from a random spot in the upper part of the area, so keyboard users get fireworks too.
- The frame loop is the site's shared one (`onFrame` in `src/lib/loop.ts`), registered only while particles exist.

## Behaviour

- **Reduced motion:** no particles. The button (or element) gives a small scale pulse; a panel with `pulse` off shows a soft glow at the point that fades in and out without moving. The sound still plays if sound is on.
- **No JS:** the counts, tasks and message are in the HTML, and the checkboxes still tick (they're real ones); nothing bursts.
- **No WebGL:** not used; it's a 2D canvas.
- **Touch:** a tap bursts like a click. Nothing depends on hover.
- **Keyboard and screen readers:** the like button is a toggle (`aria-pressed`) whose name says what it does and how many; the tasks are real checkboxes and the progress line is `aria-live`; Send announces "Sent".
- `destroy()` removes the click listener, the canvas (or the shared one when the last user goes), any glow spots, the sound, and the `position: relative` it may have set.

## Sound

Off until the visitor taps the site's speaker button. `sparkle`: a soft pop (`ai-studio/pop`) with a little shimmer on top (`components/shimmer`). `firework`: one of three small firework bursts (`burst/firework-1` to `-3`, new) followed by a few quiet crackles (`ai-studio/crack-a`, `-b`, `-c`). `paper`: a rustle of paper (`tinycharts/papers`, cut short) and a pop. Bigger bursts play a little louder.

The firework recordings are new, from “25 CC0 bang / firework SFX” by rubberduck on OpenGameArt (CC0), trimmed and levelled; credited in `public/sound/credits/burst.json`. The rest are existing files in `public/sound/lib/`.
