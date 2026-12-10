# 15 · Genie scroll

A column of project cards. Scroll fast and the cards bend: the edge moving ahead pinches in and stretches forward, the sides bow, like a window being sucked into the macOS dock. Stop and they settle flat. Scrolling slowly barely touches them. After the project list on synchronized.studio (Synchronized Studio). The demo uses our own artwork and made-up projects.

## Use it

```astro
---
import GenieScroll from '../components/genie-scroll/GenieScroll';
// cards: { src, width, height, alt, title, meta?, href }[]
---

<GenieScroll client:visible cards={projects} />
<GenieScroll client:visible cards={projects} pinch="left" strength={1} />
```

Set the picture shape with `--gs-aspect` (default `4 / 3`) and the corners with `--gs-radius` on `.gs`. Lay the cards out however you like (the demo alternates them left and right); each one bends on its own.

## Props

| Prop       | Default    | What it does                                               |
| ---------- | ---------- | ---------------------------------------------------------- |
| `cards`    | (required) | The cards.                                                 |
| `strength` | `0.7`      | How far they bend at full speed (0–1).                     |
| `pinch`    | `center`   | Where the sides pinch toward: `center`, `left` or `right`. |
| `maxSpeed` | `2600`     | Scroll speed (px per second) that gives the full bend.     |
| `recover`  | `0.35`     | About how many seconds they take to flatten again.         |

## How it works

- **No WebGL.** Each card has a 2D canvas inside it, a little taller than the picture so the bend has room. The canvas draws the picture a strip at a time (up to 140 strips): each strip is narrowed and shifted by a curve of its height and the scroll speed. An S-shaped curve makes the sides bow rather than run straight.
- **No lag on touch.** Because each canvas sits inside its card, it moves with the page itself, even during native touch scrolling. A single sticky WebGL canvas would trail a frame behind. (A change from the plan, which used WebGL planes.)
- **Speed** is how far the page moved this frame, so it works the same with Lenis on desktop and native scrolling on phones. It bends in quickly and flattens at the `recover` pace.
- When still, the canvas draws the picture flat with the card's rounded corners, exactly like the `<img>` it hides, so there's no jump when it takes over. Only cards on screen are drawn, and only when the speed changed.
- **Captions** stay HTML. Text can't bend with the picture, so it gets a matching gentle squeeze (`scaleX` from `--gs-bend`, set on the list every frame).

## Behaviour

- **Reduced motion:** plain cards, no canvas, nothing bends.
- **No JS:** plain cards.
- A picture that fails to load stays a plain `<img>`.
