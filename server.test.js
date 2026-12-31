import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './server.js';

const listen = (s) => new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${s.address().port}`)));

test('generates, saves, serves, and reports upstream errors', async (t) => {
  let status = 200;
  const upstream = createServer((req, res) => {
    res.writeHead(status, { 'content-type': 'image/png' });
    res.end('fake-png');
  });
  const galleryDir = await mkdtemp(join(tmpdir(), 'gallery-'));
  const app = createApp({ apiUrl: `${await listen(upstream)}/`, galleryDir, intervalMs: 0 });
  const base = await listen(app);
  t.after(async () => { app.close(); upstream.close(); await rm(galleryDir, { recursive: true }); });

  const post = (body, type = 'application/json') =>
    fetch(`${base}/api/generate`, { method: 'POST', headers: { 'content-type': type }, body });

  const made = await (await post('{"prompt":"a cat"}')).json();
  assert.equal(made.prompt, 'a cat');
  assert.equal(await (await fetch(base + made.url)).text(), 'fake-png');
  assert.equal((await (await fetch(`${base}/api/images`)).json()).length, 1);

  assert.equal((await post('{"prompt":"  "}')).status, 400);
  assert.equal((await post('{"prompt":"x"}', 'text/plain')).status, 415);
  status = 429;
  assert.equal((await post('{"prompt":"a cat"}')).status, 502);
});
