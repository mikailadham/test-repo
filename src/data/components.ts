import { KINDS } from '../components/backdrop/kinds';

export type Status = 'built' | 'planned';

export interface ComponentInfo {
  number: number;
  slug: string;
  name: string;
  summary: string;
  /** True when the description is a reading of the name, not confirmed from the video. */
  needsCheck: boolean;
  status: Status;
  /**
   * 1: the ten from the reel. 2: ten effects from live sites. 3: the 22 backgrounds.
   * 6: the new ones from "10 website effects AI won't add unless you ASK". 7: the new ones from
   * "20 Motion Design Effects You Should Know". (Sets 4 and 5 are skills, 8 the design laws.)
   */
  set: 1 | 2 | 3 | 6 | 7;
  /** Set 2: where the effect comes from. */
  source?: string;
}

/** Set 1 is the reel's ten, in its order; set 2 (11–20) is from live sites. */
const effects: ComponentInfo[] = [
  {
    number: 1,
    slug: 'dot-matrix-reveal',
    name: 'Dot matrix reveal',
    summary: 'An image or headline appears as a grid of dots that grow in a wave, then resolve into the full picture.',
    needsCheck: false,
    status: 'built',
    set: 1,
  },
  {
    number: 2,
    slug: 'liquid-distortion',
    name: 'Liquid distortion',
    summary: 'An image warps like liquid around the cursor and settles back when it stops.',
    needsCheck: false,
    status: 'built',
    set: 1,
  },
  {
    number: 3,
    slug: 'particle-morph',
    name: 'Particle morph',
    summary: 'Thousands of particles form one shape, fly apart and re-form as the next.',
    needsCheck: false,
    status: 'built',
    set: 1,
  },
  {
    number: 4,
    slug: 'record-wall',
    name: 'Record wall',
    summary: 'A wall of record sleeves. Hover pulls the vinyl out and spins it.',
    needsCheck: true,
    status: 'built',
    set: 1,
  },
  {
    number: 5,
    slug: 'rift-transition',
    name: 'Rift transition',
    summary: 'The page tears open along a jagged line to reveal the next one.',
    needsCheck: true,
    status: 'built',
    set: 1,
  },
  {
    number: 6,
    slug: 'floral-scramble',
    name: 'Floral scramble',
    summary: 'Text scrambles through blooming flowers before settling into the real words.',
    needsCheck: true,
    status: 'built',
    set: 1,
  },
  {
    number: 7,
    slug: 'grid-collage',
    name: 'Grid collage',
    summary: 'A messy collage of images snaps into a clean grid as you scroll.',
    needsCheck: false,
    status: 'built',
    set: 1,
  },
  {
    number: 8,
    slug: 'book-flip',
    name: 'Book flip',
    summary: 'Case studies as a book. Drag a corner or use the arrow keys to turn the page.',
    needsCheck: false,
    status: 'built',
    set: 1,
  },
  {
    number: 9,
    slug: 'warped-grid',
    name: 'Warped grid',
    summary: 'A draggable grid of images that bends like a lens while you drag.',
    needsCheck: true,
    status: 'built',
    set: 1,
  },
  {
    number: 10,
    slug: 'walkthrough-zoom',
    name: 'Walkthrough zoom',
    summary: 'Scrolling zooms through one scene and into the next.',
    needsCheck: true,
    status: 'built',
    set: 1,
  },
  {
    number: 11,
    slug: 'liquid-cursor-reveal',
    name: 'Liquid cursor reveal',
    summary: 'The cursor wipes a gooey, liquid-edged hole that shows a second image underneath.',
    needsCheck: false,
    status: 'built',
    set: 2,
    source: 'landonorris.com, by OFF+BRAND',
  },
  {
    number: 12,
    slug: 'page-flythrough',
    name: '3D page flythrough',
    summary: 'A button turns the page into 3D space and flies the view through its sections.',
    needsCheck: false,
    status: 'built',
    set: 2,
    source: 'shopify.com/editions/fall2026, by Shopify',
  },
  {
    number: 13,
    slug: 'click-momentum',
    name: 'Object click momentum',
    summary: 'A box of glossy 3D objects you push with the cursor and knock away with a click.',
    needsCheck: false,
    status: 'built',
    set: 2,
    source: 'lusion.co, by Lusion',
  },
  {
    number: 14,
    slug: 'particle-disintegration',
    name: 'Particle disintegration',
    summary: 'A 3D object crumbles into glowing dust as you scroll and re-forms when you scroll back.',
    needsCheck: false,
    status: 'built',
    set: 2,
    source: 'igloo.inc, by Abeto and Bureaux',
  },
  {
    number: 15,
    slug: 'genie-scroll',
    name: 'Genie scroll',
    summary: 'Cards squeeze and bow while you scroll fast, and flatten when you stop.',
    needsCheck: false,
    status: 'built',
    set: 2,
    source: 'synchronized.studio, by Synchronized Studio',
  },
  {
    number: 16,
    slug: 'product-flip',
    name: '3D product flip',
    summary: 'A 3D can tumbles and travels beside the story as you scroll. Arrows spin it to a new flavour.',
    needsCheck: false,
    status: 'built',
    set: 2,
    source: 'manayerbamate.com, by MANA',
  },
  {
    number: 17,
    slug: 'hyperspace-tunnel',
    name: 'Hyperspace tunnel',
    summary: 'At the bottom of the page you fly down a tunnel lined with projects.',
    needsCheck: false,
    status: 'built',
    set: 2,
    source: 'joshpuckett.me, by Josh Puckett',
  },
  {
    number: 18,
    slug: 'clip-path-reveal',
    name: 'Clip-path reveal',
    summary: 'Hovering a project name wipes its image in, and the title and background change.',
    needsCheck: false,
    status: 'built',
    set: 2,
    source: 'metalab.com, by MetaLab',
  },
  {
    number: 19,
    slug: 'cylinder-carousel',
    name: 'Cylinder carousel',
    summary: 'Curved cards round the inside of a slowly turning cylinder. Drag or scroll to spin it.',
    needsCheck: false,
    status: 'built',
    set: 2,
    source: 'outpacestudios.com, by Outpace Studios',
  },
  {
    number: 20,
    slug: 'agentic-build',
    name: 'Agentic build',
    summary: 'A swarm of cursors builds the page: drawing boxes, typing the text, laying guides.',
    needsCheck: false,
    status: 'built',
    set: 2,
    source: 'saai.pro, after Swarm by Joel Califa',
  },
];

