import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useBurst } from './Burst';
import './burst.css';

const HEART =
  'M12 20.5s-7.5-4.6-9.3-9.2C1.4 7.9 3.6 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.4 0 5.6 3.4 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z';
const STAR = 'M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.2 6L12 16.9l-5.5 2.9 1.2-6L3.2 9.6l6.1-.8z';

export interface LikeButtonProps {
  /** Likes before yours. */
  count: number;
  kind?: 'heart' | 'star';
  /** What the button does, for screen readers: "Like", "Favourite". */
  label?: string;
  /** What the count counts: "likes", "saves". */
  unit?: string;
  color?: string;
  colors?: string[];
}

/** A like (or favourite) button: liking it bursts hearts (or stars) and a ring out of the icon. */
export function LikeButton({
  count,
  kind = 'heart',
  label = 'Like',
  unit = 'likes',
  color = '#f03e6e',
  colors = ['#f03e6e', '#ff8fab', '#ffd166', '#ff5c39'],
}: LikeButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const icon = useRef<HTMLSpanElement>(null);
  const [on, setOn] = useState(false);
  const burst = useBurst(ref, {
    trigger: 'manual',
    shapes: [kind, kind, 'dot', 'spark'],
    colors,
    count: 22,
    speed: 360,
    gravity: 420,
    drag: 4.2,
    life: 0.85,
    size: 9,
    ringSize: 42,
  });

  function click() {
    const next = !on;
    setOn(next);
    if (!icon.current) return;
    if (next) burst.current?.burstFrom(icon.current);
    burst.current?.pulse(icon.current);
  }

  const n = count + (on ? 1 : 0);
  return (
    <button
      ref={ref}
      type="button"
      className="bu-like"
      aria-pressed={on}
      onClick={click}
      style={{ '--bu-on': color } as CSSProperties}
    >
      <span className="bu-icon" ref={icon}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={kind === 'heart' ? HEART : STAR} />
        </svg>
      </span>
      <span className="visually-hidden">{label}, </span>
      <span className="bu-count">{n.toLocaleString('en')}</span>
      <span className="visually-hidden"> {unit}</span>
    </button>
  );
}

export interface TaskListProps {
  tasks: string[];
  /** Which ones start ticked. */
  done?: number[];
  color?: string;
  colors?: string[];
  title?: string;
}

/** A checklist: ticking a task bursts confetti out of its box, and finishing the list bursts a big one. */
export function TaskList({
  tasks,
  done = [],
  color = '#2f9e6b',
  colors = ['#2f9e6b', '#ffd166', '#4cc9f0', '#ff5c39', '#a1408f'],
  title = 'Today',
}: TaskListProps) {
  const ref = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLParagraphElement>(null);
  const [ticked, setTicked] = useState(() => tasks.map((_, i) => done.includes(i)));
  const burst = useBurst(ref, {
    trigger: 'manual',
    shapes: ['confetti', 'confetti', 'dot', 'triangle'],
    colors,
    count: 18,
    speed: 330,
    gravity: 650,
    drag: 3.4,
    life: 1,
    size: 7,
    ringSize: 28,
  });

  function change(i: number, box: Element | null, checked: boolean) {
    const next = ticked.map((t, k) => (k === i ? checked : t));
    setTicked(next);
    if (!checked || !box) return;
    burst.current?.burstFrom(box);
    burst.current?.pulse(box);
    if (next.every(Boolean) && progress.current) {
      const p = progress.current;
      setTimeout(() => burst.current?.burstFrom(p, { count: 64, speed: 720, ringSize: 90, life: 1.4, size: 9 }), 220);
    }
  }

  const count = ticked.filter(Boolean).length;
  return (
    <div ref={ref} className="bu-list" style={{ '--bu-on': color } as CSSProperties}>
      <div className="bu-list-head">
        <p className="bu-list-title">{title}</p>
        <p className="bu-progress" ref={progress} aria-live="polite">
          {count === tasks.length ? 'All done' : `${count} of ${tasks.length} done`}
        </p>
      </div>
      <ul className="bu-tasks">
        {tasks.map((t, i) => (
          <li className="bu-task" key={i}>
            <label>
              <input
                type="checkbox"
                checked={ticked[i]}
                onChange={(e) => change(i, e.currentTarget.nextElementSibling, e.currentTarget.checked)}
              />
              <span className="bu-box" aria-hidden="true">
                <svg viewBox="0 0 16 16">
                  <path d="M3.5 8.5l3 3 6-7" />
                </svg>
              </span>
              <span className="bu-text">{t}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface SendButtonProps {
  /** What's already typed in the box. */
  message?: string;
  to?: string;
  color?: string;
}

/** A message box whose Send button bursts into paper bits that flutter down. */
export function SendButton({ message = '', to = 'Mira', color = '#3b6fd8' }: SendButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const [sent, setSent] = useState(0);
  const [state, setState] = useState<'idle' | 'sent'>('idle');
  const burst = useBurst(ref, {
    trigger: 'manual',
    shapes: ['paper', 'paper', 'paper', 'confetti'],
    colors: ['#ffffff', '#f3f0e8', '#dfe7fb', '#c9d6f5'],
    count: 26,
    speed: 520,
    angle: -70,
    spread: 140,
    gravity: 520,
    drag: 2.6,
    life: 1.5,
    size: 10,
    ringSize: 50,
    sound: 'paper',
  });

  useEffect(() => {
    if (state !== 'sent') return;
    const t = setTimeout(() => setState('idle'), 2200);
    return () => clearTimeout(t);
  }, [state, sent]);

  function send() {
    burst.current?.burst();
    burst.current?.pulse();
    setSent((n) => n + 1);
    setState('sent');
  }

  return (
    <form
      className="bu-compose"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <label className="bu-compose-label">
        <span>To {to}</span>
        <textarea name="message" rows={3} defaultValue={message} />
      </label>
      <div className="bu-compose-row">
        <p className="bu-status" aria-live="polite">
          {sent > 0 ? (sent === 1 ? 'Sent' : `Sent ${sent} times`) : ''}
        </p>
        <button
          ref={ref}
          type="submit"
          className="bu-send"
          data-state={state}
          style={{ '--bu-on': color } as CSSProperties}
        >
          <span className="bu-plane" key={sent}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M21 3L3 10.5l7 2.5 2.5 7L21 3zM10 13l5-5" />
            </svg>
          </span>
          {state === 'sent' ? 'Sent' : 'Send'}
        </button>
      </div>
    </form>
  );
}
