# Portfolio components lab

The test repo for portfolio components. Each one is built and tested here on its own, then moved into real projects. Same stack as the projects: **Astro + React**, with GSAP and Lenis (and Three.js where there's WebGL).

- **Set 1** (1–10): the components from the reel “10 portfolio components that hit different” (@charles.unemployed). Plan: [PLAN.md](PLAN.md).
- **Set 2** (11–20): effects from live sites, rebuilt from scratch with our own code and artwork. Plan and what changed from it: [PLAN-2.md](PLAN-2.md).
- **Set 3** (21–42): 22 backgrounds from another reel by the same creator as set 1, built as one component with 22 kinds: [`src/components/backdrop/`](src/components/backdrop/README.md). See them all at `/backgrounds`. Plan: [PLAN-3.md](PLAN-3.md).
- **Set 4**: five Claude skills from the reel “5 Claude skills” (@felix.about.ai), five demos each, made twice from the same prompt: by plain Claude, then by Claude following the skill. See them at `/skills`. Details below.
- **Set 5**: six more Claude skills from a second reel, made the same way, and the three web libraries that reel ends with (Lenis, GSAP, Vanta) at `/tools`, each with a live example. Every skill in sets 4 and 5 has a **Use this skill** box: a zip for the Claude app and the command for Claude Code.
- **Set 6** (43–47): the effects from the reel “10 website effects AI won't add unless you ASK” (@charles.unemployed) that the lab didn't have yet. The other five were already here.
- **Set 7** (48–59): the same for the reel “20 Motion Design Effects You Should Know”: twelve new, eight already here.
- **Set 8**: the reel “20 Design Laws to Give Claude”. Each law has a page at `/laws/<law>` with the same small app built twice, once breaking the law and once following it, and `/laws/SKILL.md` puts all twenty in one Claude skill file.
- **Physics playground** at `/physics`: a car to wreck, badminton against the computer, and a feather in air and in a vacuum. Details below.
- **Prompt builder** at `/build`: tick the effects you want and it writes a prompt for Claude and packs a kit with their code, sounds and the design-laws skill. Details below.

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

| #   | Component              | Demo                     | WebGL | Status |
| --- | ---------------------- | ------------------------ | ----- | ------ |
| 43  | Galaxy hover reveal    | `/c/galaxy-hover-reveal` | Yes   | Built  |
| 44  | Eyes that follow you   | `/c/follow-eyes`         |       | Built  |
| 45  | Video ribbon           | `/c/video-ribbon`        | Yes   | Built  |
| 46  | Swimming pixel animals | `/c/pixel-animals`       |       | Built  |
| 47  | Season swap            | `/c/season-swap`         |       | Built  |
| 48  | Pop-in                 | `/c/pop-in`              |       | Built  |
| 49  | Liquid transition      | `/c/liquid-transition`   | Yes   | Built  |
| 50  | Count-up               | `/c/count-up`            |       | Built  |
| 51  | Kinetic typography     | `/c/kinetic-typography`  |       | Built  |
| 52  | Parallax               | `/c/parallax`            |       | Built  |
| 53  | Glitch                 | `/c/glitch`              | Yes   | Built  |
| 54  | Burst                  | `/c/burst`               |       | Built  |
| 55  | Shape transition       | `/c/shape-transition`    |       | Built  |
| 56  | Motion trail           | `/c/motion-trail`        |       | Built  |
| 57  | Overshoot              | `/c/overshoot`           |       | Built  |
| 58  | Light sweep            | `/c/light-sweep`         |       | Built  |
| 59  | Impact shake           | `/c/impact-shake`        |       | Built  |

Sets 6 and 7 come from reels that only show each effect's name and a few seconds of video, so each page is my reading of the name and says so; check them against the videos. The effects those reels list that the lab already had weren't built again, and the home page lists them under each set with a link: sky tear (05 Rift transition), heat map (the Thermal gradients background, with the pointer adding heat), ASCII reveal (ASCII and pixels), halftone hover (Halftone), zoom into the screen and zoom through (10 Walkthrough zoom, 17 Hyperspace tunnel), particles (03 Particle morph, 14 Particle disintegration), mask transition (18 Clip-path reveal), shape morph and line draw (the GSAP page's MorphSVG and DrawSVG), typewriter (20 Agentic build), flip (08 Book flip, 16 3D product flip) and liquid motion (02 Liquid distortion).

The video on the ribbon is our own: a 10-second loop made from the lab's artwork by [`scripts/make-ribbon-video.py`](scripts/make-ribbon-video.py) (numpy, Pillow and ffmpeg), as WebM (430 KB) and MP4 (800 KB). Shape transition also has a second page, `/c/shape-transition/next`, to show one page growing out of a link on another.

Set 3 is one component, `Backdrop`, with 22 kinds (21 Felt texture to 42 ASCII and pixels). Each has a page at `/backgrounds/<kind>` with every option and Download PNG; the list and how each is built are in its [README](src/components/backdrop/README.md).

Every WebGL component has a fallback without it (a CSS, SVG or 2D-canvas version, or plain content), and a reduced-motion version.

Each built component has a demo page at `/c/<name>` and a README in its folder with props, behaviour and known limits.

## Set 8: design laws

`/laws` lists the twenty laws from the reel. Each page shows the law, then the same small app twice, side by side on a desktop and one above the other on a phone: **breaks it** on the left, **follows it** on the right, both working, so you can try each. Under them is the rule to give Claude, with a copy button. The apps are made up (a run club, a tool library, a train journey, a photo editor, a booking and so on), with no real brands and no money.

The laws, their one-line principles and rules are in [`src/data/laws.ts`](src/data/laws.ts). The pages are in `src/pages/laws/`, each app in `src/components/laws/<law>/`, and the layout is [`src/layouts/Law.astro`](src/layouts/Law.astro).

**Give it to Claude:** `/laws/SKILL.md` is built from the same data: a Claude skill called `design-laws` with all twenty laws and a checklist for reviewing a design. The box at the bottom of `/laws` has the download and the commands to put it in `~/.claude/skills/design-laws/` for Claude Code (macOS, Linux and Windows), and says how to add it in the Claude app.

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

Everything on the site has sound: the skill demos (both sides, with the same sounds), the 59 components, the 20 design-law pages and the three library pages. It is **off until you tap the speaker button**, and nothing is downloaded or played before that. A live demo on a skill page also gets a full-size Sound button under its frame. The Claude Shorts videos keep their own audio, and the posters stay silent.

- `public/sound/kit.js` is the kit (`window.LabSound`): a plain script on Web Audio, with no dependencies. It plays one-shots and loops, makes noise and tones, and has an engine voice that crossfades between recordings and bends their pitch to follow an rpm, so motors and engines speed up and slow down with the demo. Output goes through a limiter, and audio pauses while the tab is hidden.
- The site's own components use it through `src/lib/sound.ts` (`soundScope()`), and stop their sounds in `destroy()`. The speaker button only shows on pages that have something to play.
- The static demo pages under `public/skills/` load the kit with one script tag. Their sound was added afterwards, at the bottom of each page, and the demo's own code is unchanged apart from a few one-line hooks.
- The files are in `public/sound/lib/<group>/`: 370 small MP3s, about 7.3 MB in all. Each has an entry in `public/sound/credits/<group>.json`, and the `/sounds` page lists every one with its author, source page, licence and what was changed.

The recordings are from [OpenGameArt](https://opengameart.org), trimmed, levelled and converted: 301 are CC0, 49 are CC BY (credit required, given on `/sounds`), and 5 are CC BY-SA 3.0 (the small single-cylinder engine and a rail screech in the Teardown demos, the only real recordings that fitted; the edited files are offered under that same licence). 15 are made in code, where no recording that was free to use fitted: the high-rev racing engine loops, a mosquito whine, cicadas, a train arriving, a door chime, vinyl crackle and film grain. No real make, model or team is named or imitated.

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

## Physics playground

`/physics` is one page with three rooms, in `src/physics/`. [Rapier](https://rapier.rs) (Apache-2.0) moves everything; the rest is our own.

- **Car.** Hold Rev to drive, steer with the arrow buttons or the keyboard (arrows or WASD, Space for the handbrake, R to restart). Quick taps are hard revs, and ten of them wreck the engine. So does a big enough crash. Then it smokes, and then it burns. There's a roof and a 26 m drop to drive off, and a press, a wrecking ball, bricks, drums, crates, boxes, glass, pins, tyres and posts to hit.
- **Badminton match.** A singles match to 11 against the computer (Easy, Medium or Hard), with two robots. Yours runs by itself: you pick where the shuttlecock goes by tapping the far side, and when, by the closing ring. A tap picks the shot that fits; the buttons (or 1 to 4) ask for a smash, drive, clear or drop. The rules are real: serve boxes, singles lines, win by two.
- **Badminton practice.** Tap where the shuttlecock should land and choose how hard with the slider. It works out the shot through real air drag, and marks the high point and the low point.
- **Feather.** Drop a feather and a steel ball. The slider takes the air out of the room.

The badminton shots come from research. A smash leaves the racket at about 288 km/h and a drop at about 97 km/h, and a smash is about 20 dB louder ([Hülsdünker et al. 2021](https://pmc.ncbi.nlm.nih.gov/articles/PMC8657147/)). The air drag is from [Cohen et al. 2015](https://iopscience.iop.org/article/10.1088/1367-2630/17/6/063001). Nobody seems to have published speeds for the other shots, so those follow from their angle and the drag. In the game the difference in loudness is squeezed to about 12 dB, so small speakers still play the soft shots. The order of their pitch, smash highest and net shot lowest, follows [Guo et al. 2021](https://ieeexplore.ieee.org/document/9533039/), as far as its summary tells.

How the car breaks: `car/metal.ts` builds a stiff cabin inside a lattice of struts shaped like the car. The struts are a Rapier soft body: they spring back from small knocks and stay bent after big ones. `car/skin.ts` hangs every vertex of the car on that lattice on the graphics card. `car/car.ts` decides what a bend means: a loose bonnet, a smashed window, a lost wheel, a dead engine.

| Folder                           | What it is                                                                     |
| -------------------------------- | ------------------------------------------------------------------------------ |
| `engine/`                        | The world and its clock, air, screen, sound and particles, shared by the rooms |
| `car/`, `badminton/`, `feather/` | The rooms, each with its own controls in `Hud.astro`                           |
| `scripts/physics/`               | Makes the four cars (Blender), the sounds, the sky and the surfaces            |

The cars are made up. The sky and surface photos are CC0 from [Poly Haven](https://polyhaven.com). `?tier=0`, `1` or `2` picks how much detail there is; left out, phones get 1 and computers 2, and the page lowers it by itself when it can't keep up.

## Prompt builder

`/build` turns the lab into a starting point for a real site. Tick effects (all 59, by set, with search), say what the site is for, pick what it's built into (a new Astro + React site, an existing project, or plain HTML), and choose whether Claude follows the design-laws skill (and which laws to lean on), whether to keep sound, and whether you'll use Claude Code or the Claude app. It gives you:

- **the prompt**, live as you choose, with **Copy prompt**. It names each effect and where its code is, how to set up, and what to keep (reduced motion, touch and keyboard, fallbacks, sound off until tapped). Every prompt ends with "Ask me what you need to put for each prompt and kit.", so Claude asks you what to put in before it builds.
- **Download kit (.zip)**: `PROMPT.md`, each effect's code with every helper it imports (byte for byte as in this repo), the lab's demo pages for reference, the videos and images they need, the sounds they play with credits, a README with pinned install lines and the base-layout steps, and the skill at `.claude/skills/design-laws/SKILL.md` where Claude Code finds it. The zip is packed in the browser from `/kit/files/…`, so the site stays static.
- **Copy link**: the choices live in the address, so a link brings them back.

Unzip the kit in the folder where you'll build, open Claude Code there and paste the prompt; or attach the zip in the Claude app and paste the prompt. How it's made: [`src/components/prompt-builder/`](src/components/prompt-builder/README.md).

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

Automated (`npm test`: 1,422 tests at desktop and phone size, of which 1,084 run because some are mouse-only, touch-only or keyboard-only, or only need running once; Chromium with software WebGL; about 29 minutes):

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
- sets 6 and 7: each of the 17 effects has its own spec in `tests/effects/` covering what it does with mouse, touch and keyboard, that it settles and stops its loop when idle or off screen, its fallback (no WebGL, or no JavaScript where it has one), reduced motion, and that leaving the page with ClientRouter leaves nothing behind. A few specifics: the glitch never bursts more than three times a second; count-up's final numbers are in the server HTML and its odometer wheels land on exact digits; the critically damped overshoot card never goes past its spot; the burst canvas is removed when idle; the liquid and shape menus trap focus and give it back on Escape; the shape page transition grows, shrinks back on browser Back and grows again on Forward; the season tabs still switch without JavaScript
- set 8, the design laws: `/laws` lists all twenty and offers `SKILL.md`, which has the right front matter and every law and rule; every law page shows both apps working, and its copy button holds the rule; each app's own behaviour is tested on both sides in `tests/laws/`
- the prompt builder: `/build` lists all 59 effects in their five sets and search filters them; picking effects writes the prompt, which always ends with "Ask me what you need to put for each prompt and kit."; the prompt follows the target, skill, laws and app choices; the link brings choices back; Copy prompt copies exactly what's shown; the downloaded zip is valid (every checksum checked) and holds the prompt, every code file identical to the repo, the assets, the sounds with a credit each, and the skill; every kit file is served; and every one of the 59 kits, copied alone into an empty folder, bundles with nothing missing
- the physics playground (`tests/physics-*.spec.ts`), at desktop and phone size, by stepping the simulation: driving off the roof bends the metal and loosens parts, and Restart gives a fresh car; nine hard revs don't wreck the engine and the tenth does, with smoke within two seconds and fire within five; steering by button and by key; a nudge only marks the car while a crash wrecks it, with different sounds; the press flattens it; all four cars load and drive; restarting leaves nothing behind; in badminton practice a shuttlecock lands within 15 cm of the tap, soft, medium and hard; in the match every shot has its real speed, serves cross to the right box, whole games end by the rules, the strings meet the shuttlecock within 1 cm, and the shot buttons, levels and Play again work by real presses; the feather takes seconds in air and lands with the ball in a vacuum; no sound file loads before the speaker is tapped
- 148 page visits (each component mounted and destroyed 4 times) don't leak: the heap grew about 2.3 MB over the last 111 visits in the last run (the test fails above 4 MB), and Chrome never warned about too many WebGL contexts

Not checked yet:

- frame rate on a real mid-range phone, and the WebGL components on a real GPU (tests run in headless Chrome with software WebGL, at about 15–60 fps)
- Safari and Firefox (only Chromium is installed in this environment). The rift page tear needs View Transitions: Safari 18+, Firefox 144+
- how the sound actually sounds. Levels were measured (nothing clips, nothing is silent) but nobody has listened to the mix yet, on speakers or on a phone
- a pass with a real screen reader
- sets 6 and 7 against the reels: the reels only show a name and a few seconds of each effect, so each page is a reading of the name and is marked as one
- the video ribbon on Safari (pausing the video while it's off screen), and the glitch and galaxy on a real GPU
- the physics playground on a real graphics card or a real phone: how many frames a second it runs at, and how its sounds actually sound
- a whole site built by Claude from a prompt-builder kit: the kits are checked to be complete, but nobody has run one through Claude end to end yet
