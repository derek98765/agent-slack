import type { ConversationWithMembers } from 'shared';

const newest = (c: ConversationWithMembers) => c.lastMessageAt ?? c.createdAt;
const byNewest = (a: ConversationWithMembers, b: ConversationWithMembers) => newest(b).localeCompare(newest(a));

/** A project's channels in sidebar order: #general first, then the busy ones (one that needs you, or where an agent is
 *  working), then the rest, each by newest message. */
export function orderProjectChannels(channels: ConversationWithMembers[], busy: (c: ConversationWithMembers) => boolean): ConversationWithMembers[] {
  const main = channels.filter((c) => c.isMain);
  const rest = channels.filter((c) => !c.isMain);
  return [...main, ...rest.filter(busy).sort(byNewest), ...rest.filter((c) => !busy(c)).sort(byNewest)];
}
