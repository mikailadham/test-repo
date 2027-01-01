/** The Windows app starts the server with a line back to it. These check that line. */
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(HERE, '..', 'server.mjs');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'the app-'));
const running = new Set();

function run(port, name = 'data') {
  const child = fork(SERVER, ['--port', String(port)], {
    env: { ...process.env, WORKSHOP_HOME: path.join(temp, 'home'), WORKSHOP_DATA: path.join(temp, name) },
    silent: true,
  });
  running.add(child);
  const ended = new Promise((resolve) => child.once('exit', (code) => (running.delete(child), resolve(code))));
  const said = new Promise((resolve, reject) => {
    child.once('message', resolve);
    child.once('exit', () => reject(new Error('It ended without saying anything')));
  });
  return { child, ended, said };
}
const freePort = () =>
  new Promise((resolve) => {
    const s = http.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
const answers = (url) =>
  fetch(`${url}api/_/hello`).then(
    (r) => r.ok,
    () => false,
  );

after(() => {
  for (const child of running) child.kill();
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('says when it’s ready, opens no browser, and ends when it’s told to', async () => {
  const { child, said, ended } = run(await freePort());
  const { ready } = await said;
  assert.match(ready, /^http:\/\/localhost:\d+\/$/);
  assert.equal(await answers(ready), true);
  child.send('stop');
  assert.equal(await ended, 0);
  assert.equal(await answers(ready), false);
});

test('ends by itself when the app is gone', async () => {
  const { child, said, ended } = run(await freePort());
  const { ready } = await said;
  child.disconnect();
  assert.equal(await ended, 0);
  assert.equal(await answers(ready), false);
});

test('says who has the port, so the app can show that Workshop or try the next one', async () => {
  const port = await freePort();
  const first = run(port);
  await first.said;
  const second = run(port, 'data-2');
  assert.deepEqual(await second.said, { busy: port, ours: true });
  await second.ended;
  first.child.send('stop');
  await first.ended;

  const other = http.createServer((_q, r) => r.end('something else'));
  await new Promise((r) => other.listen(port, '127.0.0.1', r));
  const third = run(port, 'data-3');
  assert.deepEqual(await third.said, { busy: port, ours: false });
  await third.ended;
  await new Promise((r) => other.close(r));
});
