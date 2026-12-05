import { constants, closeSync, fstatSync, lstatSync, openSync, opendirSync, readSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import type { AgentEngine, FileChangesBlock, MessageBlock } from 'shared';

const FILE_BYTES = 48_000;
const SNAPSHOT_BYTES = 1_500_000;
const SCAN_ENTRIES = 2500;
const PATCH_CHARS = 12_000;
const TURN_CHARS = 32_000;
const MAX_DIFF_LINES = 500;
const safeExtensions = new Set('.c .cc .cpp .css .go .graphql .h .html .java .js .json .jsx .kt .lua .mjs .md .mdx .php .py .rb .rs .sh .sql .svelte .swift .toml .ts .tsx .txt .vue .xml .yaml .yml .zsh'.split(' '));
const excluded = /^(?:\.|node_modules$|vendor$|build$|dist$|coverage$|data$|downloads$|logs?$|uploads?$)|(?:^|[._-])(?:secrets?|credentials?|passwords?|tokens?|certs?|certificates?|private|keys?|auth|sessions?)(?:[._-]|$)/i;
const credentialText = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-[\w-]{20,}|gh[pousr]_[a-z0-9]{20,}|AKIA[A-Z0-9]{16}|xox[baprs]-[\w-]{15,})\b|\b(?:[\w_]*(?:API_KEY|TOKEN|PASSWORD|SECRET|CREDENTIALS?))["']?\s*[:=]\s*["'][^"'\n]{8,}["']/i;

type FileImage = { kind: 'text'; text: string } | { kind: 'missing' | 'skipped' | 'large' };
type ToolUse = Extract<MessageBlock, { type: 'tool_use' }>;
type ToolResult = Extract<MessageBlock, { type: 'tool_result' }>;
type Edit = { path: string; kind: string };
type WorkspaceTurn = { root: string; overlapping: boolean };

const activeTurns = new Set<WorkspaceTurn>();
const contains = (root: string, path: string) => {
  const rel = relative(root, path);
  return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel);
};
const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const textOk = (text: string) => !text.includes('\0') && !credentialText.test(text);
const fileNameOk = (path: string) => safeExtensions.has(extname(path).toLowerCase());

/** Reject symlinks along the whole path, including symlinks back to the workspace. */
function localFile(root: string, path: string): string | null {
  const segments = path.split(sep);
  if (segments.some((segment) => !segment || segment === '..' || excluded.test(segment) || /[\r\n\0]/.test(segment))) return null;
  let current = root;
  for (const segment of segments) {
    current = resolve(current, segment);
    try { if (lstatSync(current).isSymbolicLink()) return null; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return null; }
  }
  return current;
}

