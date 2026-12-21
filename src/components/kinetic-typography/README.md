# 51 · Kinetic typography

Words that move in time and act out what they say. "Stretch" stretches like taffy, "fall" drops letter by letter, "spin" spins, "heavy" lands with a thud and a bounce, "float" drifts up, "split" breaks in two, "shake" trembles, "wave" ripples. Four ways to use it: a manifesto that plays out with the scroll, a looping title sequence like the opening of a film, words that act when you point at them, and a big marquee whose letters stretch with the scroll speed.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import KineticType, { type KineticLine } from '../components/kinetic-typography/KineticType';

// Put the word that acts in braces. With no braces the whole line acts.
const lines: KineticLine[] = [
  { text: 'We {stretch} an idea until it holds.', act: 'stretch' },
  { text: 'The weak ones {fall} away.', act: 'fall' },
];
---

<KineticType client:visible mode="scroll" lines={lines} />
<KineticType client:visible mode="sequence" lines={phrases} hold={1.2} label="Opening titles" />
<KineticType client:visible mode="hover" lines={[{ text: 'Spin', act: 'spin' }]} label="Words that act" />
<KineticType client:visible mode="marquee" lines={[{ text: 'Type that moves', act: 'stretch' }]} drift={40} />
```

The acts are `stretch`, `fall`, `spin`, `heavy`, `float`, `split`, `shake` and `wave`. Size and colour come from your CSS: the acting word is `.kt-actor` (orange by default, `--accent`).

## Props

| Prop        | Default    | What it does                                                                               |
| ----------- | ---------- | ------------------------------------------------------------------------------------------ |
| `lines`     | (required) | `{ text, act }[]`. In `text`, braces mark the word that acts.                              |
| `mode`      | `scroll`   | `scroll`, `sequence`, `hover` or `marquee`.                                                |
| `strength`  | `1`        | How big every act is (0.3–1.5).                                                            |
| `as`        | `p`        | `scroll`: the tag for each line (`p`, `h2`, `h3`).                                         |
| `label`     | none       | Accessible name for the list (`sequence`, `hover`).                                        |
| `scrub`     | `0.6`      | `scroll`: seconds the words take to catch up with the scroll. `0` ties them to it exactly. |
| `hold`      | `1.1`      | `sequence`: seconds each phrase stays once it has played in.                               |
| `autoplay`  | `true`     | `sequence`: start the first time it comes into view.                                       |
| `drift`     | `40`       | `marquee`: pixels per second it runs with no scrolling (`0`: only the scroll moves it).    |
| `stretch`   | `0.6`      | `marquee`: how far the letters stretch at full scroll speed (0–1.5).                       |
| `maxSpeed`  | `3000`     | `marquee`: scroll speed (px per second) that gives the full stretch.                       |
| `className` | none       | On the outer element.                                                                      |

The core is `mount(el, options)` in `kinetic-typography.ts` and returns `{ play, pause, destroy }`.

## How it works

- **GSAP and SplitText.** Each line is split into words and letters (the acting word into letters), and each act is a short GSAP timeline of transforms on those pieces: `fall` drops the letters in one after another with a bounce (on hover they fall out first), `spin` turns the word once around, `heavy` comes down thin and lands at full weight with a squash that jolts the whole line, `split` lays a top and a bottom half over the word and pulls them apart, `stretch` widens the middle letters most, like taffy, then springs back. The other words in the line fade and rise in softly, so the acting word leads.
- **Sizes in pixels, from the font size.** Distances are worked out from each line's own font size when the timeline starts (and again on resize), so an act looks the same at any size.
- **Scroll:** one ScrollTrigger per line, scrubbed from the line's top at 92% of the screen to 48%. Scrolling back up runs it backwards, without sound. `data-progress` on each line says how far it has got.
- **Sequence:** one looping timeline. Each phrase plays in, holds, and rises away; `data-phrase` says which one is showing. It plays only while on screen. The Play/Pause button is a real button.
- **Hover:** each word is a `<button>`. Pointing at it (mouse), tapping it, or tabbing to it plays its act once; `data-acting` is set while it plays. `heavy` uses a hidden full-weight copy to keep its width, so the words around it don't jump while its weight changes.
- **Marquee:** the row is copied enough times to fill the screen and runs on the site's one animation loop (`onFrame`), only while on screen and moving. The scroll speed speeds it up, stretches the letters (`scaleX`, with the height eased to match) and leans them (`skewX`); scrolling up reverses it. A Pause button stops the drift.

## Behaviour

- **Screen readers:** every line is real text in the server HTML. Once split, the animated copy is `aria-hidden` and a visually hidden copy of the whole line is read instead, so nobody hears it letter by letter. The marquee's copies are `aria-hidden`.
- **Reduced motion:** nothing is split or moved. The manifesto and the hover words are plain text, the sequence shows every phrase as a list, the marquee wraps as a still heading. `data-state="still"` on the element.
- **No JS:** the same plain text.
- **Touch:** hover words act on tap. The scroll and marquee modes follow native touch scrolling.
- **Keyboard:** hover words are buttons; they act when focused with the keyboard (`:focus-visible`) or pressed. The sequence and marquee have Play/Pause buttons.
- **Idle:** nothing runs off screen. The marquee's loop stops while it's hidden or paused, and when it has no drift and no scroll.

## Sound

Off until the visitor taps the site's speaker button. Each act has its own short sound, all existing files in `public/sound/lib/`; nothing new was recorded for this one:

- `stretch`: a slow swish, pitched down (`components/swish-2`).
- `fall`: small knocks as the letters land, one per letter, rising a little (`components/impact-1` to `-3`).
- `spin`: a whoosh (`components/whoosh-1`, `-2`).
- `heavy`: a deep thud (`teardown/buffer-thud`).
- `float`: a soft air whoosh, pitched down (`ai-studio/whoosh`).
- `split`: a short tear (`components/tear-1`, `-2`).
- `shake`: a quick rattle of knocks (`components/knock`).
- `wave`: soft cloth flutters (`components/petal-1` to `-3`).
- Marquee: a breath of air whose level follows the scroll speed (`components/air-loop`).
