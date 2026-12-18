import { movedTo, ranIn, type ConversationWithMembers, type Message, type WorkspaceInfo } from 'shared';
import { chooseWorkspaceFolder } from './components/LaptopBanners.tsx';
import { tell } from './dialog.tsx';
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

/** Makes sure a project's folder is on this laptop before a chat moves or a task starts there. The projects are reloaded
 *  first, so a folder moved since the page loaded gets the missing-folder prompt; one never set here asks where it is.
 *  False: cancelled. */
export async function ensureProjectFolder(workspaceId: string): Promise<boolean> {
  await refreshProjects();
  const ws = useStore.getState().workspaces.find((w) => w.id === workspaceId);
  if (!ws) return true; // the server says it's gone
  if (ws.missing) return fixFolderBeforeMove(ws);
  if (ws.path !== null) return true;
  try { return await chooseWorkspaceFolder(ws); }
  catch (e) { await tell(e instanceof Error ? e.message : String(e), "Couldn't use that folder"); return false; }
}

/** Selecting an unavailable project reconnects its folder before changing the DM's project. */
async function selectDmProject(conv: Pick<ConversationWithMembers, 'id' | 'workspaceId'>, ws: WorkspaceInfo | null): Promise<void> {
  const needsFolder = ws && (ws.missing || ws.path === null);
  if (needsFolder && !(await chooseWorkspaceFolder(ws))) return;

  const store = useStore.getState();
  if ((conv.workspaceId ?? null) !== (ws?.id ?? null)) {
    await store.moveDm(conv.id, ws?.id ?? null);
  } else if (needsFolder) {
    await store.loadTarget(conv.id);
  }
}

/** The chip's menu: every project (a check on the DM's), No project last, then Add project…, which creates one with its
 *  folder picker and moves the DM into it. */
export function projectMenu(conv: Pick<ConversationWithMembers, 'id' | 'workspaceId'>): MenuSpec {
  const { workspaces, openPanel, leaveEditor } = useStore.getState();
  return [
    ...workspaces.map((ws) => {
      const needsFolder = ws.missing || ws.path === null;
      return {
        icon: 'folder', label: ws.name, checked: conv.workspaceId === ws.id,
        hint: needsFolder ? 'Missing folder' : undefined,
        warningHint: needsFolder,
        actionLabel: needsFolder ? 'Update' : undefined,
        onSelect: () => selectDmProject(conv, ws),
      };
    }),
    { icon: 'folder', label: 'No project', checked: conv.workspaceId === null, hint: 'Its own empty scratch folder, outside every project', onSelect: () => selectDmProject(conv, null) },
    'sep',
    { icon: 'plus', label: 'Add project…', onSelect: () => leaveEditor(() => openPanel({ kind: 'addWorkspace', moveDm: conv.id })) },
  ];
}

/** The project each agent reply in a DM ran in, by message id (null: No project), once the DM has moved at all: before
 *  that every reply is in the one project the chip shows. A reply records where its turn ran (`ran_in`), which a move
 *  during the turn doesn't change. An older reply without it gets the last "Moved to …" note before it, and none
 *  before the first note. */
export function replyProjects(list: Message[]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  if (!list.some((m) => movedTo(m) !== undefined)) return out;
  let here: string | null | undefined;
  for (const m of list) {
    const moved = movedTo(m);
    if (moved !== undefined) { here = moved; continue; }
    if (m.sender !== 'agent') continue;
    const ran = ranIn(m);
    if (ran !== undefined) out.set(m.id, ran);
    else if (here !== undefined) out.set(m.id, here);
  }
  return out;
}

/** Reloads the projects, so a folder moved or deleted since shows as missing (the chip's menu, the `#` list, sending). */
export function refreshProjects(): Promise<void> {
  return useStore.getState().loadWorkspaces().catch(() => { /* the list stays as it was */ });
}