function readText(root: string, path: string): FileImage {
  const file = localFile(root, path);
  if (!file) return { kind: 'skipped' };
  let fd: number | undefined;
  try {
    // Check size and type on the opened file; skip hard links and never follow a replacement symlink.
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1) return { kind: 'skipped' };
    if (stat.size > FILE_BYTES) return { kind: 'large' };
    const bytes = Buffer.alloc(FILE_BYTES + 1);
    let size = 0;
    while (size < bytes.length) {
      const next = readSync(fd, bytes, size, bytes.length - size, null);
      if (!next) break;
      size += next;
    }
    if (size > FILE_BYTES) return { kind: 'large' };
    const after = fstatSync(fd);
    if (stat.mtimeMs !== after.mtimeMs || stat.ctimeMs !== after.ctimeMs || size !== after.size) return { kind: 'skipped' };
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size));
    return textOk(text) ? { kind: 'text', text } : { kind: 'skipped' };
  } catch (error) {
    return { kind: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'skipped' };
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Baseline for Codex, which reports paths only after an apply_patch operation. Results include only reported paths. */
function takeSnapshot(root: string) {
  const files = new Map<string, FileImage>();
  const queue = [''];
  let count = 0;
  let bytes = 0;
  let complete = true;
  for (const parent of queue) {
    try {
      const folder = parent ? localFile(root, parent) : root;
      if (!folder) { complete = false; continue; }
      const directory = opendirSync(folder);
      try {
        for (let entry = directory.readSync(); entry; entry = directory.readSync()) {
          if (++count > SCAN_ENTRIES || bytes >= SNAPSHOT_BYTES) return { files, complete: false, bytes };
          if (excluded.test(entry.name) || entry.isSymbolicLink()) continue;
          const path = parent ? parent + sep + entry.name : entry.name;
          if (entry.isDirectory()) queue.push(path);
          else if (entry.isFile() && fileNameOk(path)) {
            const before = readText(root, path);
            files.set(path, before);
            if (before.kind === 'text') bytes += Buffer.byteLength(before.text);
          }
        }
      } finally {
        directory.closeSync();
      }
    } catch { complete = false; }
  }
  return { files, complete, bytes };
}

const lines = (text: string) => text ? text.replace(/\r\n/g, '\n').split('\n') : [];

/** A small line diff for the preview. Clip distant context and put a fixed bound on the diff matrix. */
function diff(before: string, after: string): string | null {
  const left = lines(before), right = lines(after);
  let start = 0, end = 0;
  while (start < left.length && start < right.length && left[start] === right[start]) start++;
  while (end < left.length - start && end < right.length - start && left.at(-end - 1) === right.at(-end - 1)) end++;
  const a = left.slice(start, left.length - end), b = right.slice(start, right.length - end);
  if (!a.length && !b.length) return '';
  if (a.length + b.length > MAX_DIFF_LINES) return null;
  const width = b.length + 1, table = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const pos = i * width + j;
      table[pos] = a[i] === b[j] ? 1 + table[pos + width + 1] : Math.max(table[pos + width], table[pos + 1]);
    }
  }
  const rows = left.slice(Math.max(0, start - 2), start).map((line) => ' ' + line);
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { rows.push(' ' + a[i++]); j++; }
    else if (i < a.length && (j === b.length || table[(i + 1) * width + j] >= table[i * width + j + 1])) rows.push('-' + a[i++]);
    else rows.push('+' + b[j++]);
  }
  if (end) rows.push(...left.slice(left.length - end, left.length - end + 2).map((line) => ' ' + line));
  return ['@@ Changed text @@', ...rows].join('\n');
}

function codexPaths(input: Record<string, unknown>): Edit[] {
  if (!Array.isArray(input.changes)) return [];
  return input.changes.flatMap((change) => {
    const { path, kind } = object(change);
    return typeof path === 'string' && typeof kind === 'string' && ['add', 'delete', 'update'].includes(kind) ? [{ path, kind }] : [];
  });
}

