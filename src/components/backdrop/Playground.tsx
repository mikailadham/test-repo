import { useEffect, useMemo, useState } from 'react';
import Backdrop from './Backdrop';
import { INK, PAPER } from './color';
import { getKind, KINDS, needsScript, SOURCE_CHOICES, withDefaults } from './kinds';
import type { Control, Options, OptionValue } from './types';

interface Props {
  kind: string;
  pictures: Record<string, string>;
  total: number;
}

const SIZES = [
  { key: 'screen', label: 'This screen ×2' },
  { key: '1920x1080', label: '1920 × 1080' },
  { key: '2560x1440', label: '2560 × 1440' },
  { key: '1080x1350', label: '1080 × 1350 (portrait)' },
  { key: 'tile', label: 'One tile (repeats)' },
];

/**
 * The page for one background: it fills the screen behind sample content, with every
 * option in a panel beside it, a seed to shuffle, and Download PNG.
 */
export default function Playground({ kind: id, pictures, total }: Props) {
  const kind = getKind(id);
  const index = KINDS.indexOf(kind);
  const prev = KINDS[(index - 1 + KINDS.length) % KINDS.length];
  const next = KINDS[(index + 1) % KINDS.length];
  const [draft, setDraft] = useState<Options>(() => withDefaults(kind));
  const [applied, setApplied] = useState<Options>(draft);
  const [seed, setSeed] = useState(1);
  const [size, setSize] = useState(kind.tiled ? 'tile' : 'screen');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // CSS looks update at once; drawn ones wait for the slider to settle.
  const instant = !needsScript(kind, draft);
  useEffect(() => {
    if (instant) return setApplied(draft);
    const timer = window.setTimeout(() => setApplied(draft), 140);
    return () => window.clearTimeout(timer);
  }, [draft, instant]);

  const o = applied;
  const ink = kind.ink(o);
  const panel = !!kind.panel?.(o);
  const set = (key: string, value: OptionValue) => setDraft((d) => ({ ...d, [key]: value }));
  const num = String(kind.number).padStart(2, '0');
  const sources = useMemo(() => SOURCE_CHOICES.filter(([v]) => v !== id), [id]);

  async function download() {
    setBusy(true);
    setError('');
    try {
      const { exportImage } = await import('./mount');
      let width = 1920;
      let height = 1080;
      let dpr = 1;
      if (size === 'screen') {
        width = window.innerWidth;
        height = window.innerHeight;
        dpr = 2;
      } else if (size !== 'tile') [width, height] = size.split('x').map(Number);
      const canvas = await exportImage({
        kind: id,
        options: draft,
        seed,
        width,
        height,
        dpr: size === 'tile' ? 2 : dpr,
        pictures,
        tileOnly: size === 'tile',
      });
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('The image could not be encoded.');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${id}-${seed}-${canvas.width}x${canvas.height}.png`;
      document.body.append(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pg">
      <Backdrop
        as="section"
        kind={id}
        options={applied}
        seed={seed}
        pictures={pictures}
        className="pg-stage"
        label={kind.name}
      >
        <div
          className={`pg-inner${kind.textAt === 'top' ? ' is-top' : ''}`}
          style={{ color: ink }}
          data-panel={panel ? (ink === PAPER ? 'dark' : 'light') : undefined}
        >
          <nav className="pg-nav label" aria-label="Backgrounds">
            <a href="/">← All components</a>
            <a href="/backgrounds">All backgrounds</a>
            <span className="pg-count">
              {num} / {total}
            </span>
          </nav>
          <div className="pg-sample">
            <p className="label">
              {num} · {kind.name}
            </p>
            <h1 className="serif">Make designs less flat</h1>
            <p className="pg-summary">{kind.summary}</p>
            <div className="pg-actions">
              <a className="pg-button" href="#options" style={{ background: ink, color: ink === PAPER ? INK : PAPER }}>
                Change it
              </a>
              <a className="pg-button is-ghost" href={`/backgrounds/${next.id}`}>
                Next: {next.name} →
              </a>
            </div>
          </div>
        </div>
      </Backdrop>

      <aside className="pg-panel" id="options" aria-label="Options">
        <div className="pg-panel-head">
          <h2 className="label">Options</h2>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setDraft(withDefaults(kind));
              setSeed(1);
            }}
          >
            Reset
          </button>
        </div>
        <form className="pg-form" onSubmit={(e) => e.preventDefault()}>
          {kind.controls.map((c) => (
            <Field key={c.key} control={c} value={draft[c.key]} onChange={(v) => set(c.key, v)} sources={sources} />
          ))}
          <div className="pg-field pg-seed">
            <label htmlFor="pg-seed">Seed</label>
            <input
              id="pg-seed"
              type="number"
              min={1}
              max={99999}
              value={seed}
              onChange={(e) => setSeed(Math.max(1, Math.min(99999, Math.round(Number(e.target.value)) || 1)))}
            />
            <button type="button" className="btn" onClick={() => setSeed(1 + Math.floor(Math.random() * 9999))}>
              Shuffle
            </button>
          </div>
        </form>
        <div className="pg-download">
          <label htmlFor="pg-size">Download size</label>
          <select id="pg-size" value={size} onChange={(e) => setSize(e.target.value)}>
            {SIZES.filter((s) => s.key !== 'tile' || kind.tiled).map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          <button type="button" className="btn pg-primary" onClick={download} disabled={busy} aria-busy={busy}>
            {busy ? 'Drawing…' : 'Download PNG'}
          </button>
          {error && (
            <p className="pg-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <nav className="pg-pager label" aria-label="Previous and next background">
          <a href={`/backgrounds/${prev.id}`}>← {prev.name}</a>
          <a href={`/backgrounds/${next.id}`}>{next.name} →</a>
        </nav>
      </aside>
    </div>
  );
}

function Field({
  control: c,
  value,
  onChange,
  sources,
}: {
  control: Control;
  value: OptionValue;
  onChange(v: OptionValue): void;
  sources: [string, string][];
}) {
  const id = `pg-${c.key}`;
  if (c.type === 'toggle')
    return (
      <div className="pg-field pg-toggle">
        <input id={id} type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
        <label htmlFor={id}>{c.label}</label>
      </div>
    );
  return (
    <div className="pg-field">
      <label htmlFor={id}>
        {c.label}
        {c.type === 'range' && <output htmlFor={id}>{Number(value)}</output>}
      </label>
      {c.type === 'color' && (
        <input id={id} type="color" value={String(value)} onChange={(e) => onChange(e.target.value)} />
      )}
      {c.type === 'range' && (
        <input
          id={id}
          type="range"
          min={c.min}
          max={c.max}
          step={c.step}
          value={Number(value)}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      )}
      {(c.type === 'select' || c.type === 'source') && (
        <select id={id} value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {(c.type === 'select' ? c.choices : sources).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
