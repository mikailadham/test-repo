/** Shortcuts, the way Windows counts them. Used by the page and by the server. */
export const DEFAULT_SHORTCUT = { mods: 3, key: 66 };
const MODS = [
  [2, 'Ctrl'],
  [1, 'Alt'],
  [4, 'Shift'],
];

const isLetter = (k) => k >= 65 && k <= 90;
const isDigit = (k) => k >= 48 && k <= 57;
const isF = (k) => k >= 112 && k <= 122; // F1 to F11. Windows keeps F12 for itself.
const count = (mods) => MODS.filter(([bit]) => mods & bit).length;

/** What is wrong with a shortcut, or null when it can be used. */
export function shortcutProblem({ mods, key } = {}) {
  if (!Number.isInteger(mods) || !Number.isInteger(key) || mods < 0 || mods > 15) return 'That isn’t a shortcut.';
  if (mods & 8) return 'Windows keeps the Windows key for itself. Use Ctrl, Alt or Shift.';
  if (!isLetter(key) && !isDigit(key) && !isF(key)) return 'End it with a letter, a number, or F1 to F11.';
  if (isF(key) ? count(mods) < 1 : count(mods) < 2)
    return isF(key)
      ? 'Hold Ctrl, Alt or Shift as well.'
      : 'Hold two of Ctrl, Alt and Shift, so it doesn’t get in the way of typing.';
  return null;
}

export function shortcutName({ mods, key }) {
  const last = isF(key) ? `F${key - 111}` : String.fromCharCode(key);
  return [...MODS.filter(([bit]) => mods & bit).map(([, name]) => name), last].join(' + ');
}

/** Reads a key press. Null while only Ctrl, Alt or Shift is down. */
export function fromKeyPress(e) {
  if ([16, 17, 18, 91, 92, 93, 225].includes(e.keyCode)) return null;
  // `keyCode` is old, but it is the one that matches Windows' own numbers on every keyboard layout.
  return {
    mods: (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.shiftKey ? 4 : 0) | (e.metaKey ? 8 : 0),
    key: e.keyCode,
  };
}
