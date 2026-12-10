# Plan, set 2: ten effects from real sites

The second set: ten effects from live sites, built here the same way as the first ten
(see [PLAN.md](PLAN.md)). Same stack, rules, folder layout and tests. In the gallery they
become components 11 to 20.

## Progress

**All ten are built**, each with a demo page (`/c/<slug>`), a README in its folder, and
tests. The plan below is what I set out to do; this list is what changed while building.

- **No `lib/gl/tiles.ts` refactor.** The warped grid is left as it was (its tests still pass
  untouched). The new pieces it would have shared are in `lib/gl/atlas.ts` instead: many
  images drawn into one texture, loaded lazily, used by the cylinder carousel (19) and the
  hyperspace tunnel (17).
- **No `lib/sticky-stage.ts` or `lib/gl/sample.ts`.** Each sticky-stage component works out
  its own progress in a few lines; a shared module would have been bigger than what it
  saved. The disintegration (14) uses Three.js's `MeshSurfaceSampler` directly.
- **Genie scroll (15) has no WebGL.** Each card is drawn in strips on a 2D canvas. It's
  cheaper, needs no Three.js download, and keeps up with touch scrolling on phones.
- **Clip-path reveal (18)** wipes with `inset(… round …)` so the corners stay rounded.
- **3D page flythrough (12)** gives each section its own perspective instead of using Flip.
  It folds in and out from where you are and lands back on the same section. The
  HTML-in-Canvas tier (phase D) isn't done.
- **Agentic build (20)** builds the top of the page on load and the rest as you scroll to
  it. I couldn't open saai.pro from here, so this is my reading of the description.
- **Fallbacks without WebGL**, where they differ from the plan:
  - click momentum (13) draws shaded balls on a 2D canvas that still get knocked about;
  - particle disintegration (14) shows its steps as plain text;
  - product flip (16) draws a flat can on a 2D canvas that still changes flavour.
- **Artwork made at runtime.** Can labels (16) are drawn on a canvas in the browser, and the
  3D objects are built from geometry. The project tiles (17, 19) reuse the covers and heroes
  from set 1 with new fictional project names (`src/data/demo-projects.ts`). Nothing new was
  added to `scripts/make-demo-images.mjs`.
- **Slug:** object click momentum is `click-momentum`.

## Source

