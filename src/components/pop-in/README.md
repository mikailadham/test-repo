# 48 · Pop-in

Things arrive by scaling up from nothing with a little bounce, one after another: a grid of cards as it scrolls into view, chat bubbles one by one, notification toasts at a corner (and out again), dock icons from the middle outward. Each item grows out of a point you choose: its centre, a corner, an edge, or where you last clicked.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import PopIn from '../components/pop-in/PopIn';
import PopToasts from '../components/pop-in/PopToasts';
---

<!-- Mark each thing that pops with data-pop. Lay them out however you like. -->
<PopIn client:visible stagger={0.05} order="distance" origins={['center', 'top-left', 'pointer']} showReplay>
  <ul class="grid">
    <li data-pop>…</li>
    <li data-pop>…</li>
  </ul>
</PopIn>

<!-- One item can have its own origin or extra delay. -->
<PopIn client:visible stagger={0.8} rotate={-6}>
  <p data-pop data-pop-origin="bottom-left">
    Still on for Saturday?
  </p>
  <p data-pop data-pop-origin="bottom-right" data-pop-delay="0.4">
    Yes!
  </p>
</PopIn>

<!-- Toasts: messages = { title, text, badge, color }[] -->
<PopToasts client:visible messages={messages} corner="bottom-right" timeout={5}>
  <div class="wallpaper">…</div>
</PopToasts>
```

Without React, `mount(el, options)` from `pop-in.ts` works on any element with `[data-pop]` children and returns `{ play, replay, popIn, popOut, set, destroy }`. `popIn(node)` pops in something you just added (a new message); `popOut(node)` pops it out and resolves when it's gone.

## Props

`PopIn`:

| Prop            | Default    | What it does                                                                                                                          |
| --------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `children`      | (required) | The content. Everything marked `data-pop` pops.                                                                                       |
| `stagger`       | `0.06`     | Seconds between one item and the next.                                                                                                |
| `origin`        | `center`   | Where each item grows from: `center`, `top`, `bottom`, `left`, `right`, a corner (`top-left`…), or `pointer` (the last click or tap). |
| `order`         | `auto`     | `dom` (page order), `distance` (nearest the origin first, a wave) or `auto` (distance for `pointer`, else page order).                |
| `stiffness`     | `420`      | Spring stiffness: higher pops faster.                                                                                                 |
| `damping`       | `22`       | Spring damping: lower bounces more (10 is very bouncy, 26 hardly at all).                                                             |
| `from`          | `0`        | Scale it starts from.                                                                                                                 |
| `rotate`        | `0`        | Degrees of tilt it starts with; it straightens as it lands.                                                                           |
| `trigger`       | `scroll`   | `scroll`: each item pops as it comes into view. `manual`: only when `play()` is called.                                               |
| `threshold`     | `0.25`     | Share of an item that must be on screen before it pops.                                                                               |
| `pitchStep`     | `0.04`     | How much higher each pop sounds than the one before.                                                                                  |
| `replayOnClick` | `false`    | A click or tap on the container replays from that point.                                                                              |
| `repopOnClick`  | `false`    | Clicking an item pops it again (press feedback, like a dock icon).                                                                    |
| `showReplay`    | `false`    | A Replay button under the items.                                                                                                      |
| `origins`       | none       | Buttons to pick the origin, next to Replay. Picking `pointer` turns on `replayOnClick`.                                               |

`PopToasts` (also takes `stiffness` and `damping`, default 460 and 23):

| Prop          | Default               | What it does                                                               |
| ------------- | --------------------- | -------------------------------------------------------------------------- |
| `messages`    | (required)            | `{ title, text, badge, color }[]`. The button cycles through them.         |
| `initial`     | `1`                   | How many are already showing in the server HTML.                           |
| `corner`      | `bottom-right`        | Which corner of the panel they stack in.                                   |
| `timeout`     | `5`                   | Seconds before a toast pops out again. Paused while pointed at or focused. |
| `max`         | `3`                   | Most on screen at once; the oldest goes first.                             |
| `buttonLabel` | `Send a notification` | The button's text.                                                         |
| `children`    | none                  | What sits behind the toasts.                                               |

## How it works

- **The spring.** Each pop is a GSAP tween of `scale` from `from` to 1 with an ease made from a real damped spring (`springEase` in `../overshoot/spring.ts`, the solver shared by pop-in, count-up, burst and overshoot), so it overshoots and settles the way a spring would, and its length is the spring's settle time.
- **Origins** set `transform-origin` on each item. For `pointer`, each item's origin is the click point in its own coordinates, so they all grow out of the same spot, and `order: distance` makes a wave out from there.
- **Scroll trigger:** one `IntersectionObserver`. Items that come into view in the same frame pop as a batch, staggered in order; items already scrolled past show at once, without a pop.
- **Toasts** are added with `popIn`, removed with `popOut` (a quick spring back to nothing), and the ones left slide to their new place with a FLIP on a spring. Timers are GSAP delayed calls, paused while you point at or focus the stack.
- Items are hidden by `data-motion-pending` until the script has set them up, so nothing flashes; if the script fails to load, they just show.
- No frame loop of its own: GSAP's ticker only runs while a tween does.

## Behaviour

- **Reduced motion:** a plain fade, no scale, no tilt, no bounce. Toasts fade in and out; the others don't slide.
- **No JS:** everything shows, toasts included (the first `initial` ones).
- **No WebGL:** not used.
- **Touch:** a tap is a click: `pointer` origin and repop work the same.
- **Keyboard:** the origin and Replay buttons are real buttons; dismissing a toast with Enter keeps focus in the stack (it moves to the next toast or the button). The toast list is `aria-live="polite"`, so new ones are read out once.
- `destroy()` kills tweens and timers, removes the observer, the click listener and any toasts it added, and clears the inline styles.

## Sound

Off until the visitor taps the site's speaker button. Each pop is a short soft pop (`ai-studio/pop`) pitched a little higher for each item in a batch (`pitchStep`), throttled so a big grid doesn't machine-gun. A new toast plays a soft ping (`seecode/ping`), a dismissed one a small swish (`components/swish-2`). All are existing files in `public/sound/lib/`; nothing new was recorded for this one.
