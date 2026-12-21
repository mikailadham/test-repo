# 57 · Overshoot

Things go a little past where they're heading and spring back, so movement feels physical. Variants: switches whose knob runs past the end and settles; tabs whose underline stretches, overshoots and settles under the new tab; a drawer that slides in past its resting place and settles back, its items following one by one; cards you drag and throw that spring back past their spot. And a live graph of the spring curve, with stiffness and damping sliders and the same spring without overshoot next to it.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import Overshoot from '../components/overshoot/Overshoot';
---

<Overshoot client:visible kind="graph" name="lab" stiffness={180} damping={9} />
<Overshoot client:visible kind="toggle" name="settings" label="Settings" toggles={[{ label: 'Dark mode', on: true }]} />
<Overshoot
  client:visible
  kind="tabs"
  name="ride"
  label="Ride details"
  tabs={[{ label: 'Overview', title: 'Lake loop', text: '42 km…' }]}
/>
<Overshoot client:visible kind="drawer" name="shelf" app="Shelf" menu={['Reading now', 'Finished']} rows={books} />
<Overshoot
  client:visible
  kind="drag"
  name="throw"
  cards={[{ title: 'Bouncy', note: 'stiffness 180 · damping 8', stiffness: 180, damping: 8, color: '#ffb347' }]}
/>
```

Without React, `mount(el, options)` from `overshoot-core.ts` reads `el.dataset.kind` and wires up the markup `Overshoot.tsx` renders; it returns `{ destroy }`.

**The spring solver** (`spring.ts`) is the one pop-in, count-up and burst use too: `solve` (closed form, under-, critically and over-damped), `settleTime`, `peakOvershoot`, `springEase` (a GSAP ease and duration from a spring, values above 1 while it overshoots), a `Spring` class to step a value toward a moving target keeping its velocity, and `drive`, a frame loop on the site's shared ticker that stops itself when the springs settle.

## Props

| Prop        | Default    | What it does                                                                                   |
| ----------- | ---------- | ---------------------------------------------------------------------------------------------- |
| `kind`      | (required) | `toggle`, `tabs`, `drawer`, `drag` or `graph`.                                                 |
| `name`      | (required) | Makes the ids inside unique on the page.                                                       |
| `stiffness` | `380`      | Spring stiffness (mass 1): higher is quicker. For `graph`, the slider's start value (180).     |
| `damping`   | `17`       | Spring damping: lower overshoots more; `2√stiffness` doesn't overshoot at all. For `graph`, 9. |
| `label`     | none       | Accessible name for the switches' list or the tab list.                                        |
| `toggles`   | `[]`       | `toggle`: `{ label, note?, on? }[]`.                                                           |
| `tabs`      | `[]`       | `tabs`: `{ label, title, text }[]`.                                                            |
| `app`       | `App`      | `drawer`: the app's name, at the top of the drawer.                                            |
| `menu`      | `[]`       | `drawer`: the menu items. Picking one makes it the screen's title.                             |
| `rows`      | `[]`       | `drawer`: what the screen lists, `{ title, meta, progress }[]` (progress 0–100).               |
| `cards`     | `[]`       | `drag`: `{ title, note, stiffness, damping, color }[]`; each card has its own spring.          |
| `className` | none       | Added to the root.                                                                             |

## How it works

- **Springs, not curves.** Everything that moves is a `Spring` stepped every frame toward its target, keeping its velocity when the target changes halfway (flick a switch twice and the knob turns round smoothly). A frame loop runs only while some spring is still moving.
- **Switch:** the knob's position is a spring from 0 to 1, so it runs past the end and back; while it's fast it stretches along the track and thins (squash and stretch from its speed). The track's colour follows the same value.
- **Tabs:** the underline has two edges on two springs. The edge moving ahead has the stiffer spring and the trailing edge a softer one, so the line stretches toward the new tab, overshoots it and settles. The panel slides in from the side the tab is on, also on a spring.
- **Drawer:** the panel's position is a spring that goes a little past fully open (a strip off its left edge covers the gap) and settles back; each menu item has its own spring, started a little after the one above.
- **Drag:** the card follows your finger, pulling less the further it goes (a rubber band). When you let go, its speed over the last 90 ms becomes the spring's starting velocity, so a hard throw overshoots more. It tilts with its sideways speed.
- **Graph:** an SVG drawn from `solve()`: the solid curve with your damping, the dotted one critically damped (same stiffness), the target line, and a line of text with the damping ratio, how far it goes past and the settle times. The two balls below run on the same curves when it plays. The server renders the starting curves, so the graph is there before the script.

## Behaviour

- **Reduced motion:** every spring is critically damped and quick (stiffness 900), so things move to their place with no overshoot and no wobble. The graph shows the end of the run straight away.
- **No JS:** switches show their state; every tab panel shows, one after another; the drawer's menu shows as a plain list beside the screen; the cards sit still; the graph shows its starting curves.
- **No WebGL:** not used.
- **Touch:** dragging uses pointer events with `touch-action: none` on the cards only, so the page still scrolls around them. Nothing depends on hover.
- **Keyboard:** switches are buttons with `role="switch"` and `aria-checked`. Tabs follow the tabs pattern (`role="tablist"`, roving tabindex, Arrow keys, Home, End). The menu button has `aria-expanded`; opening moves focus into the drawer, Escape or the × or the scrim closes it and focus goes back to the button; the closed drawer is `hidden` and `inert`. Cards are focusable: an Arrow key throws one that way (Shift throws harder), Enter or Space throws it up. The sliders are plain range inputs with outputs.
- `destroy()` stops the frame loop and removes every listener and observer, and puts back the hidden panels and inline styles.

## Sound

Off until the visitor taps the site's speaker button. Springy little sounds that follow the springs: each time something turns round at the far end of an overshoot it makes a sound as loud as the overshoot is big, so well-damped springs are nearly silent and bouncy ones chatter (a soft tick, `tinycharts/ui-tab`, for the tabs, cards and graph). A switch clicks (`anatomy/switch-on`) and its knob gives a short high boing (`ai-studio/boing`, pitched up) as it overshoots; picking a tab taps (`tinycharts/ui-tap`); the drawer opens and closes with `seecode/ui-open` and `seecode/ui-close` and its panel seats with `anatomy/canister-seat`; a thrown card boings at a pitch from its stiffness (or slides, `components/card-slide-1`, if it doesn't overshoot), and picking one up is `components/card-slide-2`. The graph boings at a pitch from the spring's frequency when it plays (a swish, `components/swish-1`, when there's no overshoot). All are existing files in `public/sound/lib/`; nothing new was recorded for this one.
