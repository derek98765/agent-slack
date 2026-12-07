import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MemoryStatus } from 'shared';
import type { Db } from './db.ts';
import { createEmptyFile } from './linked.ts';
import type { TeamMemoryRef } from './prompt.ts';

/** The index goes into every new session, so it has a cap; topic files are read only when needed. */
export const INDEX_MAX_LINES = 60;
export const INDEX_MAX_CHARS = 4000;
/** Above this much memory in total (index + topics) the app suggests tidying. */
export const TOTAL_MAX_CHARS = 40_000;

/** A memory folder: an index file (MEMORY.md for an agent, TEAM.md for a workspace) and a folder of topic files. */
export interface MemoryPlace { dir: string; index: string; topics: string }

export const agentMemory = (dir: string): MemoryPlace => ({ dir, index: 'MEMORY.md', topics: 'memory' });
export const teamMemory = (dataDir: string, workspaceId: string): MemoryPlace => ({ dir: join(dataDir, 'team', workspaceId), index: 'TEAM.md', topics: 'topics' });

export const indexPath = (p: MemoryPlace) => join(p.dir, p.index);
export const topicsPath = (p: MemoryPlace) => join(p.dir, p.topics);

const TOPIC_NAME = /^[\w][\w.-]{0,80}\.md$/;
export const isTopicName = (name: string) => TOPIC_NAME.test(name) && !name.includes('..');

export function readIndex(p: MemoryPlace): string {
  const f = indexPath(p);
  return existsSync(f) ? readFileSync(f, 'utf8') : '';
}

export function writeIndex(p: MemoryPlace, text: string): void {
  mkdirSync(p.dir, { recursive: true });
  writeFileSync(indexPath(p), text);
}

export function listTopics(p: MemoryPlace): { name: string; chars: number }[] {
  const dir = topicsPath(p);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(isTopicName).sort().map((name) => ({ name, chars: statSync(join(dir, name)).size }));
}

export function readTopic(p: MemoryPlace, name: string): string | null {
  const f = join(topicsPath(p), name);
  return isTopicName(name) && existsSync(f) ? readFileSync(f, 'utf8') : null;
}

export function writeTopic(p: MemoryPlace, name: string, text: string): void {
  if (!isTopicName(name)) throw new Error('topic names are letters, digits, - _ . and end in .md');
  mkdirSync(topicsPath(p), { recursive: true });
  writeFileSync(join(topicsPath(p), name), text);
}

export function deleteTopic(p: MemoryPlace, name: string): boolean {
  const f = join(topicsPath(p), name);
  if (!isTopicName(name) || !existsSync(f)) return false;
  rmSync(f);
  return true;
}

