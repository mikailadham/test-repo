# 12 · 3D page flythrough

A button in the bottom-left corner folds the page into 3D: its sections lift off into a dark space as floating panels, and you fly through them. Press it again (or Escape) and the page folds back, landing on the section you were looking at. After the Expo mode button on Shopify's Fall '26 Editions page.

This is tier A from the plan: CSS 3D, works in every browser, and the panels stay real, clickable HTML. Shopify draws the page into WebGPU with the experimental HTML-in-Canvas API; that's tier B, for later.

## Use it

```astro
---
import PageFlythrough from '../components/page-flythrough/PageFlythrough';
---

<PageFlythrough client:visible layout="corridor">
  <header data-pf-name="Cover">…</header>
  <section>…</section>
  <footer>…</footer>
</PageFlythrough>
```

## Props

| Prop           | Default                                      | What it does                                                   |
| -------------- | -------------------------------------------- | -------------------------------------------------------------- |
| `layout`       | `corridor`                                   | `corridor` (alternating sides), `spiral`, or `stack` (a deck). |
| `sections`     | `header, section, footer, [data-pf-section]` | What becomes a panel (outermost matches only).                 |
| `duration`     | `1.3`                                        | Seconds to fold into 3D (unfolding is a little quicker).       |
| `gap`          | `1100`                                       | Depth between panels, in px.                                   |
| `perspective`  | `1200`                                       | CSS perspective, in px.                                        |
| `layoutSwitch` | `true`                                       | Show the corridor / spiral / stack buttons while flying.       |

A panel's name in the controls is its `data-pf-name`, or its first heading.

## How it works

- On entering, each section's on-screen box is measured. The component holds its own height (so the page doesn't collapse), locks page scrolling, and turns its stage into a fixed, full-screen view. Each section is then positioned at the centre of that view with the **same width it had**, so nothing inside reflows.
- One number, `t`, goes from 0 (flat) to 1 (3D). Every frame each panel's transform is a blend of where it sat on the page and where it sits in 3D, seen from the camera. At `t = 0` that's exactly the page, so there's no jump at either end.
- Each panel carries its own `perspective()` in its transform, with its origin at the centre of the view. That avoids `transform-style: preserve-3d`, which Astro's `display: contents` slot wrapper would get in the way of. Panels are stacked with `z-index` by depth.
- The camera follows a path through a viewpoint in front of each panel, standing far enough back for it to fit the screen. It glides after its target (exponential smoothing), with a little parallax from the mouse. Panels face you as you reach them and turn away as you pass.
- Leaving scrolls the page (underneath, while it's hidden) to the panel you were on, then runs `t` back to 0. If you never moved, you're back at your exact scroll position. Every style it added is removed afterwards.

## Behaviour

- **Move:** scroll, drag on touch, arrow keys / Page Up / Page Down / Home / End, or the ↑ ↓ buttons. It snaps to the nearest panel.
- **Click** a panel that isn't in front to bring it forward; links work in the one in front.
- **Keyboard:** the button is a toggle (`aria-pressed`). Tabbing into a panel brings it forward; tabbing out of the page, or Escape, folds it back.
- **Reduced motion:** no flying. It switches to 3D and between panels instantly.
- **No JS:** it's the page. The button only appears once the script is running, and only while the page is on screen.
- **Resizing** in 3D re-lays the panels. Their widths are kept until you leave, then the page reflows normally.
