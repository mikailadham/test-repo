import { landscapeSvg } from '../css-looks';
import type { KindImpl } from '../types';
import { makeCanvas, pixels, svgImage } from './shared';

/** 26. Single-hue landscapes. Shown as server-rendered SVG; this draws it for stills and sources. */
const landscape: KindImpl = {
  async still(o, env) {
    const { width, height } = pixels(env);
    const canvas = makeCanvas(width, height);
    const img = await svgImage(landscapeSvg(o, env.seed), width, height);
    canvas.getContext('2d')!.drawImage(img, 0, 0, width, height);
    return canvas;
  },
};

export default landscape;
