import { getCovers, getHero, type DemoImage } from './demo-images';

/** Made-up studio work, for demos that need a portfolio. */
export const PROJECT_TITLES = [
  'Halden Ferries',
  'Spoke & Rim',
  'Northlight Radio',
  'Kiln Week',
  'Marrow Type Co.',
  'Tidewater',
  'Low Orbit',
  'Pavilion 9',
  'Saltmarsh Records',
  'Quarry Bath',
  'Fieldnotes',
  'Common Loaf',
  'Atlas of Small Rooms',
  'Dune Bureau',
  'Signal Hill',
  'Night Shift',
  'Blue Hour',
  'Paper Moon Press',
];

export interface DemoProject {
  src: string;
  width: number;
  height: number;
  alt: string;
  title: string;
  href: string;
}

/** 18 projects: the 12 covers with the 6 heroes mixed in, linking to `#work-1` … `#work-18`. */
export async function getDemoProjects(width = 480): Promise<DemoProject[]> {
  const [covers, ...heroes] = await Promise.all([
    getCovers(width),
    ...(['landscape', 'mesh', 'dunes', 'city', 'ocean', 'blueprint'] as const).map((name) =>
      getHero(name, Math.round(width * 1.6)),
    ),
  ]);
  const images: DemoImage[] = [
    ...covers.slice(0, 6),
    heroes[0],
    ...covers.slice(6, 9),
    heroes[1],
    heroes[2],
    ...covers.slice(9),
    heroes[3],
    heroes[4],
    heroes[5],
  ];
  return images.map((img, i) => ({
    src: img.src,
    width: img.width,
    height: img.height,
    alt: img.alt,
    title: PROJECT_TITLES[i],
    href: `#work-${i + 1}`,
  }));
}
