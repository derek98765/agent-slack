import { create } from 'zustand';
import { ENGINES, type Agent, type ConversationWithMembers, type TipKind } from 'shared';
import { api } from './api.ts';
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

export const TIP_TEXT: Record<TipKind, string> = {
  tasks: 'Open a task to see its channel, add details or change its status. Move it to In progress when it is ready for work.',
  skills: 'Skills give this agent instructions for a specific kind of work. Add a folder containing a SKILL.md to make it available.',
  memory: 'Agents can save useful notes between conversations. Open the agent settings to review or edit its memory.',
  channel: 'Say what you need and the Manager assigns it. @mention an agent to talk to just it. Switch to Discuss to hear every agent\'s view.',
  dm: 'This agent works in {folder}. It asks before running risky commands.',
  start_task: "Start it as a task and we can keep planning here while it runs. If I do it here, this chat has to wait until I'm done.",
  add_todo: 'Got multiple items to work on? Add them to your TODO so your team builds them all in one go.',
  approval: 'Allow runs it this once. Always allow runs it and stops asking for this kind of action. Deny stops it, and the agent is told you said no.',
};

/** Which tip to show above the message box, if any. A tip already shown in this conversation (`open`) stays until it's
 *  closed; otherwise a kind not seen yet shows when its moment comes: an approval card waiting, a channel, or a DM with
 *  a Claude agent other than the Assistant. */
export function tipFor(ctx: {
  conv: Pick<ConversationWithMembers, 'id' | 'kind' | 'members'>; hasApproval: boolean;
  seen: readonly TipKind[] | null; open: Partial<Record<TipKind, string>>;
}): TipKind | null {
  const { conv, hasApproval, seen, open } = ctx;
  const openHere = (['approval', 'channel', 'dm'] as const).find((k) => open[k] === conv.id);
  if (openHere) return openHere;
  if (!seen) return null; // not loaded yet
  const agent = conv.kind === 'direct' ? conv.members[0] : undefined;
  if (hasApproval && !seen.includes('approval')) return 'approval';
  if (conv.kind === 'group' && !seen.includes('channel')) return 'channel';
  if (agent && !agent.admin && ENGINES[agent.engine].approvals && !seen.includes('dm')) return 'dm';
  return null;
}

interface OnboardingStore {
  /** The tip kinds already shown (synced as the `tips_seen` setting); null until loaded. */
  tipsSeen: TipKind[] | null;
  /** Tips on screen now, by the conversation they showed in: they stay there until closed. */
  tipOpen: Partial<Record<TipKind, string>>;
  load: () => Promise<void>;
  /** A tip appeared in a conversation: it counts as seen from now on. */
  showTip: (kind: TipKind, conversationId: string) => void;
  closeTip: (kind: TipKind) => void;
  /** The server counted the tip as seen (starting a task does): this tab stops showing it too. */
  tipUsed: (kind: TipKind) => void;
  showTipsAgain: () => Promise<void>;
}

export const useOnboarding = create<OnboardingStore>((set, get) => ({
  tipsSeen: null,
  tipOpen: {},
  load: async () => set({ tipsSeen: (await api.settings()).tipsSeen }),
  showTip: (kind, conversationId) => {
    if (get().tipOpen[kind] === conversationId) return;
    set((s) => ({ tipOpen: { ...s.tipOpen, [kind]: conversationId }, tipsSeen: [...new Set([...(s.tipsSeen ?? []), kind])] }));
    api.tipSeen(kind).catch(() => { /* shown again next time, at worst */ });
  },
  closeTip: (kind) => set((s) => { const { [kind]: _drop, ...tipOpen } = s.tipOpen; return { tipOpen }; }),
  tipUsed: (kind) => set((s) => ({ tipsSeen: [...new Set([...(s.tipsSeen ?? []), kind])] })),
  showTipsAgain: async () => { await api.tipSeen(null); set({ tipsSeen: [], tipOpen: {} }); },
}));
