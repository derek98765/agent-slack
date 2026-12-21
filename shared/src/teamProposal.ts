import type { Message, MessageBlock } from './index.ts';
import type { TeamAddition } from './taskOffers.ts';

/** One agent on the team card. `add`: choosing it adds someone to the team first; a new agent's `id` is `new:<template>`
 *  until then. `skills`: what the agent could do when it was suggested. */
export interface TeamProposalAgent { id: string; name: string; reason: string; add?: TeamAddition; skills?: string[] }

export type TeamProposalBlock = Extract<MessageBlock, { type: 'team_proposal' }>;
type TeamDecision = Extract<MessageBlock, { type: 'team_decision' }>;

/** Only the newest proposal is actionable. Opening the work channel consumes it, and so does starting a suggested task
 *  (stage 52) while it is there, whichever card came first. */
export function currentTeamProposal(messages: readonly Message[]) {
  let current: { id: string; proposal: TeamProposalBlock; decision?: TeamDecision; opened: boolean } | null = null;
  let since = '';
  const started: string[] = [];
  for (const message of messages) for (const block of message.blocks) {
    if (block.type === 'team_proposal') { current = { id: message.id, proposal: block, opened: false }; since = message.createdAt; }
    else if (current && block.type === 'team_decision' && block.proposalId === current.id) current.decision = block;
    else if (current && block.type === 'work_link' && block.teamProposalId === current.id) current.opened = true;
    else if (block.type === 'task_offer' && block.status === 'started' && block.decidedAt) started.push(block.decidedAt);
  }
  if (current && started.some((at) => at > since)) current.opened = true;
  return current;
}
