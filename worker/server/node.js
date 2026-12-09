// TimeBridge on a plain Node server (an Aeroplane service, or any VM):
// serves the app (the Next.js build in web/out) and the API from one address, runs the reminder scheduler
// on every minute boundary, and stores data in Postgres (or SQLite locally).
//
// Environment:
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT   (required — push signing)
//   DATABASE_URL       Postgres URL; without it a local SQLite file is used
//   DATABASE_SSL       "require" if the Postgres server needs TLS
//   DATABASE_POOL_MAX  max Postgres connections (5)
//   ALLOWED_ORIGINS    other sites allowed to call the API, comma-separated (optional)
//   PORT (3000), HOST (0.0.0.0), DB_PATH (SQLite only)
import http from 'node:http';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { dirname, resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync, constants as zlib } from 'node:zlib';
import worker from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

for (const k of ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT']) {
  if (!process.env[k]) { console.error(`Missing ${k} in the environment.`); process.exit(1); }
}

/* ---------- Database ---------- */

const schema = readFileSync(resolve(here, '../schema.sql'), 'utf8');
let DB, dbLabel;
if (process.env.DATABASE_URL) {
  const { PgD1 } = await import('./pg-d1.js');
  DB = new PgD1(process.env.DATABASE_URL, {
    ssl: process.env.DATABASE_SSL === 'require' ? { rejectUnauthorized: false } : undefined,
    max: Number(process.env.DATABASE_POOL_MAX) || 5,
  });
  dbLabel = 'Postgres';
} else {
  const { SqliteD1 } = await import('./sqlite-d1.js');
  const path = resolve(process.env.DB_PATH || resolve(here, '../data/timebridge.db'));
  mkdirSync(dirname(path), { recursive: true });
  DB = new SqliteD1(path);
  dbLabel = `SQLite ${path}`;
}
await DB.exec(schema); // CREATE … IF NOT EXISTS: safe on every start

const env = {
  DB,
  VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY,
  VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
  VAPID_SUBJECT: process.env.VAPID_SUBJECT,
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS || '',
  DEV_ALLOW_HTTP: process.env.DEV_ALLOW_HTTP || '',
};

/* ---------- Scheduler: once per minute, on the minute ---------- */

let running = false;
async function tick(scheduledTime) {
  if (running) { console.warn('previous run still going; skipping', new Date(scheduledTime).toISOString()); return; }
  running = true;
  const pending = [];
  try {
    await worker.scheduled({ scheduledTime, cron: '* * * * *' }, env, { waitUntil: (p) => pending.push(p) });
    await Promise.all(pending);
  } catch (err) {
    console.error('scheduled run failed', err);
  } finally {
    running = false;
  }
}

function scheduleNext() {
  const now = Date.now();
  const next = Math.ceil((now + 1) / 60000) * 60000;
  setTimeout(() => { tick(next); scheduleNext(); }, next - now);
}

/* ---------- The app's static files (the Next.js build in web/out) ---------- */

const APP_ROOT = resolve(here, '../../web/out');
if (!existsSync(resolve(APP_ROOT, 'index.html'))) {
  console.error('The app is not built yet: run `npm run build` first.');
  process.exit(1);
}
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};
// Pages still running the previous (pre-Next.js) version ask for this while they switch over.
const LEGACY_CONFIG_JS = "window.TB_CONFIG = { apiBase: location.origin };\n";

async function fileAt(path) {
  // Only files inside web/out: "/../" and the like never leave it.
  if (!path.startsWith(APP_ROOT + sep)) return null;
  try {
    const st = await stat(path);
    return st.isFile() ? path : null;
  } catch {
    return null;
  }
}

// Text files are sent compressed (Brotli, else gzip): roughly a third of the size.
// Each file is compressed once per version (a rebuild changes its time and size).
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.txt', '.json', '.webmanifest', '.svg']);
const packed = new Map();
function encode(file, version, body, accept) {
  if (!COMPRESSIBLE.has(extname(file)) || body.length < 1024) return { body };
  const enc = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
  if (!enc) return { body };
  const key = `${enc}:${file}:${version}`;
  if (!packed.has(key)) {
    packed.set(key, enc === 'br'
      ? brotliCompressSync(body, { params: { [zlib.BROTLI_PARAM_QUALITY]: 11, [zlib.BROTLI_PARAM_SIZE_HINT]: body.length } })
      : gzipSync(body, { level: 9 }));
  }
  return { body: packed.get(key), encoding: enc };
}

async function serveApp(pathname, req, res) {
  const headers = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' };
  if (pathname === '/config.js') {
    res.writeHead(200, { ...headers, 'Content-Type': TYPES['.js'] }).end(LEGACY_CONFIG_JS);
    return;
  }
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { rel = '/'; }
  if (rel.endsWith('/')) rel += 'index.html';
  const base = resolve(APP_ROOT, '.' + rel);
  // "/calendar" is out/calendar.html; "/calendar/" also works.
  const file = (extname(rel) && await fileAt(base)) || await fileAt(base + '.html') || await fileAt(resolve(base, 'index.html'));
  if (!file) {
    res.writeHead(404, { ...headers, 'Content-Type': TYPES['.html'] }).end(await readFile(resolve(APP_ROOT, '404.html')).catch(() => 'Not found'));
    return;
  }
  // Built scripts and styles carry a content hash in their names, so they can be cached for good.
  if (rel.startsWith('/_next/static/')) headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  if (rel === '/sw.js') headers['Service-Worker-Allowed'] = '/';
  const st = await stat(file);
  const { body, encoding } = encode(file, `${st.mtimeMs}:${st.size}`, await readFile(file), req.headers['accept-encoding'] || '');
  if (encoding) headers['Content-Encoding'] = encoding;
  if (COMPRESSIBLE.has(extname(file))) headers.Vary = 'Accept-Encoding';
  res.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Content-Length': body.length });
  res.end(req.method === 'HEAD' ? undefined : body);
}

/* ---------- HTTP ---------- */

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (env.DEV_ALLOW_HTTP === '1' && url.pathname === '/__scheduled') { // local testing only
      await tick(Number(url.searchParams.get('time')) || Date.now());
      res.writeHead(200).end('ok');
      return;
    }
    // GET and HEAD (Next.js checks pages with HEAD before prefetching them).
    if ((req.method === 'GET' || req.method === 'HEAD') && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/cal/') && url.pathname !== '/ics') {
      await serveApp(url.pathname, req, res);
      return;
    }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (v != null) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    const response = await worker.fetch(new Request(url, {
      method: req.method, headers,
      body: ['GET', 'HEAD'].includes(req.method) || !chunks.length ? undefined : Buffer.concat(chunks),
    }), env);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end('{"error":"Something went wrong on the server."}');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`TimeBridge on http://${HOST}:${PORT} · ${dbLabel}`);
  scheduleNext();
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => server.close(() => process.exit(0)));
}
