import { frontPoints, span, type Box } from './liquid-front';
import type { LiquidFrame, LiquidRenderer } from './liquid-gl';

const SVG = 'http://www.w3.org/2000/svg';
let ids = 0;

const hex = ([r, g, b]: [number, number, number]) =>
  `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;

const path = (points: [number, number][]) =>
  points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');

/**
 * Without WebGL: the same front and drops drawn in SVG. A strip along the edge and the drops
 * sit in one group under a "gooey" filter (blur, then a hard alpha threshold), so drops that
 * come close melt into the edge like liquid. A thin highlight runs just inside the edge.
 */
export function createSvgRenderer(host: HTMLElement): LiquidRenderer {
  const id = `lq-goo-${++ids}`;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'lq-svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `
    <defs>
      <filter id="${id}" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
        <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="blur" />
        <feColorMatrix in="blur" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9" result="goo" />
        <feComposite in="SourceGraphic" in2="goo" operator="atop" />
      </filter>
      <filter id="${id}-shadow" x="-10%" y="-10%" width="120%" height="120%">
        <feGaussianBlur stdDeviation="6" />
      </filter>
    </defs>
    <path class="lq-svg-shadow" filter="url(#${id}-shadow)" />
    <g class="lq-svg-goo" filter="url(#${id})"><path class="lq-svg-strip" /></g>
    <path class="lq-svg-shine" />`;
  host.append(svg);
  const shadow = svg.querySelector<SVGPathElement>('.lq-svg-shadow')!;
  const goo = svg.querySelector<SVGGElement>('.lq-svg-goo')!;
  const strip = svg.querySelector<SVGPathElement>('.lq-svg-strip')!;
  const shine = svg.querySelector<SVGPathElement>('.lq-svg-shine')!;
  const circles: SVGCircleElement[] = [];

  function setBox(box: Box) {
    svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
  }

  return {
    tier: 'svg',
    draw(frame: LiquidFrame | null) {
      svg.style.visibility = frame ? 'visible' : 'hidden';
      if (!frame) return;
      const { box, front } = frame;
      setBox(box);
      const color = hex(frame.color);
      goo.setAttribute('fill', color);
      if (front) {
        const steps = Math.max(24, Math.round(span(box) / 22));
        // A strip from a little inside the edge to just past it.
        const outer = frontPoints(box, front, steps, 3);
        const inner = frontPoints(box, front, steps, -16).reverse();
        strip.setAttribute('d', `${path([...outer, ...inner])}Z`);
        shadow.setAttribute('d', path(frontPoints(box, front, steps, 6)));
        shine.setAttribute('d', path(frontPoints(box, front, steps, -4)));
      } else {
        strip.removeAttribute('d');
        shadow.removeAttribute('d');
        shine.removeAttribute('d');
      }
      while (circles.length < frame.drops.length) {
        const c = document.createElementNS(SVG, 'circle');
        goo.append(c);
        circles.push(c);
      }
      circles.forEach((c, i) => {
        const d = frame.drops[i];
        if (!d) return c.setAttribute('r', '0');
        c.setAttribute('cx', d.x.toFixed(1));
        c.setAttribute('cy', d.y.toFixed(1));
        // The goo threshold eats about the blur radius; grow them back to size.
        c.setAttribute('r', (d.r + 2.5).toFixed(1));
      });
    },
    destroy() {
      svg.remove();
    },
  };
}
