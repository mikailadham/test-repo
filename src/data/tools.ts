/**
 * Set 5, part two: the three web libraries the same reel ends with. Not Claude skills: each gets a page
 * with a live example and how to add it to a project.
 */

export interface ToolInfo {
  slug: string;
  name: string;
  by: string;
  repo: string;
  home: string;
  licence: string;
  /** The version this site uses (package.json). */
  version: string;
  summary: string;
  /** What the live example shows. */
  example: string;
  install: string;
  snippet: string;
  docs: { label: string; href: string }[];
  notes: string[];
}

export const tools: ToolInfo[] = [
  {
    slug: 'lenis',
    name: 'Lenis',
    by: 'darkroom.engineering',
    repo: 'darkroomengineering/lenis',
    home: 'https://lenis.darkroom.engineering',
    licence: 'MIT',
    version: '1.3',
    summary:
      'Smooth scrolling that keeps the page’s own scroll, so position: sticky, fixed headers, anchors and scroll events all still work. This whole site scrolls with it.',
    example:
      'The numbers are read from this page’s Lenis as you scroll. Drag the slider to change how smooth it is, or let it fly to a point with an easing.',
    install: 'npm i lenis',
    snippet: `import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

const lenis = new Lenis({ autoRaf: true });

// Fly to an element:
lenis.scrollTo('#contact', { duration: 1.6 });

// With GSAP's ScrollTrigger, update it on every scroll:
lenis.on('scroll', ScrollTrigger.update);`,
    docs: [
      { label: 'Lenis on GitHub', href: 'https://github.com/darkroomengineering/lenis' },
      { label: 'Website and demos', href: 'https://lenis.darkroom.engineering' },
    ],
    notes: [
      'Turn it off for people who ask their system for reduced motion, as this site does.',
      'lerp sets how quickly the page catches up with your wheel: 0.1 is the default, 1 is no smoothing at all.',
    ],
  },
  {
    slug: 'gsap',
    name: 'GSAP',
    by: 'GreenSock',
    repo: 'greensock/GSAP',
    home: 'https://gsap.com',
    licence: 'Free for any use, every plugin included (GSAP’s own no-charge licence, not MIT)',
    version: '3.15',
    summary:
      'The animation engine: tweens, timelines and scroll-driven animation. Since 3.13 every plugin is free, the old paid ones too: SplitText, MorphSVG, DrawSVG, ScrollSmoother, Inertia and the rest.',
    example:
      'One timeline using three of the plugins that used to be paid: SplitText breaks the heading into letters, DrawSVG draws the line and MorphSVG turns the circle into a star. Drag the slider to scrub it.',
    install: 'npm i gsap',
    snippet: `import { gsap } from 'gsap';
import { SplitText } from 'gsap/SplitText';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';
import { MorphSVGPlugin } from 'gsap/MorphSVGPlugin';
gsap.registerPlugin(SplitText, DrawSVGPlugin, MorphSVGPlugin);

const split = SplitText.create('h2', { type: 'chars' });

gsap
  .timeline()
  .from(split.chars, { yPercent: 110, stagger: 0.03, ease: 'expo.out' })
  .from('#line', { drawSVG: 0, duration: 1.4 }, '<0.2')
  .to('#circle', { morphSVG: '#star', duration: 1 }, '-=0.6');`,
    docs: [
      { label: 'Docs', href: 'https://gsap.com/docs/v3/' },
      { label: 'Every plugin', href: 'https://gsap.com/docs/v3/Plugins/' },
      { label: 'The licence', href: 'https://gsap.com/standard-license' },
    ],
    notes: [
      'Everything comes from the one npm package: no private registry and no token.',
      'gsap.matchMedia() makes it easy to give reduced-motion visitors a calmer version.',
    ],
  },
  {
    slug: 'vanta',
    name: 'Vanta',
    by: 'Teng Bao',
    repo: 'tengbao/vanta',
    home: 'https://www.vantajs.com',
    licence: 'MIT',
    version: '0.5.24',
    summary:
      'Animated 3D backgrounds in a few lines: fog, a net of points, a glowing halo, clouds, cells and more. Built on three.js, and they follow the mouse.',
    example: 'Pick an effect. It starts when it scrolls into view and stops when it leaves, to save the battery.',
    install: 'npm i vanta three',
    snippet: `import * as THREE from 'three';
import NET from 'vanta/dist/vanta.net.min.js';

const effect = NET({
  el: '#hero',
  THREE,
  color: 0xff5c39,
  backgroundColor: 0x0f0f0e,
});

// When #hero leaves the page:
effect.destroy();`,
    docs: [
      { label: 'Vanta on GitHub', href: 'https://github.com/tengbao/vanta' },
      { label: 'Every effect, with its options', href: 'https://www.vantajs.com' },
    ],
    notes: [
      'Vanta was written for an older three.js. With three.js 0.187 (this site’s), Fog, Net, Halo, Clouds, Cells, Dots, Rings, Globe and Ripple work; Birds fails and Waves draws flat. Pass THREE in as above.',
      'It needs WebGL. Give the element a plain background for when WebGL isn’t there, and skip it for reduced motion.',
    ],
  },
];

export const getTool = (slug: string) => tools.find((t) => t.slug === slug);
