import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  buildPrompt,
  creditsMarkdown,
  DEFAULTS,
  formatBytes,
  fromHash,
  kitPlan,
  kitReadme,
  SET_NAMES,
  toHash,
  ZIP_NAME,
  type Choices,
  type Credit,
  type KitData,
  type PickItem,
  type Target,
} from './prompt';
import { makeZip, type ZipEntry } from './zip';
import './prompt-builder.css';

const TARGETS: { value: Target; label: string; hint: string }[] = [
  { value: 'new', label: 'A new Astro + React site', hint: 'Same stack as the lab, so the code drops straight in.' },
  {
    value: 'existing',
    label: 'A project I already have',
    hint: 'Claude looks at how it’s built and fits the effects in.',
  },
  { value: 'html', label: 'Plain HTML, CSS and JS', hint: 'No framework: each effect’s core, called from the page.' },
];

/** Fetch with a small pool, so a big kit doesn't open fifty requests at once. */
async function fetchAll<T>(jobs: (() => Promise<T>)[], size = 6): Promise<T[]> {
  const out: T[] = new Array(jobs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, jobs.length) }, async () => {
      while (next < jobs.length) {
        const i = next++;
        out[i] = await jobs[i]();
      }
    }),
  );
  return out;
}

export default function PromptBuilder({ data }: { data: KitData }) {
  const [c, setC] = useState<Choices>(DEFAULTS);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const promptRef = useRef<HTMLPreElement>(null);
  const id = useId();

  // Choices live in the address, so a link brings them back.
  useEffect(() => {
    setC(fromHash(location.hash, data));
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    history.replaceState(history.state, '', `${location.pathname}${location.search}${toHash(c)}`);
  }, [c, ready]);

  const plan = useMemo(() => kitPlan(c, data), [c, data]);
  const prompt = useMemo(() => buildPrompt(c, data), [c, data]);
  const picked = new Set(c.effects);
  const withCredits = c.sound && plan.sounds.length > 0;
  const set = (patch: Partial<Choices>) => setC((prev) => ({ ...prev, ...patch }));

  const toggle = (itemId: string) =>
    setC((prev) => ({
      ...prev,
      effects: prev.effects.includes(itemId) ? prev.effects.filter((e) => e !== itemId) : [...prev.effects, itemId],
    }));
  const toggleLaw = (slug: string) =>
    setC((prev) => ({
      ...prev,
      focus: prev.focus.includes(slug) ? prev.focus.filter((s) => s !== slug) : [...prev.focus, slug],
    }));

  const q = query.trim().toLowerCase();
  const matches = (i: PickItem) =>
    !q || `${i.number} ${i.name} ${i.summary}`.toLowerCase().includes(q) || (q === 'webgl' && i.webgl);
  const groups = ([1, 2, 3, 6, 7] as const)
    .map((s) => ({ set: s, items: data.items.filter((i) => i.set === s && matches(i)) }))
    .filter((g) => g.items.length);

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt);
      setStatus('Prompt copied.');
    } catch {
      const pre = promptRef.current;
      if (pre) {
        const range = document.createRange();
        range.selectNodeContents(pre);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
      setStatus('Couldn’t copy here, so the prompt is selected: copy it by hand.');
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href);
      setStatus('Link to these choices copied.');
    } catch {
      setStatus('Couldn’t copy the link: copy it from the address bar.');
    }
  }

  async function downloadKit() {
    if (!plan.picked.length || busy) return;
    setBusy(true);
    setStatus(`Packing ${plan.fetches.length} files…`);
    try {
      const enc = new TextEncoder();
      const files = await fetchAll(
        plan.fetches.map((f) => async (): Promise<ZipEntry> => {
          const res = await fetch(f.url);
          if (!res.ok) throw new Error(`${f.url}: ${res.status}`);
          return { name: f.zip, data: new Uint8Array(await res.arrayBuffer()) };
        }),
      );
      const entries: ZipEntry[] = [{ name: 'PROMPT.md', data: enc.encode(prompt) }];
      const now = new Date();
      entries.push({ name: 'lab-kit/README.md', data: enc.encode(kitReadme(c, data, plan, now)) });
      if (withCredits) {
        const groupsNeeded = [...new Set(plan.sounds.map((s) => s.split('/')[0]))];
        const lists = await fetchAll(
          groupsNeeded.map((g) => async () => {
            const res = await fetch(`/sound/credits/${g}.json`);
            if (!res.ok) throw new Error(`credits for ${g}: ${res.status}`);
            return (await res.json()) as Credit[];
          }),
        );
        const want = new Set(plan.sounds.map((s) => `${s}.mp3`));
        const credits = lists.flat().filter((cr) => want.has(cr.file));
        entries.push({ name: 'lab-kit/public/sound/CREDITS.md', data: enc.encode(creditsMarkdown(credits)) });
      }
      entries.push(...files);
      const blob = await makeZip(entries, now);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = ZIP_NAME;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setStatus(`Downloaded ${ZIP_NAME} (${formatBytes(blob.size)}, ${entries.length} files).`);
    } catch (err) {
      console.warn(err);
      setStatus('The kit couldn’t be packed: a file didn’t load. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const n = plan.picked.length;
  const summary = n ? `${n} effect${n === 1 ? '' : 's'} · kit about ${formatBytes(plan.bytes)}` : 'Nothing picked yet';

  return (
    <div className="pb" data-ready={ready ? '' : undefined}>
      <div className="pb-form">
        <section className="pb-step" aria-labelledby={`${id}-effects`}>
          <div className="pb-step-head">
            <h2 id={`${id}-effects`} className="pb-h">
              <span className="label">1</span> Pick effects
            </h2>
            <p className="pb-count label" aria-live="polite">
              {n ? `${n} picked` : 'None picked'}
            </p>
          </div>
          <div className="pb-find">
            <label className="label" htmlFor={`${id}-find`}>
              Find
            </label>
            <input
              id={`${id}-find`}
              type="search"
              placeholder="Name or number"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button type="button" className="btn" onClick={() => set({ effects: [] })} disabled={!n}>
              Clear
            </button>
          </div>
          {groups.length === 0 && <p className="pb-none">Nothing matches “{query}”.</p>}
          {groups.map((g) => (
            <fieldset key={g.set} className="pb-group">
              <legend className="label">{SET_NAMES[g.set]}</legend>
              <ul className="pb-items">
                {g.items.map((i) => (
                  <li key={i.id} className="pb-item" data-picked={picked.has(i.id) ? '' : undefined}>
                    <label>
                      <input type="checkbox" checked={picked.has(i.id)} onChange={() => toggle(i.id)} value={i.id} />
                      <span className="pb-num label">{String(i.number).padStart(2, '0')}</span>
                      <span className="pb-name">{i.name}</span>
                      <span className="pb-sum">{i.summary}</span>
                    </label>
                    <span className="pb-meta">
                      {i.webgl && <span className="pb-tag label">WebGL</span>}
                      <a className="pb-see label" href={i.href} target="_blank" rel="noopener">
                        See it<span className="visually-hidden">: {i.name} (opens in a new tab)</span>
                      </a>
                    </span>
                  </li>
                ))}
              </ul>
            </fieldset>
          ))}
        </section>

        <section className="pb-step" aria-labelledby={`${id}-what`}>
          <h2 id={`${id}-what`} className="pb-h">
            <span className="label">2</span> What you’re making
          </h2>
          <label className="pb-field">
            <span className="label">What the site or page is for</span>
            <textarea
              rows={3}
              value={c.what}
              maxLength={2000}
              placeholder="A portfolio for a ceramics studio: a home page with their work, an about page and a way to get in touch."
              onChange={(e) => set({ what: e.target.value })}
            />
          </label>
          <fieldset className="pb-choices">
            <legend className="label">Built into</legend>
            {TARGETS.map((t) => (
              <label key={t.value} className="pb-choice">
                <input
                  type="radio"
                  name={`${id}-target`}
                  value={t.value}
                  checked={c.target === t.value}
                  onChange={() => set({ target: t.value })}
                />
                <span>
                  <span className="pb-choice-name">{t.label}</span>
                  <span className="pb-choice-hint">{t.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {c.target === 'existing' && (
            <label className="pb-field">
              <span className="label">What it’s built with (if you know)</span>
              <input
                type="text"
                value={c.stack}
                maxLength={200}
                placeholder="Next.js and Tailwind"
                onChange={(e) => set({ stack: e.target.value })}
              />
            </label>
          )}
        </section>

        <section className="pb-step" aria-labelledby={`${id}-skill`}>
          <h2 id={`${id}-skill`} className="pb-h">
            <span className="label">3</span> Skill
          </h2>
          <label className="pb-check">
            <input type="checkbox" checked={c.skill} onChange={(e) => set({ skill: e.target.checked })} />
            <span>
              Follow the <a href="/laws">design-laws skill</a>: twenty laws Claude uses while it lays out the pages,
              then checks the result against.
            </span>
          </label>
          {c.skill && (
            <fieldset className="pb-laws">
              <legend className="label">Lean hardest on (optional)</legend>
              <div className="pb-chips">
                {data.laws.map((l) => (
                  <button
                    key={l.slug}
                    type="button"
                    className="pb-chip"
                    aria-pressed={c.focus.includes(l.slug)}
                    onClick={() => toggleLaw(l.slug)}
                  >
                    {l.name}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
        </section>

        <section className="pb-step" aria-labelledby={`${id}-options`}>
          <h2 id={`${id}-options`} className="pb-h">
            <span className="label">4</span> Options
          </h2>
          <label className="pb-check">
            <input type="checkbox" checked={c.sound} onChange={(e) => set({ sound: e.target.checked })} />
            <span>With sound (off until the visitor taps the speaker, as in the lab)</span>
          </label>
          <fieldset className="pb-choices pb-choices-row">
            <legend className="label">I’ll paste it into</legend>
            <label className="pb-choice">
              <input type="radio" name={`${id}-app`} checked={c.app === 'code'} onChange={() => set({ app: 'code' })} />
              <span className="pb-choice-name">Claude Code</span>
            </label>
            <label className="pb-choice">
              <input type="radio" name={`${id}-app`} checked={c.app === 'app'} onChange={() => set({ app: 'app' })} />
              <span className="pb-choice-name">The Claude app, with the kit attached</span>
            </label>
          </fieldset>
        </section>
      </div>

      <aside className="pb-out" aria-labelledby={`${id}-out`}>
        <div className="pb-out-head">
          <h2 id={`${id}-out`} className="pb-h">
            Your prompt
          </h2>
          <p className="label">{summary}</p>
        </div>
        {prompt ? (
          <pre ref={promptRef} className="pb-prompt" tabIndex={0} aria-label="The prompt">
            {prompt}
          </pre>
        ) : (
          <p className="pb-empty">Pick at least one effect and the prompt appears here.</p>
        )}
        <div className="pb-actions">
          <button type="button" className="btn pb-primary" onClick={copyPrompt} disabled={!prompt}>
            Copy prompt
          </button>
          <button type="button" className="btn" onClick={downloadKit} disabled={!prompt || busy} aria-busy={busy}>
            {busy ? 'Packing…' : `Download kit (.zip)`}
          </button>
          <button type="button" className="btn" onClick={copyLink} disabled={!ready}>
            Copy link
          </button>
        </div>
        <p className="pb-status" role="status">
          {status}
        </p>
        {prompt && (
          <details className="pb-files">
            <summary className="label">What’s in the kit ({plan.fetches.length + (withCredits ? 3 : 2)} files)</summary>
            <ul>
              <li>PROMPT.md</li>
              <li>lab-kit/README.md</li>
              {withCredits && <li>lab-kit/public/sound/CREDITS.md</li>}
              {plan.fetches.map((f) => (
                <li key={f.zip}>
                  {f.zip} <span className="label">{formatBytes(f.bytes)}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
        <p className="pb-how">
          Unzip the kit in the folder where you’ll build, open Claude Code there and paste the prompt. In the Claude
          app, attach the zip and paste the prompt. Claude asks you what to put in first, then builds it.
        </p>
      </aside>

      {n > 0 && (
        <div className="pb-bar">
          <span className="label">{summary}</span>
          <button type="button" className="btn pb-primary" onClick={copyPrompt}>
            Copy prompt
          </button>
          <button type="button" className="btn" onClick={downloadKit} disabled={busy} aria-label="Download kit">
            {busy ? 'Packing…' : 'Kit'}
          </button>
        </div>
      )}
    </div>
  );
}
