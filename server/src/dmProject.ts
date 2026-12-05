import { existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { mentionedProject, type ConversationWithMembers } from 'shared';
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
