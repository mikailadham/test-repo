/**
 * Stands in for the Bloat finder's two Windows scripts. What's on this made-up PC is in the file `WORKSHOP_FAKE_PC`
 * points to, and removing something really takes it out of that file.
 *
 * A program's `then` says what its uninstaller does: nothing (it works), `declined`, `cancelled`, `slow` or `stuck`.
 */
import fs from 'node:fs';

const FILE = process.env.WORKSHOP_FAKE_PC;
const pc = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const save = () => fs.writeFileSync(FILE, JSON.stringify(pc));
const say = (thing) => process.stdout.write(`${JSON.stringify(thing)}\n`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

if (process.argv[2] === 'scan') {
  process.stdout.write('some noise first\n{broken\n');
  const { sizes = {}, asked: _asked, ...list } = pc;
  if (pc.mute) process.exit(1);
  say({ event: 'list', ...list });
  await wait(pc.pause ?? 0);
  for (const [family, bytes] of Object.entries(sizes)) say({ event: 'size', family, bytes });
  say({ event: 'done' });
} else {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const ask = JSON.parse(input);
  (pc.asked ??= []).push(ask);
  save();
  const no = (why, text = '') => (say({ event: 'no', why, text }), process.exit(0));
  if (ask.do === 'app') {
    const app = pc.apps.find((a) => a.full === ask.id);
    if (!app) no('gone');
    if (app.then) no(app.then, 'HRESULT: 0x80073CFA');
    pc.apps = pc.apps.filter((a) => a !== app);
  }
  if (ask.do === 'program') {
    const program = pc.programs.find((p) => p.key === ask.id && p.place === ask.place && p.name === ask.name);
    if (!program) no('gone');
    if (program.then === 'declined') no('declined');
    say({ event: 'started' });
    await wait(program.then === 'slow' ? 600 : 60);
    if (program.then === 'cancelled') no('cancelled');
    say({ event: 'closed' });
    if (program.then === 'stuck') await wait(600_000);
    pc.programs = pc.programs.filter((p) => p !== program);
  }
  if (ask.do === 'startup') {
    const item = pc.startup.find((s) => s.place === ask.place && s.name === ask.id);
    if (!item) no('gone');
    item.on = ask.on;
  }
  save();
  say({ event: 'done' });
}