| #   | Effect                  | Site                                | By                                                                        | The site loads                       |
| --- | ----------------------- | ----------------------------------- | ------------------------------------------------------------------------- | ------------------------------------ |
| 11  | Liquid cursor reveal    | landonorris.com                     | OFF+BRAND                                                                 | Webflow, Three.js r174, Lenis        |
| 12  | 3D page flythrough      | shopify.com/editions/fall2026       | Shopify (the button in the bottom-left corner, in Chrome)                 | HTML-in-Canvas + WebGPU, Rive, Lenis |
| 13  | Object click momentum   | lusion.co                           | Lusion                                                                    | Three.js r158                        |
| 14  | Particle disintegration | igloo.inc                           | Abeto and Bureaux                                                         | Three.js r165                        |
| 15  | Genie scroll            | synchronized.studio                 | Synchronized Studio                                                       | Nuxt, one full-screen WebGL canvas   |
| 16  | 3D product flip         | manayerbamate.com                   | MANA                                                                      | Three.js r141                        |
| 17  | Hyperspace tunnel       | joshpuckett.me (at the very bottom) | Josh Puckett                                                              | Next.js, Three.js r182               |
| 18  | Clip-path reveal        | metalab.com                         | MetaLab                                                                   | Next.js, Lenis, SVG `clipPath`       |
| 19  | Cylinder carousel       | outpacestudios.com                  | Outpace Studios                                                           | Next.js, canvas                      |
| 20  | Agentic build           | saai.pro                            | Sahir Veerancheri, running Dhvanil Patel's tribute to Joel Califa's Swarm | (couldn't open; see below)           |

### How I checked them

Unlike the first set, these are described from the live sites, not from names. I opened each
one in headless Chrome, moved the cursor, clicked, scrolled slowly and fast, and captured
frames. I also noted which libraries each site loads.

- **Seen working:** 11, 13, 14, 15, 16, 17, 18 and 19.
- **12, Shopify Expo Mode:** I found the button and its code, but the flythrough didn't
  start here. It only runs where Chrome's experimental **HTML-in-Canvas** API and WebGPU are
  both available. That API draws live HTML into a GPU texture, and it's why they say to use
  Chrome. The description below is from your note and their code; please check it against
  what you saw.
- **20, saai.pro:** the site wouldn't connect from this environment (TLS error at the network
  proxy). I looked at the original it's based on, Joel Califa's
  [Swarm](https://califa.github.io/swarm-site/), instead.

### Originality

We build the techniques, not copies of the sites. All our own code, our own generated
artwork and 3D shapes, no photos, models, fonts or branding from these sites. This matters
most for 20: the open-source Swarm ports ask people to check with Joel Califa and Dhvanil
Patel before reusing their code, so ours is written from scratch.

## Summary

| #   | Effect                  | Built with                                    | WebGL?                     | Reuses from set 1                       | Size |
| --- | ----------------------- | --------------------------------------------- | -------------------------- | --------------------------------------- | ---- |
| 11  | Liquid cursor reveal    | Shader: trail texture + noise edge            | Yes (CSS mask fallback)    | Liquid distortion's flow map, `gl/view` | S    |
| 12  | 3D page flythrough      | CSS 3D on the real page; HTML-in-Canvas later | No (optional tier)         | Sticky stage, Flip                      | M    |
| 13  | Object click momentum   | Three.js instancing + a small physics solver  | Yes (still image fallback) | `gl/view`                               | M    |
| 14  | Particle disintegration | Dissolve shader + surface-sampled particles   | Yes (image fallback)       | Particle morph's sampler and shader     | M    |
| 15  | Genie scroll            | Bent image planes driven by scroll speed      | Yes (plain cards fallback) | `gl/view`, warped grid's textures       | M    |
| 16  | 3D product flip         | Three.js can on a sticky stage                | Yes (image fallback)       | Walkthrough's sticky stage              | M    |
| 17  | Hyperspace tunnel       | Image tiles on the inside of a tube           | Yes (list fallback)        | Warped grid's tiles, sticky stage       | M    |
| 18  | Clip-path reveal        | CSS `clip-path` + GSAP                        | No                         | Grid collage's full-screen view         | S    |
| 19  | Cylinder carousel       | Image tiles bent round a cylinder             | Yes (list fallback)        | Warped grid (drag, throw, click)        | M    |
| 20  | Agentic build           | DOM + SVG cursors, GSAP timelines             | No                         | Floral scramble's pending content       | M    |

S: one component, no new shared pieces. M: needs a shared piece, or a shader or physics of its own.

## Shared work first

Several effects need the same pieces. Pulling them out of set 1 first keeps each new
component small and means set 1 gets the fixes too.

1. **`lib/gl/tiles.ts`:** textured image planes, drawn as one instanced mesh per image,
   with lazy image loading and click picking. Moved out of the warped grid, then used by the
   cylinder carousel (19), hyperspace tunnel (17) and genie scroll (15). The warped grid is
   switched over to it and its tests must still pass.
2. **`lib/sticky-stage.ts`:** a tall section with a sticky stage, scroll progress from
   ScrollTrigger and the optional snap via Lenis. Moved out of the walkthrough zoom, then used
   by 14, 16 and 17.
3. **`lib/gl/sample.ts`:** points spread over a 3D shape's surface (`MeshSurfaceSampler`).
   Moved out of particle morph for 14.
4. **Demo artwork** added to `scripts/make-demo-images.mjs`: a pair of matching images for
   11 (the same scene, two looks), can labels for 16, and screenshot-style project tiles
   for 17 and 19.

## The components

### 11. Liquid cursor reveal

**What it is:** a portrait (on the site, Lando without his helmet). Moving the cursor
reveals a second image underneath (him in the helmet) through a gooey, liquid-edged trail
that follows the cursor and closes up again behind it.

**How to build it** (Three.js, a canvas inside the element):

1. Two images of the same size and framing: the cover and the hidden one.
2. A small trail texture, updated each frame: the cursor paints soft blobs into it, sized by
   speed, and the whole texture fades a little every frame. This is liquid distortion's flow
   map with a different job.
3. The fragment shader adds noise to the trail value and cuts it with a narrow `smoothstep`,
   so the edge is liquid rather than a soft circle. A slight shift of the hidden image along
   the edge gives a lens-like rim.
4. Show the hidden image where the cut is on, the cover elsewhere.

**Options:** brush size, how fast it closes up, edge wobble, an optional ring of colour on
the edge.

**Touch:** dragging reveals; a tap leaves a splash that closes. **Keyboard / reduced
motion:** a button swaps the two images (fade). **No WebGL:** a CSS mask with a radial
gradient that follows the pointer.

**Done when:** the edge looks liquid at 60 fps, the trail closes cleanly, and both images
are real `<img>` elements in the HTML.

### 12. 3D page flythrough

**What it is:** a button turns the page into a 3D space. The sections float apart in depth
and the view flies through them; pressing it again puts the page back.

**How to build it** (two tiers):

- **A. CSS 3D, works everywhere** (the version to ship). Wrap the page's sections in a stage
  with `perspective`. In flythrough mode each section gets a place in 3D (`translate3d`,
  small rotations) and the stage moves a camera through them, driven by scroll or the arrow
  keys. The sections stay real, clickable HTML. Going back uses Flip so each section lands
  where it was.
- **B. HTML-in-Canvas, later.** Where the browser supports it (Chrome with an experimental
  flag today), draw the sections into WebGL textures so they can bend, blur with depth or
  reflect. Feature-detect it and fall back to A. The API is experimental and may change, so B
  stays an enhancement.

**Options:** layout (corridor, spiral, stack), speed, which elements count as sections.

**Keyboard:** the button is a real toggle (`aria-pressed`); Escape leaves; Tab still reaches
everything. **Reduced motion:** sections fade into a zoomed-out overview instead of flying.

**Done when:** it toggles both ways without losing the scroll position, links work in 3D,
and it holds 60 fps with 8 sections.

### 13. Object click momentum

**What it is:** a box full of 3D objects (on the site, glossy jack-shaped connectors) that
behave like real things. The cursor pushes them, a click knocks them away with momentum and
changes their colours, and they settle back into a pile.

**How to build it** (Three.js):

1. A few shapes built in code (jacks, rounded cubes, capsules), drawn with `InstancedMesh`,
   lit with an environment map for the glossy look.
2. A small physics solver of our own instead of a library: each object is a sphere (or two)
   for collisions, pulled gently toward the middle, with damping and spin from impacts. A pile
   of objects pushed around doesn't need a full physics engine. If it doesn't look
   convincing, switch to Rapier and say why.
3. The cursor is an invisible sphere that pushes. A click adds an outward impulse around the
   point and cycles the colour palette.
4. Simulate only while on screen; stop when everything is still.

**Options:** shape, count, palette, gravity toward the middle or downward.

**Touch:** drag to push, tap to knock. **Reduced motion:** objects sit still; clicks only
change colour. **No WebGL:** a still image.

**Done when:** 60 objects run at 60 fps on a laptop, nothing tunnels through anything, and a
click feels like it has weight.

### 14. Particle disintegration

**What it is:** a 3D object breaks apart into glowing particles as you scroll, drifting away
like dust, and pulls back together when you scroll up. On the site an igloo assembles from
blocks and later scenes dissolve and re-form.

**How to build it** (Three.js, sticky stage):

1. The object is a mesh. Points are sampled over its surface (the sampler from particle
   morph).
2. Scroll progress drives a dissolve: a noise value per surface point is compared with the
   progress, and the mesh discards pixels below it, with a bright edge where it's breaking.
3. Each particle appears when its point dissolves and is carried away by curl noise plus a
   little wind, so the dust leaves from the breaking edge.
4. Optionally the particles re-form as the next object (particle morph's morph), for a
   scene-to-scene transition.

**Options:** direction of the break (up, out, along an axis), dust amount, colour of the
edge.

**Reduced motion:** the whole and broken states crossfade on scroll. **No WebGL:** an image
per state.

**Done when:** scrubbing back and forth is smooth and exact (no randomness on replay), and a
phone holds 60 fps with 20k particles.

### 15. Genie scroll

**What it is:** a column of project cards. While you scroll fast the cards bend: their sides
bow and pinch toward the direction you're scrolling, like the macOS genie effect, and they
flatten again when you stop.

**How to build it** (Three.js, image planes):

1. Each card's image is a subdivided plane in a canvas a little larger than the card (so the
   bend has room).
2. Smoothed scroll speed goes to the vertex shader. It narrows each row of the plane by a
   curve that depends on its height and the speed, and pulls the leading edge in, which reads
   as a genie squeeze.
3. Captions and links stay HTML. Without HTML-in-Canvas the text can't bend with the image,
   so it gets a matching gentle squeeze in CSS (`scaleX`) instead.

**Options:** strength, which side pinches, how quickly it recovers.

**Reduced motion / no WebGL:** plain cards, no bending.

**Done when:** the bend follows scroll speed both ways with no lag behind the page during
touch scrolling, and fast flicks never tear the image.

### 16. 3D product flip

**What it is:** a 3D product (on the site, a drinks can) that turns over and travels between
sections as you scroll, showing its sides and label, while the copy changes beside it. The
flavour arrows spin it to a new label.

**How to build it** (Three.js, sticky stage):

1. The can is built in code (`LatheGeometry` for the body and rims) with a label texture
   wrapped round it, from our own generated label art. A `model` prop takes a glTF file for
   a real product.
2. The story is a tall section with a sticky stage. Each step of copy is a keyframe of the
   product's position, rotation and scale; scroll progress blends between them, with a flip
   (half or full turn) between steps.
3. Switching flavour spins the can a full turn and swaps the label at the point it faces
   away.

**Options:** keyframes per step, model or built-in can, labels.

**Reduced motion:** the product stays still and only the label and copy change. **No
WebGL:** an image per step.

**Done when:** the product never drifts from its place while scrolling on a phone, the label
is sharp, and flavour switching works by button and keyboard.

### 17. Hyperspace tunnel

**What it is:** at the very bottom of the page you fall into a tunnel lined with images of
the projects. Scrolling flies you down it, faster and faster, until you come out at an object
at the end.

**How to build it** (Three.js, sticky stage):

1. Image tiles placed in rings on the inside of a tube (the shared tiles).
2. Scroll progress moves the camera along the tube on an ease that speeds up; motion stretch
   on the tiles sells the speed. Fog hides the far end.
3. At the end the tube opens onto a final object or message, then the page carries on (or
   ends).

**Options:** rings, tiles per ring, twist, speed curve, what's at the end.

**Reduced motion:** a short crossfade from the grid of projects to the end. **No WebGL:** the
projects as a list.

**Done when:** 200 tiles run at 60 fps, images load lazily from the far end inward, and
scrolling back up flies back out.

### 18. Clip-path reveal

**What it is:** a list of project names over a full-screen hero. Hovering a name reveals that
project: its preview image wipes in from the left (a clip rectangle that grows quickly and
eases off), the big title changes and the background swaps.

**How to build it** (no WebGL):

1. Every project's preview is in the HTML. Each sits behind a `clip-path: inset(0 100% 0 0)`
   and GSAP opens it to `inset(0)` with an expo ease (about 0.6 s).
2. The title and background crossfade with a slight blur. Moving fast between names
   interrupts and reverses cleanly.
3. A scroll mode does the same wipe for images entering the view, with a choice of
   direction (left, right, up, from the middle, blinds).

**Options:** direction, duration, ease, hover or scroll.

**Keyboard:** focus works like hover. **Touch:** the first tap shows, the second opens.
**Reduced motion:** a fade instead of the wipe.

**Done when:** hovering quickly up and down the list never leaves two previews half-open.

### 19. Cylinder carousel

**What it is:** project cards wrapped round the inside of a cylinder, as if you're standing in
it. It turns slowly on its own, and scrolling or dragging spins it with momentum. The cards
themselves are curved.

**How to build it** (Three.js, the warped grid's code):

1. The shared tiles, with a vertex shader that wraps each card's plane round the cylinder,
   so cards are truly curved, not flat panels.
2. Drag and throw with Draggable and InertiaPlugin (as in the warped grid); scroll adds spin
   while the section is in view; it idles back to a slow turn.
3. Click picking finds the card under the pointer; the card opens its project.

**Options:** radius, card size, number of cards visible, idle speed, direction.

**Keyboard:** Tab through the cards (a hidden list of links) and the cylinder turns to each.
**Reduced motion:** no idle turn, no throw. **No WebGL:** a horizontal scrolling row of
cards.

**Done when:** it spins smoothly with 20 cards, never shows a seam, and a click opens the
card you see.

### 20. Agentic build

**What it is:** the page builds itself. A swarm of coloured cursors gathers round the logo,
then spreads out and builds each section: drawing selection boxes with size labels, typing
the text, placing images and laying ruler guides, like a design tool with many people in it.
When they're done, the real page is there.

**How to build it** (DOM + SVG, no WebGL):

1. The real content is server-rendered and hidden until built (the `data-motion-pending`
   pattern from set 1), so it's in the HTML for search and screen readers from the start.
2. A planner walks the section's elements and gives each a job: a box for a block, typing for
   text, a fade-in for an image, a guide for an edge. Jobs go to the nearest free cursor.
3. Each cursor is an SVG arrow with a name tag, moving on eased paths. GSAP timelines run the
   jobs; text is revealed letter by letter, boxes show live `W × H` labels.
4. Sections build as they scroll into view; a "Skip" button finishes everything at once.

**Options:** number of cursors, speed, palette, what triggers each section.

**Reduced motion / no JS:** the page shows straight away. **Screen readers:** the cursors are
`aria-hidden` and the text is always real.

**Done when:** a long page builds without blocking scrolling or clicking, layout never
shifts, and Skip leaves exactly the normal page.

## Phases

Lettered, so they don't clash with set 1's phases (PLAN.md, section 7).

Same order as set 1: the no-WebGL ones first, then the ones that reuse what's built, then
the heaviest 3D.

| Phase | Work                                                                                 | Output             |
| ----- | ------------------------------------------------------------------------------------ | ------------------ |
| A     | Shared work (tiles, sticky stage, sampler, artwork); **18**, **20**, **12** (tier A) | 3 demos + refactor |
| B     | **11**, **19**, **17**, **15**                                                       | 4 demos            |
| C     | **13**, **14**, **16**                                                               | 3 demos            |
| D     | Stretch: HTML-in-Canvas tiers for **12** and **15**                                  | Upgrades           |

The gallery becomes 20 components and each demo page says “n / 20”. Each new page goes on
the test list (`tests/helpers.ts`), so the smoke, navigation and leak tests cover it.

## Test checklist

The same list as set 1 (PLAN.md, section 8), plus:

- [x] Scrubbing a scroll-driven effect back and forth gives the same frames every time
- [x] The physics in 13 stops once everything is still: no simulating or drawing (the shared
      ticker still calls in while it's on screen, and returns straight away)
- [x] 12 works with Tab and Escape, and leaves the scroll position where it was

## Open questions

These weren't answered, so I went with my own reading (see Progress at the top). Say if
either is wrong and I'll change it.

1. **12:** is what you saw in Chrome a fly-through of the page's own sections? If it's
   something else (a 3D gallery of products, a single camera move), say so before phase A.
2. **20:** does saai.pro build the page on load or as you scroll? I couldn't open it from here.
