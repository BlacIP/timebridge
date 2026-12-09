// After `next build`: writes out/sw.js with the list of every built file
// (for offline use) and a cache name that changes whenever any file does.
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(web, 'out');

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(entries.map((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])));
  return files.flat();
}

// out/index.html is served at "/", out/calendar.html at "/calendar".
function urlOf(file) {
  const rel = '/' + relative(out, file).split('\\').join('/');
  if (rel === '/index.html') return '/';
  if (rel.endsWith('.html')) return rel.slice(0, -'.html'.length);
  return rel;
}

const files = (await walk(out))
  .filter((f) => !/(^|\/)(sw\.js|404\.html|_not-found[^/]*|\.DS_Store)$/.test(relative(out, f)))
  .filter((f) => !relative(out, f).startsWith('screenshots')) // only used by install windows, not needed offline
  .sort();
const hash = createHash('sha256');
for (const f of files) {
  hash.update(relative(out, f));
  hash.update(await readFile(f));
}
const urls = files.map(urlOf);
const template = await readFile(join(web, 'sw', 'sw.js'), 'utf8');
const sw = template
  .replace("'__CACHE__'", JSON.stringify(`timebridge-${hash.digest('hex').slice(0, 12)}`))
  .replace('__PRECACHE__', JSON.stringify(urls, null, 2));
await writeFile(join(out, 'sw.js'), sw);
console.log(`sw.js: ${urls.length} files precached`);
