/**
 * A picture you can draw on. Two pens: a loose loop turns into a neat circle, and a drag makes a
 * solid block. Both can be moved, resized and taken away again, by mouse, touch or keyboard.
 *
 * Places are kept as parts of the picture, from 0 to 1, so they fit whatever size it is shown at.
 */
const SVG = 'http://www.w3.org/2000/svg';
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

/**
 * @param {{ h: Function, src: string, width: number, height: number, marks?: object[], onChange?: () => void }} options
 */
export function makeEditor({ h, src, width, height, marks = [], onChange = () => {} }) {
  let tool = 'circle';
  let shapes = marks.map((m) => ({ ...m, type: 'circle' }));
  let undo = [];
  let chosen = null;

  const layer = h('div', { class: 'bug-button-layer' });
  const ink = document.createElementNS(SVG, 'svg');
  ink.setAttribute('class', 'bug-button-ink');
  ink.setAttribute('viewBox', '0 0 1000 1000');
  ink.setAttribute('preserveAspectRatio', 'none');
  ink.setAttribute('aria-hidden', 'true');
  const board = h(
    'div',
    {
      class: 'bug-button-board',
      tabIndex: 0,
      role: 'application',
      'aria-label': 'The picture. Drag round the problem to circle it. With a keyboard, press Enter to add one.',
      style: { aspectRatio: `${width} / ${height}` },
    },
    h('img', { src, alt: 'Your picture', draggable: false }),
    layer,
  );
  board.append(ink);
  const view = h('div', { class: 'bug-button-view' }, board);

  const change = (next) => {
    undo.push(structuredClone(shapes));
    if (undo.length > 60) undo.shift();
    const added = next.length > shapes.length;
    shapes = next;
    draw();
    if (added) layer.lastElementChild.classList.add('new');
    onChange();
  };
  const place = (e) => {
    const r = board.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) };
  };
  const box = (points) => {
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  };

  function draw() {
    const numbers = shapes.filter((s) => s.type === 'circle').length > 1;
    let n = 0;
    layer.replaceChildren(
      ...shapes.map((s, i) => {
        const circle = s.type === 'circle';
        if (circle) n++;
        const el = h(
          'button',
          {
            type: 'button',
            class: `bug-button-shape ${s.type}${i === chosen ? ' on' : ''}`,
            'aria-label': `${circle ? `Circle ${n}` : 'Cover'}. Arrows move it, Shift and arrows change its size, Delete takes it away.`,
            style: { left: `${s.x * 100}%`, top: `${s.y * 100}%`, width: `${s.w * 100}%`, height: `${s.h * 100}%` },
            onKeydown: (e) => keys(e, i),
            onFocus: () => choose(i),
          },
          circle && numbers && h('span', { class: 'bug-button-number' }, String(n)),
          h('span', { class: 'bug-button-corner' }),
        );
        el.dataset.i = i;
        return el;
      }),
    );
  }
  function choose(i) {
    chosen = i;
    for (const el of layer.children) el.classList.toggle('on', Number(el.dataset.i) === i);
  }
  const focus = (i) => layer.children[i]?.focus({ preventScroll: true });

  function take(i) {
    change(shapes.filter((_, j) => j !== i));
    chosen = null;
    if (shapes.length) focus(Math.min(i, shapes.length - 1));
    else board.focus({ preventScroll: true });
  }
  function keys(e, i) {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      return take(i);
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    const [dx, dy] = [step[0] * 0.01, step[1] * 0.01 * (width / height)];
    const s = shapes[i];
    const next = e.shiftKey
      ? { ...s, w: clamp(s.w + dx, 0.01, 1 - s.x), h: clamp(s.h + dy, 0.01, 1 - s.y) }
      : { ...s, x: clamp(s.x + dx, 0, 1 - s.w), y: clamp(s.y + dy, 0, 1 - s.h) };
    change(shapes.map((old, j) => (j === i ? next : old)));
    focus(i);
  }
  board.addEventListener('keydown', (e) => {
    if (e.target !== board || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    change([...shapes, { type: tool, x: 0.4, y: 0.42, w: 0.2, h: 0.16 }]);
    focus(shapes.length - 1);
  });

  board.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const from = place(e);
    const hit = e.target.closest('.bug-button-shape');
    const i = hit ? Number(hit.dataset.i) : null;
    const before = i === null ? null : shapes[i];
    const sizing = Boolean(e.target.closest('.bug-button-corner'));
    const points = [from];
    let now = before;
    let line = null;
    board.setPointerCapture(e.pointerId);
    if (hit) focus(i);
    else {
      choose(null);
      line = document.createElementNS(SVG, tool === 'circle' ? 'polyline' : 'rect');
      line.setAttribute('class', tool);
      ink.append(line);
    }
    const move = (m) => {
      const at = place(m);
      if (hit) {
        const [dx, dy] = [at.x - from.x, at.y - from.y];
        now = sizing
          ? { ...before, w: clamp(before.w + dx, 0.01, 1 - before.x), h: clamp(before.h + dy, 0.01, 1 - before.y) }
          : { ...before, x: clamp(before.x + dx, 0, 1 - before.w), y: clamp(before.y + dy, 0, 1 - before.h) };
        const el = layer.children[i];
        Object.assign(el.style, {
          left: `${now.x * 100}%`,
          top: `${now.y * 100}%`,
          width: `${now.w * 100}%`,
          height: `${now.h * 100}%`,
        });
        return;
      }
      if (tool === 'circle') points.push(at);
      else points[1] = at;
      if (tool === 'circle') line.setAttribute('points', points.map((p) => `${p.x * 1000},${p.y * 1000}`).join(' '));
      else {
        const b = box(points);
        for (const [k, v] of [
          ['x', b.x],
          ['y', b.y],
          ['width', b.w],
          ['height', b.h],
        ])
          line.setAttribute(k, v * 1000);
      }
    };
    const end = (u) => {
      board.removeEventListener('pointermove', move);
      board.removeEventListener('pointerup', end);
      board.removeEventListener('pointercancel', end);
      line?.remove();
      if (u.type === 'pointercancel') return draw();
      if (hit) {
        if (now !== before) {
          change(shapes.map((old, j) => (j === i ? now : old)));
          focus(i);
        }
        return;
      }
      const b = box(points);
      // A click by accident, not a drag.
      if (Math.max(b.w * width, b.h * height) < Math.max(width, height) * 0.012) return;
      change([...shapes, { type: tool, ...b, w: Math.max(0.006, b.w), h: Math.max(0.006, b.h) }]);
      focus(shapes.length - 1);
    };
    board.addEventListener('pointermove', move);
    board.addEventListener('pointerup', end);
    board.addEventListener('pointercancel', end);
  });

  const pens = ['circle', 'cover'].map((name) =>
    h(
      'button',
      { type: 'button', 'aria-pressed': String(name === tool), onClick: () => setTool(name) },
      name === 'circle' ? 'Circle the problem' : 'Cover private stuff',
    ),
  );
  function setTool(name) {
    tool = name;
    board.dataset.tool = name;
    pens.forEach((p, i) => p.setAttribute('aria-pressed', String(['circle', 'cover'][i] === name)));
  }
  setTool('circle');
  const bigger = h(
    'button',
    {
      type: 'button',
      class: 'btn quiet',
      'aria-pressed': 'false',
      onClick: () => {
        const on = view.classList.toggle('big');
        bigger.textContent = on ? 'Smaller' : 'Bigger';
        bigger.setAttribute('aria-pressed', String(on));
        // Zooms in on what they drew last, or the middle.
        const at = shapes.at(-1) ?? { x: 0.5, y: 0.5, w: 0, h: 0 };
        view.scrollLeft = (at.x + at.w / 2) * board.offsetWidth - view.clientWidth / 2;
        view.scrollTop = (at.y + at.h / 2) * board.offsetHeight - view.clientHeight / 2;
      },
    },
    'Bigger',
  );
  const back = () => {
    if (!undo.length) return;
    shapes = undo.pop();
    chosen = null;
    draw();
    onChange();
  };
  const bar = h(
    'div',
    { class: 'row apart' },
    h('div', { class: 'bug-button-pens', role: 'group', 'aria-label': 'Pen' }, pens),
    h('div', { class: 'row' }, bigger, h('button', { type: 'button', class: 'btn quiet', onClick: back }, 'Undo')),
  );
  const help = h(
    'p',
    { class: 'muted small bug-button-help' },
    'With a keyboard: Enter adds one, arrows move it, Shift and arrows change its size, Delete takes it away.',
  );
  draw();

  const plain = ({ x, y, w, h: tall }) => ({ x, y, w, h: tall });
  return {
    el: h('div', { class: 'bug-button-editor' }, bar, view, help),
    marks: () => shapes.filter((s) => s.type === 'circle').map(plain),
    covers: () => shapes.filter((s) => s.type === 'cover').map(plain),
  };
}