/** Set 3 (21–42): the backgrounds from the second reel, all one component with 22 kinds. */
const backgrounds: ComponentInfo[] = KINDS.map((k) => ({
  number: k.number,
  slug: k.id,
  name: k.name,
  summary: k.summary,
  needsCheck: false,
  status: 'built',
  set: 3,
}));

/** Set 6 (43–47) and set 7 (48–59): only the effects the lab didn't already have. My reading of the names. */
const reelEffects: ComponentInfo[] = (
  [
    [
      43,
      'galaxy-hover-reveal',
      'Galaxy hover reveal',
      'Hover a dark card or headline and a live galaxy of stars and glowing dust opens up under the cursor.',
      6,
    ],
    [
      44,
      'follow-eyes',
      'Eyes that follow you',
      'A character whose eyes track the cursor (or your finger), blink now and then, and look surprised when you click.',
      6,
    ],
    [
      45,
      'video-ribbon',
      'Video ribbon',
      'A video plays along a ribbon that twists and flows through 3D space as you scroll.',
      6,
    ],
    [
      46,
      'pixel-animals',
      'Swimming pixel animals',
      'Little pixel-art fish and creatures swim across the page, school together and scatter from the cursor.',
      6,
    ],
    [
      47,
      'season-swap',
      'Season swap',
      'One scene through spring, summer, autumn and winter. Pick a season and it changes over with blossom, leaves or snow.',
      6,
    ],
    [48, 'pop-in', 'Pop-in', 'Things arrive by scaling up from nothing with a little bounce, one after another.', 7],
    [
      49,
      'liquid-transition',
      'Liquid transition',
      'The next screen floods in as a wave of liquid that wobbles and settles.',
      7,
    ],
    [50, 'count-up', 'Count-up', 'Numbers roll up from zero to their value as they come into view.', 7],
    [
      51,
      'kinetic-typography',
      'Kinetic typography',
      'Words move, stretch and stack in time, so the text acts out what it says.',
      7,
    ],
    [52, 'parallax', 'Parallax', 'Layers of a scene move at different speeds as you scroll, so it has depth.', 7],
    [
      53,
      'glitch',
      'Glitch',
      'Text and pictures break into shifted slices and split colour for a moment, then snap back.',
      7,
    ],
    [54, 'burst', 'Burst', 'A click sends a burst of sparks and shapes out from where you pressed.', 7],
    [
      55,
      'shape-transition',
      'Shape transition',
      'A shape grows out of the button you pressed until it fills the screen and becomes the next one.',
      7,
    ],
    [
      56,
      'motion-trail',
      'Motion trail',
      'A moving object leaves fading copies of itself behind, so you see its path and speed.',
      7,
    ],
    [
      57,
      'overshoot',
      'Overshoot',
      'Things go a little past where they are heading and spring back, so movement feels physical.',
      7,
    ],
    [
      58,
      'light-sweep',
      'Light sweep',
      'A band of light sweeps across a card, button or heading, like a sheen on glass or metal.',
      7,
    ],
    [
      59,
      'impact-shake',
      'Impact shake',
      'Something lands hard, like a stamp, and the card shakes with the impact, so it has weight.',
      7,
    ],
  ] as const
).map(([number, slug, name, summary, set]) => ({
  number,
  slug,
  name,
  summary,
  needsCheck: true,
  status: 'planned' as Status,
  set,
}));

