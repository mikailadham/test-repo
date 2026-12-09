# 06 · Floral scramble

Text scrambles through blooming flowers, letter by letter, then settles into the real words. Plays when scrolled into view (or on load), and again on hover.

> My reading of the name from the reel. Check it against the video.

## Use it

```astro
---
import FloralScramble from '../components/floral-scramble/FloralScramble';
---

<FloralScramble client:visible as="h2" text="Selected work" colors={['#ff5c39', '#ffd166']} />
```

For a heading that's on screen at first load, use `client:load` and `trigger="load"`.

## Props

| Prop            | Default     | What it does                                        |
| --------------- | ----------- | --------------------------------------------------- |
| `text`          | (required)  | The words.                                          |
| `as`            | `span`      | `h1`–`h4`, `p` or `span`.                           |
| `trigger`       | `view`      | `view`, `load`, or `manual` (only blooms on hover). |
| `replayOnHover` | `true`      | Bloom again when the pointer enters.                |
| `duration`      | `0.9`       | Seconds from the first letter starting to the last. |
| `scrambleTime`  | `0.55`      | Seconds each letter spends as flowers.              |
| `cycle`         | `0.09`      | Seconds between flower swaps on one letter.         |
| `order`         | `left`      | `left`, `center` or `random`.                       |
| `colors`        | text colour | Flower colours, picked at random.                   |

## How it works

- GSAP SplitText splits the text into letters (it also adds `aria-label` so screen readers read the words, not the letters).
- Each letter keeps its real glyph in place but transparent, so nothing shifts. A flower sits on top of it.
- Flowers are five SVG shapes used as CSS masks, so they look the same in every browser and take any colour.
- One frame callback (shared GSAP ticker) runs only while blooming, and only touches the DOM when a letter changes state.

## Behaviour

- **Reduced motion:** the text shows as normal, no flowers.
- **No JS / load failure:** the text shows as normal.
- **Touch:** blooms on view; hover replay needs a pointer.

## Known limits

- Options and text are read once on mount. Changing the `text` prop later isn't picked up.
