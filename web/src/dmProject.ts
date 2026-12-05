import { movedTo, type ConversationWithMembers, type Message, type WorkspaceInfo } from 'shared';
import type { MenuSpec } from './menu.tsx';
import { resolveMissingFolder } from './menus.ts';
import { useStore } from './store.ts';

/** Stage 47: a DM has a sticky project, shown and changed with the chip above its message box or a `#project` mention.
 *  "No project" is the DM's own scratch folder. The server moves it and posts the "Moved to …" note. */

/** A project whose folder is missing on this laptop is fixed first, with the same prompt as the banner. False: don't
 *  move (the prompt was cancelled, or the project removed). */
export async function fixFolderBeforeMove(ws: WorkspaceInfo): Promise<boolean> {
  return !ws.missing || resolveMissingFolder(ws);
}

/** Moves the DM to `ws` (null: No project). */
export async function moveDm(conv: Pick<ConversationWithMembers, 'id' | 'workspaceId'>, ws: WorkspaceInfo | null): Promise<void> {
  if ((conv.workspaceId ?? null) === (ws?.id ?? null)) return;
  if (ws && !(await fixFolderBeforeMove(ws))) return;
  await useStore.getState().moveDm(conv.id, ws?.id ?? null);
}

/** The chip's menu: every project (a check on the DM's), No project last, then Add project…, which creates one with its
 *  folder picker and moves the DM into it. */
export function projectMenu(conv: Pick<ConversationWithMembers, 'id' | 'workspaceId'>): MenuSpec {
  const { workspaces, openPanel, leaveEditor } = useStore.getState();
  return [
    ...workspaces.map((ws) => ({
      icon: 'folder', label: ws.name, checked: conv.workspaceId === ws.id,
      hint: ws.missing ? 'Folder missing on this laptop' : ws.path === null ? 'No folder on this laptop yet' : undefined,
      onSelect: () => moveDm(conv, ws),
    })),
    { icon: 'folder', label: 'No project', checked: conv.workspaceId === null, hint: 'Its own empty scratch folder, no repo', onSelect: () => moveDm(conv, null) },
    'sep',
    { icon: 'plus', label: 'Add project…', onSelect: () => leaveEditor(() => openPanel({ kind: 'addWorkspace', moveDm: conv.id })) },
  ];
}

/** The project each agent reply in a DM ran in, by message id: the last "Moved to …" note before it (null: No project).
 *  Replies before the DM's first move aren't in the map: where they ran isn't recorded. */
export function replyProjects(list: Message[]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  let here: string | null | undefined;
  for (const m of list) {
    const moved = movedTo(m);
    if (moved !== undefined) here = moved;
    else if (m.sender === 'agent' && here !== undefined) out.set(m.id, here);
  }
  return out;
}