export function beginTurnFileChanges(cwd: string, engine: AgentEngine, capture = true) {
  let root: string | null;
  try { root = realpathSync(cwd); } catch { root = null; }
  if (!root || root === sep || root === homedir()) return undefined;
  const workspace = { root, overlapping: false };
  for (const turn of activeTurns) {
    if (!contains(turn.root, root) && !contains(root, turn.root)) continue;
    turn.overlapping = workspace.overlapping = true;
  }
  activeTurns.add(workspace);
  const pending = new Map<string, ToolUse>();
  const mutableTools = new Set<string>();
  const files = new Map<string, string>();
  let snapshot = capture && engine === 'codex' && !workspace.overlapping ? takeSnapshot(root) : undefined;
  let omitted = false, truncated = false, used = 0;

  function relativePath(path: unknown): string | null {
    if (typeof path !== 'string' || !path) return null;
    const abs = resolve(cwd, path);
    const base = contains(cwd, abs) ? cwd : workspace.root;
    if (!contains(base, abs)) return null;
    const rel = relative(base, abs);
    return fileNameOk(rel) && localFile(workspace.root, rel) ? rel : null;
  }

  function put(path: string, before: string, after: string) {
    if (before === after) return;
    if (!textOk(before) || !textOk(after)) { omitted = true; return; }
    const available = Math.min(PATCH_CHARS - (files.get(path)?.length ?? 0), TURN_CHARS - used);
    if (available <= 0 || before.length + after.length > 2 * FILE_BYTES) { truncated = true; return; }
    const patch = diff(before, after);
    if (patch === null) { truncated = true; return; }
    if (!patch) return;
    const existing = files.get(path) ?? '';
    const addition = (existing ? '\n' : '') + patch;
    const visible = addition.length <= available ? addition : addition.slice(0, available).replace(/[^\n]*$/, '');
    if (visible.length < addition.length) truncated = true;
    if (!visible.trim()) return;
    files.set(path, existing + visible.replace(/\n$/, ''));
    used += visible.length;
  }

  function codexEdit(input: Record<string, unknown>) {
    for (const change of codexPaths(input)) {
      const path = relativePath(change.path);
      if (!path || !snapshot || workspace.overlapping || mutableTools.size) { omitted = true; continue; }
      const before = snapshot.files.get(path) ?? (snapshot.complete ? { kind: 'missing' } : { kind: 'skipped' });
      const after = readText(workspace.root, path);
      const bytesBefore = before.kind === 'text' ? Buffer.byteLength(before.text) : 0;
      const bytesAfter = after.kind === 'text' ? Buffer.byteLength(after.text) : 0;
      const nextBytes = snapshot.bytes - bytesBefore + bytesAfter;
      if (snapshot.files.has(path) || snapshot.files.size < SCAN_ENTRIES) {
        if (nextBytes <= SNAPSHOT_BYTES) {
          snapshot.files.set(path, after);
          snapshot.bytes = nextBytes;
        } else {
          snapshot.files.set(path, { kind: 'skipped' });
          snapshot.bytes -= bytesBefore;
        }
      } else {
        snapshot.complete = false;
      }
      if (before.kind === 'large' || after.kind === 'large') { truncated = true; continue; }
      if (change.kind === 'add' && before.kind === 'missing' && after.kind === 'text') put(path, '', after.text);
      else if (change.kind === 'delete' && before.kind === 'text' && after.kind === 'missing') put(path, before.text, '');
      else if (change.kind === 'update' && before.kind === 'text' && after.kind === 'text') put(path, before.text, after.text);
      else omitted = true;
    }
  }

  function exactEdit(use: ToolUse, toolResult: ToolResult, input: Record<string, unknown>) {
    const path = relativePath(input.file_path);
    if (!path) { omitted = true; return; }
    if (use.name === 'Write') {
      // Existing-file writes do not provide the old text. Only log an explicit creation result.
      if (engine === 'claude' && /^File created successfully at:/m.test(toolResult.content) && typeof input.content === 'string') put(path, '', input.content);
      else omitted = true;
      return;
    }
    const edits = use.name === 'MultiEdit' && Array.isArray(input.edits) ? input.edits : [input];
    for (const edit of edits) {
      const { old_string: before, new_string: after } = object(edit);
      if (typeof before === 'string' && typeof after === 'string') put(path, before, after);
      else omitted = true;
    }
  }

  function accept(block: MessageBlock) {
    if (!capture) return;
    if (block.type === 'tool_use') {
      const mutatesUnknown = engine === 'codex' && (block.name === 'Bash' || block.name === 'Task' || block.name.startsWith('mcp__'));
      if (mutatesUnknown) mutableTools.add(block.id);
      if (['Edit', 'MultiEdit', 'Write'].includes(block.name)) pending.set(block.id, block);
    } else if (block.type === 'tool_result') {
      if (mutableTools.delete(block.toolUseId) && !mutableTools.size && snapshot && !workspace.overlapping) snapshot = takeSnapshot(workspace.root);
      const use = pending.get(block.toolUseId);
      if (!use) return;
      pending.delete(block.toolUseId);
      if (block.isError) return;
      const input = object(use.input);
      if (engine === 'codex') codexEdit(input);
      else exactEdit(use, block, input);
    }
  }

  return {
    accept,
    finish(): FileChangesBlock | null {
      // Another agent might have edited the same file before its intent became observable.
      if (engine === 'codex' && workspace.overlapping && files.size) {
        files.clear();
        omitted = true;
      }
      if (!files.size && !omitted && !truncated) return null;
      return { type: 'file_changes', files: [...files].map(([path, patch]) => ({ path, patch })), truncated, omitted };
    },
    close() { activeTurns.delete(workspace); },
  };
}
