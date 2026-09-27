import { create } from 'zustand';
import { ASSISTANT_ID, ENGINES, PM_ID, type Agent, type ConversationWithMembers, type OnboardingState, type TipKind } from 'shared';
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

export interface Step { id: keyof OnboardingState['steps']; title: string; text: string; done: boolean; action: Action | null }

/** The Getting started checklist, in order. Buttons follow what exists: no workspace yet means "Add workspace first". */
export function checklistSteps(state: OnboardingState, ctx: { hasWorkspace: boolean; firstChannelId: string | null }): Step[] {
  const s = state.steps;
  return [
    { id: 'workspace', title: 'Add a workspace', text: 'A project folder your agents work in.', done: s.workspace,
      action: { label: 'Add workspace', panel: { kind: 'addWorkspace' } } },
    { id: 'agents', title: 'Meet your agents', text: 'See who is on your team, and add more from templates.', done: s.agents,
      action: { label: 'Open Agents', view: 'agents' } },
    { id: 'channel', title: 'Start a channel', text: 'A team of agents on one project, with the PM handing out the work.', done: s.channel,
      action: ctx.hasWorkspace ? { label: 'Add channel', panel: { kind: 'newChannel' } } : { label: 'Add workspace first', panel: { kind: 'addWorkspace' } } },
    { id: 'request', title: 'Send your first request', text: 'Say what you need in a channel.', done: s.request,
      action: ctx.firstChannelId ? { label: 'Open a channel', conversationId: ctx.firstChannelId } : null },
  ];
}

/** Every step done, or the user dismissed the list: the welcome page is a short home instead. */
export const onboardingOver = (state: OnboardingState) => state.dismissed || Object.values(state.steps).every(Boolean);

/** Agents the user added: everyone but the Assistant and the PM. */
export const ownAgents = (agents: Agent[]) => agents.filter((a) => a.id !== ASSISTANT_ID && a.id !== PM_ID);

export interface Hint { text: string; action: Action }

/** The sidebar's explanations, in place of greyed-out rows. Null where the section has something to show. */
export function sidebarHints(ctx: { hasWorkspace: boolean; channelCount: number; ownAgentCount: number }): { channels: Hint | null; agents: Hint | null } {
  return {
    channels: !ctx.hasWorkspace
      ? { text: 'Workspaces are project folders. Add one to create channels.', action: { label: 'Add workspace', panel: { kind: 'addWorkspace' } } }
      : ctx.channelCount === 0
        ? { text: 'Channels are where a team of agents works on this project.', action: { label: 'Add channel', panel: { kind: 'newChannel' } } }
        : null,
    agents: ctx.ownAgentCount === 0
      ? { text: 'Add agents from templates, or ask the Assistant.', action: { label: 'Browse templates', view: 'agents' } }
      : null,
  };
}

/** The empty task board: what it's for and where tasks come from. */
export function taskBoardHint(ctx: { firstChannelId: string | null }): { title: string; text: string; actions: Action[] } {
  return {
    title: 'No tasks yet',
    text: 'Tasks come from the PM when you ask for work in a channel. You can add one yourself too.',
    actions: [
      { label: 'New task', newTask: true },
      ...(ctx.firstChannelId ? [{ label: 'Go to a channel', conversationId: ctx.firstChannelId }] : []),
    ],
  };
}

export const TIP_TEXT: Record<TipKind, string> = {
  channel: 'Say what you need and the PM assigns it. @mention an agent to talk to just it. Switch to Discuss to hear every agent\'s view.',
  dm: 'This agent works in {folder}. It asks before running risky commands.',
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
  if (agent && agent.id !== ASSISTANT_ID && ENGINES[agent.engine].approvals && !seen.includes('dm')) return 'dm';
  return null;
}

interface OnboardingStore {
  state: OnboardingState | null;
  /** The tip kinds already shown (synced as the `tips_seen` setting); null until loaded. */
  tipsSeen: TipKind[] | null;
  /** Tips on screen now, by the conversation they showed in: they stay there until closed. */
  tipOpen: Partial<Record<TipKind, string>>;
  load: () => Promise<void>;
  /** Re-reads the checklist (after something that may tick a step). */
  refresh: () => Promise<void>;
  setDismissed: (dismissed: boolean) => Promise<void>;
  agentsPageSeen: () => void;
  /** A tip appeared in a conversation: it counts as seen from now on. */
  showTip: (kind: TipKind, conversationId: string) => void;
  closeTip: (kind: TipKind) => void;
  showTipsAgain: () => Promise<void>;
}

export const useOnboarding = create<OnboardingStore>((set, get) => ({
  state: null,
  tipsSeen: null,
  tipOpen: {},
  load: async () => {
    const [state, settings] = await Promise.all([api.onboarding(), api.settings()]);
    set({ state, tipsSeen: settings.tipsSeen });
  },
  refresh: async () => { try { set({ state: await api.onboarding() }); } catch { /* the list shows what it had */ } },
  setDismissed: async (dismissed) => set({ state: await api.updateOnboarding({ dismissed }) }),
  agentsPageSeen: () => {
    if (get().state?.steps.agents) return;
    api.updateOnboarding({ agentsPageSeen: true }).then((state) => set({ state })).catch(() => { /* ticks on the next message instead */ });
  },
  showTip: (kind, conversationId) => {
    if (get().tipOpen[kind] === conversationId) return;
    set((s) => ({ tipOpen: { ...s.tipOpen, [kind]: conversationId }, tipsSeen: [...new Set([...(s.tipsSeen ?? []), kind])] }));
    api.tipSeen(kind).catch(() => { /* shown again next time, at worst */ });
  },
  closeTip: (kind) => set((s) => { const { [kind]: _drop, ...tipOpen } = s.tipOpen; return { tipOpen }; }),
  showTipsAgain: async () => { await api.tipSeen(null); set({ tipsSeen: [], tipOpen: {} }); },
}));
