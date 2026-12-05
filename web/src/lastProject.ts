import type { WorkspaceInfo } from 'shared';

/** What is being created: a channel (Create channel, Use team) or a task (New task). Each remembers its own last project. */
type Kind = 'channel' | 'task';
const KEYS: Record<Kind, string> = { channel: 'agent-chat.lastChannelProject', task: 'agent-chat.lastTaskProject' };

/** The project a new channel or task starts in (stage 47): the one given (the + that opened the form, or the Tasks
 *  filter), else the last one used for that kind (remembered in this browser), else the first. Null without projects. */
export function projectToStart(workspaces: Pick<WorkspaceInfo, 'id'>[], from?: string | null, kind: Kind = 'channel'): string | null {
  const has = (id: string | null | undefined): id is string => !!id && workspaces.some((w) => w.id === id);
  let last: string | null = null;
  try { last = localStorage.getItem(KEYS[kind]); } catch { /* not remembered */ }
  return has(from) ? from : has(last) ? last : workspaces[0]?.id ?? null;
}

/** A channel or task was created in this project: the next one starts there. */
export function rememberProject(id: string, kind: Kind = 'channel'): void {
  try { localStorage.setItem(KEYS[kind], id); } catch { /* starts in the first project next time */ }
}
