# 21–42 · Backdrop

One component with 22 kinds of background, from the reel “22 Backgrounds to Make Designs Less Flat” (@charles.unemployed). Each sits behind your content and is built the cheapest way that looks right: plain CSS, drawn once as a still, or a live canvas that moves or follows the pointer.

Try them at `/backgrounds` (all 22 side by side) and `/backgrounds/<kind>` (full screen, every option, Download PNG).

## Use it

```astro
---
import Backdrop from '../components/backdrop/Backdrop';
---

<!-- CSS kinds: no client directive, nothing runs in the browser -->
<Backdrop kind="blueprint-grid" as="header">
  <h1>Plans</h1>
</Backdrop>

<!-- Drawn and live kinds -->
<Backdrop client:visible kind="felt-texture" options={{ color: '#2f5d50' }}>
  …
</Backdrop>
<Backdrop client:visible kind="halftone" options={{ source: 'cloud-sky', mode: 'cmyk' }}>
  …
</Backdrop>
<Backdrop client:visible kind="water-ripples" seed={7} label="Rippling water">
  …
</Backdrop>
```

Filters need pictures to work from: pass `pictures={{ landscape: url, … }}` and use `picture:<name>` as the source. The lab's own come from `src/data/backdrop-pictures.ts`.

## Props

| Prop       | Default                        | What it does                                                                                                      |
| ---------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `kind`     | (required)                     | Which background, by id (table below).                                                                            |
| `options`  | the kind's defaults            | Any of its options; the rest keep their defaults.                                                                 |
| `seed`     | `1`                            | Same seed, same picture. Every random choice comes from it.                                                       |
| `motion`   | `auto`                         | `still` draws one frame even for kinds that move. `none` runs no script and shows the fallback (or the CSS look). |
| `pictures` | `{}`                           | URLs for `picture:<name>` sources.                                                                                |
| `fallback` | the baked image, with defaults | Shown until it's drawn, and if it can't be. `false` for none.                                                     |
| `as`       | `div`                          | `section`, `header`, `footer` or `aside`.                                                                         |
| `label`    |                                | `aria-label` for the element. The drawing itself is always `aria-hidden`.                                         |

## The kinds

“Live” means a WebGL canvas that runs while on screen. Kinds marked _once_ can still go live with an option (drift, wind, pointer).

| #   | Kind                    | id                       | Built as                                              | By default    |
| --- | ----------------------- | ------------------------ | ----------------------------------------------------- | ------------- |
| 21  | Felt texture            | `felt-texture`           | Canvas: thousands of fibres, a seamless tile          | Once (tile)   |
| 22  | Fluted glass            | `fluted-glass`           | Shader: ribs that bend and frost the source           | Live, pointer |
| 23  | Thermal gradients       | `thermal-gradients`      | Shader: blobs through a heat palette                  | Live, pointer |
| 24  | Water ripples           | `water-ripples`          | Shader: a wave simulation with caustics               | Live, pointer |
| 25  | Speckled graphite       | `speckled-graphite`      | Shader: grain and three layers of specks              | Once (tile)   |
| 26  | Single-hue landscapes   | `single-hue-landscape`   | SVG ridges drawn on the server                        | CSS           |
| 27  | Blueprint grids         | `blueprint-grid`         | CSS gradients, SVG drafting marks                     | CSS           |
| 28  | Halftone                | `halftone`               | Shader: rotated dot screens, mono, duotone or CMYK    | Once          |
| 29  | Grainy gradients        | `grainy-gradient`        | CSS gradients and an SVG noise tile                   | CSS           |
| 30  | Grass texture           | `grass-texture`          | Canvas blades, a tile; wind is a shader over it       | Once (tile)   |
| 31  | Dithered images         | `dithered-image`         | CPU: Atkinson, Floyd–Steinberg or Bayer               | Once          |
| 32  | Paper texture           | `paper-texture`          | Shader: lit surface, fibres, flecks                   | Once (tile)   |
| 33  | Contour lines           | `contour-lines`          | Shader: even-width lines of a height field            | Once          |
| 34  | Cloud sky               | `cloud-sky`              | Shader: lit, warped noise over a sky gradient         | Once          |
| 35  | Pixel mosaics           | `pixel-mosaic`           | Shader: tiles that split near the pointer             | Live, pointer |
| 36  | Lens distortion         | `lens-distortion`        | Shader: bulge, colour fringes, vignette               | Live, pointer |
| 37  | Stippled gradients      | `stippled-gradient`      | Shader: blue-noise dots                               | Once          |
| 38  | Square-dot grids        | `square-dot-grid`        | CSS; a shader when the squares grow under the pointer | CSS           |
| 39  | Blurred photos          | `blurred-photo`          | A picture blurred at bake time, scaled up, plus grain | CSS           |
| 40  | Iridescent shapes       | `iridescent-shapes`      | Three.js shapes with a thin-film sheen                | Live          |
| 41  | Impressionist paintings | `impressionist-painting` | CPU: brush strokes that follow the picture            | Once          |
| 42  | ASCII and pixels        | `ascii-art`              | Shader with a glyph atlas; shimmers, pointer reveals  | Live, pointer |

Each kind's options, defaults and ranges are in `kinds.ts` (the playground's panel is built from them).

