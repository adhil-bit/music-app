// Local server that serves the static site AND the /api functions, shaped like
// Vercel's Node runtime (req.query, res.status). `npm run dev` stays static-only.
//   node --env-file=.env.local scripts/dev.js [port]
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const port = Number(process.argv[2]) || 8791;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
                '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain' };

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      const name = url.pathname.slice(5).replace(/\/$/, '');
      if (!/^[a-z0-9/_-]+$/i.test(name) || name.split('/').some(p => p.startsWith('_')))
        return res.writeHead(404).end();
      const mod = await import(join(root, 'api', name + '.js') + `?t=${Date.now()}`);
      req.query = Object.fromEntries(url.searchParams);
      res.status = code => { res.statusCode = code; return res; };
      return await mod.default(req, res);
    }
    let path = normalize(join(root, decodeURIComponent(url.pathname)));
    if (!path.startsWith(root)) return res.writeHead(403).end();
    if ((await stat(path).catch(() => null))?.isDirectory()) path = join(path, 'index.html');
    else if (!extname(path) && await stat(path + '.html').catch(() => null)) path += '.html';
    const body = await readFile(path);
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream' }).end(body);
  } catch (e) {
    if (!res.headersSent) res.writeHead(e.code === 'ENOENT' || e.code === 'ERR_MODULE_NOT_FOUND' ? 404 : 500);
    res.end(e.code === 'ENOENT' ? 'Not found' : String(e.message));
  }
}).listen(port, () => console.log(`RadioHub dev: http://localhost:${port}`));
