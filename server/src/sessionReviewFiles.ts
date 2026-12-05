import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import type { Agent, ConversationWithMembers, SessionLesson, SessionLessonTarget } from 'shared';
import type { Db } from './db.ts';
import { agentRepoOf } from './linked.ts';
import { agentMemory, INDEX_MAX_CHARS, INDEX_MAX_LINES, teamMemory } from './memoryIndex.ts';
import { expandHome } from './paths.ts';

const LESSONS_TOPIC = 'session-lessons.md';
const FILE_LIMIT = 250_000;
export type StoredReviewTarget = SessionLessonTarget & {
  id: string;
  root: string;
  ownerId: string;
  revisions: (string | null)[];
};

const digest = (s: string | null) => s === null ? null : createHash('sha256').update(s).digest('hex');
const inside = (root: string, path: string) => {
  const rel = relative(root, path);
  return !!rel && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
};

function statOrMissing(path: string) {
  try { return lstatSync(path); }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; return null; }
}

/** A proposed destination is derived from app records. Reject links or swapped path components before each write. */
function checkedFile(root: string, file: string) {
  if (realpathSync(root) !== root || !inside(root, file)) throw new Error('The lesson’s destination is outside its approved folder.');
  let part = root;
  const pieces = relative(root, file).split(sep);
  for (const [i, piece] of pieces.entries()) {
    part = join(part, piece);
    const st = statOrMissing(part);
    if (!st) continue;
    const last = i === pieces.length - 1;
    if (last ? !st.isFile() || st.nlink !== 1 || st.size > FILE_LIMIT : !st.isDirectory()) {
      throw new Error('The lesson destination changed or is not a regular file.');
    }
  }
  return statOrMissing(file);
}

function existing(root: string, file: string): string | null {
  return checkedFile(root, file) ? readFileSync(file, 'utf8') : null;
}

function agentTargets(db: Db, agent: Agent): Array<Omit<StoredReviewTarget, 'revisions'>> {
  let root = realpathSync(db.agents.dir);
  let instructions = join(root, agent.id, 'AGENT.md');
  let memoryFolder = join(root, agent.id);
  if (agent.source) {
    try {
      const source = expandHome(agent.source);
      instructions = realpathSync(source);
      const repo = agentRepoOf(source);
      if (!repo) return [];
      root = realpathSync(repo);
      if (!inside(join(root, 'agents'), instructions)) return [];
      memoryFolder = join(root, 'agent-memory', basename(source, '.md'));
    } catch { return []; }
  }
  const memory = agentMemory(memoryFolder);
  return [
    { id: `agent_notes:${agent.id}`, ownerId: agent.id, kind: 'agent_notes', label: `${agent.name}’s notes`, root,
      files: [join(memory.dir, memory.topics, LESSONS_TOPIC), join(memory.dir, memory.index)] },
    { id: `agent_instructions:${agent.id}`, ownerId: agent.id, kind: 'agent_instructions', label: `${agent.name}’s instructions`, root, files: [instructions] },
  ];
}

export function collectReviewTargets(db: Db, dataDir: string, conv: ConversationWithMembers, agents: Agent[]) {
  const raw = agents.flatMap((agent) => agentTargets(db, agent));
  if (conv.kind === 'group' && conv.workspaceId) {
    const root = realpathSync(dataDir);
    const memory = teamMemory(root, conv.workspaceId);
    raw.push({ id: `team_notes:${conv.workspaceId}`, ownerId: conv.workspaceId, kind: 'team_notes', label: 'Project team notes', root,
      files: [join(memory.dir, memory.topics, LESSONS_TOPIC), join(memory.dir, memory.index)] });
  }
  return raw.flatMap((target) => {
    try {
      const contents = target.files.map((file) => existing(target.root, file));
      if (target.kind === 'agent_instructions' && contents[0] === null) return [];
      return [{ target: { ...target, revisions: contents.map(digest) }, contents }];
    } catch { return []; }
  });
}

export function sameReviewTarget(left: StoredReviewTarget, right: StoredReviewTarget): boolean {
  return left.root === right.root && left.ownerId === right.ownerId && left.kind === right.kind
    && left.files.length === right.files.length && left.files.every((file, i) => file === right.files[i]);
}

const appendLines = (base: string | null, lines: string[], heading: string) => {
  const fresh = [...new Set(lines)].filter((line) => !base?.split(/\r?\n/).includes(line));
  if (!fresh.length) return base ?? '';
  const prefix = base?.trim() ? base + (base.endsWith('\n\n') ? '' : base.endsWith('\n') ? '\n' : '\n\n') : heading;
  return prefix + fresh.join('\n') + '\n';
};

/** Compute and validate every approved edit before applying any. Existing files are compare-and-append, not overwritten
 *  with model-provided content. An exact line already present also makes retry safe after an interrupted write. */
export function saveReviewLessons(selected: { lesson: SessionLesson; target: StoredReviewTarget }[]): boolean {
  const files = new Map<string, { root: string; hash: string | null; lines: string[]; heading: string; index?: boolean }>();
  const plan = (target: StoredReviewTarget, at: number, line: string, heading: string, index = false) => {
    const file = target.files[at];
    const current = files.get(file);
    if (current) current.lines.push(line);
    else files.set(file, { root: target.root, hash: target.revisions[at], lines: [line], heading, index });
  };
  for (const { lesson, target } of selected) {
    plan(target, 0, `- ${lesson.text}`, '# Session review lessons\n\n');
    if (target.kind === 'agent_instructions') continue;
    const folder = target.kind === 'team_notes' ? 'topics' : 'memory';
    plan(target, 1, `- [Session review lessons](${folder}/${LESSONS_TOPIC}) — Approved lessons from past work.`,
      target.kind === 'team_notes' ? '# Team notes\n\n' : '# Memory\n\n', true);
  }
  const writes = [...files.entries()].flatMap(([file, edit]) => {
    const base = existing(edit.root, file);
    const text = appendLines(base, edit.lines, edit.heading);
    if (text === base) return [];
    if (edit.hash !== digest(base)) throw new Error('A destination changed since the review. No further lessons were saved.');
    if (Buffer.byteLength(text) > FILE_LIMIT || (edit.index && (text.length > INDEX_MAX_CHARS || text.split('\n').filter((line) => line.trim()).length > INDEX_MAX_LINES))) {
      throw new Error('A notes file is full. Make room in the notes before saving this lesson.');
    }
    return [{ file, root: edit.root, base, text }];
  });
  for (const { file, root, base, text } of writes) {
    if (existing(root, file) !== base) throw new Error('A destination changed while the lesson was being saved.');
    mkdirSync(dirname(file), { recursive: true });
    const mode = checkedFile(root, file)?.mode ?? 0o600;
    const temp = join(dirname(file), `.session-lesson-${randomUUID()}.tmp`);
    try {
      writeFileSync(temp, text, { flag: 'wx', mode });
      renameSync(temp, file);
    } finally { rmSync(temp, { force: true }); }
  }
  return writes.length > 0;
}