/** Sizes, and whether the memory has grown past its caps (then the UI offers "Tidy memory"). */
export function memoryStatus(p: MemoryPlace): MemoryStatus {
  const index = readIndex(p);
  const indexLines = index.split('\n').filter((l) => l.trim()).length;
  const topics = listTopics(p);
  const totalChars = index.length + topics.reduce((n, t) => n + t.chars, 0);
  const problems: string[] = [];
  if (indexLines > INDEX_MAX_LINES) problems.push(`the index has ${indexLines} lines (cap ${INDEX_MAX_LINES})`);
  if (index.length > INDEX_MAX_CHARS) problems.push(`the index is ${index.length} characters (cap ${INDEX_MAX_CHARS})`);
  if (totalChars > TOTAL_MAX_CHARS) problems.push(`all notes together are ${Math.round(totalChars / 1000)}k characters (cap ${TOTAL_MAX_CHARS / 1000}k)`);
  return { indexChars: index.length, indexLines, topics, totalChars, problems, limits: { indexLines: INDEX_MAX_LINES, indexChars: INDEX_MAX_CHARS, totalChars: TOTAL_MAX_CHARS } };
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'notes';

/** Splits a flat notes file into topics at its headings: each "#" / "##" section becomes a topic, text before the first
 *  one becomes "general". A file with no headings becomes one "notes" topic. A lone title heading at the very top
 *  (like "# Notes") is dropped. */
export function splitNotes(text: string): { title: string; file: string; body: string }[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let start = 0;
  while (start < lines.length && !lines[start].trim()) start++;
  // "# Notes" followed by "##" sections: the "#" line is just a title.
  if (/^#\s/.test(lines[start] ?? '') && lines.slice(start + 1).some((l) => /^##\s/.test(l))) start++;
  const sections: { title: string; lines: string[] }[] = [{ title: 'General', lines: [] }];
  for (const line of lines.slice(start)) {
    const h = /^#{1,3}\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) sections.push({ title: h[1].trim(), lines: [] });
    else sections.at(-1)!.lines.push(line);
  }
  const used = new Set<string>();
  const out: { title: string; file: string; body: string }[] = [];
  for (const s of sections) {
    const body = s.lines.join('\n').trim();
    if (!body) continue;
    let base = slug(s.title);
    if (sections.length === 1) base = 'notes';
    let file = `${base}.md`;
    for (let n = 2; used.has(file); n++) file = `${base}-${n}.md`;
    used.add(file);
    out.push({ title: sections.length === 1 ? 'Notes' : s.title, file, body });
  }
  return out;
}

/** "- [Title](memory/file.md) — first line of the topic" for each topic. */
export function buildIndex(topics: { title: string; file: string; body: string }[], folder: string, heading: string): string {
  const hook = (body: string) => {
    const first = body.split('\n').map((l) => l.replace(/^[-*]\s+|^\d+[.)]\s+/, '').trim()).find(Boolean) ?? '';
    return first.length > 90 ? `${first.slice(0, 89)}…` : first;
  };
  return [`# ${heading}`, '', ...topics.map((t) => `- [${t.title}](${folder}/${t.file}) — ${hook(t.body)}`), ''].join('\n');
}

/** One-time upgrade: a flat MEMORY.md too big to be an index is split into topic files, with a backup of the original
 *  (MEMORY.backup.md). A small file already fits the index cap and is left as it is. Returns true when it split. */
export function upgradeMemory(p: MemoryPlace): boolean {
  const text = readIndex(p);
  const backup = join(p.dir, p.index.replace(/\.md$/, '.backup.md'));
  if (!text.trim() || existsSync(backup) || existsSync(topicsPath(p))) return false;
  const lines = text.split('\n').filter((l) => l.trim()).length;
  if (text.length <= INDEX_MAX_CHARS && lines <= INDEX_MAX_LINES) return false;
  const topics = splitNotes(text);
  copyFileSync(indexPath(p), backup);
  for (const t of topics) writeTopic(p, t.file, `# ${t.title}\n\n${t.body}\n`);
  writeIndex(p, buildIndex(topics, p.topics, 'Memory index'));
  return true;
}

/** On boot: splits every agent's flat MEMORY.md once. */
export function prepareMemories(db: Db, dataDir: string): number {
  let split = 0;
  for (const a of db.listAgents()) {
    if (a.source) continue; // a linked agent's notes belong to its repo, not to the app
    const dir = join(dataDir, 'agents', a.id);
    try { if (upgradeMemory(agentMemory(dir))) split++; } catch (e) { console.error(`could not split the memory of ${a.name}:`, e instanceof Error ? e.message : e); }
  }
  return split;
}

/** The team's TEAM.md for a turn's first message, or null. */
export function readTeamIndex(team: TeamMemoryRef | null | undefined): string | null {
  return team && existsSync(team.indexPath) ? readFileSync(team.indexPath, 'utf8') : null;
}

/** The team notes of a workspace as the prompt names them; creates the folder, with an empty TEAM.md, so the agent can
 *  write there. The empty index makes turns running at once read before they write, as with MEMORY.md (ensureMemoryDir). */
export function teamRef(dataDir: string, workspace: { id: string; name: string }): TeamMemoryRef {
  const p = teamMemory(dataDir, workspace.id);
  mkdirSync(topicsPath(p), { recursive: true });
  createEmptyFile(indexPath(p));
  return { workspaceName: workspace.name, dir: p.dir, indexPath: indexPath(p), topicsDir: topicsPath(p) };
}

/** Name → "mtime:size" of every file in the team folder, to see what a turn changed. */
export function snapshotDir(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string, rel: string) => {
    if (!existsSync(d)) return;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      const name = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(full, name);
      else if (e.isFile()) { const st = statSync(full); out.set(name, `${st.mtimeMs}:${st.size}`); }
    }
  };
  walk(dir, '');
  return out;
}

/** The files added, changed or removed between two snapshots. */
export function changedFiles(before: Map<string, string>, after: Map<string, string>): string[] {
  const names = new Set([...before.keys(), ...after.keys()]);
  return [...names].filter((n) => before.get(n) !== after.get(n)).sort();
}
