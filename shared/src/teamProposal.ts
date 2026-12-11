import type { Message, MessageBlock } from './index.ts';

export type TeamProposalBlock = Extract<MessageBlock, { type: 'team_proposal' }>;
type TeamDecision = Extract<MessageBlock, { type: 'team_decision' }>;

/** Only the newest proposal is actionable. Opening the work channel consumes it. */
export function currentTeamProposal(messages: readonly Message[]) {
  let current: { id: string; proposal: TeamProposalBlock; decision?: TeamDecision; opened: boolean } | null = null;
  for (const message of messages) for (const block of message.blocks) {
    if (block.type === 'team_proposal') current = { id: message.id, proposal: block, opened: false };
    else if (current && block.type === 'team_decision' && block.proposalId === current.id) current.decision = block;
    else if (current && block.type === 'work_link' && block.teamProposalId === current.id) current.opened = true;
  }
  return current;
}
