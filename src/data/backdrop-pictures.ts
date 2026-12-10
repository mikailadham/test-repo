import { PICTURES } from '../components/backdrop/kinds';
import { getHero } from './demo-images';

/** URLs of the lab's pictures that filter backgrounds can start from (`picture:<name>`). */
export async function getPictures(): Promise<Record<string, string>> {
  const entries = await Promise.all(PICTURES.map(async (name) => [name, (await getHero(name, 1600)).src] as const));
  return Object.fromEntries(entries);
}
