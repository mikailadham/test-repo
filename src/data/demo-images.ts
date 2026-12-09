import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';

export interface DemoImage {
  src: string;
  /** Larger version for full-screen views. */
  full: string;
  width: number;
  height: number;
  alt: string;
}

const STYLE_NAMES = [
  'sun over stripes',
  'concentric rings',
  'halftone dots',
  'blurred colour blobs',
  'rounded bars',
  'layered waves',
];

const coverFiles = import.meta.glob<{ default: ImageMetadata }>('../assets/demo/cover-*.jpg', { eager: true });
const heroFiles = import.meta.glob<{ default: ImageMetadata }>('../assets/demo/hero-*.jpg', { eager: true });

/** The 12 generated square covers, optimised to WebP at the given width. */
export async function getCovers(width = 500, fullWidth = 1000): Promise<DemoImage[]> {
  const files = Object.entries(coverFiles).sort(([a], [b]) => a.localeCompare(b));
  return Promise.all(
    files.map(async ([, mod], i) => {
      const [small, large] = await Promise.all([
        getImage({ src: mod.default, width, format: 'webp' }),
        getImage({ src: mod.default, width: fullWidth, format: 'webp' }),
      ]);
      return {
        src: small.src,
        full: large.src,
        width,
        height: width,
        alt: `Abstract cover no. ${i + 1}: ${STYLE_NAMES[i % STYLE_NAMES.length]}`,
      };
    }),
  );
}

/** One of the wide hero images ('landscape' or 'mesh'). */
export async function getHero(name: 'landscape' | 'mesh', width = 1600): Promise<DemoImage> {
  const mod = heroFiles[`../assets/demo/hero-${name}.jpg`];
  const img = await getImage({ src: mod.default, width, format: 'webp' });
  const height = Math.round((width * mod.default.height) / mod.default.width);
  return {
    src: img.src,
    full: img.src,
    width,
    height,
    alt:
      name === 'landscape'
        ? 'A pale sun rising behind layered purple mountains'
        : 'Soft blurred blobs of orange, pink, teal and blue',
  };
}
