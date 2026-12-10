import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace } from 'three';
import { loadImage } from './utils';

/** Where one image sits in the atlas, in texture coordinates (0–1, v up, as Three.js samples). */
export interface AtlasCell {
  u: number;
  v: number;
  w: number;
  h: number;
}

export interface ImageAtlasOptions {
  /** Width of one cell in pixels. Lowered if the atlas would exceed `maxSize`. */
  cellWidth?: number;
  /** Cell height as a share of its width (every image is cropped to this, like `object-fit: cover`). */
  aspect?: number;
  maxSize?: number;
  crossOrigin?: string | null;
  /** Called after each image is drawn into the atlas (also for a failed one, as a blank cell). */
  onLoad?(index: number): void;
}

export interface ImageAtlas {
  readonly cells: AtlasCell[];
  /** Cell size in pixels. */
  readonly cellWidth: number;
  readonly cellHeight: number;
  /** Resolves when every image has loaded or failed. */
  readonly ready: Promise<void>;
  isLoaded(index: number): boolean;
  /**
   * A texture of the atlas for one renderer. Make a new one after each context loss:
   * the images stay in the atlas, so it's complete at once. Dispose it in teardown.
   */
  createTexture(): CanvasTexture;
  dispose(): void;
}

const GAP = 8; // pixels between cells, so mipmaps don't bleed one image into the next

/**
 * Many images packed into one canvas, to draw lots of image tiles with one texture
 * (and so one draw call). Images are drawn in as they load; every texture made from
 * the atlas updates when they do.
 */
export function createImageAtlas(sources: string[], options: ImageAtlasOptions = {}): ImageAtlas {
  const { aspect = 1.25, maxSize = 4096, crossOrigin = null, onLoad } = options;
  const n = Math.max(1, sources.length);
  let cellWidth = options.cellWidth ?? 512;
  let cols = 1;
  let rows = 1;
  // Find a near-square grid that fits; shrink the cells until it does.
  for (;;) {
    const cellHeight = Math.round(cellWidth * aspect);
    cols = Math.max(1, Math.ceil(Math.sqrt((n * cellHeight) / cellWidth)));
    rows = Math.ceil(n / cols);
    if (cols * (cellWidth + GAP) <= maxSize && rows * (cellHeight + GAP) <= maxSize) break;
    cellWidth = Math.floor(cellWidth * 0.85);
  }
  const cellHeight = Math.round(cellWidth * aspect);
  const canvas = document.createElement('canvas');
  canvas.width = cols * (cellWidth + GAP);
  canvas.height = rows * (cellHeight + GAP);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1a1a18';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const cells: AtlasCell[] = sources.map((_, i) => {
    const x = (i % cols) * (cellWidth + GAP) + GAP / 2;
    const y = Math.floor(i / cols) * (cellHeight + GAP) + GAP / 2;
    return {
      u: x / canvas.width,
      v: 1 - (y + cellHeight) / canvas.height,
      w: cellWidth / canvas.width,
      h: cellHeight / canvas.height,
    };
  });

  const loaded = new Set<number>();
  const textures = new Set<CanvasTexture>();
  let disposed = false;

  function draw(i: number, img: HTMLImageElement) {
    const x = (i % cols) * (cellWidth + GAP);
    const y = Math.floor(i / cols) * (cellHeight + GAP);
    const boxW = cellWidth + GAP;
    const boxH = cellHeight + GAP;
    // Cover the cell plus its share of the gap, so edges repeat the image, not the background.
    const scale = Math.max(boxW / img.naturalWidth, boxH / img.naturalHeight);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, boxW, boxH);
    ctx.clip();
    ctx.drawImage(img, x + (boxW - w) / 2, y + (boxH - h) / 2, w, h);
    ctx.restore();
  }

  const ready = Promise.all(
    sources.map(async (src, i) => {
      try {
        const img = await loadImage(src, crossOrigin);
        if (disposed) return;
        draw(i, img);
      } catch (err) {
        console.warn('Image atlas: could not load', src, err);
      }
      if (disposed) return;
      loaded.add(i);
      textures.forEach((t) => (t.needsUpdate = true));
      onLoad?.(i);
    }),
  ).then(() => undefined);

  return {
    cells,
    cellWidth,
    cellHeight,
    ready,
    isLoaded: (i) => loaded.has(i),
    createTexture() {
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = NoColorSpace; // pass colours through untouched, like the other GL components
      texture.minFilter = LinearMipmapLinearFilter;
      texture.magFilter = LinearFilter;
      texture.anisotropy = 4;
      texture.generateMipmaps = true;
      const dispose = texture.dispose.bind(texture);
      texture.dispose = () => {
        textures.delete(texture);
        dispose();
      };
      textures.add(texture);
      return texture;
    },
    dispose() {
      disposed = true;
      textures.forEach((t) => t.dispose());
      textures.clear();
      canvas.width = canvas.height = 0;
    },
  };
}
