/**
 * Copy buttons: any <button data-copy="text"> copies its text. One listener for the whole site, so it keeps
 * working across ClientRouter page swaps. Without a clipboard (an insecure page, or permission refused) it
 * selects the command next to the button so it can be copied by hand.
 */
let bound = false;

export function bindCopyButtons() {
  if (bound) return;
  bound = true;
  document.addEventListener('click', async (event) => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('button[data-copy]');
    if (!button) return;
    let ok = false;
    try {
      await navigator.clipboard.writeText(button.dataset.copy ?? '');
      ok = true;
    } catch {
      const code = button.parentElement?.querySelector('code');
      if (code) {
        const range = document.createRange();
        range.selectNodeContents(code);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
    }
    button.textContent = ok ? 'Copied' : 'Selected';
    button.dataset.state = ok ? 'copied' : 'selected';
    window.setTimeout(() => {
      button.textContent = 'Copy';
      delete button.dataset.state;
    }, 1600);
  });
}
