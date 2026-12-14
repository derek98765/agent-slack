import { closeSync, constants, createReadStream, fstatSync, openSync, realpathSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, isAbsolute, join, relative, sep } from 'node:path';
import { pipeline } from 'node:stream';
import { freePort } from './devServers.ts';

/** Stage 58: a plain HTML page has no dev server, so the app serves its folder itself, to this Mac only. Nothing outside
 *  the folder is ever served, whatever the address or a link in the folder says, and no hidden file (.env, .git). */

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.pdf': 'application/pdf',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.webm': 'video/webm', '.wasm': 'application/wasm',
};

export type StaticHit = { file: string } | { redirect: string } | null;

const hidden = (segment: string) => segment.startsWith('.');

/** The file an address (a URL's pathname) means in `root`, or where to send the browser for a folder. Null when there is
 *  none, or it isn't allowed: outside the folder (also through a symlink) or hidden (also a visible link to a hidden file). */
export function resolveStatic(root: string, pathname: string): StaticHit {
  let path: string;
  try { path = decodeURIComponent(pathname); } catch { return null; }
  if (!path.startsWith('/') || path.includes('\0') || path.includes('\\')) return null;
  const segments = path.split('/').filter(Boolean);
  if (segments.some(hidden)) return null;
  let base: string, real: string;
  try { base = realpathSync(root); real = realpathSync(join(base, ...segments)); } catch { return null; }
  const allowed = (p: string) => { const rel = relative(base, p); return rel === '' || (!isAbsolute(rel) && !rel.split(sep).some(hidden)); };
  if (!allowed(real)) return null;
  let st;
  try { st = statSync(real); } catch { return null; }
  if (st.isFile()) return path.endsWith('/') ? null : { file: real };
  if (!st.isDirectory()) return null;
  if (!path.endsWith('/')) return { redirect: `${pathname}/` };
  try { real = realpathSync(join(real, 'index.html')); } catch { return null; }
  return allowed(real) && statSync(real).isFile() ? { file: real } : null;
}

/** A page in a subfolder that says "/style.css" means its own site's root, which is one of the folders above the page.
 *  The address of that file, found from the page that asked (Referer), nearest folder first. */
export function fromReferer(root: string, pathname: string, referer: string | undefined): string | null {
  let from: string;
  try { from = new URL(referer ?? '').pathname; } catch { return null; }
  const folders = from.split('/').slice(1, -1);
  for (let n = folders.length; n > 0; n--) {
    const at = `/${folders.slice(0, n).join('/')}${pathname}`;
    if (resolveStatic(root, at)) return at;
  }
  return null;
}

export interface StaticServer { port: number; url: string; close(): Promise<void> }

/** Serves `root` on 127.0.0.1, on `port` when it is free. */
export async function serveFolder(root: string, port?: number | null): Promise<StaticServer> {
  const at = await freePort(port);
  const hosts = new Set([`localhost:${at}`, `127.0.0.1:${at}`, `[::1]:${at}`]);
  const server: Server = createServer((req, res) => {
    const end = (status: number, headers: Record<string, string> = {}, body = '') => { res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers }); res.end(req.method === 'HEAD' ? undefined : body); };
    // Another name that points here is a web page trying to read the folder through the user's browser (DNS rebinding).
    if (!hosts.has(req.headers.host ?? '')) return end(403, {}, 'Forbidden');
    if (req.method !== 'GET' && req.method !== 'HEAD') return end(405, { allow: 'GET, HEAD' }, 'Method not allowed');
    let url: URL;
    try { url = new URL(req.url ?? '/', `http://localhost:${at}`); } catch { return end(400, {}, 'Bad request'); }
    // The address as it was sent: URL() has already folded "/../" away, but "%2e%2e" and the like are judged in resolveStatic.
    const hit = resolveStatic(root, url.pathname);
    if (!hit) {
      const moved = fromReferer(root, url.pathname, req.headers.referer);
      return moved ? end(302, { location: moved + url.search }) : end(404, {}, 'Not found');
    }
    if ('redirect' in hit) return end(302, { location: hit.redirect.replace(/^\/+/, '/') + url.search });
    let fd: number;
    // The file was checked by its real path: if it is a link by now, it isn't the file that was checked.
    try { fd = openSync(hit.file, constants.O_RDONLY | constants.O_NOFOLLOW); } catch { return end(404, {}, 'Not found'); }
    const st = fstatSync(fd);
    if (!st.isFile()) { closeSync(fd); return end(404, {}, 'Not found'); }
    res.writeHead(200, {
      'content-type': TYPES[extname(hit.file).toLowerCase()] ?? 'application/octet-stream', 'content-length': String(st.size),
      'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin',
    });
    if (req.method === 'HEAD' || !st.size) { closeSync(fd); res.end(); return; }
    pipeline(createReadStream(hit.file, { fd, start: 0, end: st.size - 1 }), res, () => {});
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(at, '127.0.0.1', () => resolve()); });
  return {
    port: at, url: `http://localhost:${at}/`,
    close: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
  };
}
