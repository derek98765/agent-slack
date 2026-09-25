import type { MessageBlock } from 'shared';
import { create } from 'zustand';

export type FileKind = 'markdown' | 'html' | 'pdf' | 'csv' | 'json' | 'code' | 'text' | 'image' | 'other';

const KINDS: Record<string, FileKind> = {
  md: 'markdown', markdown: 'markdown', html: 'html', htm: 'html', pdf: 'pdf', csv: 'csv', tsv: 'csv', json: 'json',
  txt: 'text', log: 'text', png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', svg: 'image',
};
const CODE = ['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'css', 'scss', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'c', 'h', 'cpp', 'sh', 'sql', 'yaml', 'yml', 'toml', 'xml', 'vue', 'svelte', 'php'];
for (const e of CODE) KINDS[e] = 'code';

export const extOf = (path: string) => { const n = path.split('/').pop() ?? ''; const i = n.lastIndexOf('.'); return i > 0 ? n.slice(i + 1).toLowerCase() : ''; };
export const fileKind = (path: string): FileKind => KINDS[extOf(path)] ?? 'other';
export const baseName = (path: string) => path.split('/').pop() ?? path;

/** highlight.js language names for the code extensions that differ from their own name. */
export const HLJS_LANG: Record<string, string> = { ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript', py: 'python', rb: 'ruby', rs: 'rust', kt: 'kotlin', sh: 'bash', yml: 'yaml', h: 'c', vue: 'xml', svelte: 'xml' };

const EDIT_TOOLS: Record<string, string> = { Write: 'file_path', Edit: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' };
const DOC_EXT = Object.keys(KINDS).filter((e) => KINDS[e] !== 'image').join('|');
// A path in prose: optional leading / or ./, segments of path characters, and a known (non-image) extension.
const DOC_PATH = new RegExp(`(?:\\.{0,2}/)?[\\w@%+=,.~-]+(?:/[\\w@%+=,.~-]+)*\\.(?:${DOC_EXT})(?![\\w/])`, 'gi');

/** A file the agent produced: `written` ones come from its Write/Edit calls (a card shows even if the file is gone
 *  since); `mentioned` ones are paths in its reply (a card shows only when the file exists). */
export interface AgentFile { path: string; written: boolean }

const resolvePath = (p: string, cwd: string | null) => (p.startsWith('/') ? p : cwd ? `${cwd.replace(/\/$/, '')}/${p.replace(/^\.\//, '')}` : null);

/** Files a message's agent wrote or pointed at, in order, no repeats, images left out (they show inline). */
export function agentFiles(blocks: MessageBlock[], cwd: string | null): AgentFile[] {
  const out = new Map<string, AgentFile>();
  const add = (raw: string, written: boolean) => {
    const p = resolvePath(raw, cwd);
    if (!p || fileKind(p) === 'image' || p.includes('/../')) return;
    const had = out.get(p);
    if (!had) out.set(p, { path: p, written });
    else if (written) had.written = true;
  };
  for (const b of blocks) {
    if (b.type === 'tool_use' && EDIT_TOOLS[b.name]) {
      const v = (b.input as Record<string, unknown> | null)?.[EDIT_TOOLS[b.name]];
      if (typeof v === 'string') add(v, true);
    } else if (b.type === 'text') {
      // URLs are not files: drop them before looking for paths.
      const prose = b.text.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, ' ');
      for (const m of prose.matchAll(DOC_PATH)) add(m[0], false);
    }
  }
  return [...out.values()];
}

/** "812 B", "4.2 KB", "1.3 MB". */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const localFileUrl = (conversationId: string, path: string, download = false) =>
  `/api/local-file?conv=${encodeURIComponent(conversationId)}&path=${encodeURIComponent(path)}${download ? '&download=1' : ''}`;

/** Parses CSV (or TSV) with quoted fields, doubled quotes and newlines inside quotes. */
export function parseCsv(text: string, sep = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === sep) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** What fills the viewer: a set of images (lightbox with arrows) or one file (the file panel). */
export type Viewer =
  | { kind: 'images'; images: { src: string; name: string }[]; index: number }
  | { kind: 'file'; conversationId: string; path: string }
  | null;

export const useViewer = create<{ viewer: Viewer; show: (v: Viewer) => void; close: () => void }>((set) => ({
  viewer: null,
  show: (viewer) => set({ viewer }),
  close: () => set({ viewer: null }),
}));
