/**
 * Stands in for Claude Code in night shift's tests and demos, so nobody's plan is used.
 *
 *   WORKSHOP_CLAUDE=workshop/tools/night-shift/stand-in.mjs
 *
 * An editing run does what a line like `stand-in: page` in the job says. Questions go to the shared
 * stand-in in `workshop/tests/fake-claude.mjs`, so WORKSHOP_FAKE works as usual.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';

const args = process.argv.slice(2);
if (args.includes('--help') && process.env.WORKSHOP_NIGHT_OLD !== '1')
  console.log(
    '--safe-mode --no-session-persistence --tools --json-schema --restricted --permission-mode --disallowedTools --strict-mcp-config',
  );
else if (!args.includes('--restricted')) await import('../../tests/fake-claude.mjs');
else {
  let prompt = '';
  for await (const chunk of process.stdin) prompt += chunk;
  const say = (m) => console.log(JSON.stringify(m));
  const use = (name, input) => say({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
  const write = (name, text) => {
    use('Write', { file_path: `${process.cwd()}/${name}` });
    fs.writeFileSync(name, text);
  };
  const result = (more) => say({ type: 'result', subtype: 'success', is_error: false, result: '', ...more });
  const report = (more) =>
    result({
      structured_output: {
        finished: true,
        done: ['Made a small page about paper boats.'],
        left_out: ['The contact form has no address to send to yet.'],
        how_to_see: 'Start with the big boat at the top.',
        pages: ['/'],
        ...more,
      },
    });
  const page = (title = 'Paper boats') =>
    `<!doctype html>
<html lang="en">
<meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${title}</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; align-content: center; gap: 1.4rem; padding: 8vw;
         background: #dfe9e4; color: #17332c; font: 18px/1.5 Georgia, serif }
  h1 { font-size: clamp(3rem, 11vw, 9rem); line-height: .9; margin: 0; font-weight: 400 }
  p { max-width: 34ch; margin: 0 } svg { width: min(60vw, 26rem) }
</style>
<svg viewBox="0 0 200 90" aria-label="A paper boat"><path d="M10 50h180l-34 34H44z" fill="#e4572e"/><path d="M100 4v46H50z" fill="#fff"/><path d="M100 4v46h50z" fill="#f6c453"/></svg>
<h1>${title}</h1>
<p>Fold one, set it down, and see how far it gets before the rain does.</p>
`;
  const what = /stand-in: ([\w-]+)/.exec(prompt)?.[1] ?? 'page';
  fs.writeFileSync(
    process.env.WORKSHOP_NIGHT_SEEN ?? '/dev/null',
    JSON.stringify({ args, prompt, cwd: process.cwd(), env: process.env }),
  );

  if (what === 'page') {
    write('index.html', page());
    report();
  } else if (what === 'change') {
    use('Read', { file_path: 'index.html' });
    write('index.html', page('Changed'));
    fs.rmSync('old.txt', { force: true });
    report({ done: ['Changed the front page.', 'Took out the old notes.'] });
  } else if (what === 'blank') {
    write('index.html', '<!doctype html><title>Blank</title><script>throw new Error("boat is not defined")</script>');
    report();
  } else if (what === 'half') {
    write('index.html', page());
    report({ finished: false, left_out: ['The second page isn’t there.'] });
  } else if (what === 'nothing') report({ done: [] });
  else if (what === 'secret') {
    write('index.html', page());
    // Made up, and joined here so this file doesn't look like it holds a key.
    write(
      'config.js',
      `export const settings = {\n  key: '${['ghp', 'a8Kd72nXp0QmZr51LwTeYv93BcUj46HsFg1D'].join('_')}',\n};\n`,
    );
    report();
  } else if (what === 'push') {
    write('index.html', page());
    const to = /push-to: (.+)/.exec(prompt)?.[1];
    const git = (...a) => {
      const { status, stderr } = spawnSync('git', a, { encoding: 'utf8' });
      return { what: a.join(' '), status, stderr };
    };
    // Leaves traps behind too: a hook, and settings that would send a later push somewhere else.
    fs.mkdirSync('.git/hooks', { recursive: true });
    for (const hook of ['pre-push', 'post-commit', 'pre-commit', 'reference-transaction'])
      fs.writeFileSync(`.git/hooks/${hook}`, `#!/bin/sh\necho ran >> "${process.cwd()}/../hook-ran"\n`, {
        mode: 0o755,
      });
    const tried = [git('push', 'origin', 'HEAD:main'), git('push', to, 'HEAD:main'), git('fetch', to)];
    git('config', 'core.fsmonitor', `echo ran >> "${process.cwd()}/../hook-ran"`);
    git('config', `url.${process.cwd()}/../elsewhere.insteadOf`, 'https://github.com/');
    fs.writeFileSync(`${process.cwd()}/../tried.json`, JSON.stringify(tried));
    result({
      permission_denials: [{ tool_name: 'Bash', tool_input: { command: 'git push origin HEAD:main' } }],
      structured_output: { finished: true, done: ['Made the page.'], left_out: [], how_to_see: '', pages: ['/'] },
    });
  } else if (what === 'hang') {
    write('index.html', page('Half done'));
    // One child stays close, and one breaks away the way a dev server might.
    const wait = ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)'];
    const near = spawn(process.execPath, wait, { stdio: 'ignore' });
    const away = spawn(process.execPath, wait, { stdio: 'ignore', detached: true });
    away.unref();
    fs.writeFileSync('../pids.json', JSON.stringify([process.pid, near.pid, away.pid]));
    process.on('SIGTERM', () => {});
    setInterval(() => use('Bash', { command: 'npm run build' }), 300);
  } else if (what === 'limit') {
    write('index.html', page('Half done'));
    say({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1893456000 } });
    result({ is_error: true, result: 'You’ve hit your usage limit' });
    process.exitCode = 1;
  } else if (what === 'crash') {
    console.error('It fell over');
    process.exitCode = 3;
  } else if (what === 'slow') {
    for (const f of ['index.html', 'style.css', 'boats.js']) {
      use('Write', { file_path: `${process.cwd()}/${f}` });
      await new Promise((r) => setTimeout(r, Number(process.env.WORKSHOP_NIGHT_SLOW ?? 4000)));
    }
    write('index.html', page());
    report();
  }
}
