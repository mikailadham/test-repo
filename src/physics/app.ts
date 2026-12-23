/** /physics: one screen, three rooms. Each room is loaded the first time it's opened. */
import { onFrame } from '../lib/loop';
import { webglSupported } from '../lib/gl/view';
import { startRapier } from './engine/world';
import { Stage, type Room, type Tier } from './engine/stage';

export type RoomName = 'car' | 'badminton' | 'feather';
/** What every room is given: the screen, and its own controls from the page. */
export type MakeRoom = (stage: Stage, hud: HTMLElement) => Promise<Room>;

const rooms: Record<RoomName, () => Promise<{ default: MakeRoom }>> = {
  car: () => import('./car/room'),
  badminton: () => import('./badminton/room'),
  feather: () => import('./feather/room'),
};

export function startPhysics(root: HTMLElement): () => void {
  const view = root.querySelector<HTMLElement>('[data-view]')!;
  const note = root.querySelector<HTMLElement>('[data-note]')!;
  const tabs = [...root.querySelectorAll<HTMLAnchorElement>('[data-tab]')];
  const huds = [...root.querySelectorAll<HTMLElement>('[data-hud]')];
  if (!webglSupported()) {
    note.textContent = 'This needs 3D graphics (WebGL), and this browser has it turned off.';
    root.dataset.state = 'failed';
    return () => {};
  }

  // ?tier=0 to 2 picks how much detail there is, for tests and for comparing.
  const asked = new URLSearchParams(location.search).get('tier');
  const stage = new Stage(view, asked === null ? undefined : (Math.min(2, Math.max(0, Number(asked) || 0)) as Tier));
  let over = false;
  let turn = 0;
  let room: Room | null = null;

  async function open(name: RoomName) {
    const mine = ++turn;
    root.dataset.room = name;
    root.dataset.state = 'loading';
    note.textContent = 'Loading…';
    for (const t of tabs) {
      if (t.dataset.tab === name) t.setAttribute('aria-current', 'page');
      else t.removeAttribute('aria-current');
    }
    for (const h of huds) h.hidden = h.dataset.hud !== name;
    stage.room = null;
    room?.dispose();
    room = null;
    try {
      const [make] = await Promise.all([rooms[name](), startRapier()]);
      if (over || mine !== turn) return;
      const next = await make.default(
        stage,
        huds.find((h) => h.dataset.hud === name)!,
      );
      if (over || mine !== turn) return next.dispose();
      room = next;
      stage.enter(next);
      root.dataset.state = 'ready';
      note.textContent = '';
    } catch (err) {
      if (over || mine !== turn) return;
      console.error(err);
      root.dataset.state = 'failed';
      note.textContent = 'This room didn’t load. Reload the page to try again.';
    }
  }

  const wanted = (): RoomName => {
    const name = location.hash.slice(1);
    return name === 'badminton' || name === 'feather' ? name : 'car';
  };
  const onHash = () => void open(wanted());
  addEventListener('hashchange', onHash);

  const stop = onFrame((_time, ms) => {
    if (!room || document.hidden) return;
    const seconds = Math.min(ms / 1000, 0.1);
    room.update(seconds);
    stage.draw();
    stage.measure(ms / 1000);
  });
  // For tests and tuning: the room that's open, and the screen.
  Object.assign(window, { physicsLab: { stage, room: () => room } });
  void open(wanted());

  return () => {
    over = true;
    stop();
    removeEventListener('hashchange', onHash);
    room?.dispose();
    stage.dispose();
  };
}
