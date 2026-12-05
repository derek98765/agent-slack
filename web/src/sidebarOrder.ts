import type { ConversationWithMembers } from 'shared';

/** How many of a project's channels an open group shows before "Show more" (stage 47). */
export const SHOWN_CHANNELS = 5;

const newest = (c: ConversationWithMembers) => c.lastMessageAt ?? c.createdAt;
const byNewest = (a: ConversationWithMembers, b: ConversationWithMembers) => newest(b).localeCompare(newest(a));

/** A project's channels in sidebar order: #general first, then the busy ones (one that needs you, or where an agent is
 *  working), then the rest, each by newest message. */
export function orderProjectChannels(channels: ConversationWithMembers[], busy: (c: ConversationWithMembers) => boolean): ConversationWithMembers[] {
  const main = channels.filter((c) => c.isMain);
  const rest = channels.filter((c) => !c.isMain);
  return [...main, ...rest.filter(busy).sort(byNewest), ...rest.filter((c) => !busy(c)).sort(byNewest)];
}

/** The rows an open group shows: the first SHOWN_CHANNELS, plus any past them that must stay in view (a busy one, the
 *  open one), so the group may show 6 or 7. `hidden` is how many "Show more" reveals. */
export function shownChannels(ordered: ConversationWithMembers[], keep: (c: ConversationWithMembers) => boolean, expanded: boolean): { shown: ConversationWithMembers[]; hidden: number } {
  if (expanded) return { shown: ordered, hidden: 0 };
  const shown = ordered.filter((c, i) => i < SHOWN_CHANNELS || keep(c));
  return { shown, hidden: ordered.length - shown.length };
}
