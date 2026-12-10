# Portfolio components lab

The test repo for the ten components from the reel “10 portfolio components that hit different” (@charles.unemployed). Each component is built and tested here on its own, then moved into real projects. Same stack as the projects: **Astro + React**, with GSAP and Lenis.

The full plan is in [PLAN.md](PLAN.md). A second set of ten effects, from live sites, is planned in [PLAN-2.md](PLAN-2.md).

## Run it

```sh
npm install
npm run dev        # http://localhost:4321
npm test           # builds, serves the build, runs Playwright on desktop and phone sizes
npm run check      # type check
npm run format     # Prettier
npm run images     # regenerate the demo artwork in src/assets/demo/
```

## Components

| #   | Component         | Status |
| --- | ----------------- | ------ |
| 1   | Dot matrix reveal | Built  |
| 2   | Liquid distortion | Built  |
| 3   | Particle morph    | Built  |
| 4   | Record wall       | Built  |
| 5   | Rift transition   | Built  |
| 6   | Floral scramble   | Built  |
| 7   | Grid collage      | Built  |
| 8   | Book flip         | Built  |
| 9   | Warped grid       | Built  |
| 10  | Walkthrough zoom  | Built  |

Each built component has a demo page at `/c/<name>` and a README in its folder with props, behaviour and known limits.

## Layout

```
src/
  components/<name>/
    <name>.ts          core: mount(el, options) -> { destroy }. Plain TypeScript, no React.
    <Name>.tsx         React wrapper, used as an Astro island
    <name>.css
    README.md
  lib/                 shared helpers: one animation loop, scroll (Lenis + ScrollTrigger),
                       in-view, pointer, reduced motion, pending-content reveal
  lib/gl/              WebGL: a canvas per element with its context managed (view.ts), helpers
  layouts/Base.astro   ClientRouter, smooth scroll, error handling for islands
  pages/c/<name>.astro demo pages
  assets/demo/         generated artwork (no stock photos, no licences)
tests/                 Playwright
```

## Moving a component into a project

1. Install what it uses: `npm i gsap lenis` (plus `@astrojs/react`, `react`, `react-dom` if the project doesn't have them). Liquid distortion, warped grid and particle morph also need `npm i three` (and `npm i -D @types/three`).
2. Copy `src/lib/` and the component's folder. `src/lib/gl/` is only needed by the three WebGL components above.
3. In the project's base layout, add the same three things as `src/layouts/Base.astro`:
   ```astro
   <head>
     <ClientRouter />
     <noscript>
       <style>
         [data-motion-pending] {
           visibility: visible;
         }
       </style>
     </noscript>
   </head>
   <body>
     <slot />
     <script>
       import { startScroll } from '../lib/scroll';
       import { revealPending } from '../lib/pending';
       startScroll();
       document.addEventListener('astro:hydration-error', (e) => revealPending(e.target as Element));
     </script>
   </body>
   ```
   For the rift page transition, also call `enableRiftPageTransitions()` in that script (see `src/components/rift-transition/README.md`).
4. Copy the `[data-motion-pending]` rules from `src/styles/global.css`. The wrappers also use the `.btn` and `.label` classes for buttons and small labels, so copy those or style your own.
5. Use it: `<RecordWall client:visible records={projects} />`.

## Rules every component follows

- Real content is server-rendered. Animations are layered on top and the canvas is `aria-hidden`.
- Reduced motion shows the final state. No JS, or a failed load, shows the content.
- Hover effects have a touch version. Keyboard works.
- Nothing runs a frame loop while idle or off-screen. Canvas pixel density is capped at 2.
- `destroy()` removes everything, and runs when Astro unmounts the island on page navigation.
- Heavy code is imported inside `useEffect`, so it only loads in the browser, when used.

## What's tested, and what isn't yet

Automated (`npm test`: 88 tests at desktop and phone size, of which 82 run because some are mouse-only or touch-only; Chromium with software WebGL):

- every demo page loads and scrolls through with no console errors, and no content is left hidden
- each page's real content is in the server HTML
- the behaviour of each component (bloom settles, full screen opens and closes with focus returned, toggle, hover and two-tap touch, page turns with buttons and keys, dot reveal resolves, liquid stirs and settles back pixel-exact, tap ripple, SVG version, grid drag by mouse and by real touch events without scrolling the page, keyboard open, click lands on the tile under it, rift panels tear forward and seal back by button, key and swipe, the page tear runs forward and back with a new line each time and cleans up after itself, particle morph switches shape and queues clicks made mid-morph, the walkthrough's windows are the right size, it settles on the scene you were heading for in both directions, and clicking a window or focusing a link walks to that scene)
- with WebGL switched off: liquid distortion uses the SVG filter, the warped grid shows its list and still opens images, particle morph draws its shape on a 2D canvas and still switches
- Three.js is only downloaded on pages that use it
- reduced motion (including the rift crossfade, particles switching at once, and the walkthrough as a plain list)
- navigating between pages with ClientRouter leaves nothing mounted behind
- 40 page visits (each component mounted and destroyed 4 times) don't leak: the heap grew about 1.2 MB in the last run (the test fails above 4 MB), and Chrome never warned about too many WebGL contexts

Not checked yet:

- frame rate on a real mid-range phone, and the WebGL components on a real GPU (tests run in headless Chrome with software WebGL, at about 15–60 fps)
- Safari and Firefox (only Chromium is installed in this environment). The rift page tear needs View Transitions: Safari 18+, Firefox 144+
- a pass with a real screen reader
