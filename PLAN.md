# Plan: portfolio components lab

## Source

- Instagram reel by **@charles.unemployed** (Charles Liu), posted 2 Dec 2026:
  https://www.instagram.com/reel/Dgdf7OCBXHL/
- Title on the video: **"10 portfolio components that hit different"**
- Caption: "Which one are you stealing for your portfolio? Comment "PORTFOLIOS" and
  I'll send you links to all the sites."
- Credited ("IB"): @viktoroddy, @mr.black.studio, Brice Deguigne, Damir Sokolovsky,
  aron, The Layout District.

### What we know and what we don't

| # | Component | Status |
|---|-----------|--------|
| 1 | Dot matrix reveal | Confirmed (shown on the video cover) |
| 2 | Liquid distortion | Confirmed (shown on the video cover) |
| 3–10 | ? | **Unknown.** They're only in the video, which could not be watched from here. |

To fill in 3–10, either watch the reel and list the names, or comment "PORTFOLIOS" on it
to get the creator's links. Then add each one below using the template in section 5.

## 1. Goal

Build each component on its own in this repo, test it, then port the ones that work
into the product. Nothing here should depend on the product's framework.

## 2. Stack

| Need | Choice | Why |
|------|--------|-----|
| Dev server / build | **Vite + TypeScript** | Fast, no framework lock-in |
| Timelines, scroll triggers | **GSAP + ScrollTrigger** | Industry standard, free for commercial use (plugins included) |
| Smooth scroll | **Lenis** | Pairs with ScrollTrigger; most award-style portfolios use it |
| WebGL | **Three.js** | Needed for the liquid effect and for 3D or particle components later. OGL is a lighter option if only 2D shaders are needed. |
| Tweaking values during dev | **lil-gui** | Dev only, never shipped |
| Tests | **Playwright** | Screenshot and console-error check per demo |

## 3. Repo layout

```
test-repo/
  index.html                  # gallery page linking every demo
  src/
    core/                     # shared helpers
      loop.ts                 # one requestAnimationFrame loop for all components
      in-view.ts              # IntersectionObserver: pause when off-screen
      reduced-motion.ts       # prefers-reduced-motion check
      webgl.ts                # WebGL support check, DPR cap (max 2)
    components/
      dot-matrix-reveal/
        index.ts              # mount(el, options) -> { destroy }
        demo.html
        README.md             # what it does, options, how to port it
      liquid-distortion/
        index.ts
        distortion.frag
        demo.html
        README.md
  tests/
    smoke.spec.ts             # loads each demo, screenshots it, fails on console errors
```

## 4. Rules every component follows

The rules are what make a component easy to port later.

```ts
export function mount(el: HTMLElement, options?: Partial<Options>): { destroy(): void }
```

- **Real content stays in the DOM.** The `<img>` or text is still there for SEO and
  screen readers, and the canvas is `aria-hidden`.
- **Reduced motion:** if the user prefers reduced motion, show the final state right away.
- **No WebGL:** fall back to the plain image or text without breaking the page.
- **Off-screen:** pause rendering when the component isn't visible.
- **DPR capped at 2** so 3x phones don't render 9x the pixels.
- **`destroy()` removes everything:** listeners, observers, GSAP tweens, GL context.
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
2. For each cell, compute a delay from its distance to the reveal origin (centre, a corner,
   or the cursor), plus a little random jitter.
3. Animate one `progress` value 0→1 with a GSAP timeline, started by ScrollTrigger when
   the element enters the view.
4. Each frame, draw circles with `radius = cellSize/2 × brightness × ease(progress − delay)`.
5. At the end, crossfade to the real `<img>` (or keep the dots).

**Canvas 2D or shader:** start with Canvas 2D, which is fine up to about 10k dots.
If it needs to run full-screen or on many images at once, move it to a fragment shader:
`cell = floor(uv × grid)`, sample the texture at the cell centre, and draw a
`smoothstep` circle mask.

**Options:** grid size, dot shape (circle or square/LED), colour (from the image or one
brand colour), reveal origin, duration, keep-dots-at-end.

**Done when:** it reveals on scroll, works on images and text, holds 60 fps on a
mid-range phone, and reduced motion shows the final image.

### 2. Liquid distortion

**What it is:** an image warps like liquid around the cursor or on hover. Ripples trail
the mouse and settle back when it stops.

**How to build it** (three tiers, cheapest first):
- **A. SVG filter, no WebGL:** `feTurbulence` + `feDisplacementMap`, with GSAP animating
  `scale` on hover. Good for buttons and headings. Build this first as the fallback.
- **B. Shader, the main version:**
  1. Put a Three.js plane exactly over the `<img>` and keep it in sync on scroll and resize.
  2. In the fragment shader, offset the UVs by `noise(uv × frequency + time) × strength × mask`.
     `mask` falls off with distance from the mouse.
  3. Drive `strength` from smoothed mouse velocity, so fast moves give big ripples and
     stopping lets it settle.
  4. Optional: a slight RGB split, scaled by the same strength.
- **C. Fluid simulation (stretch):** a GPU fluid sim (velocity and dye buffers), with its
  velocity texture used as the displacement. This is the most "liquid" look and the
  heaviest. Brice Deguigne's site (credited in the reel) uses a mouse-driven fluid sim:
  https://www.bricelab.dev/ (write-up: https://tympanus.net/codrops/?p=126514)

**Options:** strength, radius, noise frequency, settle speed, RGB split on/off,
trigger (hover, always, scroll velocity).

**Done when:** tier B runs at 60 fps, the plane stays pixel-aligned while scrolling,
touch devices get a tap or scroll ripple instead of hover, and with no WebGL it falls
back to tier A or to the plain image.

### 3–10. To be filled in

Copy this template for each one once the names are known:

```
### N. <Name>
What it is:
Example site:
How to build it:
Options:
Done when:
```

The credited designers point to the kinds of effects likely in the video. These are
guesses to check against it, not things the reel is confirmed to show. From Brice
Deguigne's site: a wireframe reveal wave, particles morphing between project shapes,
and a mouse-stirred particle field.

## 6. Phases

| Phase | Work | Output |
|-------|------|--------|
| 0 | Scaffold Vite + TS, gallery page, `core/` helpers, Playwright smoke test | Empty gallery that builds and passes tests |
| 1 | Dot matrix reveal | Demo + README + passing test |
| 2 | Liquid distortion (tiers A and B, then C if wanted) | Demo + README + passing test |
| 3 | Fill in components 3–10, then build them one at a time | One demo each |
| 4 | Port the winners into the product | Thin wrappers for the product's framework |

Porting is small because of the `mount` / `destroy` rule. In React, for example:

```ts
useEffect(() => mount(ref.current!, options).destroy, []);
```

## 7. Test checklist for each component

- [ ] 60 fps on a mid-range phone (Chrome DevTools performance panel, 4x CPU throttle)
- [ ] Reduced motion shows the final state
- [ ] Works with WebGL turned off
- [ ] Pauses when scrolled off-screen
- [ ] Mount and destroy 20 times with no memory growth
- [ ] No console errors (Playwright)
- [ ] Content readable by a screen reader

## 8. Open questions

1. **What are components 3–10?** Watch the reel or get the creator's links.
2. **What is the product built with?** (React/Next.js, Vue, Svelte, Webflow, Framer…)
   This decides how phase 4 wraps the components.
