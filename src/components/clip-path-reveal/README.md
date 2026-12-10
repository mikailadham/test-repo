# 18 · Clip-path reveal

A list of projects. Point at one and its picture wipes in with a `clip-path`, while the title crossfades and the page behind takes on the picture's colours. After metalab.com's project list. A second mode wipes pictures in as they scroll into view.

## Use it

```astro
---
import ClipReveal from '../components/clip-path-reveal/ClipReveal';
import RevealOnScroll from '../components/clip-path-reveal/RevealOnScroll';
// projects: { title, href, kicker?, text?, image: { src, alt, width, height } }[]
---

<ClipReveal client:visible projects={projects} direction="left" />

<RevealOnScroll client:visible direction="up">
  <div class="frame" data-reveal>
    <img … />
  </div>
  <div class="frame" data-reveal="blinds">
    <img … />
  </div>
</RevealOnScroll>
```

## Props

**ClipReveal**

| Prop                                          | Default           | What it does                                                         |
| --------------------------------------------- | ----------------- | -------------------------------------------------------------------- |
| `projects`                                    | (required)        | `{ title, href, kicker?, text?, image }[]`.                          |
| `direction`                                   | `left`            | Where the wipe starts: `left`, `right`, `up`, `down`, `center`.      |
| `duration`                                    | `0.8`             | Seconds for the wipe.                                                |
| `keepLast`                                    | `false`           | Keep the last project when the pointer leaves, instead of the intro. |
| `introTitle` / `introText` / `introTouchText` | `Selected work` … | What shows before a project is picked.                               |
| `label`                                       | `Projects`        | Accessible name for the section.                                     |
| `style`                                       |                   | Set `--cr-stage` (background) or `--cr-height` here.                 |

**RevealOnScroll**

| Prop        | Default | What it does                                                                  |
| ----------- | ------- | ----------------------------------------------------------------------------- |
| `direction` | `up`    | Default for every `[data-reveal]` item. An item's own `data-reveal="…"` wins. |
| `duration`  | `1.1`   | Seconds for one wipe.                                                         |
| `stagger`   | `0.12`  | Seconds between items that come into view together.                           |
| `bars`      | `8`     | Number of slats for `blinds`.                                                 |

## How it works

- Every shape is an `inset()` (or, for blinds, a `polygon()` with the same number of points at every step), so GSAP can tween between closed and open. `clip-shapes.ts` has them.
- Metalab animates an SVG `<clipPath>` rect. CSS `clip-path: inset()` does the same with less markup and runs on the compositor in Chrome.
- The new picture wipes in **on top of** the one showing (a rising z-index), and the others close once it's fully open. So moving fast down the list never shows an empty frame.
- The picture also settles from 1.18× to 1× while it wipes, which is most of what makes it feel smooth.
- Previews are `loading="lazy"` in the markup but switched to eager and decoded on mount. A fully clipped image never counts as visible, so otherwise it would load and decode during its first wipe and stay blank for most of it.

## Behaviour

- **Touch:** the first tap shows the project, the second follows the link. The hint text changes on touch screens.
- **Keyboard:** tabbing through the links shows each project. Leaving the list goes back to the intro.
- **Reduced motion:** pictures fade instead of wiping. Scroll mode shows everything straight away.
- **No JS:** the list is plain links and the intro shows. Scroll mode's items are visible.
- The pointer leaving starts a short delay (0.35s) before going back to the intro, so crossing the gaps between links doesn't flicker.
