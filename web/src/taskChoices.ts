import { PORTRAIT_AVATAR, type Agent, type ConversationWithMembers, type TaskOfferBlock, type TeamAddition } from 'shared';
import { startingPortrait } from './portraits.ts';

/** One button on a DM's suggested task: one of the Manager's rosters, or a place an agent can do it. */
export type Choice =
  | { kind: 'option'; index: number; label: string; reason?: string; agentIds: string[]; adds?: TeamAddition[]; recommended: boolean }
  | { kind: 'channel' | 'here'; label: string; note: string; recommended: boolean };

const CHANNEL = { kind: 'channel', label: 'Work in a channel', note: 'Runs on its own branch in a new channel. This chat stays free, and the result is posted back here.' } as const;
const HERE = { kind: 'here', label: 'Do it here', note: "I do it in this chat, now. Quick to follow, but this chat is busy until I'm done." } as const;

/** The mark on someone a card would add: "New", or "Adds 2 skills" on an agent they already have. */
export const additionMark = (a: TeamAddition): string => {
  const n = a.skills?.length ?? 0;
  return a.agentId ? `Adds ${n} skill${n === 1 ? '' : 's'}` : 'New';
};

/** A new agent's face before it is made: its template's portrait, as it will have. */
export const newAgentFace = (a: TeamAddition): Pick<Agent, 'id' | 'name' | 'avatar' | 'portrait' | 'updatedAt'> =>
  ({ id: `new:${a.templateId}`, name: a.name, avatar: PORTRAIT_AVATAR, portrait: startingPortrait(a.templateId), updatedAt: '' });

/** The ways to work on a task suggested in a DM, the recommended one first. null: not a DM card, keep today's buttons. */
export function workChoices(block: TaskOfferBlock, conv: Pick<ConversationWithMembers, 'kind' | 'members'>): Choice[] | null {
  if (conv.kind !== 'direct') return null;
  if (conv.members[0]?.admin) {
    // An old card, or one whose names were all dropped: the Manager picks the team in the new channel.
    if (!block.options?.length) return [{ kind: 'channel', label: 'Start as task', note: 'Opens a new channel. The Manager picks the team there.', recommended: true }];
    return block.options.map((o, i) => ({ kind: 'option', index: i, label: o.label, reason: o.reason, agentIds: o.agentIds, ...(o.adds?.length ? { adds: o.adds } : {}), recommended: i === 0 }));
  }
  return block.pick === 'here'
    ? [{ ...HERE, recommended: true }, { ...CHANNEL, recommended: false }]
    : [{ ...CHANNEL, recommended: true }, { ...HERE, recommended: false }];
}