/**
 * Effects in the two newer reels that the lab already had, so they weren't built again.
 * Each points at the component that does it.
 */
export const alreadyBuilt: Record<6 | 7, { name: string; slug: string; href: string; via: string }[]> = {
  6: [
    { name: 'Sky tear', slug: 'rift-transition', href: '/c/rift-transition', via: '05 Rift transition' },
    {
      name: 'Heat map',
      slug: 'thermal-gradients',
      href: '/backgrounds/thermal-gradients',
      via: 'Thermal gradients, with the pointer adding heat',
    },
    {
      name: 'ASCII reveal',
      slug: 'ascii-art',
      href: '/backgrounds/ascii-art',
      via: 'ASCII and pixels, with the picture showing under the pointer',
    },
    {
      name: 'Halftone hover',
      slug: 'halftone',
      href: '/backgrounds/halftone',
      via: 'Halftone, with dots growing under the pointer',
    },
    { name: 'Zoom into the screen', slug: 'walkthrough-zoom', href: '/c/walkthrough-zoom', via: '10 Walkthrough zoom' },
  ],
  7: [
    {
      name: 'Zoom through',
      slug: 'walkthrough-zoom',
      href: '/c/walkthrough-zoom',
      via: '10 Walkthrough zoom and 17 Hyperspace tunnel',
    },
    {
      name: 'Particles',
      slug: 'particle-morph',
      href: '/c/particle-morph',
      via: '03 Particle morph and 14 Particle disintegration',
    },
    { name: 'Mask transition', slug: 'clip-path-reveal', href: '/c/clip-path-reveal', via: '18 Clip-path reveal' },
    { name: 'Shape morph', slug: 'gsap', href: '/tools/gsap', via: 'the GSAP page (MorphSVG)' },
    { name: 'Typewriter', slug: 'agentic-build', href: '/c/agentic-build', via: '20 Agentic build' },
    { name: 'Flip', slug: 'book-flip', href: '/c/book-flip', via: '08 Book flip and 16 3D product flip' },
    { name: 'Liquid motion', slug: 'liquid-distortion', href: '/c/liquid-distortion', via: '02 Liquid distortion' },
    { name: 'Line draw', slug: 'gsap', href: '/tools/gsap', via: 'the GSAP page (DrawSVG)' },
  ],
};

export const components: ComponentInfo[] = [...effects, ...backgrounds, ...reelEffects];

/** Where a component's demo page is. */
export const componentHref = (c: ComponentInfo) => (c.set === 3 ? `/backgrounds/${c.slug}` : `/c/${c.slug}`);

export function getComponent(slug: string): ComponentInfo {
  const info = components.find((c) => c.slug === slug);
  if (!info) throw new Error(`Unknown component: ${slug}`);
  return info;
}
