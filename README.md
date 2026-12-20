# Portfolio components lab

The test repo for portfolio components. Each one is built and tested here on its own, then moved into real projects. Same stack as the projects: **Astro + React**, with GSAP and Lenis (and Three.js where there's WebGL).

- **Set 1** (1–10): the components from the reel “10 portfolio components that hit different” (@charles.unemployed). Plan: [PLAN.md](PLAN.md).
- **Set 2** (11–20): effects from live sites, rebuilt from scratch with our own code and artwork. Plan and what changed from it: [PLAN-2.md](PLAN-2.md).
- **Set 3** (21–42): 22 backgrounds from another reel by the same creator as set 1, built as one component with 22 kinds: [`src/components/backdrop/`](src/components/backdrop/README.md). See them all at `/backgrounds`. Plan: [PLAN-3.md](PLAN-3.md).
- **Set 4**: five Claude skills from the reel “5 Claude skills” (@felix.about.ai), five demos each, made twice from the same prompt: by plain Claude, then by Claude following the skill. See them at `/skills`. Details below.
- **Set 5**: six more Claude skills from a second reel, made the same way, and the three web libraries that reel ends with (Lenis, GSAP, Vanta) at `/tools`, each with a live example. Every skill in sets 4 and 5 has a **Use this skill** box: a zip for the Claude app and the command for Claude Code.

## Run it

```sh
npm install
npm run dev        # http://localhost:4321
npm test           # builds, serves the build, runs Playwright on desktop and phone sizes
npm run check      # type check
npm run format     # Prettier
npm run images     # regenerate the demo artwork in src/assets/demo/
npm run bake       # regenerate the backgrounds' baked images in public/backgrounds/
npm run pack-skills  # rebuild the skill zips from the authors' repositories
```

### Hosting it

The site is fully static: `npm run build` writes everything to `dist/`, so any static host works. On Railway, create a **Website** from this repo. Railway's builder (Railpack) runs `npm run build` and serves `dist/` with no server. `package.json` pins Node 22, the version the tests run on. Unknown addresses get `404.html` with a 404 status.

## Components

| #   | Component               | Demo                         | WebGL | Status |
| --- | ----------------------- | ---------------------------- | ----- | ------ |
| 1   | Dot matrix reveal       | `/c/dot-matrix-reveal`       |       | Built  |
| 2   | Liquid distortion       | `/c/liquid-distortion`       | Yes   | Built  |
| 3   | Particle morph          | `/c/particle-morph`          | Yes   | Built  |
| 4   | Record wall             | `/c/record-wall`             |       | Built  |
| 5   | Rift transition         | `/c/rift-transition`         |       | Built  |
| 6   | Floral scramble         | `/c/floral-scramble`         |       | Built  |
| 7   | Grid collage            | `/c/grid-collage`            |       | Built  |
| 8   | Book flip               | `/c/book-flip`               |       | Built  |
| 9   | Warped grid             | `/c/warped-grid`             | Yes   | Built  |
| 10  | Walkthrough zoom        | `/c/walkthrough-zoom`        |       | Built  |
| 11  | Liquid cursor reveal    | `/c/liquid-cursor-reveal`    | Yes   | Built  |
| 12  | 3D page flythrough      | `/c/page-flythrough`         |       | Built  |
| 13  | Object click momentum   | `/c/click-momentum`          | Yes   | Built  |
| 14  | Particle disintegration | `/c/particle-disintegration` | Yes   | Built  |
| 15  | Genie scroll            | `/c/genie-scroll`            |       | Built  |
| 16  | 3D product flip         | `/c/product-flip`            | Yes   | Built  |
| 17  | Hyperspace tunnel       | `/c/hyperspace-tunnel`       | Yes   | Built  |
| 18  | Clip-path reveal        | `/c/clip-path-reveal`        |       | Built  |
| 19  | Cylinder carousel       | `/c/cylinder-carousel`       | Yes   | Built  |
| 20  | Agentic build           | `/c/agentic-build`           |       | Built  |

Set 3 is one component, `Backdrop`, with 22 kinds (21 Felt texture to 42 ASCII and pixels). Each has a page at `/backgrounds/<kind>` with every option and Download PNG; the list and how each is built are in its [README](src/components/backdrop/README.md).

Every WebGL component has a fallback without it (a CSS, SVG or 2D-canvas version, or plain content), and a reduced-motion version.

Each built component has a demo page at `/c/<name>` and a README in its folder with props, behaviour and known limits.

## Sets 4 and 5: Claude skills, before and after

| Set | Skill                  | Repo                                                                              | Download                  | Page                      |
| --- | ---------------------- | --------------------------------------------------------------------------------- | ------------------------- | ------------------------- |
| 4   | Antialgorithm          | [mankidev/antialgorithm](https://github.com/mankidev/antialgorithm)               | zip                       | `/skills/antialgorithm`   |
| 4   | AI Studio (Scrolltide) | [scrolltide/ai-studio-skill](https://github.com/scrolltide/ai-studio-skill)       | link to Scrolltide's zip  | `/skills/ai-studio`       |
| 4   | Visualize              | [Aaryan1524/Visualize](https://github.com/Aaryan1524/Visualize)                   | zip                       | `/skills/visualize`       |
| 4   | Claude Shorts          | [fahniazz/claude-shorts-skills](https://github.com/fahniazz/claude-shorts-skills) | two zips                  | `/skills/claude-shorts`   |
| 4   | Sprite Stacking        | [danielwh2/sprite-stacking](https://github.com/danielwh2/sprite-stacking)         | zip                       | `/skills/sprite-stacking` |
| 5   | Teardown               | [elvarofficial/teardown](https://github.com/elvarofficial/teardown)               | zip                       | `/skills/teardown`        |
| 5   | Anatomy                | [wheresryan22/anatomy](https://github.com/wheresryan22/anatomy)                   | zip                       | `/skills/anatomy`         |
| 5   | Factory                | [AirsupHQ/factory-skill](https://github.com/AirsupHQ/factory-skill)               | zip                       | `/skills/factory`         |
| 5   | TinyCharts (April Zhu) | [april-zhu.com/tinycharts](https://april-zhu.com/tinycharts)                      | link to the author's page | `/skills/tinycharts`      |
| 5   | SeeCode                | [Aryanutkarsh/SeeCode](https://github.com/Aryanutkarsh/SeeCode)                   | zip                       | `/skills/seecode`         |
| 5   | Anima                  | [Garinmckayl/anima](https://github.com/Garinmckayl/anima)                         | zip                       | `/skills/anima`           |

Each demo is a folder `public/skills/<skill>/<nn>-<slug>/` with `without/` (plain Claude), `with/` (the skill) and a `demo.json` holding the prompt, a note on each version, what the skill changed and credits. The pages read these at build time ([`src/data/skills.ts`](src/data/skills.ts)), so a new demo needs no code. The plain versions were made first, before the skill was opened, so they don't borrow from it. Most demos are about F1, Malaysia or this lab.

- Live pages are self-contained: they load nothing from outside their folder, and the skill page draws them at desktop or phone size, scaled to fit, when you click them.
- AI Studio's pages start from free Scrolltide builds (© Scrolltide, fine for your own sites, not to be passed on as templates); all their media is made in code. Credits are in each `demo.json`.
- Claude Shorts: 30-second cuts instead of 55–70 s, a free offline voice, and the Minecraft parts of the pack left out (no Minecraft art); its story formulas are told with original cartoon characters. They were rendered at 720×1280, not 1080×1920, because this machine renders 3D in software.
- TinyCharts isn't open source: its demos use the free version, which is for personal, non-commercial use. Credit to April Zhu.
- Teardown and Factory build full 3D scenes with three.js. They were checked on a machine without a GPU, where they run at about one frame a second; on a normal laptop or phone they should be smooth. Factory's pages had one CSS rule added so their corner labels hide on narrow screens; each `demo.json` says so.

### Use this skill: the downloads

Every skill page has a box with a zip for the Claude app (Settings → Capabilities: code execution on; then Customize → Skills → Add → Upload skill) and, for Claude Code, the author's own install command plus unzip lines for macOS, Linux and Windows. [`scripts/package-skills.mjs`](scripts/package-skills.mjs) (`npm run pack-skills`) packs each zip straight from the author's git repository, at the commit the demos were made with:

- one folder named after the skill with `SKILL.md` inside, as the Claude app and `~/.claude/skills` need, plus the licence and a `PACKED.txt` saying where it came from and listing every file left out;
- README media, tests, CI files and the built pages of examples are left out, so every zip is under 3 MB (Railway serves files up to 25 MiB);
- the same commit gives the same bytes; sizes and SHA-256 go in [`src/data/skill-downloads.json`](src/data/skill-downloads.json), which the pages and tests read.

It only reads the repositories with git and runs nothing from them. `--src <dir>` uses existing clones at `<dir>/<owner>/<repo>`; otherwise it clones into `node_modules/.cache/skill-sources/`. All the packed skills are MIT. Two aren't hosted here: AI Studio's library of builds may not be re-shared, so its box links to Scrolltide's own zip, and TinyCharts links to April Zhu's page.

### Set 5: three libraries

| Library | By                   | Licence                                          | Page           |
| ------- | -------------------- | ------------------------------------------------ | -------------- |
| Lenis   | darkroom.engineering | MIT                                              | `/tools/lenis` |
| GSAP    | GreenSock            | free for any use, every plugin (its own licence) | `/tools/gsap`  |
| Vanta   | Teng Bao             | MIT                                              | `/tools/vanta` |

Each page has a live example (Lenis: readouts from this site's own Lenis, a lerp slider and scrollTo with easings; GSAP: one timeline with SplitText, DrawSVG and MorphSVG, scrubbable; Vanta: eight effects that start in view and are destroyed when they leave) and the install command and code to add it, with copy buttons. Vanta was written for an older three.js: with this site's 0.187, Birds fails and Waves draws flat, so neither is offered.

## Sound

Everything on the site has sound: the skill demos (both sides, with the same sounds), the 42 components and the three library pages. It is **off until you tap the speaker button**, and nothing is downloaded or played before that. A live demo on a skill page also gets a full-size Sound button under its frame. The Claude Shorts videos keep their own audio, and the posters stay silent.

- `public/sound/kit.js` is the kit (`window.LabSound`): a plain script on Web Audio, with no dependencies. It plays one-shots and loops, makes noise and tones, and has an engine voice that crossfades between recordings and bends their pitch to follow an rpm, so motors and engines speed up and slow down with the demo. Output goes through a limiter, and audio pauses while the tab is hidden.
- The site's own components use it through `src/lib/sound.ts` (`soundScope()`), and stop their sounds in `destroy()`. The speaker button only shows on pages that have something to play.
- The static demo pages under `public/skills/` load the kit with one script tag. Their sound was added afterwards, at the bottom of each page, and the demo's own code is unchanged apart from a few one-line hooks.
- The files are in `public/sound/lib/<group>/`: 356 small MP3s, about 7 MB in all. Each has an entry in `public/sound/credits/<group>.json`, and the `/sounds` page lists every one with its author, source page, licence and what was changed.

The recordings are from [OpenGameArt](https://opengameart.org), trimmed, levelled and converted: 290 are CC0, 46 are CC BY (credit required, given on `/sounds`), and 5 are CC BY-SA 3.0 (the small single-cylinder engine and a rail screech in the Teardown demos, the only real recordings that fitted; the edited files are offered under that same licence). 15 are made in code, where no recording that was free to use fitted: the high-rev racing engine loops, a mosquito whine, cicadas, a train arriving, a door chime, vinyl crackle and film grain. No real make, model or team is named or imitated.

To add a sound to a component:

```ts
import { soundScope } from '../../lib/sound';

const sound = soundScope();
sound.play('components/page-turn-1', { gain: 0.5, vary: 0.05 }); // skipped while sound is off
const rush = sound.loop('components/tunnel-rush', { gain: 0 }); // waits until sound is on
rush.set({ gain: speed * 0.5, rate: 0.8 + speed }); // safe to call every frame
// in destroy():
sound.dispose();
```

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
  lib/sound.ts         sound for components, on top of public/sound/kit.js
  lib/gl/              WebGL: a canvas per element with its context managed (view.ts),
                       many images in one texture (atlas.ts), helpers
  layouts/Base.astro   ClientRouter, smooth scroll, error handling for islands
  pages/c/<name>.astro demo pages
  assets/demo/         generated artwork (no stock photos, no licences)
  data/                demo content (fictional projects and copy)
tests/                 Playwright
```

## Moving a component into a project

1. Install what it uses: `npm i gsap lenis` (plus `@astrojs/react`, `react`, `react-dom` if the project doesn't have them). The components marked WebGL in the table also need `npm i three` (and `npm i -D @types/three`).
2. Copy `src/lib/` and the component's folder. `src/lib/gl/` is only needed by the WebGL components. (`src/data/` is demo content; you won't need it.)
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

Automated (`npm test`: 778 tests at desktop and phone size, of which 533 run because some are mouse-only, touch-only or keyboard-only, or only need running once; Chromium with software WebGL; about 17 minutes):

- every demo page loads and scrolls through with no console errors, and no content is left hidden
- each page's real content is in the server HTML
- the behaviour of each component (bloom settles, full screen opens and closes with focus returned, toggle, hover and two-tap touch, page turns with buttons and keys, dot reveal resolves, liquid stirs and settles back pixel-exact, tap ripple, SVG version, grid drag by mouse and by real touch events without scrolling the page, keyboard open, click lands on the tile under it, rift panels tear forward and seal back by button, key and swipe, the page tear runs forward and back with a new line each time and cleans up after itself, particle morph switches shape and queues clicks made mid-morph, the walkthrough's windows are the right size, it settles on the scene you were heading for in both directions, and clicking a window or focusing a link walks to that scene)
- set 2: the clip-path reveal wipes a picture in on hover and back out on leaving, takes two taps on touch, and wipes in on scroll; the agentic build's cursors build the page, Skip leaves exactly the page as written, and scrolling builds the rest; the page flythrough folds into 3D and back to the section you were on, by button, arrow keys, Escape, a click on a panel behind (which comes forward instead of following its link) and a swipe; the liquid reveal opens a trail that closes again, and its button swaps the pictures; the cylinder carousel turns by drag, by swipe (the page still scrolls up and down) and by Tab, and a click opens the card in front; the hyperspace tunnel flies down into the light and back out as you scroll, and Tab reaches the link at the end; genie cards bend while you scroll fast and flatten when you stop; click momentum knocks the objects about by click or button, changes their colours and settles back to rest; the disintegration breaks the object into dust and forms the next one, and scrolling back undoes it; the product can follows the story, and the arrows (buttons or keys) spin it to a new flavour
- with WebGL switched off: liquid distortion uses the SVG filter, the warped grid shows its list and still opens images, particle morph draws its shape on a 2D canvas and still switches, the liquid reveal uses a CSS mask that follows the pointer, the cylinder carousel is a row of cards that scrolls sideways, the tunnel is a grid of the projects then the end, click momentum draws balls on a 2D canvas that still get knocked, the disintegration shows its steps as text, and the product flip draws a flat can that still changes flavour
- a component whose script arrives late, after you've already scrolled into it, still starts cleanly (a test for the walkthrough zoom, which used to break; a one-off check of every demo page with an 8× CPU slowdown, scrolled before the scripts arrived, found no other errors)
- Three.js is only downloaded on pages that use it
- reduced motion (including the rift crossfade, particles switching at once, the walkthrough as a plain list, and for set 2: fades instead of wipes, the flythrough jumping, the agentic page shown at once, the tunnel as a grid, flat genie cards, momentum that only changes colour, a crossfade instead of dust, a can that stays put, and a carousel that only turns when dragged)
- navigating between pages with ClientRouter leaves nothing mounted behind
- set 3, the backgrounds: every kind draws with no console errors at both sizes, settles in the expected mode (CSS, drawn once, or live), and drawn-once kinds don't change afterwards; the sample text over each meets WCAG AA contrast, measured from the pixels behind it; the overview draws all 22 without going live or near Chrome's WebGL context limit, and a hovered card plays; without WebGL shader kinds show their baked image and CPU kinds still draw; reduced motion draws stills; the same seed gives identical pixels and another seed different ones; tiles meet their copies without a seam; option and seed changes redraw; a filter can use another background as its source; lens, mosaic and water answer the pointer; Download PNG saves a PNG at the chosen size; baked images exist and stay within budget; two laps of all 22 pages with ClientRouter grew the heap 0.25 MB and freed every WebGL context
- sets 4 and 5, the skills: every skill has five demos with every file in place, each skill page shows them all without and with the skill, a live demo loads in place scaled to its frame, and every live page runs on its own with no console errors and no request outside its folder
- the downloads: every zip matches its size and SHA-256 in the manifest, holds one folder named after the skill with `SKILL.md` and a licence, and is under 24 MB; every skill page has the box with the right zips and unzip lines, or the author's link; a copy button copies its command
- set 5's libraries: each page has its example and install lines; the Lenis readout follows the scroll, its slider sets lerp and scrollTo flies back to the top; the GSAP timeline splits the heading, plays to the end and scrubs; a Vanta effect starts in view and switches on click
- sound: every file in `public/sound/lib` has a credit and every credit has its file, with an accepted licence, an OpenGameArt source page, an author where the licence needs one, under 1 MB each and 40 MB in all, and no brand names; `/sounds` lists them all; every live demo has sound on both sides; and every demo page, component page, background page and library page loads no sound file before the speaker is tapped, then plays with no missing files and no errors; the Sound button under a live demo switches the page inside the frame; a page with nothing to play shows no speaker
- 80 page visits (each component mounted and destroyed 4 times) don't leak: the heap grew about 1.35 MB over the last 60 visits in the last run (the test fails above 4 MB), and Chrome never warned about too many WebGL contexts

Not checked yet:

- frame rate on a real mid-range phone, and the WebGL components on a real GPU (tests run in headless Chrome with software WebGL, at about 15–60 fps)
- Safari and Firefox (only Chromium is installed in this environment). The rift page tear needs View Transitions: Safari 18+, Firefox 144+
- how the sound actually sounds. Levels were measured (nothing clips, nothing is silent) but nobody has listened to the mix yet, on speakers or on a phone
- a pass with a real screen reader
