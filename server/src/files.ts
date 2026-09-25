import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import type { AgentFileInfo } from 'shared';

/** Files bigger than this are not served (the card still shows, with Download refused). */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

const TYPES: Record<string, string> = {
  md: 'text/markdown', markdown: 'text/markdown', txt: 'text/plain', log: 'text/plain', csv: 'text/csv', tsv: 'text/tab-separated-values',
  html: 'text/html', htm: 'text/html', json: 'application/json', pdf: 'application/pdf', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  xml: 'application/xml', zip: 'application/zip',
};
/** Source files are served as plain text so the browser never runs them. */
const CODE = new Set(['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'css', 'scss', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'c', 'h', 'cpp', 'sh', 'sql', 'yaml', 'yml', 'toml', 'ini', 'env', 'graphql', 'vue', 'svelte', 'php']);

export function contentTypeOf(path: string): string {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  if (TYPES[ext]) return TYPES[ext].startsWith('text/') || ext === 'json' ? `${TYPES[ext]}; charset=utf-8` : TYPES[ext];
  return CODE.has(ext) ? 'text/plain; charset=utf-8' : 'application/octet-stream';
}

/** The real path when `path` is absolute and (after symlinks) inside one of `roots`; else null. */
export function resolveInside(path: string, roots: string[]): string | null {
  if (!isAbsolute(path)) return null;
  let real: string;
  try { real = realpathSync(path); } catch { return null; }
  const inside = roots.some((r) => {
    try { const rel = relative(realpathSync(r), real); return !!rel && !rel.startsWith('..') && !isAbsolute(rel); } catch { return false; }
  });
  return inside ? real : null;
}

/** True when the path is (lexically) inside a root, whether or not it exists yet. */
function underRoot(path: string, roots: string[]): boolean {
  return roots.some((r) => { const rel = relative(r, path); return !!rel && !rel.startsWith('..') && !isAbsolute(rel); });
}

/** What the file cards need for each path: only files in the conversation's folders; agents' own notes and team notes
 *  (memory, not deliverables) are left out, as are paths outside the folders. A path that is gone reports exists=false. */
export function fileInfos(paths: string[], roots: string[], dataDir: string): AgentFileInfo[] {
  const notes = [join(dataDir, 'agents'), join(dataDir, 'team')];
  const realNotes = notes.map((n) => { try { return realpathSync(n); } catch { return n; } });
  const out: AgentFileInfo[] = [];
  for (const path of paths) {
    if (!isAbsolute(path) || underRoot(path, notes)) continue;
    const real = resolveInside(path, roots);
    if (real) {
      if (underRoot(real, realNotes)) continue;
      const st = statSync(real);
      if (st.isFile()) out.push({ path, exists: true, size: st.size, modifiedAt: st.mtime.toISOString() });
    } else if (underRoot(path, roots.map((r) => { try { return realpathSync(r); } catch { return r; } })) || underRoot(path, roots)) {
      out.push({ path, exists: false, size: null, modifiedAt: null });
    }
  }
  return out;
}
