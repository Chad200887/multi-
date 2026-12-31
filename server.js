import { createServer } from 'node:http';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomInt, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const PUBLIC = join(import.meta.dirname, 'public');

export function createApp({
  apiUrl = process.env.IMAGE_API_URL || 'https://image.pollinations.ai/prompt/',
  galleryDir = process.env.GALLERY_DIR || join(import.meta.dirname, 'gallery'),
  intervalMs = Number(process.env.INTERVAL_MS ?? 45_000),
} = {}) {
  let queue = Promise.resolve(); // one upstream request at a time
  let lastStart = 0;

  function generate(prompt, signal) {
    const job = queue.then(async () => {
      await sleep(Math.max(0, lastStart + intervalMs - Date.now()), null, { signal });
      signal.throwIfAborted();
      lastStart = Date.now();

      const seed = randomInt(2 ** 31);
      const url = `${apiUrl}${encodeURIComponent(prompt)}?seed=${seed}&width=768&height=768`;
      const res = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]) });
      if (!res.ok) throw new Error(`Image service returned HTTP ${res.status}`);
      const ext = TYPES[res.headers.get('content-type')?.split(';')[0]];
      if (!ext) throw new Error('Image service did not return an image');

      const id = `${Date.now()}-${randomUUID().slice(0, 8)}`;
      const meta = { id, prompt, seed, url: `/images/${id}.${ext}` };
      await mkdir(galleryDir, { recursive: true });
      await writeFile(join(galleryDir, `${id}.${ext}`), Buffer.from(await res.arrayBuffer()));
      await writeFile(join(galleryDir, `${id}.json`), JSON.stringify(meta));
      return meta;
    });
    queue = job.catch(() => {});
    return job;
  }

  async function list(limit = 60) {
    const files = await readdir(galleryDir).catch(() => []);
    const newest = files.filter((f) => f.endsWith('.json')).sort().reverse().slice(0, limit);
    return Promise.all(newest.map(async (f) => JSON.parse(await readFile(join(galleryDir, f), 'utf8'))));
  }

  return createServer(async (req, res) => {
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff' });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    try {
      const { pathname } = new URL(req.url, 'http://localhost');

      if (req.method === 'GET' && pathname === '/') {
        return send(200, await readFile(join(PUBLIC, 'index.html')), 'text/html; charset=utf-8');
      }
      if (req.method === 'GET' && pathname === '/api/images') return send(200, await list());

      const image = pathname.match(/^\/images\/(\d+-[0-9a-f]{8})\.(jpg|png|webp)$/);
      if (req.method === 'GET' && image) {
        const type = Object.keys(TYPES).find((t) => TYPES[t] === image[2]);
        const data = await readFile(join(galleryDir, `${image[1]}.${image[2]}`)).catch(() => null);
        return data ? send(200, data, type) : send(404, { error: 'Not found' });
      }

      if (req.method === 'POST' && pathname === '/api/generate') {
        // Requiring JSON stops other websites from triggering generations.
        if (!req.headers['content-type']?.startsWith('application/json')) {
          return send(415, { error: 'Send JSON' });
        }
        let raw = '';
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 4096) return send(413, { error: 'Request too large' });
        }
        let prompt;
        try { prompt = JSON.parse(raw).prompt?.trim(); } catch {}
        if (!prompt || prompt.length > 500) return send(400, { error: 'Prompt must be 1-500 characters' });

        const abort = new AbortController();
        res.on('close', () => abort.abort()); // Stop button or closed tab
        try {
          return send(200, await generate(prompt, abort.signal));
        } catch (err) {
          if (abort.signal.aborted) return;
          return send(502, { error: err.message });
        }
      }
      send(404, { error: 'Not found' });
    } catch (err) {
      console.error(err);
      send(500, { error: 'Server error' });
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, '127.0.0.1', () => console.log(`Open http://localhost:${port}`));
}
