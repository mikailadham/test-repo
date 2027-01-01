/** Set up: is Claude ready, and which phones can join. Part of the base, so it isn't in tools/. */
import { call, confirm, copy, fill, h, on, toast } from './app.js';

export function mountSetup(el) {
  const claude = h('div', { class: 'card stack' });
  const phones = h('div', { class: 'card stack' });
  let timer = null;

  async function showClaude() {
    fill(claude, h('h3', {}, 'Claude'), h('p', { class: 'muted busy' }, 'Checking…'));
    let s;
    try {
      s = await call('_', 'GET /claude');
    } catch (err) {
      fill(claude, h('h3', {}, 'Claude'), h('p', { class: 'bad' }, err.message));
      return;
    }
    const again = h('button', { class: 'btn', type: 'button', onClick: showClaude }, 'Check again');
    const step = (...parts) => h('li', {}, h('div', { class: 'stack tight' }, ...parts));
    const paste = (text, line) =>
      step(
        h('span', {}, text),
        h('pre', { class: 'text' }, line),
        h('div', {}, h('button', { class: 'btn', type: 'button', onClick: () => copy(line) }, 'Copy the line')),
      );
    const steps = [
      s.install && paste('Paste this line, press Enter and wait until it’s done.', s.install),
      s.signIn && paste('Paste this line and press Enter. Your browser opens, so you can sign in.', s.signIn),
    ].filter(Boolean);
    fill(
      claude,
      h('h3', {}, 'Claude'),
      h('p', { class: s.signedIn ? 'good' : '' }, s.message),
      !s.installed &&
        h(
          'p',
          { class: 'muted small' },
          'Workshop uses Claude Code, which is separate from the Claude app. It uses your normal Claude plan.',
        ),
      steps.length > 0 &&
        h(
          'ol',
          { class: 'stack' },
          step(h('span', {}, 'Press the Windows key, type PowerShell and open it.')),
          ...steps,
          step(h('span', {}, 'Come back here and press Check again.')),
        ),
      s.install && h('p', { class: 'muted small' }, 'If it says something about your PATH, you can ignore that.'),
      h('div', { class: 'row' }, again, s.version && h('span', { class: 'label' }, `Version ${s.version}`)),
    );
  }

  async function run(work) {
    try {
      await work();
    } catch (err) {
      toast(err.message);
    }
  }

  async function showPhones() {
    clearTimeout(timer);
    const p = await call('_', 'GET /phones');
    const code = h('div', {});
    const turn = (want) => run(async () => (await call('_', 'POST /phones', { on: want }), await showPhones()));
    const showCode = () =>
      run(async () => {
        const { svg, ends } = await call('_', 'POST /phones/code');
        const src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
        fill(
          code,
          h(
            'div',
            { class: 'stack' },
            h('img', { src, alt: 'Pairing code to scan with your phone', width: 220, height: 220 }),
            h(
              'p',
              { class: 'small muted' },
              'Scan it with your phone’s camera. Your phone has to be on the same Wi-Fi. It works once and runs out in 5 minutes.',
            ),
          ),
        );
        timer = setTimeout(() => fill(code, h('p', { class: 'muted' }, 'That code ran out.')), ends - Date.now());
      });
    // Turning phones on redraws this card, so the code has to go in the newest one.
    phones.showCode = showCode;
    const addPhone = async () => {
      if (!p.on) await turn(true);
      await phones.showCode();
    };
    fill(
      phones,
      h('h3', {}, 'Phones'),
      h(
        'p',
        { class: 'muted' },
        p.on ? `On. Paired phones can reach Workshop at ${p.address}.` : 'Off. No other device can reach Workshop.',
      ),
      !p.on &&
        h(
          'p',
          { class: 'small muted' },
          'Windows may ask if Node.js can use your network. Allow it on private networks only.',
        ),
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn primary', type: 'button', onClick: addPhone }, 'Add a phone'),
        p.on && h('button', { class: 'btn', type: 'button', onClick: () => turn(false) }, 'Turn phones off'),
      ),
      code,
      h(
        'label',
        { class: 'tick small' },
        h('input', {
          type: 'checkbox',
          checked: p.keep,
          onChange: (e) => run(() => call('_', 'POST /phones', { keep: e.target.checked })),
        }),
        'Turn phones on by itself when Workshop starts. The iPhone Share menu needs this.',
      ),
      ...p.devices.map((d) =>
        h(
          'div',
          { class: 'row apart' },
          h('span', {}, d.name, h('span', { class: 'label' }, ` added ${new Date(d.added).toLocaleDateString()}`)),
          h(
            'button',
            {
              class: 'btn quiet',
              type: 'button',
              onClick: () =>
                run(async () => {
                  if (
                    !(await confirm({
                      title: `Forget ${d.name}?`,
                      text: 'It can’t use Workshop until you pair it again.',
                      yes: 'Forget it',
                    }))
                  )
                    return;
                  await call('_', `DELETE /phones/${d.id}`);
                  await showPhones();
                }),
            },
            'Forget',
          ),
        ),
      ),
      p.on &&
        h(
          'p',
          { class: 'small muted' },
          'Your Wi-Fi password protects what goes between your phone and PC. Turn phones off on Wi-Fi you share with strangers.',
        ),
    );
  }

  const kept = h('p', { class: 'small muted' });
  run(async () => fill(kept, 'What you make is kept in ', h('code', {}, (await call('_', 'GET /folder')).folder), '.'));

  fill(el, h('div', { class: 'stack loose' }, claude, phones, kept));
  showClaude();
  run(showPhones);
  const stop = on('_', 'devices', () => run(async () => (await showPhones(), toast('Phone paired.'))));
  return () => {
    clearTimeout(timer);
    stop();
  };
}
