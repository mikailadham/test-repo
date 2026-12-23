/**
 * What runs inside the page we are roasting. Each function is sent there as text, so it can only use
 * what it is given.
 *
 * They run in their own world: they see the same page, but none of the page's scripts can change or
 * see what they do. They only read and scroll. Nothing is ever clicked, typed or submitted.
 */

/** Finds what scrolls: usually the page itself, sometimes one big box inside it. */
export function findScroller() {
  const root = document.scrollingElement ?? document.documentElement;
  let best = root;
  if (root.scrollHeight <= innerHeight + 10) {
    for (const el of document.querySelectorAll('body, body *')) {
      if (el.clientHeight < innerHeight * 0.6 || el.clientWidth < innerWidth * 0.6) continue;
      if (el.scrollHeight <= el.clientHeight + 50) continue;
      if (/auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > best.scrollHeight) best = el;
    }
  }
  globalThis.scroller = best;
  return { height: best.scrollHeight, view: innerHeight, width: innerWidth };
}

export function scrollToY(y) {
  globalThis.scroller?.scrollTo({ top: y, behavior: 'instant' });
  return { y: Math.round(globalThis.scroller?.scrollTop ?? 0), height: globalThis.scroller?.scrollHeight ?? 0 };
}

/** A short summary of where everything is, to tell whether the page is still moving. */
export function stillness() {
  let sum = 0;
  let count = 0;
  for (const el of document.body?.querySelectorAll('*') ?? []) {
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight || r.width < 8 || r.height < 8) continue;
    sum += r.x * 3 + r.y * 7 + r.width * 11 + r.height * 13 + Number(getComputedStyle(el).opacity) * 1000;
    if (++count > 400) break;
  }
  const loading = [...document.images].filter((i) => {
    const r = i.getBoundingClientRect();
    return !i.complete && r.bottom > 0 && r.top < innerHeight && r.width > 0;
  }).length;
  return { at: Math.round(sum), count, loading, fonts: document.fonts?.status === 'loaded' };
}

export function pageFacts() {
  const box = document.querySelector('input[type=password]');
  const r = box?.getBoundingClientRect();
  return {
    title: document.title.slice(0, 200),
    type: document.contentType,
    words: (document.body?.innerText ?? '').trim().split(/\s+/).filter(Boolean).length,
    signIn: Boolean(r && r.width > 20 && r.height > 5 && box.checkVisibility()),
    phoneReady: Boolean(document.querySelector('meta[name=viewport]')),
  };
}

/** How far the page can slide sideways. Remembers which things stick out, so they can be circled. */
export function sideways() {
  const root = document.scrollingElement ?? document.documentElement;
  const width = root.clientWidth;
  globalThis.wide = new Set();
  const own = getComputedStyle(root).overflowX;
  const rule = own === 'visible' && document.body ? getComputedStyle(document.body).overflowX : own;
  const extra = root.scrollWidth - width;
  if (extra < 3 || /hidden|clip/.test(rule)) return 0;
  const clipped = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement)
      if (getComputedStyle(p).overflowX !== 'visible') return true;
    return false;
  };
  const out = [];
  for (const el of document.body.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (r.right <= width + 2 || r.width < 2 || r.height < 2 || r.left >= width) continue;
    // The outer one that sticks out is the cause; what is inside it just comes along.
    if (out.some((o) => o.contains(el)) || clipped(el)) continue;
    out.push(el);
  }
  out.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
  globalThis.wide = new Set(out.slice(0, 3));
  // Hold the page still from here on, so the pictures show what fits on the screen.
  root.style.setProperty('overflow-x', 'clip', 'important');
  const phone = document.querySelector('meta[name=viewport]');
  if (phone) phone.content += ', minimum-scale=1';
  return extra;
}

