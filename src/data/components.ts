export type Status = 'built' | 'planned';

export interface ComponentInfo {
  number: number;
  slug: string;
  name: string;
  summary: string;
  /** True when the description is a reading of the name, not confirmed from the video. */
  needsCheck: boolean;
  status: Status;
}

/** The 10 components from the reel, in its order. */
export const components: ComponentInfo[] = [
  {
    number: 1,
    slug: 'dot-matrix-reveal',
    name: 'Dot matrix reveal',
    summary: 'An image or headline appears as a grid of dots that grow in a wave, then resolve into the full picture.',
    needsCheck: false,
    status: 'built',
  },
  {
    number: 2,
    slug: 'liquid-distortion',
    name: 'Liquid distortion',
    summary: 'An image warps like liquid around the cursor and settles back when it stops.',
    needsCheck: false,
    status: 'planned',
  },
  {
    number: 3,
    slug: 'particle-morph',
    name: 'Particle morph',
    summary: 'Thousands of particles form one shape, fly apart and re-form as the next.',
    needsCheck: false,
    status: 'planned',
  },
  {
    number: 4,
    slug: 'record-wall',
    name: 'Record wall',
    summary: 'A wall of record sleeves. Hover pulls the vinyl out and spins it.',
    needsCheck: true,
    status: 'built',
  },
  {
    number: 5,
    slug: 'rift-transition',
    name: 'Rift transition',
    summary: 'The page tears open along a jagged line to reveal the next one.',
    needsCheck: true,
    status: 'planned',
  },
  {
    number: 6,
    slug: 'floral-scramble',
    name: 'Floral scramble',
    summary: 'Text scrambles through blooming flowers before settling into the real words.',
    needsCheck: true,
    status: 'built',
  },
  {
    number: 7,
    slug: 'grid-collage',
    name: 'Grid collage',
    summary: 'A messy collage of images snaps into a clean grid as you scroll.',
    needsCheck: false,
    status: 'built',
  },
  {
    number: 8,
    slug: 'book-flip',
    name: 'Book flip',
    summary: 'Case studies as a book. Drag a corner or use the arrow keys to turn the page.',
    needsCheck: false,
    status: 'built',
  },
  {
    number: 9,
    slug: 'warped-grid',
    name: 'Warped grid',
    summary: 'A draggable grid of images that bends like a lens while you drag.',
    needsCheck: true,
    status: 'planned',
  },
  {
    number: 10,
    slug: 'walkthrough-zoom',
    name: 'Walkthrough zoom',
    summary: 'Scrolling zooms through one scene and into the next.',
    needsCheck: true,
    status: 'planned',
  },
];

export function getComponent(slug: string): ComponentInfo {
  const info = components.find((c) => c.slug === slug);
  if (!info) throw new Error(`Unknown component: ${slug}`);
  return info;
}
