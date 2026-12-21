import type { Agent } from 'shared';
import { useStore, type Panel, type View } from './store.ts';
import { useTasks } from './tasks.ts';

/** What a button on the welcome page or an empty state does: open a modal, go to a rail page, open a conversation, or
 *  open the new-task form. */
export type Action = { label: string } & ({ panel: NonNullable<Panel> } | { view: View } | { conversationId: string } | { newTask: true });

/** Does what the button says. */
export function runAction(a: Action): void {
  const s = useStore.getState();
  if ('panel' in a) s.openPanel(a.panel);
  else if ('view' in a) { useStore.setState({ agentPage: null }); s.setView(a.view); }
  else if ('conversationId' in a) void s.openConversation(a.conversationId);
  else { s.setView('task'); useTasks.getState().setOpen({ mode: 'new', status: 'backlog' }); }
}

/** Agents the user added: everyone but the admin. */
export const ownAgents = (agents: Agent[]) => agents.filter((a) => !a.admin);

export interface Hint { text: string; action: Action }

/** The sidebar's explanations, in place of greyed-out rows. Null where the section has something to show. */
export function sidebarHints(ctx: { ownAgentCount: number }): { agents: Hint | null } {
  return {
    agents: ctx.ownAgentCount === 0
      ? { text: 'Create agents from templates, or ask the Manager.', action: { label: 'Create agent', panel: { kind: 'new', tab: 'templates' } } }
      : null,
  };
}
