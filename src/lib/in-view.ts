/**
 * Call `cb(true)` when `el` scrolls into view and `cb(false)` when it leaves.
 * Use it to pause rendering off-screen. Returns a function that stops watching.
 */
export function onInView(
  el: Element,
  cb: (visible: boolean) => void,
  options: IntersectionObserverInit = {},
): () => void {
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) cb(entry.isIntersecting);
  }, options);
  io.observe(el);
  return () => io.disconnect();
}

/** Call `cb` once, the first time `el` scrolls into view. Returns a function that cancels it. */
export function onceInView(
  el: Element,
  cb: () => void,
  options: IntersectionObserverInit = { threshold: 0.2 },
): () => void {
  let stop = () => {};
  stop = onInView(
    el,
    (visible) => {
      if (!visible) return;
      stop();
      cb();
    },
    options,
  );
  return stop;
}
