import { createGrower, growDefaults, type GrowOptions, type Grower } from './grow';
import { fitPlacement, SHAPES, shapeClip, type ShapeKind } from './shapes';
import './shape-transition.css';

export interface ShapeCardsOptions extends GrowOptions {
  /** Called with the index of the card whose detail opens, or null when it closes. */
  onOpen?: (index: number | null) => void;
}

export const defaults: ShapeCardsOptions = { ...growDefaults };

export interface ShapeCardsInstance {
  open(index: number): void;
  close(): void;
  readonly openIndex: number | null;
  destroy(): void;
}

const kindOf = (el: HTMLElement): ShapeKind => {
  const k = el.dataset.shape as ShapeKind;
  return SHAPES.includes(k) ? k : 'circle';
};

/**
 * Expects `<div class="sx"><div class="sx-stage"><ul class="sx-grid">` of `a.sx-card[href="#detail"]`
 * (each with a `.sx-thumb` and `data-shape`), and the `.sx-detail` views they link to.
 *
 * Tapping a card grows its shape out of the thumbnail until it fills the stage and becomes
 * the detail view; Back or Escape shrinks it into the card again, and focus goes back to it.
 * Without JS the cards are links to the details, which show below the grid.
 */
export function mount(el: HTMLElement, options: Partial<ShapeCardsOptions> = {}): ShapeCardsInstance {
  const opts = { ...defaults, ...options };
  const grid = el.querySelector<HTMLElement>('.sx-grid')!;
  const cards = [...el.querySelectorAll<HTMLAnchorElement>('.sx-card')];
  const details = cards.map((card) => {
    const target = document.getElementById(decodeURIComponent(card.hash.slice(1)));
    return target && el.contains(target) ? target : null;
  });
  const thumbs = cards.map((card) => card.querySelector<HTMLElement>('.sx-thumb') ?? card);
  const kinds = cards.map(kindOf);
  const medias = details.map((d) => d?.querySelector<HTMLElement>('.sx-detail-media') ?? null);
  const growers: (Grower | null)[] = details.map((d) => (d ? createGrower(d, opts) : null));
  let openIndex: number | null = null;

  // The thumbnails get exactly the outline the grow starts from (and the big picture in the
  // detail view the same shape).
  const shaped = [...thumbs.map((t, i) => [t, kinds[i]] as const), ...medias.map((m, i) => [m, kinds[i]] as const)];
  function shapeThumbs() {
    for (const [node, kind] of shaped) {
      if (node) node.style.clipPath = shapeClip(kind, fitPlacement(kind, node.clientWidth, node.clientHeight));
    }
  }
  const resize = new ResizeObserver(shapeThumbs);
  shaped.forEach(([node]) => node && resize.observe(node));
  shapeThumbs();

  function open(i: number) {
    const detail = details[i];
    const grower = growers[i];
    if (!detail || !grower || openIndex === i) return;
    if (openIndex !== null) close(true);
    openIndex = i;
    el.dataset.view = 'detail';
    detail.toggleAttribute('data-open', true);
    detail.inert = false;
    grid.inert = true;
    detail.focus({ preventScroll: true });
    opts.onOpen?.(i);
    grower.to(1, { from: thumbs[i], shape: kinds[i] });
  }

  function close(instant = false) {
    if (openIndex === null) return;
    const i = openIndex;
    openIndex = null;
    const detail = details[i]!;
    const grower = growers[i]!;
    delete el.dataset.view;
    opts.onOpen?.(null);
    const done = () => {
      detail.removeAttribute('data-open');
      detail.inert = true;
      grid.inert = false;
      if (!instant) cards[i].focus({ preventScroll: true });
    };
    grower.to(0, { from: thumbs[i], shape: kinds[i], onDone: done });
    if (instant) grower.finish();
  }

  const onCard = (e: MouseEvent) => {
    const card = (e.target as Element).closest<HTMLAnchorElement>('.sx-card');
    if (!card || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const i = cards.indexOf(card);
    if (i < 0 || !details[i]) return;
    e.preventDefault();
    open(i);
  };
  const onBack = (e: MouseEvent) => {
    if (!(e.target as Element).closest('.sx-back')) return;
    e.preventDefault();
    close();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || openIndex === null) return;
    e.preventDefault();
    close();
  };

  grid.addEventListener('click', onCard);
  el.addEventListener('click', onBack);
  el.addEventListener('keydown', onKey);
  details.forEach((d) => {
    if (!d) return;
    d.inert = true;
    d.tabIndex = -1;
  });
  el.classList.add('sx--ready');
  el.dataset.mounted = '';

  return {
    open,
    close: () => close(),
    get openIndex() {
      return openIndex;
    },
    destroy() {
      resize.disconnect();
      growers.forEach((g) => g?.destroy());
      grid.removeEventListener('click', onCard);
      el.removeEventListener('click', onBack);
      el.removeEventListener('keydown', onKey);
      shaped.forEach(([node]) => node && (node.style.clipPath = ''));
      details.forEach((d) => {
        if (!d) return;
        d.inert = false;
        d.removeAttribute('data-open');
        d.removeAttribute('tabindex');
      });
      grid.inert = false;
      el.classList.remove('sx--ready');
      delete el.dataset.view;
      delete el.dataset.mounted;
    },
  };
}
