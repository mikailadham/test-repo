// A stranger's phone can load this file, so it stands alone and says nothing about the PC.
const say = document.getElementById('say');
const code = location.hash.slice(1);
history.replaceState(null, '', '/');

if (!code) say.textContent = 'This phone isn’t paired. On your PC, open Set up, press Add a phone and scan the code.';
else {
  const name =
    /iPhone|iPad/.exec(navigator.userAgent)?.[0] ?? (/Android/.test(navigator.userAgent) ? 'Android phone' : 'Phone');
  try {
    const res = await fetch('/api/_/join', {
      method: 'POST',
      headers: { 'X-Workshop': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, name }),
    });
    if (res.ok) location.replace('/');
    else say.textContent = (await res.json()).error;
  } catch {
    say.textContent = 'Couldn’t reach your PC. Check that you’re both on the same Wi-Fi.';
  }
}