**Filters take any source.** Fluted glass, halftone, dither, pixel mosaic, lens distortion, impressionist and ASCII redraw a source: `picture:<name>`, or another background by id (`grainy-gradient`, `thermal-gradients`, `cloud-sky`, `contour-lines`, `single-hue-landscape`). So a halftone cloud sky is `{ source: 'cloud-sky' }`.

## How it works

- **CSS kinds** are rendered on the server: gradients, an SVG noise tile, SVG ridges. No JavaScript unless an option needs it (parallax, pointer).
- **Drawn-once kinds** draw through **one shared WebGL context** (`src/lib/gl/shader.ts`, `renderStill`) into a plain canvas, then free their textures. A page of 22 previews uses one context, not 22 (Chrome allows 16). CPU kinds (felt, dither, impressionist) yield every few milliseconds so the page stays responsive.
- **Tiles** (felt, graphite, grass, paper) are drawn once at tile size and repeated by CSS, so any size costs the same. Their noise wraps, so there is no seam.
- **Live kinds** get their own context, run only while near the screen, and stop drawing when nothing changes (water settles six seconds after the last drop).
- **Same seed, same pixels.** All randomness is a hash of the seed and position, so the live version, the still, the baked image and Download PNG agree.
- **Tone filters level their source** (the darkest and lightest 2% become black and white), so dark pictures still give clear dots and characters.
- **Changing options** redraws (live kinds update in place where they can). The playground waits 140 ms for sliders to settle.

## Sound

Every kind has a quiet sound of its own (`sounds.ts`), off until the visitor taps the site's speaker button: a bed that fits it (lapping water, wind, crickets, a warm hum, a room tone) and, where the pointer does something, a layer that follows how fast it moves (water swishing, paper rustling, a pencil on the blueprint, tiles clicking as they split). Water drips where you tap; options change it too (rain, wind, drift, time of day, the blurred photo's picture).

- `sound` prop: `on` (default) plays while it's on screen; `preview` plays at half the level and only while `soundActive`, so on the overview only the hovered card is heard (on touch screens, the card in the middle of the screen); `off` for none.
- Pointer layers marked `live` play only while the background really moves (`data-mode="live"`), so a still makes no sound it isn't showing.
- The recordings are in `public/sound/lib/backgrounds/`, credited in `public/sound/credits/backgrounds.json` and on `/sounds`. Without the kit (`/sound/kit.js`) it's silent and costs nothing.

## Files

- `Backdrop.tsx`: the React component. `mount.ts`: the core (`mount(el, …)`, `exportImage(…)`), plain TypeScript. Not named `backdrop.ts`: on Windows that would clash with `Backdrop.tsx`.
- `kinds.ts`: every kind's name, options, defaults, colours and tier. `kinds/<id>.ts`: its drawing code, loaded on first use. `kinds/shared.ts`: helpers they share.
- `css-looks.ts`: the CSS kinds' server-rendered looks. `color.ts`: colour helpers.
- `Playground.tsx` and `BackdropCard.tsx`: the lab's `/backgrounds` pages. Not needed in a project.
- `sounds.ts`: each kind's sound and the player for it, loaded on first use.

## Baked images

`npm run bake` (`scripts/bake-backgrounds.mjs`) builds the site, opens a bare page (`/backgrounds/bake`) in headless Chrome, and saves each drawn kind's default look to `public/backgrounds/`:

- `<kind>.webp`, 1600 × 1000 (tiles: one tile at 2×). Under 150 KB, except halftone and stippled dots (about 200 KB): all dots, they bake at a lower density.
- `small/<kind>.webp`, 640 px wide, for preview cards.
- `blur/<picture>.webp`: the blurred photos, small and blurred hard (they're scaled up).

The baked image is what shows while a kind draws, with no WebGL, and with no JavaScript. Run the bake again after changing a kind's defaults.

## Behaviour

- **Reduced motion:** every kind is drawn once. Nothing moves.
- **No WebGL:** shader kinds show their baked image; CPU and CSS kinds draw as usual. A live kind whose canvas fails draws a still instead.
- **No JavaScript:** CSS kinds look the same; the rest show their baked image.
- **Touch:** pointer effects follow touches (water takes a drop where you tap).
- **Text on top:** each kind has an ink colour that reads on it. Busy ones put text on a frosted panel; the tests measure the contrast from the pixels behind the text.
- `destroy()` frees canvases, contexts, textures and listeners; it runs when Astro unmounts the island.

## Moving it into a project

Copy `src/components/backdrop/`, `src/lib/gl/shader.ts`, `glsl.ts` and `blue-noise.ts`, `src/lib/loop.ts` and `reduced-motion.ts`, and `public/backgrounds/`. It needs `gsap` (the frame loop). Iridescent shapes also needs `three` and `src/lib/gl/view.ts`. Each kind's code is loaded on first use, so a page only downloads the kinds it shows.

Without the baked images, set `fallback={false}`: the kind's base colour shows until it's drawn.

For sound, also copy `src/lib/sound.ts`, `public/sound/kit.js` (loaded once in the layout) and `public/sound/lib/backgrounds/`; without them, or with `sound="off"`, it's silent.

## Known limits

- Tested in Chromium with software WebGL only. Real GPUs, Safari and Firefox are not checked yet.
- Halftone and stippled baked images are softer than the drawn version (lower density, stretched).
- Impressionist strokes take a second or two to paint at full screen on a slow machine; the baked image shows meanwhile.
