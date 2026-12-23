/** Gets a picture ready for Claude and for the page. */
import sharp from 'sharp';

/**
 * Checks it really is a picture, turns it the right way up, shrinks it to fit `max` and drops hidden
 * details such as where a photo was taken. Null when it isn't a picture we can read.
 * @returns {Promise<{ data: Buffer, type: string, ext: string, width: number, height: number } | null>}
 */
export async function shrink(buffer, { max = 1568, format = 'jpeg', quality = 86 } = {}) {
  try {
    const { data, info } = await sharp(buffer, { limitInputPixels: 80_000_000 })
      .rotate()
      .resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .toFormat(format, { quality })
      .toBuffer({ resolveWithObject: true });
    return {
      data,
      type: `image/${format}`,
      ext: format === 'jpeg' ? '.jpg' : `.${format}`,
      width: info.width,
      height: info.height,
    };
  } catch {
    return null;
  }
}
