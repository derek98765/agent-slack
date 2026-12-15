import { existsSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import {
  mentionedProject, projectHint, projectOfferOf, projectOfferOutcome, projectOfferQuestion, tildePath,
  type ConversationWithMembers, type Message, type ProjectOfferBlock, type ProjectOfferStatus, type Workspace,
} from 'shared';
import { ensureMainChannel } from './channels.ts';
import type { Db } from './db.ts';
import type { EventBus } from './events.ts';

/** Stage 47: a DM has a sticky project, the one it last moved to (null: No project, its own scratch folder). It moves with
 *  the chip above the message box or a `#project` mention, always between turns, since an engine can't change folder
 *  in the middle of one. Each move is a system note in the chat. */

/** "Moved to opstack": the note a move leaves in the chat. */
export const moveNoteText = (name: string | null) => `Moved to ${name ?? 'No project'}`;

/** Moves a DM to `workspaceId` (null: No project) and says so in the chat. Nothing happens when it is already there.
 *  A turn already running keeps the project it started in (its scope is pinned); the next one runs in the new one. */
export async function moveDmProject(db: Db, bus: EventBus, conv: ConversationWithMembers, workspaceId: string | null): Promise<ConversationWithMembers> {
  if (conv.kind !== 'direct') throw new Error('only a direct chat moves between projects; a channel stays in its own');
  const ws = workspaceId ? await db.getWorkspace(workspaceId) : null;
  if (workspaceId && !ws) throw new Error('that project no longer exists');
  if ((conv.workspaceId ?? null) === workspaceId) return conv;
  await db.updateConversation(conv.id, { workspaceId });
  const text = moveNoteText(ws?.name ?? null);
  const note = await db.insertMessage({ conversationId: conv.id, sender: 'system', text, blocks: [{ type: 'text', text }, { type: 'moved', workspaceId }] });
  const updated = (await db.getConversation(conv.id))!;
  bus.emit({ type: 'conversation.changed', conversation: updated });
  bus.emit({ type: 'message.created', message: note });
  return updated;
}

/** The project a message names with `#`: shared with the web, which checks its folder before sending. */
export { mentionedProject };

/** Before stage 47 a DM could work directly in any folder on one laptop (conversation_paths). Each such folder becomes
 *  the DM's project: the project with that folder, created when there is none. Runs at start on each laptop, since the
 *  folders are that laptop's. An override whose folder is gone is dropped and the DM keeps its project. */
export async function convertFolderOverrides(db: Db, bus: EventBus): Promise<number> {
  let moved = 0;
  for (const { conversationId, path } of await db.folderOverrides()) {
    const conv = await db.getConversation(conversationId);
    if (conv?.kind === 'direct' && existsSync(path)) {
      let ws = (await db.listWorkspaces()).find((w) => w.path !== null && resolve(w.path) === resolve(path));
      if (!ws) {
        ws = await db.createWorkspace({ name: basename(path) || path, path: resolve(path) });
        await ensureMainChannel(db, ws);
      }
      await moveDmProject(db, bus, conv, ws.id);
      moved += 1;
    }
    await db.dropFolderOverride(conversationId);
  }
  return moved;
}

// ---- a project named in plain words or a folder path (no `#`)

const isDir = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const within = (p: string, root: string) => p === root || p.startsWith(root.endsWith(sep) ? root : root + sep);

/** The folder a path outside every project would be added as: the git repo it is in (up to the home folder), else the
 *  folder itself, or a file's folder. Null when it doesn't exist, or is the home folder, one above it, the app's own
 *  data (scratch folders, worktrees), or a folder holding other projects. */
export function projectFolderFor(path: string, opts: { home: string; dataDir: string; projects: string[] }): string | null {
  if (!existsSync(path)) return null;
  let dir = isDir(path) ? resolve(path) : dirname(resolve(path));
  for (let d = dir; d !== dirname(d) && d !== opts.home; d = dirname(d)) {
    if (existsSync(join(d, '.git'))) { dir = d; break; }
  }
  if (dir === dirname(dir) || within(opts.home, dir) || within(dir, resolve(opts.dataDir))) return null;
  if (opts.projects.some((p) => within(resolve(p), dir))) return null;
  return dir;
}

/** What to do before a DM message's turn when it names no `#project`: move now, ask first (the turn waits on the card),
 *  or nothing. Only a DM in No project is read this way, so a chat already in a project never moves on a passing
 *  mention; a Mind has no folder. A project whose folder is missing or not set on this laptop is asked about, not
 *  moved to: the web fixes the folder first when the user says yes. A path in a worktree counts as its project. */
export async function inferDmProject(db: Db, conv: ConversationWithMembers, words: string, opts: { home: string; dataDir: string }):
  Promise<{ move: Workspace } | { ask: Omit<ProjectOfferBlock, 'type' | 'sourceMessageId' | 'status'> } | null> {
  if (conv.kind !== 'direct' || conv.workspaceId || !words || conv.members[0]?.engine === 'minds') return null;
  const projects = await db.listWorkspaces();
  const worktrees = projects.map((w) => ({ ...w, path: join(opts.dataDir, 'worktrees', w.id) }));
  const hint = projectHint(words, [...projects, ...worktrees], opts.home);
  if (!hint) return null;
  if (hint.kind === 'folder') {
    const folders = new Set(hint.paths.map((p) => projectFolderFor(p, { ...opts, projects: projects.flatMap((w) => (w.path ? [w.path] : [])) })).filter((f): f is string => !!f));
    if (folders.size !== 1) return null;
    const [path] = folders;
    const same = projects.find((w) => w.path && resolve(w.path) === path);
    if (same) return { move: same };
    return { ask: { workspaceId: null, path, name: basename(path) || path } };
  }
  const ws = projects.find((w) => w.id === hint.workspace.id)!;
  if (hint.kind === 'move' && ws.path && isDir(ws.path)) return { move: ws };
  const noFolder = !ws.path || !isDir(ws.path);
  return { ask: { workspaceId: ws.id, path: null, name: ws.name, ...(noFolder ? { noFolder } : {}) } };
}

/** Posts the "Add … as a project?" or "Move this chat to …?" card under the message it is about. */
export async function postProjectOffer(db: Db, bus: EventBus, conversationId: string, source: Message, offer: Omit<ProjectOfferBlock, 'type' | 'sourceMessageId' | 'status'>, home: string): Promise<Message> {
  const block: ProjectOfferBlock = { type: 'project_offer', sourceMessageId: source.id, status: 'open', ...offer };
  const text = projectOfferQuestion(block, block.path ? tildePath(block.path, home) : null);
  const message = await db.insertMessage({ conversationId, sender: 'system', text, blocks: [{ type: 'text', text }, block] });
  bus.emit({ type: 'message.created', message });
  return message;
}

/** Writes the offer's new status, only if it is still open. Null when someone answered first. */
export async function settleProjectOffer(db: Db, bus: EventBus, cur: Message, status: ProjectOfferStatus): Promise<Message | null> {
  const block = projectOfferOf(cur);
  if (!block || block.status !== 'open') return null;
  const next: ProjectOfferBlock = { ...block, status };
  const question = cur.blocks.find((b) => b.type === 'text');
  const text = `${question && 'text' in question ? question.text : cur.text}\n\n${projectOfferOutcome(next)}`;
  const message = await db.updateMessage(cur.id, { text, blocks: cur.blocks.map((b) => (b.type === 'project_offer' ? next : b)) }, cur.blocks);
  if (message) bus.emit({ type: 'message.updated', message });
  return message;
}

/** The DM's offers still waiting for an answer. */
export async function openProjectOffers(db: Db, conversationId: string): Promise<Message[]> {
  const rows = await db.sql.many<{ id: string }>(`SELECT id FROM messages WHERE conversation_id = $1 AND sender = 'system'
    AND blocks LIKE '%"type":"project_offer"%' AND blocks LIKE '%"status":"open"%' ORDER BY created_at`, [conversationId]);
  const out: Message[] = [];
  for (const { id } of rows) {
    const m = await db.getMessage(id);
    if (m && projectOfferOf(m)?.status === 'open') out.push(m);
  }
  return out;
}

/** Adds a folder as a project, with its main channel, like Add project does. */
export async function addProjectFolder(db: Db, bus: EventBus, path: string, name: string): Promise<Workspace> {
  const { ws, main } = await db.sql.tx(async () => {
    const ws = await db.createWorkspace({ name, path });
    return { ws, main: await ensureMainChannel(db, ws) };
  });
  bus.emit({ type: 'conversation.created', conversation: main });
  bus.emit({ type: 'workspaces.changed' });
  return ws;
}
