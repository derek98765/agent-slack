import { ASSISTANT_ID, type Agent, type ConversationWithMembers } from 'shared';

export interface MemberMatch { agent: Agent; added: boolean }

/** The Members modal's search: every agent whose name or description matches, in or out of the channel (never the
 *  Assistant: it posts for you instead of joining). Ones not added yet come first, since those have an Add button. */
export function searchAgents(all: Agent[], conv: ConversationWithMembers, query: string): MemberMatch[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return all
    .filter((a) => a.id !== ASSISTANT_ID && (a.name.toLowerCase().includes(q) || (a.description ?? '').toLowerCase().includes(q)))
    .map((agent) => ({ agent, added: conv.members.some((m) => m.id === agent.id) }))
    .sort((x, y) => Number(x.added) - Number(y.added));
}
