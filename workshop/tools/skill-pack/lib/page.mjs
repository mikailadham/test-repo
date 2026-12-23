/**
 * Makes the page people get: one HTML file with everything in it, zips and fonts included.
 *
 * Skill text can say anything, so all of it goes through `esc`, the zips are held as base64, and the page
 * only allows the one script below, by its fingerprint. It can't load or send anything.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanTheme, pageTheme } from '../../../core/theme.mjs';

/** Safe to put in a page as text. Drops the marks that make text run backwards. */
export const esc = (v) =>
  String(v ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`);

const FILES = {
  inter: ['Inter Variable', '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', '100 900'],
  bricolage: [
    'Bricolage Grotesque Variable',
    '@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2',
    '200 800',
  ],
  space: [
    'Space Grotesk Variable',
    '@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2',
    '300 700',
  ],
  fraunces: ['Fraunces Variable', '@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2', '100 900'],
  jetbrains: [
    'JetBrains Mono Variable',
    '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
    '100 800',
  ],
  instrument: ['Instrument Serif', '@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2', '400'],
  anton: ['Anton', '@fontsource/anton/files/anton-latin-400-normal.woff2', '400'],
};
function fonts(repo, keys) {
  return [...new Set(keys)]
    .flatMap((k) => {
      if (!FILES[k]) return [];
      const [family, file, weight] = FILES[k];
      try {
        const data = fs.readFileSync(path.join(repo, 'node_modules', ...file.split('/'))).toString('base64');
        return [
          `@font-face{font-family:'${family}';src:url(data:font/woff2;base64,${data}) format('woff2');font-weight:${weight}}`,
        ];
      } catch {
        return []; // The page still works in the reader's own fonts.
      }
    })
    .join('\n');
}

export const size = (bytes) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const SCRIPT = `for (const b of document.querySelectorAll('button[data-zip]')) {
  b.hidden = false;
  b.addEventListener('click', () => {
    const text = atob(document.getElementById(b.dataset.zip).textContent.trim());
    const url = URL.createObjectURL(new Blob([Uint8Array.from(text, (c) => c.charCodeAt(0))], { type: 'application/zip' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: b.dataset.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    b.textContent = 'Saved to your downloads';
    setTimeout(() => (b.textContent = 'Download'), 4000);
  });
}`;

const css = (t) => `
:root{--bg:${t.bg};--raised:${t.raised};--fg:${t.fg};--muted:${t.muted};--line:${t.line};--accent:${t.accent};--on:${t.onAccent};--r:${t.radius}px;color-scheme:${t.scheme}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:1.0625rem/1.55 ${t.bodyFont}}
main{max-width:68rem;margin:auto;padding:clamp(1.5rem,6vw,5rem) clamp(1.2rem,5vw,3rem) 4rem}
h1,h2,h3{font-family:${t.displayFont};font-weight:400;line-height:1.02;margin:0;text-wrap:balance;overflow-wrap:anywhere}
h1{font-size:clamp(3rem,9.5vw,7rem);letter-spacing:-.015em}
h2{font-size:clamp(2rem,5vw,3.2rem)}
h3{font-size:clamp(1.8rem,4vw,2.6rem)}
h4{margin:0;font-size:1rem;font-weight:600}
p{margin:0;max-width:60ch;overflow-wrap:anywhere;white-space:pre-line}
a{color:inherit}
.muted{color:var(--muted)}
.small{font-size:.9rem}
:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.top{display:grid;gap:2.5rem 4rem;align-items:end;margin-bottom:clamp(3rem,9vw,6.5rem)}
.top>div{display:grid;gap:1.4rem}
.top .note{font-size:1.2rem}
.label{position:relative;background:var(--fg);color:var(--bg);border-radius:4px;padding:2.4rem 1.4rem 1.2rem;margin:0;display:grid;font-size:.95rem;width:min(100%,21rem);rotate:-1.6deg}
.label::before{content:'';position:absolute;top:-.8rem;left:50%;width:6.5rem;height:1.9rem;translate:-50% 0;rotate:2deg;background:var(--accent);opacity:.88}
.label div{display:grid;grid-template-columns:4.6rem 1fr;gap:.8rem;padding:.55rem 0;border-top:1px solid color-mix(in srgb,var(--bg) 22%,transparent)}
.label div:first-child{border:0}
.label dt{opacity:.72}
.label dd{margin:0;font-weight:600;overflow-wrap:anywhere}
.list{list-style:none;margin:0;padding:0;border-bottom:1px solid var(--line)}
.list>li{display:grid;gap:1.1rem 2.5rem;padding:2rem 0 2.2rem;border-top:1px solid var(--line)}
.about{display:grid;gap:.8rem;min-width:0}
.get{display:grid;gap:.5rem;align-content:start;justify-items:start}
button{font:600 1rem/1 ${t.bodyFont};min-height:2.9rem;padding:0 1.5rem;border:0;border-radius:calc(var(--r)*.8);background:var(--accent);color:var(--on);cursor:pointer;touch-action:manipulation}
button:hover{filter:brightness(1.08)}
button[hidden]{display:none}
details{min-width:0}
summary{cursor:pointer;color:var(--muted);min-height:1.8rem}
summary:hover{color:var(--fg)}
pre{margin:.6rem 0 0;max-height:24rem;overflow:auto;padding:1rem;background:var(--raised);border:1px solid var(--line);border-radius:var(--r);font:.82rem/1.6 ui-monospace,'SF Mono',Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
.how{margin-top:clamp(3.5rem,9vw,6.5rem);display:grid;gap:2rem}
.ways{display:grid;gap:2.5rem 4rem}
.ways>section{display:grid;gap:1rem;align-content:start;min-width:0}
ol{margin:0;padding:0 0 0 1.3rem;display:grid;gap:.6rem}
ol ::marker,ol li::marker{color:var(--muted)}
code{font:.88em/1.4 ui-monospace,'SF Mono',Menlo,Consolas,monospace;background:var(--raised);border:1px solid var(--line);border-radius:4px;padding:.1em .4em;overflow-wrap:anywhere}
footer{margin-top:4rem;padding-top:1.4rem;border-top:1px solid var(--line);display:grid;gap:.5rem}
@media(min-width:48rem){.top{grid-template-columns:1fr auto}.list>li{grid-template-columns:1fr 12rem}.get{justify-items:stretch}.get p{text-align:center}.ways{grid-template-columns:1fr 1fr}}
@media print{button{display:none}}
`;

/**
 * @param {{ title: string, from: string, note: string, theme: object, repo: string,
 *   skills: { name: string, slug: string, blurb: string, files: string[], text: string, zip: Buffer,
 *     maker?: string, source?: string, licence?: string }[] }} pack
 */
export function makePage({ title, from, note, theme, repo, skills }) {
  const clean = cleanTheme(theme);
  const t = pageTheme(clean);
  const weight = size(skills.reduce((sum, s) => sum + s.zip.length, 0));
  const one = skills.length === 1;
  const item = (s, i) => `<li>
<div class="about">
<h3>${esc(s.name)}</h3>
<p>${esc(s.blurb)}</p>
${s.maker ? `<p class="small muted">Made by ${esc(s.maker)}${s.licence ? `, ${esc(s.licence)} licence` : ''}.${s.source ? ` <a href="${esc(s.source)}" rel="noreferrer noopener">Where it’s from</a>` : ''}</p>` : ''}
<details class="small"><summary>Read it before you add it</summary><pre>${esc(s.text)}</pre></details>
<details class="small"><summary>${count(s.files.length, 'file', 'files')} inside</summary><pre>${esc(s.files.join('\n'))}</pre></details>
</div>
<div class="get"><button type="button" hidden data-zip="zip-${i}" data-name="${esc(s.slug)}.zip" aria-label="Download ${esc(s.name)}">Download</button>
<p class="small muted">${esc(s.slug)}.zip, ${size(s.zip.length)}</p></div>
</li>`;
  const first = esc(skills[0].slug);
  const csp = `default-src 'none'; style-src 'unsafe-inline'; font-src data:; script-src 'sha256-${createHash('sha256').update(SCRIPT).digest('base64')}'; base-uri 'none'; form-action 'none'`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${esc(title)}</title>
<style>${fonts(repo, [clean.body, clean.display])}${css(t)}</style>
</head>
<body>
<main>
<header class="top">
<div><h1>${esc(title)}</h1>${note ? `<p class="note">${esc(note)}</p>` : ''}</div>
<dl class="label">
${from ? `<div><dt>From</dt><dd>${esc(from)}</dd></div>` : ''}
<div><dt>Inside</dt><dd>${count(skills.length, 'skill', 'skills')} for Claude</dd></div>
<div><dt>Weight</dt><dd>${weight}</dd></div>
</dl>
</header>
<noscript><p>The download buttons need a real browser. Save this file and open it in Chrome, Edge, Safari or Firefox.</p></noscript>
<ul class="list">
${skills.map(item).join('\n')}
</ul>
<section class="how">
<h2>How to add ${one ? 'it' : 'them'}</h2>
<div class="ways">
<section>
<h4>In the Claude app</h4>
<ol>
<li>Download ${one ? 'the skill' : 'a skill'} and leave it zipped.</li>
<li>In Claude, go to Settings, then Capabilities, and turn on code execution.</li>
<li>Choose Plugins in the sidebar, then Add, then Upload plugin. If your sidebar says Customize, go to Skills in there, press +, then Create skill, then Upload a skill.</li>
<li>Pick the zip.${one ? '' : ' Do the same for each one you want.'}</li>
</ol>
</section>
<section>
<h4>In Claude Code</h4>
<ol>
<li>Download ${one ? 'the skill' : 'a skill'} and unzip it.</li>
<li>Put the folder that has SKILL.md in it into this one. Make it if it isn’t there.<br>Windows: <code>%USERPROFILE%\\.claude\\skills</code><br>Mac and Linux: <code>~/.claude/skills</code></li>
<li>Start Claude Code again. It uses the skill when it fits, or you can type <code>/${first}</code>.</li>
</ol>
</section>
</div>
</section>
<footer class="small muted">
<p>A skill tells Claude how to work, and some come with code Claude can run. Read it first, as you would with anything a friend sends.</p>
<p>This page works offline and sends nothing anywhere.</p>
</footer>
</main>
${skills.map((s, i) => `<script type="text/plain" id="zip-${i}">${s.zip.toString('base64')}</script>`).join('\n')}
<script>${SCRIPT}</script>
</body>
</html>
`;
}
