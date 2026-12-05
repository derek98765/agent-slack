import type { WorkspaceInfo } from 'shared';

const KEY = 'agent-chat.lastChannelProject';

/** The project a new channel starts in (stage 47): the one whose + opened the form, else the last one a channel was
 *  created in (remembered in this browser), else the first. Null without projects. */
export function projectToStart(workspaces: Pick<WorkspaceInfo, 'id'>[], from?: string | null): string | null {
  const has = (id: string | null | undefined): id is string => !!id && workspaces.some((w) => w.id === id);
  let last: string | null = null;
  try { last = localStorage.getItem(KEY); } catch { /* not remembered */ }
  return has(from) ? from : has(last) ? last : workspaces[0]?.id ?? null;
}

/** A channel was created in this project: the next new channel starts there. */
export function rememberProject(id: string): void {
  try { localStorage.setItem(KEY, id); } catch { /* starts in the first project next time */ }
}
