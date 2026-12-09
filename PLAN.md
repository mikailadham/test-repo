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

The names come from the reel. The description of each one in section 5 is my reading of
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

## 1. Goal

Build each component on its own in this repo, test it, then port the ones that work
into the product. Nothing here should depend on the product's framework.

## 2. Stack

| Need | Choice | Used by |
|------|--------|---------|
| Dev server / build | **Vite + TypeScript** | All |
| Animation | **GSAP** with its plugins. All are free for commercial use. | All |
| ↳ ScrollTrigger | Start or scrub animations on scroll | 1, 7, 10 |
| ↳ Flip | Animate between two layouts | 7 |
| ↳ ScrambleText, SplitText | Text scramble, per-letter animation | 6 |
| ↳ Draggable, Inertia | Drag with momentum | 4, 8, 9 |
| Smooth scroll | **Lenis** | 9, 10 and the gallery page |
| WebGL / 3D | **Three.js** (incl. `MeshSurfaceSampler` add-on) | 2, 3, 5, 8, 9, 10 |
| Tweaking values during dev | **lil-gui** (dev only, never shipped) | All |
| Tests | **Playwright** | All |

## 3. Repo layout

```
test-repo/
  index.html                    # gallery page linking every demo
  src/
    core/                       # shared helpers
      loop.ts                   # one requestAnimationFrame loop for all components
      in-view.ts                # IntersectionObserver: pause when off-screen
      reduced-motion.ts         # prefers-reduced-motion check
      pointer.ts                # mouse/touch position + smoothed velocity
      gl/
        renderer.ts             # one shared full-screen canvas + renderer
        dom-plane.ts            # a WebGL plane locked to a DOM element's position and size
    components/
      dot-matrix-reveal/        # each folder: index.ts, demo.html, README.md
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

`gl/dom-plane.ts` is the key shared piece. Liquid distortion, warped grid, and the
WebGL versions of rift and book flip all need an image drawn by WebGL that sits exactly
where the real `<img>` is and follows it on scroll. Build it once.

## 4. Rules every component follows

The rules are what make a component easy to port later.

```ts
export function mount(el: HTMLElement, options?: Partial<Options>): { destroy(): void }
```

- **Real content stays in the DOM.** The `<img>` or text is still there for SEO and
  screen readers, and the canvas or animated letters are `aria-hidden`.
- **Reduced motion:** if the user prefers reduced motion, show the final state right away.
- **No WebGL:** fall back to the plain image or text without breaking the page.
- **Touch:** anything triggered by hover also has a tap or scroll version.
- **Off-screen:** pause rendering when the component isn't visible.
- **DPR capped at 2** so 3x phones don't render 9x the pixels.
- **`destroy()` removes everything:** listeners, observers, GSAP tweens, GL resources.
  Mounting and destroying 20 times must not leak memory.
- **No global state.** Two instances on one page must work.

## 5. Components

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
- **B. Shader, the main version:** a `dom-plane` over the image. The fragment shader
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
   with the View Transitions API where the browser supports it, and a plain fade where
   it doesn't.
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

**How to build it** (needs the shared `dom-plane`):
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

## 6. Phases

Ordered so the easy, no-WebGL components come first and the shared WebGL piece is built
once before the components that need it.

| Phase | Work | Output |
|-------|------|--------|
| 0 | Scaffold Vite + TS, gallery page, `core/` helpers, Playwright smoke test | Empty gallery that builds and passes tests |
| 1 | No WebGL: **6** Floral scramble, **7** Grid collage, **4** Record wall, **8** Book flip (v1), **1** Dot matrix reveal | 5 demos |
| 2 | Shared `gl/dom-plane`, then **2** Liquid distortion, **9** Warped grid | 2 demos |
| 3 | **5** Rift transition, **3** Particle morph, **10** Walkthrough zoom | 3 demos |
| 4 | Stretch tiers (fluid sim, page curl, WebGL rift) if wanted | Upgrades |
| 5 | Port the winners into the product | Thin wrappers for the product's framework |

Porting is small because of the `mount` / `destroy` rule. In React, for example:

```ts
useEffect(() => mount(ref.current!, options).destroy, []);
```

## 7. Test checklist for each component

- [ ] 60 fps on a mid-range phone (Chrome DevTools performance panel, 4x CPU throttle)
- [ ] Reduced motion shows the final state
- [ ] Works with WebGL turned off
- [ ] Hover effects have a touch version
- [ ] Pauses when scrolled off-screen
- [ ] Mount and destroy 20 times with no memory growth
- [ ] No console errors (Playwright)
- [ ] Content readable by a screen reader

## 8. Open questions

1. **Do my readings of 4, 5, 6, 9 and 10 match the video?** A screenshot of each one, or
   the creator's links, would settle it.
2. **What is the product built with?** (React/Next.js, Vue, Svelte, Webflow, Framer…)
   This decides how phase 5 wraps the components.
