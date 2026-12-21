# 50 · Count-up

Numbers count up to their value as they come into view: fast at first, slowing to land. Thousands separators, decimals, units, percentages and compact numbers (12.4k, 1.9M) are formatted at every step. Variants: a stats band, an odometer whose digits are wheels that spin into place, progress rings that fill while their number counts, and live counters that keep ticking up now and then.

_This is my reading of the name; check it against the video._

## Use it

```astro
---
import CountUp from '../components/count-up/CountUp';
---

<CountUp
  client:visible
  showReplay
  stats={[
    { value: 48212, unit: ' km', label: 'Kilometres cycled' },
    { value: 12400, style: 'compact', label: 'Trees planted' },
    { value: 98.6, decimals: 1, style: 'percent', label: 'Ferries on time' },
  ]}
/>

<!-- Odometer: each digit is a wheel. pad fills with zeros. -->
<CountUp
  client:visible
  digits="odometer"
  stats={[{ value: 4812.6, decimals: 1, pad: 5, unit: ' km', label: 'Distance' }]}
/>

<!-- Rings: max is the value that fills the ring. -->
<CountUp client:visible kind="ring" stats={[{ value: 8240, max: 10000, label: 'Steps' }]} />

<!-- Live: after counting up, goes up by 1–3 every 2–6 seconds while on screen. -->
<CountUp client:visible stats={[{ value: 18402, label: 'Cups poured today', live: { by: [1, 3], every: [2, 6] } }]} />
```

Without React, `mount(el, options)` from `count-up.ts` counts every `[data-count]` element inside `el` (the format is read from `data-decimals`, `data-style`, `data-unit`… — `formatAttrs()` in `format.ts` writes them). It returns `{ play, replay, destroy }`.

## Props

| Prop         | Default    | What it does                                                                                                        |
| ------------ | ---------- | ------------------------------------------------------------------------------------------------------------------- |
| `stats`      | (required) | The numbers (below).                                                                                                |
| `kind`       | `band`     | `band`: numbers in a row, as a `<dl>`. `ring`: each number in a progress ring that fills as it counts.              |
| `digits`     | `roll`     | `roll`: the number counts. `odometer`: each digit is a wheel that spins up and lands with a small spring overshoot. |
| `duration`   | `2.2`      | Seconds for one count.                                                                                              |
| `ease`       | `expo.out` | Any GSAP ease for the count.                                                                                        |
| `stagger`    | `0.15`     | Seconds between numbers that start together.                                                                        |
| `trigger`    | `scroll`   | `scroll`: count when they come into view. `manual`: when `play()` is called.                                        |
| `threshold`  | `0.6`      | Share of a number that must be on screen before it starts.                                                          |
| `showReplay` | `false`    | A Replay button.                                                                                                    |
| `label`      | none       | Accessible name for the group.                                                                                      |

Each stat: `value` and `label` (required), `from` (default 0), `max` (rings), `note` (a line under the label), `live` (`{ by: [min, max], every: [min, max seconds] }`), and the format: `decimals`, `style` (`plain`, `compact`, `percent`), `unit`, `prefix`, `separator` (default `,`), `point` (default `.`), `pad` (minimum digits before the point).

## How it works

- **The final value is in the server HTML.** `format.ts` formats it the same way on the server and in the browser, without locale lookups, so they always match. When the script starts, that text moves into an invisible span that stays in the page (screen readers read it, and it holds the width so nothing jumps), and the counting is drawn in an `aria-hidden` copy laid over it. Screen readers get the final number, never the counting.
- **Roll:** one GSAP tween per number, formatted every frame. Compact numbers change unit as they pass a thousand or a million (0 … 999, 1.0k … 12.4k).
- **Odometer:** each digit is a column `0123456789 0` that slides up. All columns turn together, the last one the most (it passes through every value); each one lands on a spring (`../overshoot/spring.ts`) tuned to go about a third of a digit past and settle. Live increments roll only the wheels that change, carrying over like a real odometer.
- **Rings:** an SVG circle with `pathLength="1"`, its `stroke-dashoffset` driven by the same value as the number. The server HTML already shows it full to its value.
- **Live counters** use one GSAP delayed call each, only while that counter is on screen (a second `IntersectionObserver`). The real text is updated too, without `aria-live`, so a screen reader that comes back to it hears the current number but isn't interrupted by every tick.
- No frame loop when idle: tweens run only while counting, and the odometer's whirr is metered by a loop that stops when the wheels do.

## Behaviour

- **Reduced motion:** the final values, as they are in the HTML; nothing counts or spins, rings are already full, Replay is hidden. Live counters still go up (the text changes, no roll).
- **No JS:** the final values and full rings.
- **No WebGL:** not used.
- **Touch / keyboard:** nothing to hover; Replay is a real button.
- `destroy()` kills tweens and timers, disconnects the observers, stops the sound loop and puts the original text (and ring) back.

## Sound

Off until the visitor taps the site's speaker button. While a number counts, a soft watch tick and tock (`anatomy/watch-tick`, `anatomy/watch-tock`) every twentieth of the way, so it slows down with the count; when the last number of a batch lands, a soft chime (`antialgorithm/station-chime`, pitched up). The odometer whirrs while its wheels turn (`factory/ticks`, a loop whose level follows how fast they spin) and each wheel clicks as it lands (`teardown/needle-1`). A live counter's tick is `components/tick-2`. All are existing files in `public/sound/lib/`; nothing new was recorded for this one.
