# Plan: portfolio components lab

## Source

- Instagram reel by **@charles.unemployed** (Charles Liu), posted 2 Dec 2026:
  https://www.instagram.com/reel/Dgdf7OCBXHL/
- Title on the video: **"10 portfolio components that hit different"**
- Caption: "Which one are you stealing for your portfolio? Comment "PORTFOLIOS" and
  I'll send you links to all the sites."
- Credited ("IB"): @viktoroddy, @mr.black.studio, Brice Deguigne, Damir Sokolovsky,
  aron, The Layout District.

### The 10 components

The names come from the reel. The description of each one in section 6 is my reading of
the name, because I haven't seen the video. **Clear** means the name says what it is.
**Check** means the name could mean more than one thing, so compare it with the video or
the creator's link before building.

| # | Component | Reading | Needs WebGL? |
|---|-----------|---------|--------------|
| 1 | Dot matrix reveal | Clear | No (Canvas 2D) |
| 2 | Liquid distortion | Clear | Yes (SVG fallback) |
| 3 | Particle morph | Clear | Yes |
| 4 | Record wall | Check | No |
| 5 | Rift transition | Check | Optional |
| 6 | Floral scramble | Check | No |
| 7 | Grid collage | Clear | No |
| 8 | Book flip | Clear | Optional (page curl) |
| 9 | Warped grid | Check | Yes |
| 10 | Walkthrough zoom | Check | Optional (3D version) |

## Progress

**Phases 0 to 3 are built** (December 2026): the Astro + React project, the shared `lib/`
helpers, the gallery, the Playwright suite, and all ten components: dot matrix reveal, record
wall, floral scramble, grid collage, book flip (v1), liquid distortion (tiers A and B), warped
grid, rift transition (panels and page navigation), particle morph and walkthrough zoom (v1,
2D). See the README for how to run it, and each component's README for its props and known
limits.

Decisions made while building, which change details below:

- **Floral scramble** draws the flowers as SVG shapes used as CSS masks, not Unicode flower
  symbols, so they look the same everywhere. It uses SplitText but not ScrambleText.
- **Grid collage** stores the collage as per-tile transforms in percent and animates them
  with one timeline. Flip is used for the full-screen view, not for the layout change.
- **Scroll-driven sections use `position: sticky`**, not ScrollTrigger pinning. Pinning wraps
  the element in a new div, which breaks React when an island unmounts.
- **Content hidden until JS is ready has no timer fallback.** A timer also fired for islands
  that were simply waiting to be scrolled to, which made content flash. Instead: `<noscript>`,
  `@media (scripting: none)`, and wrappers that show the content if loading or mounting fails.
- **The memory test** visits each demo 4 times, rather than mounting one component 20 times.
- **WebGL: a canvas per element, not one shared full-screen canvas.** A fixed full-screen
  canvas has to be moved to match the page every frame. With native touch scrolling the
  browser scrolls on another thread, so the canvas lags a frame behind and the images
  visibly drift. A canvas inside the element scrolls with it and can't drift. The cost is
  one WebGL context per element, and browsers allow about 16. So `lib/gl/view.ts` only holds
  a context while the element is within a screen height of the viewport, frees it beyond
  that, and only draws while the element is on screen and something changed. This also
  means nothing extra goes in the base layout (no `transition:persist` canvas). `dom-plane`
  isn't needed: each scene is drawn in its own canvas's pixels.
- **Liquid distortion** uses a flow map (a small texture of velocities that fades each
  frame) rather than a single mouse-distance mask. It gives a trail that follows the cursor
  and settles on its own. The brush paints only while moving.
- **Warped grid** bulges the middle toward the camera (a Gaussian lens) instead of pushing
  the edges back. Pushing back shrinks the edges, which then show empty space. The lens is
  capped below the point where it folds over. Clicks undo the lens on the CPU to find the
  tile under the pointer.
- **Tests use software WebGL** (SwiftShader in headless Chromium), which renders at 15–60 fps.
  Tests that screenshot a moving effect freeze the clock with `page.clock`, because a
  screenshot takes longer than the effect takes to settle.
- **Rift transition, panels:** the two halves are clones of the outgoing panel cut with
  `clip-path`, so any content tears the same way. Back plays the same timeline in reverse,
  so the halves seal over the current panel. Reduced motion gets a 0.3 s crossfade.