/** Everything a visitor can see on the screen right now. */
export function collect({ most = 260 } = {}) {
  const W = innerWidth;
  const H = innerHeight;
  const ids = (globalThis.ids ??= new WeakMap());
  globalThis.nextId ??= 1;
  const idOf = (el) => {
    if (!ids.has(el)) ids.set(el, globalThis.nextId++);
    return ids.get(el);
  };
  const styles = new Map();
  const css = (el) => {
    if (!styles.has(el)) styles.set(el, getComputedStyle(el));
    return styles.get(el);
  };
  const up = (el) => el.parentElement ?? (el.getRootNode() instanceof ShadowRoot ? el.getRootNode().host : null);
  // Invisible characters and direction marks could hide words from the person reading this later.
  const tidy = (text, max = 140) =>
    String(text ?? '')
      .replace(/[\p{Cc}\p{Cf}\p{Co}\u2028\u2029]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max);

  const opacities = new Map();
  const opacity = (el) => {
    if (!el) return 1;
    if (!opacities.has(el)) opacities.set(el, Number(css(el).opacity) * opacity(up(el)));
    return opacities.get(el);
  };

  /** The part of a box that shows, after everything that cuts it off. */
  const visible = (el, rect) => {
    let [l, t, r, b] = [
      Math.max(0, rect.left),
      Math.max(0, rect.top),
      Math.min(W, rect.right),
      Math.min(H, rect.bottom),
    ];
    if (css(el).position !== 'fixed')
      for (let p = up(el); p && p !== document.body && p !== document.documentElement; p = up(p)) {
        const s = css(p);
        if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
          const c = p.getBoundingClientRect();
          [l, t, r, b] = [Math.max(l, c.left), Math.max(t, c.top), Math.min(r, c.right), Math.min(b, c.bottom)];
        }
        if (s.position === 'fixed') break;
      }
    return r - l > 1 && b - t > 1 ? { x: l, y: t, w: r - l, h: b - t } : null;
  };

  const hits = (el, x, y) => {
    const hit = el.getRootNode().elementFromPoint?.(x, y) ?? document.elementFromPoint(x, y);
    return Boolean(hit && (hit === el || el.contains(hit)));
  };
  /** False when something else covers it. */
  const onTop = (el, v) => {
    for (const [fx, fy] of [
      [0.5, 0.5],
      [0.2, 0.3],
      [0.8, 0.7],
      [0.2, 0.7],
      [0.8, 0.3],
    ]) {
      const x = v.x + v.w * fx;
      const y = v.y + v.h * fy;
      const hit = el.getRootNode().elementFromPoint?.(x, y) ?? document.elementFromPoint(x, y);
      if (hit && (hit === el || el.contains(hit) || hit.contains(el) || el.getRootNode().host === hit)) return true;
    }
    return false;
  };

  const rgb = (value) => {
    const m = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(value);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    // Newer ways to write a colour: let the browser turn it into plain numbers.
    const c = (globalThis.paint ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true }));
    c.clearRect(0, 0, 1, 1);
    c.fillStyle = '#000';
    c.fillStyle = value;
    c.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));

  /** The colour behind a point, when the page's styles can tell. Null over a picture or a blend. */
  const behind = (el, x, y) => {
    const stack = document.elementsFromPoint(x, y);
    const from = stack.findIndex((s) => s === el || s.contains(el));
    if (from < 0) return null;
    const layers = [];
    for (const s of stack.slice(from)) {
      if (/^(img|video|canvas|svg|picture|iframe)$/.test(s.localName)) return null;
      const c = css(s);
      if (c.backgroundImage !== 'none' || c.mixBlendMode !== 'normal' || c.backdropFilter !== 'none') return null;
      const bg = rgb(c.backgroundColor);
      if (bg[3] > 0) layers.push(bg);
      if (bg[3] === 1) break;
    }
    if (layers.at(-1)?.[3] !== 1)
      layers.push(css(document.documentElement).colorScheme.includes('dark') ? [18, 18, 18, 1] : [255, 255, 255, 1]);
    return layers.reduceRight((under, top) => over(top, under), [255, 255, 255]);
  };

  const kindOf = (el) => {
    const tag = el.localName;
    const role = el.getAttribute('role');
    if (/^h[1-6]$/.test(tag) || role === 'heading') return 'heading';
    if (tag === 'button' || tag === 'summary' || role === 'button') return 'button';
    if (tag === 'input') {
      if (el.type === 'hidden') return null;
      return /^(submit|button|reset|image)$/.test(el.type) ? 'button' : 'field';
    }
    if (tag === 'select' || tag === 'textarea') return 'field';
    if ((tag === 'a' && el.hasAttribute('href')) || role === 'link') {
      const s = css(el);
      const boxed =
        rgb(s.backgroundColor)[3] > 0.05 || parseFloat(s.borderTopWidth) > 0 || s.backgroundImage !== 'none';
      return boxed && s.display !== 'inline' && parseFloat(s.paddingLeft) > 5 && el.getBoundingClientRect().height < 120
        ? 'button'
        : 'link';
    }
    if (/^(img|video|canvas)$/.test(tag)) return 'picture';
    if (tag === 'svg') return up(el)?.closest('svg') ? null : 'picture';
    if (tag === 'form') return 'form';
    if (/^(header|nav|footer|section|article|aside)$/.test(tag)) return 'section';
    if (/url\(/.test(css(el).backgroundImage)) return 'picture';
    return null;
  };
  const TAPS = new Set(['button', 'link', 'field']);
  const BLOCKS =
    'h1,h2,h3,h4,h5,h6,[role=heading],button,[role=button],summary,a[href],label,p,li,blockquote,figcaption,dt,dd,td,th,pre';

  const found = new Map();
  const runs = [];
  const add = (el, kind) => {
    if (found.has(el)) return found.get(el);
    let rect = el.getBoundingClientRect();
    const s = css(el);
    if (TAPS.has(kind)) {
      // A picture inside a link counts as part of it, and so does a tick box's label.
      const parts = s.display === 'inline' ? [...el.children] : [];
      if (kind === 'field' && /^(checkbox|radio)$/.test(el.type)) parts.push(...(el.labels ?? []));
      for (const p of parts) {
        const r = p.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        rect = new DOMRect(
          Math.min(rect.left, r.left),
          Math.min(rect.top, r.top),
          Math.max(rect.right, r.right) - Math.min(rect.left, r.left),
          Math.max(rect.bottom, r.bottom) - Math.min(rect.top, r.top),
        );
      }
    }
    const v = visible(el, rect);
    const least = { section: 60, form: 30, picture: 16 }[kind] ?? 5;
    const ok =
      v &&
      rect.width >= least &&
      rect.height >= least &&
      s.visibility === 'visible' &&
      opacity(el) > 0.08 &&
      (kind === 'section' || kind === 'form' || kind === 'block' || onTop(el, v));
    const thing = ok ? { el, kind, rect, v } : null;
    found.set(el, thing);
    return thing;
  };

  const every = [];
  (function walk(root) {
    for (const el of root.querySelectorAll('*')) {
      if (every.length > 25_000) return;
      const r = el.getBoundingClientRect();
      const near = r.bottom > 0 && r.top < H && r.right > 0 && r.left < W;
      if (near) every.push(el);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  })(document.body ?? document);

  for (const el of every) {
    if (/^(script|style|noscript|template|option)$/.test(el.localName)) continue;
    if (globalThis.wide?.has(el)) add(el, kindOf(el) ?? 'block');
    const kind = kindOf(el);
    if (kind) {
      const inner = kind === 'picture' && up(el)?.closest('a[href],button,[role=button]');
      const small = el.getBoundingClientRect();
      // An icon inside a button is part of the button.
      if (!(inner && small.width < 48 && small.height < 48)) add(el, kind);
    }

    const words = [...el.childNodes].filter((n) => n.nodeType === 3 && n.data.trim());
    if (!words.length || el.closest('svg')) continue;
    if (!words.some((n) => /[\p{L}\p{N}]/u.test(n.data))) continue;
    let owner = el.closest(BLOCKS);
    if (!owner) {
      owner = el;
      while (up(owner) && up(owner) !== document.body && css(owner).display.startsWith('inline')) owner = up(owner);
    }
    const thing = add(owner, kindOf(owner) ?? 'text');
    if (!thing) continue;
    const range = document.createRange();
    let box = null;
    for (const n of words) {
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width < 1 || r.bottom < 0 || r.top > H) continue;
        box = box
          ? {
              l: Math.min(box.l, r.left),
              t: Math.min(box.t, r.top),
              r: Math.max(box.r, r.right),
              b: Math.max(box.b, r.bottom),
            }
          : { l: r.left, t: r.top, r: r.right, b: r.bottom };
      }
    }
    const v = box && visible(el, new DOMRect(box.l, box.t, box.r - box.l, box.b - box.t));
    if (!v || v.h < 4 || opacity(el) < 0.08) continue;
    const s = css(el);
    const fill = s.webkitTextFillColor;
    const painted = s.backgroundClip === 'text' || rgb(fill)[3] < 0.3 || s.mixBlendMode !== 'normal';
    const scale = el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1;
    // A shrunken box makes its text smaller too. Tiny differences are only rounding.
    const size = parseFloat(s.fontSize) * (scale > 0.2 && scale < 5 && Math.abs(scale - 1) > 0.05 ? scale : 1);
    const [r, g, b, a] = rgb(fill);
    runs.push({
      of: idOf(owner),
      box: v,
      size: Math.round(size * 10) / 10,
      weight: Number(s.fontWeight) || 400,
      letters: words.reduce((sum, n) => sum + n.data.trim().length, 0),
      fg: painted ? null : [r, g, b],
      alpha: a * opacity(el),
      off: Boolean(el.closest('[disabled],[aria-disabled=true]')) || undefined,
      bg: painted ? null : behind(el, v.x + v.w / 2, v.y + v.h / 2),
    });
  }

  const nameOf = (el) =>
    tidy(
      el.innerText ||
        el.getAttribute('aria-label') ||
        el.value ||
        el.title ||
        el.querySelector('img[alt]')?.alt ||
        el.querySelector('svg title')?.textContent,
    );
  const inSentence = (el) => {
    const block = up(el)?.closest('p,li,dd,td,blockquote,figcaption');
    return Boolean(block && block.innerText.trim().length > el.innerText.trim().length + 12);
  };

  const things = [...found.values()]
    .filter(Boolean)
    .slice(0, most)
    .map(({ el, kind, rect, v }) => {
      const s = css(el);
      const thing = {
        id: idOf(el),
        kind,
        tag: el.localName,
        hint: tidy(
          [el.localName, el.id && `#${el.id}`, ...[...el.classList].slice(0, 3).map((c) => `.${c}`)]
            .filter(Boolean)
            .join(''),
          80,
        ),
        box: v,
        whole: { w: rect.width, h: rect.height },
        shown: (v.w * v.h) / Math.max(1, rect.width * rect.height),
        size: Math.round(parseFloat(s.fontSize) * 10) / 10,
        weight: Number(s.fontWeight) || 400,
        font: tidy(s.fontFamily.split(',')[0].replaceAll(/["']/g, ''), 40),
        sideways: globalThis.wide?.has(el) || undefined,
      };
      if (kind === 'picture') {
        thing.text = tidy(
          el.getAttribute('alt') || el.getAttribute('aria-label') || el.querySelector?.('title')?.textContent,
        );
        if (el.localName === 'img') {
          const named = el.hasAttribute('alt') || el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby');
          const skipped =
            el.closest('[aria-hidden=true]') || /^(presentation|none)$/.test(el.getAttribute('role') ?? '');
          thing.noAlt = !named && !skipped;
          thing.broken = el.complete && el.naturalWidth === 0 && Boolean(el.currentSrc || el.src);
        }
      } else if (kind === 'section' || kind === 'form' || kind === 'block') {
        thing.text = tidy(
          el.getAttribute('aria-label') || el.querySelector('h1,h2,h3,h4')?.innerText || el.innerText,
          80,
        );
      } else if (kind === 'field') {
        thing.text = tidy(el.labels?.[0]?.innerText || el.getAttribute('aria-label') || el.placeholder || el.name);
      } else thing.text = nameOf(el);
      if (TAPS.has(kind)) {
        const [cx, cy] = [v.x + v.w / 2, v.y + v.h / 2];
        const reach = (dx, dy) => hits(el, cx - dx, cy - dy) && hits(el, cx + dx, cy + dy);
        // Some small buttons are bigger to tap than they look, so test a little further out.
        thing.tap = {
          w: Math.round(Math.max(rect.width, reach(20, 0) ? 40 : 0)),
          h: Math.round(Math.max(rect.height, reach(0, 20) ? 40 : 0)),
        };
        thing.inSentence = kind === 'link' && inSentence(el);
      }
      return thing;
    });
  return { things, runs };
}