- **Rift transition, pages:** the keyframes are generated in `astro:before-swap` (not
  `astro:before-preparation`) and added to the *incoming* document's `<head>`, with
  `data-rift` on its `<html>`. Astro keeps both through the swap, and the browser has already
  taken the old page's snapshot by then. It's opt-in (`data-rift` links, and back/forward
  between `data-rift-page` pages) so other navigations keep the normal fade. With reduced
  motion or without View Transitions it does nothing, so the normal navigation runs.
- **Particle morph** samples shapes in the browser (the first at once, the rest when the
  browser is idle) instead of shipping precomputed point files, so shapes stay editable as
  props and the first frame isn't held up. Precomputing is still an option if sampling ever
  shows up in a profile on a phone. Without WebGL a 2D canvas draws the shape as dots.
- **Walkthrough zoom is v1 only (2D DOM).** Instead of each image scaling up and fading, every
  scene contains a window with the next scene in it, and the view zooms exponentially around
  the one point that stays still, so the window lands exactly on the screen. A sticky stage,
  not a pinned one. The snap is its own (via Lenis's `scrollTo`), not ScrollTrigger's, which
  fights Lenis. The first frame is rendered on the server so nothing jumps at hydration.
  v2 (a 3D camera path) isn't built.

Next: check everything on a real phone and in Safari, compare the five **Check** readings
with the video, then phase 4 (stretch tiers) only where wanted, and phase 5 (port).

## 1. Goal

Build each component on its own in this repo, test it, then port the ones that work
into the product. The test repo uses the same stack as the products, **Astro + React**,
so a component that works here works there.

Each component has two layers:
- **Core:** plain TypeScript with no React and no Astro. All the animation lives here.
- **React wrapper:** a small component that calls the core from `useEffect`. Astro pages
  use it as an island.

Keeping the core framework-free means the same code also works from a plain Astro
`<script>` when a component doesn't need React (e.g. a scrambled heading), and it
survives a future framework change.

## 2. Stack

| Need | Choice | Used by |
|------|--------|---------|
| Site / build | **Astro + `@astrojs/react` + TypeScript** | All |
| Page transitions | Astro **`<ClientRouter />`** (built-in View Transitions) | 5 and the gallery |
| Responsive images | Astro **`<Image />` / `getImage()`** | 4, 7, 9 |
| Animation | **GSAP** with its plugins. All are free for commercial use. | All |
| ↳ ScrollTrigger | Start or scrub animations on scroll | 1, 7, 10 |
| ↳ Flip | Animate between two layouts | 7 |
| ↳ ScrambleText, SplitText | Text scramble, per-letter animation | 6 |
| ↳ Draggable, Inertia | Drag with momentum | 4, 8, 9 |
| Smooth scroll | **Lenis** | 9, 10 and the gallery page |
| WebGL / 3D | **Three.js** (incl. `MeshSurfaceSampler` add-on) | 2, 3, 9 (5, 8, 10 only in their stretch versions) |
| Tweaking values during dev | **lil-gui** (dev only, never shipped) | All |
| Tests | **Playwright** | All |

## 3. Repo layout

```
test-repo/
  astro.config.mjs              # Astro + @astrojs/react
  playwright.config.ts          # runs tests against `astro build && astro preview`
  src/
    layouts/
      Base.astro                # <ClientRouter />, Lenis, rift page transitions
    pages/
      index.astro               # gallery linking every demo
      c/
        dot-matrix-reveal.astro # one demo page per component
        ...
    lib/                        # shared helpers, framework-free
      loop.ts                   # one requestAnimationFrame loop for all components
      in-view.ts                # IntersectionObserver: pause when off-screen
      reduced-motion.ts         # prefers-reduced-motion check
      pointer.ts                # mouse/touch position + smoothed velocity
      scroll.ts                 # Lenis + ScrollTrigger, set up once, survives navigation
      gl/
        view.ts                 # a canvas per element; holds a WebGL context only near the screen
        utils.ts                # cover-fit UVs, full-screen triangle, image loading, noise
    components/
      dot-matrix-reveal/
        dot-matrix-reveal.ts    # core: mount(el, options) -> { destroy }
        DotMatrixReveal.tsx     # React wrapper
        README.md               # what it does, props, how to port it
      liquid-distortion/
      particle-morph/
      record-wall/
      rift-transition/
      floral-scramble/
      grid-collage/
      book-flip/
      warped-grid/
      walkthrough-zoom/
  tests/
    smoke.spec.ts               # loads each demo, screenshots it, fails on console errors
```

`lib/gl/view.ts` is the shared WebGL piece (it replaced the planned shared canvas and
`dom-plane`; see Progress). Liquid distortion, warped grid and particle morph use it.

## 4. Astro + React specifics

**The wrapper pattern.** The wrapper renders the real content on the server and loads
the core in the browser only. Heavy libraries like Three.js are imported inside
`useEffect`, so they never run on the server and only download when the component is used.

```tsx
// DotMatrixReveal.tsx
export default function DotMatrixReveal(props: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let instance: { destroy(): void } | undefined;
    let cancelled = false;
    import('./dot-matrix-reveal').then(({ mount }) => {
      if (!cancelled) instance = mount(ref.current!, props);
    });
    return () => { cancelled = true; instance?.destroy(); };
  }, []);
  return <div ref={ref}><img src={props.src} alt={props.alt} /></div>;
}
```

```astro
---
import DotMatrixReveal from '../../components/dot-matrix-reveal/DotMatrixReveal';
---
<DotMatrixReveal client:visible src="/work/hero.jpg" alt="Project hero" />
```

**Which `client:` directive.**
- `client:visible` for almost everything. The island loads when scrolled into view.
- `client:load` only for what's on screen at first load (a hero reveal, the main headline).
- Avoid `client:only`. It skips server rendering, so the real image or text would be
  missing from the HTML.

**WebGL across islands.** Each WebGL island has its own canvas inside its element
(`lib/gl/view.ts`), so it scrolls with the page and can't drift behind it. A context is held
only while the element is within a screen height of the viewport, which keeps the page under
the browser's limit of about 16, and is released when the island unmounts on navigation.
Nothing WebGL-related lives in the base layout.

**Page navigation with `<ClientRouter />`.** The page swaps without a full reload, so:
- Lenis and ScrollTrigger are created once in `lib/scroll.ts`. Call
  `ScrollTrigger.refresh()` on `astro:after-swap`, and reset scroll to the top.
- Islands on the old page are unmounted, so `destroy()` must run then. The tests check
  that nothing is left behind after navigating away and back.
- Plain `<script>` setup that must run on every page goes in an `astro:page-load` listener.

**Images.** Use `<Image />` for DOM images. For WebGL textures, get an optimised URL with
`getImage()` in the page's frontmatter and pass it to the island as a prop.

## 5. Rules every component follows

The rules are what make a component easy to port later.

```ts
export function mount(el: HTMLElement, options?: Partial<Options>): { destroy(): void }
```

- **Real content is server-rendered.** The `<img>` or text is still there for SEO and
  screen readers, and the canvas or animated letters are `aria-hidden`.
- **Reduced motion:** if the user prefers reduced motion, show the final state right away.
- **No WebGL:** fall back to the plain image or text without breaking the page.
- **Touch:** anything triggered by hover also has a tap or scroll version.
- **Off-screen:** pause rendering when the component isn't visible.
- **DPR capped at 2** so 3x phones don't render 9x the pixels.
- **`destroy()` removes everything:** listeners, observers, GSAP tweens, GL resources.
  Mounting and destroying 20 times must not leak memory.
- **No global state in a component.** Two instances on one page must work. The shared
  renderer and scroll in `lib/` are the only singletons.

## 6. Components

### 1. Dot matrix reveal

**What it is:** an image, logo or headline first appears as a grid of dots. The dots grow
in a wave, sized by how bright each part of the image is, then resolve into the full
image (or stay as dots as the final look).

**How to build it**
1. Draw the source (image, or text drawn to a canvas) onto a small offscreen canvas at
   grid size (e.g. 80×50). Read each cell's brightness with `getImageData`.
2. Give each cell a delay based on its distance from the reveal origin (centre, a corner,
   or the cursor), plus a little random jitter.
3. Animate one `progress` value 0→1 with GSAP, started by ScrollTrigger when the element
   enters the view.
4. Each frame, draw circles with `radius = cellSize/2 × brightness × ease(progress − delay)`.
5. At the end, crossfade to the real `<img>` (or keep the dots).

Canvas 2D is fine up to about 10k dots. For full-screen use, move it to a fragment shader:
`cell = floor(uv × grid)`, sample the texture at the cell centre, draw a `smoothstep` circle.

**Options:** grid size, dot shape (circle or square/LED), colour (from the image or one
brand colour), reveal origin, duration, keep-dots-at-end.

**Done when:** it reveals on scroll, works on images and text, and holds 60 fps on a
mid-range phone.

### 2. Liquid distortion

**What it is:** an image warps like liquid around the cursor or on hover. Ripples trail
the mouse and settle back when it stops.

**How to build it** (three tiers, cheapest first):
- **A. SVG filter, no WebGL:** `feTurbulence` + `feDisplacementMap`, with GSAP animating
  `scale` on hover. This is also the fallback.
- **B. Shader, the main version:** a WebGL plane over the image (built as a canvas inside the element). The fragment shader
  offsets the UVs by `noise(uv × frequency + time) × strength × mask`, where `mask` falls
  off with distance from the mouse and `strength` follows smoothed mouse speed. An
  optional slight RGB split uses the same strength.
- **C. Fluid simulation (stretch):** a GPU fluid sim whose velocity texture drives the
  displacement. This gives the most "liquid" look and is the heaviest.

**Options:** strength, radius, noise frequency, settle speed, RGB split, trigger
(hover, always, scroll speed).

**Done when:** tier B runs at 60 fps, stays pixel-aligned while scrolling, and touch
gets a tap ripple.

### 3. Particle morph

**What it is:** thousands of particles form a shape (logo, 3D model, image or word), then
fly apart and re-form as the next shape, for example when switching between projects.

**How to build it**
1. For each shape, take the same number of points N. From a 3D model, use Three.js
   `MeshSurfaceSampler`. From an image or text, use the bright pixels of a canvas.
2. Do the sampling once ahead of time and save the points to a file, so the browser
   doesn't do it on load. Shuffle the points so a phone can read just the first part.
3. Give the particles two position attributes, `from` and `to`. The vertex shader blends
   them using `progress`, with a per-particle delay, and adds swirl noise that peaks
   halfway through.
4. GSAP animates `progress`. When it finishes, the next shape becomes the new `to`.
5. Optional: particles move away from the cursor.

**Counts:** 30–50k on desktop, about 10k on phones.

**Reference:** Brice Deguigne (credited in the reel) does this on his site, and his
write-up covers the sampling and transitions: https://www.bricelab.dev/ ·
https://tympanus.net/codrops/?p=126514

**Done when:** it morphs smoothly between 3+ shapes on desktop and phone, and shows a
still image of the shape without WebGL.

### 4. Record wall — *check against the video*

**What it is (my reading):** a wall of record sleeves, one per project or favourite album.
Hovering pulls the vinyl out of its sleeve and spins it, and clicking opens the project.

**How to build it** (no WebGL):
1. A CSS grid of cards. Each card has the sleeve (cover image) and a disc behind it.
2. On hover, GSAP slides the disc out and spins it. The sleeve tilts a little toward the
   cursor using CSS 3D `perspective`.
3. For large collections, make the wall draggable (Draggable + Inertia).
4. Optional: play a short audio clip when the user clicks.

**Done when:** 50+ records stay smooth (only the hovered card animates, transforms only),
and tap works on touch.

### 5. Rift transition — *check against the video*

**What it is (my reading):** a transition between pages or sections. The screen tears
open along a jagged line and the two halves pull apart to show the next view.

**How to build it**
1. **v1, DOM:** generate a random jagged line. Show the outgoing view as two copies, one
   clipped above the line and one below (`clip-path: polygon(...)`). GSAP pulls them apart
   with a slight rotation while the next view sits underneath.
2. Start with sections or full-screen hero panels. Then hook it up to page navigation
   through Astro's `<ClientRouter />`: a custom `transition:animate` whose keyframes
   open a jagged `clip-path` gap in the old page as the new one shows through. Generate
   the keyframes in `astro:before-preparation` so the line is different every time.
   Browsers without View Transitions get Astro's fade fallback.
3. **v2, WebGL (stretch):** for image-to-image transitions, a shader tears along a noise
   line with a glowing edge.

**Done when:** it runs both ways (forward and back), the line is different every time,
and reduced motion gets a fade.

### 6. Floral scramble — *check against the video*

**What it is (my reading):** text that scrambles through flower symbols
(✿ ❀ ❁ ✾ ❃) before settling into the real words, on load or on hover.

**How to build it** (no WebGL):
1. GSAP ScrambleText with `chars: "✿❀❁✾❃✻"`, staggered line by line using SplitText.
2. If the symbols look different across devices, use small inline SVG flowers instead.
3. Give each letter a fixed width so the text doesn't jump around while scrambling.
4. Screen readers get the real text through `aria-label`, and the animated letters are
   `aria-hidden`.

**Another possible reading:** flower images that scatter and re-form into a layout. The
video will show which one.

**Done when:** it looks the same in Chrome, Safari and Firefox, and the text never shifts
layout.

### 7. Grid collage

**What it is:** images start as a messy collage (overlapping, rotated) and snap into a
clean grid, or the other way, on scroll or click.

**How to build it** (no WebGL):
1. Lay out the collage state with random rotation and position.
2. Use GSAP Flip to record that state, switch a class to the grid layout, and animate
   between the two with a stagger.
3. For a scroll-driven version, tie it to ScrollTrigger with `scrub`.
4. Clicking an image uses Flip to grow it to full screen.

**Done when:** 20+ images animate smoothly, and images lazy-load at the right size
(`srcset`).

### 8. Book flip

**What it is:** case studies shown as a book. You drag a page corner or click to turn the
page.

**How to build it**
1. **v1, CSS 3D:** each sheet has a front and a back face, `transform-origin: left`,
   rotates 0 to −180° on Y, and uses `backface-visibility: hidden`. Swap the stacking
   order halfway through the turn.
2. Draggable on the corner maps drag distance to rotation. When released, the page snaps
   open or shut. A gradient shadow follows the angle.
3. **v2, page curl (stretch):** a WebGL plane that bends around a moving cylinder in the
   vertex shader. The `page-flip` library is a faster option if control matters less.
4. On phones, show one page at a time and swipe.

**Done when:** arrow keys turn pages, and the pages are real DOM content in reading order.

### 9. Warped grid — *check against the video*

**What it is (my reading):** a large, draggable grid of project images that bends. Tiles
curve or bulge as you drag, like looking through a lens, and settle when you stop.

**How to build it** (needs the shared WebGL view):
1. An endless grid: tile positions wrap around, so dragging never hits an edge.
2. Drag with pointer events plus momentum. Drag speed feeds a shader uniform.
3. The vertex shader pushes tiles back by their distance from the centre (lens curve)
   and bends them in proportion to drag speed.
4. Clicking a tile zooms it to full screen.

**Done when:** dragging 50+ tiles holds 60 fps (textures load lazily), and touch drag works.

### 10. Walkthrough zoom — *check against the video*

**What it is (my reading):** scrolling moves you forward through a series of scenes. You
zoom into one image, pass through it, and arrive at the next.

**How to build it**
1. **v1, 2D:** a pinned section scrubbed by ScrollTrigger. Images are stacked so each
   scales up until it fills the screen and fades, revealing the next. Each scene can sit
   inside a "window" in the one before it.
2. **v2, 3D:** a Three.js scene with project frames placed along a curved path
   (`CatmullRomCurve3`). Scroll progress moves the camera along the path, looking ahead.
   Fog hides what's far away. Lenis keeps the scroll smooth.
3. Phones get v1.

**Done when:** scrolling up runs it backward cleanly, and it never stalls mid-scene.

## 7. Phases

Ordered so the easy, no-WebGL components come first and the shared WebGL piece is built
once before the components that need it.

| Phase | Work | Output |
|-------|------|--------|
| 0 | Scaffold Astro + React + TS, `Base.astro` with ClientRouter and Lenis, gallery page, `lib/` helpers, Playwright smoke test | Empty gallery that builds and passes tests |
| 1 | No WebGL: **6** Floral scramble, **7** Grid collage, **4** Record wall, **8** Book flip (v1), **1** Dot matrix reveal | 5 demos |
| 2 | Shared `gl/view`, then **2** Liquid distortion, **9** Warped grid | 2 demos |
| 3 | **5** Rift transition, **3** Particle morph, **10** Walkthrough zoom | 3 demos |
| 4 | Stretch tiers (fluid sim, page curl, WebGL rift) if wanted | Upgrades |
| 5 | Port the winners into the product | Components in the product |

Porting is a copy, because the test repo and the products share a stack: copy the
component's folder and `src/lib/`, then use the React wrapper as an island. If several
products end up using these, turn `lib/` and the components into one shared package
instead of copying.

## 8. Test checklist for each component

- [ ] 60 fps on a mid-range phone (Chrome DevTools performance panel, 4x CPU throttle)
- [ ] Reduced motion shows the final state
- [ ] Works with WebGL turned off
- [ ] Hover effects have a touch version
- [ ] Pauses when scrolled off-screen
- [ ] Mount and destroy 20 times with no memory growth
- [ ] Navigate away and back with `<ClientRouter />`: no leftover listeners, triggers or GL objects
- [ ] Real content is in the server HTML (view source shows the image or text)
- [ ] Three.js isn't in the bundle of a page that doesn't use it
- [ ] No console errors (Playwright)
- [ ] Content readable by a screen reader

## 9. Open questions

1. **Do my readings of 4, 5, 6, 9 and 10 match the video?** A screenshot of each one, or
   the creator's links, would settle it.
