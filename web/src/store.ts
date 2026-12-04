import { create } from 'zustand';
import { positionAt, sidebarColumn, sidebarColumnOf, type AgentTemplate, type Approval, type ConversationWithMembers, type Message, type MessageBlock, type PlanReply, type QuestionReply, type Reaction, type RunTarget, type SearchHit, type ServerEvent, type SyncStatus, type UnreadCounts, type UserProfile, type WorkspaceInfo } from 'shared';
import { useActivity, waitingByConversation } from './activity.ts';
import { api, BusyError, type ArchiveResult, type ChannelKind, type Decision, type LimitsBody } from './api.ts';
import { useTasks } from './tasks.ts';
import { useHome } from './home.ts';
import { onboardingOver, useOnboarding } from './onboarding.ts';
import { ask } from './dialog.tsx';

export interface LiveTurn {
  turnId: string;
  conversationId: string;
  agentId: string;
  blocks: MessageBlock[]; // finalized blocks so far
  liveText: string; // streaming text not yet finalized into a block; only its finished paragraphs are shown (format.ts)
  startedAt?: string; // ISO; the live row's time and its place among the messages (format.ts groupMessages)
}

export type Panel =
  | { kind: 'new'; tab?: NewAgentTab; template?: AgentTemplate } | { kind: 'team'; packId: string } | { kind: 'newChannel' } | { kind: 'edit'; agentId: string }
  | { kind: 'addWorkspace' } | { kind: 'workspaceSettings' } | { kind: 'archived' }
  | { kind: 'cleanup'; messageId: string } | { kind: 'admin'; agentId?: string } | null;

/** Account settings' sections, in their order. */
export type AccountSection = 'profile' | 'appearance' | 'notifications' | 'tips';

/** The create agent modal's side tabs: an empty (or template-filled) form, the template list, or import. */
export type NewAgentTab = 'custom' | 'templates' | 'import';

/** The left rail: Home is the overview of every workspace (and where someone new starts), Chat the messaging UI, Task the
 *  workspace's board, Activity what needs the user, Agents your agents and the templates. Only the user moves between
 *  them: loading, another tab or a deletion may change the open conversation under a view, never the view. */
export type View = 'home' | 'chat' | 'task' | 'activity' | 'agents';

/** Details tabs: About and Memory for a DM's agent; About and Changes for a channel on a git branch. */
export type DetailsTab = 'about' | 'memory' | 'changes' | 'summary';

interface State {
  /** False until load() has the conversations: until then the sidebar and chat show skeletons, not empty states. */
  loaded: boolean;
  conversations: ConversationWithMembers[];
  activeId: string | null;
  messages: Record<string, Message[]>;
  /** Conversations whose history select() has fetched: until then the chat shows skeleton messages. */
  loadedMsgs: Record<string, true>;
  liveTurns: Record<string, LiveTurn>; // keyed by turnId; several agents can run in one channel at once
  error: string | null;
  load: () => Promise<void>;
  select: (id: string) => Promise<void>;
  /** The agent whose detail page fills the main area (chat view), instead of a conversation. */
  agentPage: string | null;
  openAgent: (agentId: string) => void;
  /** Posts a message with any pasted images (data: URLs). Resolves false if it failed (the error is in `error`). */
  send: (text: string, images?: string[]) => Promise<boolean>;
  handle: (e: ServerEvent) => void;
  resetLive: () => void;
  panel: Panel;
  openPanel: (p: Panel) => void;
  closePanel: () => void;
  /** The section Account settings was opened on. Not a `panel`, because the create agent page is one: this opens on top
   *  of it (and of the edit page), so unsaved agent edits stay where they are. */
  account: AccountSection | null;
  openAccount: (section: AccountSection) => void;
  closeAccount: () => void;
  /** Set by the open create or edit agent page: runs `action` after leaving the page, asking first about unsaved edits. */
  editorGuard: ((action: () => void) => void) | null;
  /** Runs `action`, leaving the create or edit agent page first (which may ask to discard unsaved edits). */
  leaveEditor: (action: () => void) => void;
  refresh: () => Promise<void>;
  /** The settings modal for one conversation (its agent, for a DM). Defaults to the open conversation. */
  details: { open: boolean; tab: DetailsTab; conversationId: string | null };
  openDetails: (tab?: DetailsTab, conversationId?: string) => void;
  /** Opens a task on its workspace's board, with its detail panel. */
  openTask: (taskId: string, workspaceId: string) => Promise<void>;
  /** Opens a conversation in the chat view (switching workspace for a channel of another one). */
  openConversation: (conversationId: string) => Promise<void>;
  /** Shows a conversation, or one message in it, in Chat from any view. Unlike openConversation it doesn't close a create
   *  or edit agent page. */
  showInChat: (conversationId: string, messageId: string | null) => Promise<void>;
  closeDetails: () => void;
  /** The channel whose Members modal is open (from the header's member count, or Details' Members button). */
  membersFor: string | null;
  openMembers: (conversationId: string) => void;
  closeMembers: () => void;
  searchQuery: string;
  searchHits: SearchHit[];
  /** A search is on its way (the dropdown shows skeleton rows). */
  searching: boolean;
  setSearchQuery: (q: string) => void;
  jumpTo: (hit: SearchHit) => Promise<void>;
  highlightId: string | null;
  /** Selects the conversation (switching workspace for a channel of another one) and flashes the message, if any. */
  jumpToMessage: (conversationId: string, messageId: string | null) => Promise<void>;
  /** Replies per conversation past the user's read position. The conversation on screen is read as replies arrive. */
  unread: UnreadCounts;
  loadUnread: () => Promise<void>;
  markRead: (id: string) => void;
  /** Moves the read position back to before the latest reply. On the open conversation the unread state
   *  holds until the user leaves it and comes back, like Slack. */
  markUnread: (id: string) => Promise<void>;
  /** The open conversation the user marked unread: replies arriving in it don't read it until they select another one. */
  holdUnread: string | null;
  /** The tab became visible again, or the view came back to chat: the active conversation counts as read. */
  onVisible: () => void;
  /** Likes or dislikes a message (null takes it off). Shows at once; put back when it can't be saved. */
  setReaction: (conversationId: string, messageId: string, reaction: Reaction | null) => Promise<void>;
  /** Clears a conversation's messages (default: the open one). */
  clearHistory: (id?: string) => Promise<void>;
  /** Like select(), but asks before discarding unsaved memory edits. Resolves to false if the user declined. */
  trySelect: (id: string) => Promise<boolean>;
  createChannel: (title: string, memberIds: string[], branch: string | null, kind: ChannelKind) => Promise<void>;
  /** Archives a channel and its card, from either side. Asks before stopping agents that are working; false when the
   *  user said no. The result says whether a worktree was kept for unmerged work. */
  archive: (target: { conversationId?: string; taskId?: string }) => Promise<ArchiveResult | null>;
  unarchive: (target: { conversationId?: string; taskId?: string }) => Promise<void>;
  /** The data sync between laptops (null until loaded). */
  sync: SyncStatus | null;
  // ---- workspaces
  workspaces: WorkspaceInfo[];
  selectedWorkspaceId: string | null;
  legacyWorktrees: string[];
  /** Reloads the workspace list; a selection changed in another tab is applied here too. */
  loadWorkspaces: () => Promise<void>;
  /** Missing-folder banners hidden until the app reloads or the folder is found again, as `<workspace id>:<saved path>`. */
  dismissedMissing: string[];
  dismissMissing: (ws: { id: string; path: string | null }) => void;
  /** Switches the selected workspace (server-side, so DM turns run there) and refetches the open DM's target. */
  selectWorkspace: (id: string) => Promise<void>;
  /** Applies a selection the server already has: the board, the open conversation and the DM target follow it. */
  applyWorkspace: (id: string | null) => Promise<void>;
  addWorkspace: (b: { path: string; name?: string }) => Promise<void>;
  renameWorkspace: (id: string, name: string) => Promise<void>;
  /** Sets the workspace's logo from a data: URL, or removes it when null. */
  setWorkspaceLogo: (id: string, dataUrl: string | null) => Promise<void>;
  deleteWorkspace: (id: string) => Promise<void>;
  /** Where the agent of each conversation runs right now, keyed by conversation id (fetched on select). */
  targets: Record<string, RunTarget>;
  loadTarget: (id: string) => Promise<void>;
  view: View;
  setView: (v: View) => void;
  deleteChannel: (id: string) => Promise<void>;
  approvals: Record<string, Approval[]>; // pending only, keyed by conversationId
  /** Per conversation: the waves waiting behind the running work, each as agent ids (the "Next: …" strip). */
  queues: Record<string, string[][]>;
  loadQueues: () => Promise<void>;
  addMember: (conversationId: string, agentId: string) => Promise<void>;
  removeMember: (conversationId: string, agentId: string) => Promise<void>;
  decide: (approvalId: string, decision: Decision) => Promise<void>;
  /** Answers an agent's question card. False (and the error shown) when the server refused. */
  answerQuestion: (messageId: string, reply: QuestionReply) => Promise<boolean>;
  /** Approves an agent's plan or sends it back. False (and the error shown) when the server refused. */
  answerPlan: (messageId: string, reply: PlanReply) => Promise<boolean>;
  stopAll: () => Promise<void>;
  /** Stops one agent in a conversation (default: the open one); the others keep working. */
  stopAgent: (agentId: string, conversationId?: string) => Promise<void>;
  updateLimits: (id: string, patch: LimitsBody) => Promise<void>;
  /** Moves a channel or DM in its sidebar section right away and asks the server; reloads the list if it refuses. */
  moveConversation: (id: string, index: number) => Promise<void>;
  /** The user's display name and avatar; a placeholder until load() fetches it. */
  profile: UserProfile;
  saveProfile: (patch: { displayName?: string; avatar?: string }, imageDataUrl?: string | null) => Promise<void>;
}

/** How long the first load waits for the Getting started checklist. */
const CHECKLIST_WAIT_MS = 1000;

let searchTimer: ReturnType<typeof setTimeout> | undefined;
/** The first workspace load takes the server's selection as is; later loads apply a change made in another tab. */
let workspacesLoaded = false;

/** Code outside the store that reacts to server events (notifications). */
export const serverEventListeners = new Set<(e: ServerEvent) => void>();
let highlightTimer: ReturnType<typeof setTimeout> | undefined;

export const useStore = create<State>((set, get) => ({
  loaded: false,
  conversations: [],
  activeId: null,
  messages: {},
  loadedMsgs: {},
  liveTurns: {},
  error: null,

  load: async () => {
    void api.sync().then((sync) => set({ sync }), () => { /* an older server: no banner */ });
    await get().loadWorkspaces();
    // The checklist only decides where someone new starts, so the app never waits long for it: late, it still shows on Home.
    const checklist = useOnboarding.getState().load().catch(() => { /* an older server: no checklist */ });
    const [conversations, profile, unread] = await Promise.all([api.conversations(), api.profile(), api.unread(),
      Promise.race([checklist, new Promise<void>((r) => { setTimeout(r, CHECKLIST_WAIT_MS); })])]);
    // Someone new starts on Home, with the checklist, unless they already went somewhere while this loaded. Everyone else
    // starts in Chat. Nothing after this point may change the view.
    const onboarding = useOnboarding.getState().state;
    const isNew = !!onboarding && !onboardingOver(onboarding);
    set((s) => ({ conversations, profile, unread, loaded: true, view: isNew && s.view === 'chat' && !s.activeId && !s.agentPage ? 'home' : s.view }));
    void get().loadQueues();
    void useActivity.getState().load();
    // The selected workspace's tasks are always at hand: task channels show their task in the header.
    void useTasks.getState().load(get().selectedWorkspaceId);
    // Chat reopens the last conversation, whichever view is on screen.
    const open = conversationToOpen(get());
    if (!get().activeId && open) await get().select(open.id);
  },

  agentPage: null,
  openAgent: (agentId) => set((s) => ({ agentPage: agentId, view: 'chat', ...withoutEditor(s) })),
  select: async (id) => {
    set((s) => ({ activeId: id, agentPage: null, holdUnread: s.holdUnread === id ? id : null }));
    try { localStorage.setItem(LAST_KEY, id); } catch { /* Chat starts on the first channel instead */ }
    const [messages, approvals] = await Promise.all([api.messages(id), api.approvals(id)]);
    set((s) => ({ messages: { ...s.messages, [id]: messages }, loadedMsgs: { ...s.loadedMsgs, [id]: true }, approvals: { ...s.approvals, [id]: approvals } }));
    void get().loadTarget(id);
    if (canMarkRead(get()) && get().holdUnread !== id) get().markRead(id);
  },

  unread: {},
  loadUnread: async () => set({ unread: await api.unread() }),
  markRead: (id) => {
    if (get().holdUnread === id) set({ holdUnread: null });
    if ((get().unread[id] ?? 0) > 0) set((s) => ({ unread: { ...s.unread, [id]: 0 } }));
    api.markRead(id).catch(() => { /* the count comes back on the next load */ });
  },
  holdUnread: null,
  markUnread: async (id) => {
    const { unread } = await api.markUnread(id);
    set((s) => ({ unread: { ...s.unread, [id]: unread }, holdUnread: id === s.activeId ? id : s.holdUnread }));
  },
  setReaction: async (conversationId, messageId, reaction) => {
    const now = () => get().messages[conversationId]?.find((m) => m.id === messageId)?.reaction ?? null;
    const put = (r: Reaction | null) => set((s) => ({ messages: { ...s.messages, [conversationId]: (s.messages[conversationId] ?? []).map((m) => (m.id === messageId ? { ...m, reaction: r } : m)) } }));
    const before = now();
    put(reaction);
    try { await api.setReaction(messageId, reaction); } catch (e) {
      if (now() === reaction) put(before); // unless another click changed it meanwhile
      throw e;
    }
  },
  onVisible: () => {
    const s = get();
    if (!s.activeId || !canMarkRead(s) || s.holdUnread === s.activeId) return;
    if ((s.unread[s.activeId] ?? 0) > 0 || waitingByConversation(useActivity.getState().items)[s.activeId]) s.markRead(s.activeId);
  },

  sync: null,
  workspaces: [],
  dismissedMissing: [],
  dismissMissing: (ws) => set((s) => ({ dismissedMissing: [...s.dismissedMissing, `${ws.id}:${ws.path}`] })),
  selectedWorkspaceId: null,
  legacyWorktrees: [],
  loadWorkspaces: async () => {
    const { workspaces, selectedId, legacyWorktrees } = await api.workspaces();
    const first = !workspacesLoaded;
    workspacesLoaded = true;
    // A folder that is found again forgets its dismissal, so it shows the banner if it goes missing again at the same path.
    const stillMissing = new Set(workspaces.filter((w) => w.missing).map((w) => w.id));
    set((st) => ({ workspaces, legacyWorktrees, dismissedMissing: st.dismissedMissing.filter((k) => stillMissing.has(k.slice(0, k.indexOf(':')))) }));
    if (first) set({ selectedWorkspaceId: selectedId });
    else await get().applyWorkspace(selectedId);
  },
  selectWorkspace: async (id) => {
    if (id === get().selectedWorkspaceId) return;
    const { selectedWorkspaceId } = await api.selectWorkspace(id);
    await get().applyWorkspace(selectedWorkspaceId);
  },
  applyWorkspace: async (selectedWorkspaceId) => {
    if (selectedWorkspaceId === get().selectedWorkspaceId) return;
    set({ selectedWorkspaceId });
    void useTasks.getState().load(selectedWorkspaceId);
    const { conversations, activeId } = get();
    const active = conversations.find((c) => c.id === activeId);
    // A channel of another workspace is hidden now: move to one that isn't.
    if (active?.kind === 'group' && active.workspaceId !== selectedWorkspaceId) {
      const first = conversationToOpen(get());
      if (first) await get().select(first.id); else set({ activeId: null });
    } else if (activeId) {
      // A DM's target moved with the workspace.
      set((s) => { const { [activeId]: _drop, ...targets } = s.targets; return { targets }; });
      void get().loadTarget(activeId);
    }
  },
  addWorkspace: async (b) => {
    const ws = await api.createWorkspace(b);
    await get().loadWorkspaces();
    await get().selectWorkspace(ws.id);
  },
  renameWorkspace: async (id, name) => {
    await api.updateWorkspace(id, { name });
    await get().loadWorkspaces();
  },
  setWorkspaceLogo: async (id, dataUrl) => {
    if (dataUrl) await api.setWorkspaceLogo(id, dataUrl); else await api.removeWorkspaceLogo(id);
    await get().loadWorkspaces();
  },
  deleteWorkspace: async (id) => {
    await api.deleteWorkspace(id);
    await get().loadWorkspaces();
    await get().refresh();
    const { conversations, selectedWorkspaceId, activeId } = get();
    if (!activeId || !visibleConversations(conversations, selectedWorkspaceId).some((c) => c.id === activeId)) {
      const first = conversationToOpen(get());
      if (first) await get().select(first.id); else set({ activeId: null });
    }
  },
  targets: {},
  loadTarget: async (id) => {
    try {
      const target = await api.target(id);
      set((s) => ({ targets: { ...s.targets, [id]: target } }));
    } catch { /* the header just shows nothing */ }
  },
  view: 'chat',
  setView: (view) => {
    set({ view });
    if (view !== 'task') get().onVisible();
    // Chat with nothing open opens something.
    const s = get();
    const open = view === 'chat' && s.loaded && !s.activeId && !s.agentPage ? conversationToOpen(s) : undefined;
    if (open) void s.select(open.id);
  },

  send: async (text, images = []) => {
    const id = get().activeId;
    if (!id) return false;
    try {
      await api.send(id, text, images);
      set({ error: null });
      return true;
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
      return false;
    }
  },

  handle: (e) => {
    set((s) => {
      switch (e.type) {
        case 'message.created': {
          const list = s.messages[e.message.conversationId] ?? [];
          if (list.some((m) => m.id === e.message.id)) return s;
          return { messages: { ...s.messages, [e.message.conversationId]: [...list, e.message] }, unread: bump(s.unread, e.message) };
        }
        case 'message.updated': {
          const list = s.messages[e.message.conversationId];
          if (!list?.some((m) => m.id === e.message.id)) return s;
          return { messages: { ...s.messages, [e.message.conversationId]: list.map((m) => (m.id === e.message.id ? e.message : m)) } };
        }
        case 'turn.started':
          return { liveTurns: { ...s.liveTurns, [e.turnId]: { turnId: e.turnId, conversationId: e.conversationId, agentId: e.agentId, blocks: [], liveText: '', startedAt: e.startedAt ?? new Date().toISOString() } } };
        case 'turn.delta': {
          const t = s.liveTurns[e.turnId];
          if (!t) return s;
          return { liveTurns: { ...s.liveTurns, [e.turnId]: { ...t, liveText: t.liveText + e.text } } };
        }
        case 'turn.block': {
          const t = s.liveTurns[e.turnId];
          if (!t) return s;
          const liveText = e.block.type === 'text' ? '' : t.liveText;
          return { liveTurns: { ...s.liveTurns, [e.turnId]: { ...t, blocks: [...t.blocks, e.block], liveText } } };
        }
        case 'turn.done': {
          const list = s.messages[e.message.conversationId] ?? [];
          const { [e.turnId]: _drop, ...rest } = s.liveTurns;
          const seen = list.some((m) => m.id === e.message.id);
          const messages = seen ? list : [...list, e.message];
          return { messages: { ...s.messages, [e.message.conversationId]: messages }, liveTurns: rest, unread: seen ? s.unread : bump(s.unread, e.message) };
        }
        case 'turn.error':
        case 'turn.silent': {
          const { [e.turnId]: _drop, ...rest } = s.liveTurns;
          return { liveTurns: rest };
        }
        case 'conversation.cleared': {
          const liveTurns = Object.fromEntries(Object.entries(s.liveTurns).filter(([, t]) => t.conversationId !== e.conversationId));
          return { messages: { ...s.messages, [e.conversationId]: [] }, liveTurns, approvals: { ...s.approvals, [e.conversationId]: [] }, unread: { ...s.unread, [e.conversationId]: 0 } };
        }
        case 'conversation.read':
          return { unread: { ...s.unread, [e.conversationId]: 0 } };
        case 'conversation.unread':
          return { unread: { ...s.unread, [e.conversationId]: e.unread } };
        case 'approval.requested': {
          const cid = e.approval.conversationId;
          const list = s.approvals[cid] ?? [];
          if (list.some((a) => a.id === e.approval.id)) return s;
          return { approvals: { ...s.approvals, [cid]: [...list, e.approval] } };
        }
        case 'profile.changed':
          return { profile: e.profile };
        case 'sync.changed':
          return { sync: e.sync };
        case 'conversation.created':
        case 'conversation.changed': {
          const has = s.conversations.some((c) => c.id === e.conversation.id);
          return { conversations: has ? s.conversations.map((c) => (c.id === e.conversation.id ? e.conversation : c)) : [...s.conversations, e.conversation] };
        }
        case 'approval.resolved': {
          const cid = e.approval.conversationId;
          return { approvals: { ...s.approvals, [cid]: (s.approvals[cid] ?? []).filter((a) => a.id !== e.approval.id) } };
        }
        case 'conversation.deleted':
          return { conversations: s.conversations.filter((c) => c.id !== e.conversationId) };
        case 'queue.changed': {
          const { [e.conversationId]: _drop, ...rest } = s.queues;
          return { queues: e.waves.length ? { ...rest, [e.conversationId]: e.waves } : rest };
        }
        default:
          return s;
      }
    });
    // The conversation on screen is read as its replies arrive.
    if ((e.type === 'message.created' || e.type === 'turn.done') && e.message.sender !== 'user') {
      const s = get();
      if (e.message.conversationId === s.activeId && canMarkRead(s) && s.holdUnread !== s.activeId) s.markRead(s.activeId);
    }
    // Something that may tick a Getting started step (from this tab, another one, or the admin posting for you).
    const ob = useOnboarding.getState().state;
    if (ob && !onboardingOver(ob) && (e.type === 'workspaces.changed' || e.type === 'conversation.created' || e.type === 'agents.changed'
      || (e.type === 'message.created' && (e.message.sender === 'user' || e.message.kind === 'relay')))) void useOnboarding.getState().refresh();
    // Another tab changed agents or workspaces, or deleted the open conversation: catch up.
    if (e.type === 'agents.changed') void get().refresh().catch(() => { /* the next event or reload fixes it */ });
    if (e.type === 'workspaces.changed') void get().loadWorkspaces().catch(() => { /* same */ });
    // The other laptop's data replaced this one's: start over from it.
    if (e.type === 'data.reloaded') window.location.reload();
    if (e.type === 'conversation.deleted' && e.conversationId === get().activeId) {
      const first = conversationToOpen(get());
      if (first) void get().select(first.id); else set({ activeId: null });
      if (get().details.conversationId === e.conversationId) get().closeDetails();
    }
  },

  // After a reconnect, any turn we were watching may have finished or died while we were away.
  resetLive: () => set({ liveTurns: {} }),

  details: { open: false, tab: 'about', conversationId: null },
  openDetails: (tab = 'about', conversationId) => set({ details: { open: true, tab, conversationId: conversationId ?? get().activeId } }),
  closeDetails: () => set((s) => ({ details: { ...s.details, open: false } })),
  membersFor: null,
  openMembers: (conversationId) => set((s) => ({ membersFor: conversationId, details: { ...s.details, open: false } })),
  closeMembers: () => set({ membersFor: null }),
  openTask: async (taskId, workspaceId) => {
    if (workspaceId !== get().selectedWorkspaceId) await get().selectWorkspace(workspaceId);
    set(withoutEditor);
    get().setView('task');
    await useTasks.getState().load(workspaceId);
    useTasks.getState().setOpen({ mode: 'edit', id: taskId });
  },
  openConversation: async (conversationId) => {
    set(withoutEditor);
    await get().showInChat(conversationId, null);
  },
  showInChat: async (conversationId, messageId) => {
    const from = get().view;
    const conv = get().conversations.find((c) => c.id === conversationId);
    if (conv?.kind === 'group' && conv.workspaceId && conv.workspaceId !== get().selectedWorkspaceId) await get().selectWorkspace(conv.workspaceId);
    // The conversation first, then the view, so Back goes straight to where the user was. Someone who went elsewhere while
    // the workspace switched stays there.
    const shown = get().jumpToMessage(conversationId, messageId);
    if (get().view === from) get().setView('chat');
    await shown;
  },

  searchQuery: '',
  searchHits: [],
  searching: false,
  highlightId: null,

  // Debounced search; an empty query clears the dropdown immediately.
  setSearchQuery: (searchQuery) => {
    set({ searchQuery });
    clearTimeout(searchTimer);
    if (!searchQuery.trim()) { set({ searchHits: [], searching: false }); return; }
    set({ searching: true });
    searchTimer = setTimeout(async () => {
      try {
        const searchHits = await api.search(searchQuery);
        if (get().searchQuery === searchQuery) set({ searchHits, searching: false });
      } catch { if (get().searchQuery === searchQuery) set({ searchHits: [], searching: false }); }
    }, 200);
  },

  trySelect: async (id) => {
    if (id === get().activeId) { set({ agentPage: null }); return true; }
    await get().select(id);
    return true;
  },

  createChannel: async (title, memberIds, branch, kind) => {
    const workspaceId = get().selectedWorkspaceId;
    if (!workspaceId) throw new Error('Create a workspace first: channels belong to one.');
    const conv = await api.createConversation({ title, memberIds, workspaceId, branch, kind });
    await get().refresh();
    await get().showInChat(conv.id, null);
  },
  archive: async ({ conversationId, taskId }) => {
    const run = (stop: boolean) => (conversationId ? api.archiveConversation(conversationId, stop) : api.archiveTask(taskId!, stop));
    let r: ArchiveResult;
    try { r = await run(false); }
    catch (e) {
      if (!(e instanceof BusyError)) throw e;
      if (!(await ask({ title: 'Stop them and archive?', body: `${e.message}.`, confirmLabel: 'Stop and archive', danger: true }))) return null;
      r = await run(true);
    }
    if (r.conversation) set((s) => ({ conversations: s.conversations.map((c) => (c.id === r.conversation!.id ? r.conversation! : c)) }));
    return r;
  },
  unarchive: async ({ conversationId, taskId }) => {
    const r = conversationId ? await api.unarchiveConversation(conversationId) : await api.unarchiveTask(taskId!);
    if (r.conversation) set((s) => ({ conversations: s.conversations.map((c) => (c.id === r.conversation!.id ? r.conversation! : c)) }));
  },
  deleteChannel: async (id) => {
    await api.deleteConversation(id);
    get().closeDetails();
    await get().refresh();
  },

  clearHistory: async (target) => {
    const id = target ?? get().activeId;
    if (!id) return;
    try { await api.clearHistory(id); set({ error: null }); }
    catch (e) { set({ error: e instanceof Error ? e.message : String(e) }); }
  },

  approvals: {},
  queues: {},
  loadQueues: async () => { try { set({ queues: await api.queues() }); } catch { /* the strip shows nothing */ } },
  addMember: async (conversationId, agentId) => {
    const conv = await api.addMember(conversationId, agentId);
    set((s) => ({ conversations: s.conversations.map((c) => (c.id === conv.id ? conv : c)) }));
  },
  removeMember: async (conversationId, agentId) => {
    const conv = await api.removeMember(conversationId, agentId);
    set((s) => ({ conversations: s.conversations.map((c) => (c.id === conv.id ? conv : c)) }));
  },
  // The card disappears on the server's approval.resolved event, so a failed decision leaves it in place to retry.
  decide: async (approvalId, decision) => {
    try { await api.decide(approvalId, decision); set({ error: null }); }
    catch (e) { set({ error: e instanceof Error ? e.message : String(e) }); }
  },
  // The card turns into the answered summary on the server's message.updated event.
  answerQuestion: async (messageId, reply) => {
    try { await api.answerQuestion(messageId, reply); set({ error: null }); return true; }
    catch (e) { set({ error: e instanceof Error ? e.message : String(e) }); return false; }
  },
  answerPlan: async (messageId, reply) => {
    try { await api.answerPlan(messageId, reply); set({ error: null }); return true; }
    catch (e) { set({ error: e instanceof Error ? e.message : String(e) }); return false; }
  },
  stopAll: async () => {
    const id = get().activeId;
    if (!id) return;
    try { await api.stop(id); set({ error: null }); }
    catch (e) { set({ error: e instanceof Error ? e.message : String(e) }); }
  },
  stopAgent: async (agentId, conversationId) => {
    const id = conversationId ?? get().activeId;
    if (!id) return;
    try { await api.stopAgent(id, agentId); set({ error: null }); }
    catch (e) { set({ error: e instanceof Error ? e.message : String(e) }); }
  },
  updateLimits: async (id, patch) => {
    const conv = await api.updateConversation(id, patch);
    set((s) => ({ conversations: s.conversations.map((c) => (c.id === id ? conv : c)) }));
    if (patch.branch !== undefined || patch.cwdOverride !== undefined) void get().loadTarget(id);
  },

  moveConversation: async (id, index) => {
    set((s) => ({ conversations: applyConversationMove(s.conversations, id, index) }));
    try {
      const conv = await api.moveConversation(id, index);
      set((s) => ({ conversations: s.conversations.map((c) => (c.id === id ? conv : c)) }));
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
      api.conversations().then((conversations) => set({ conversations })).catch(() => { /* kept until the next load */ });
    }
  },

  profile: { displayName: 'You', avatar: 'tpl:initials' },
  // An uploaded image replaces the avatar; the name/template patch goes first so a template pick can't undo the upload.
  saveProfile: async (patch, imageDataUrl) => {
    let profile = await api.updateProfile(patch);
    if (imageDataUrl) profile = await api.uploadAvatar(imageDataUrl);
    set({ profile });
  },

  // Switch to the hit's conversation, flash the message, and dismiss the search.
  jumpTo: async (hit) => {
    set({ searchQuery: '', searchHits: [] });
    await get().showInChat(hit.message.conversationId, hit.message.id);
  },
  jumpToMessage: async (conversationId, messageId) => {
    const conv = get().conversations.find((c) => c.id === conversationId);
    if (conv?.kind === 'group' && conv.workspaceId && conv.workspaceId !== get().selectedWorkspaceId) await get().selectWorkspace(conv.workspaceId);
    if (!(await get().trySelect(conversationId)) || !messageId) return;
    set({ highlightId: messageId });
    clearTimeout(highlightTimer);
    highlightTimer = setTimeout(() => { if (get().highlightId === messageId) set({ highlightId: null }); }, 2000);
  },

  panel: null,
  openPanel: (panel) => set({ panel }),
  closePanel: () => set({ panel: null }),
  account: null,
  openAccount: (account) => set({ account }),
  closeAccount: () => set({ account: null }),
  editorGuard: null,
  leaveEditor: (action) => { const guard = get().editorGuard; if (guard) guard(action); else action(); },

  // Reload the conversation list after an agent is created/edited/deleted; keep the selection if it still exists.
  // With nothing open, nothing gets opened.
  refresh: async () => {
    const conversations = await api.conversations();
    const activeId = get().activeId;
    set({ conversations });
    if (!activeId || conversations.some((c) => c.id === activeId)) return;
    const first = conversationToOpen(get());
    if (first) await get().select(first.id);
    else set({ activeId: null });
  },
}));

/** A reply (agent or system message) adds to its conversation's unread count. */
function bump(unread: UnreadCounts, message: Message): UnreadCounts {
  return message.sender === 'user' ? unread : { ...unread, [message.conversationId]: (unread[message.conversationId] ?? 0) + 1 };
}

/** The page that fills the main area instead of the view: creating an agent, or a DM's settings (its agent's edit page).
 *  A channel's settings stay a modal. */
export function agentEditor(s: Pick<State, 'panel' | 'details' | 'conversations'>): 'new' | 'edit' | null {
  if (s.panel?.kind === 'new') return 'new';
  if (!s.details.open) return null;
  const conv = s.conversations.find((c) => c.id === s.details.conversationId);
  return conv?.kind === 'direct' && conv.members[0] ? 'edit' : null;
}

/** Closes the create and edit agent pages (and any Details modal) without asking: the caller is already navigating. */
function withoutEditor(s: Pick<State, 'panel' | 'details'>): Pick<State, 'panel' | 'details'> {
  return { panel: s.panel?.kind === 'new' ? null : s.panel, details: { ...s.details, open: false } };
}

/** The active conversation only counts as read while the chat view is on screen. */
/** The open conversation is on screen: in Chat, or on the right of the Activity page for the selected item. */
function canMarkRead(s: Pick<State, 'view' | 'activeId'>): boolean {
  const shown = s.view === 'chat' || (s.view === 'activity' && !!s.activeId && activityShows(s.activeId));
  return shown && (typeof document === 'undefined' || document.visibilityState === 'visible');
}

function activityShows(conversationId: string): boolean {
  const { items, selectedId } = useActivity.getState();
  return items.find((i) => i.id === selectedId)?.conversationId === conversationId;
}

/** The red number next to a conversation: every unread reply in a DM, plus what waits in it (mentions, questions,
 *  approvals) from the activity feed. Channels only get the latter, like Slack. */
export function badgeFor(conv: Pick<ConversationWithMembers, 'id' | 'kind'>, unread: UnreadCounts, waiting: Record<string, number>): number {
  return (conv.kind === 'direct' ? unread[conv.id] ?? 0 : 0) + (waiting[conv.id] ?? 0);
}

/** The sidebar's channel sections: your own channels, and the ones made for tasks (each in creation order). */
/** The list after moving a conversation to `index` of its sidebar section (counted without it), as the server does it. */
export function applyConversationMove(conversations: ConversationWithMembers[], id: string, index: number): ConversationWithMembers[] {
  const conv = conversations.find((c) => c.id === id);
  const key = conv && sidebarColumn(conv);
  if (!key) return conversations;
  const position = positionAt(sidebarColumnOf(conversations, key, id), index);
  return conversations.map((c) => (c.id === id ? { ...c, position } : c));
}

export function splitChannels(channels: ConversationWithMembers[]): { own: ConversationWithMembers[]; tasks: ConversationWithMembers[] } {
  return { own: channels.filter((c) => !c.taskId), tasks: channels.filter((c) => c.taskId) };
}

/** The agents with a turn running in a conversation, first started first, each once. */
/** True while the agent runs or waits in the queue in the conversation: it can be stopped on its own. */
export function isAgentWorking(s: { liveTurns: Record<string, LiveTurn>; queues: Record<string, string[][]> }, conversationId: string, agentId: string): boolean {
  return workingAgentIds(s.liveTurns, conversationId).includes(agentId) || (s.queues[conversationId] ?? []).some((w) => w.includes(agentId));
}

export function workingAgentIds(turns: Record<string, LiveTurn>, conversationId: string): string[] {
  return [...new Set(liveTurnsFor(turns, conversationId).map((t) => t.agentId))];
}

/** What the sidebar shows: the selected workspace's channels that aren't archived, and every DM. */
export function visibleConversations(conversations: ConversationWithMembers[], workspaceId: string | null): ConversationWithMembers[] {
  return conversations.filter((c) => c.kind === 'direct' || (c.workspaceId === workspaceId && !c.archivedAt));
}

const LAST_KEY = 'agent-chat.lastConversation';

/** What Chat opens when no conversation is: the last one open in this browser, if the sidebar still shows it, else the
 *  sidebar's first channel, else the admin's DM (a workspace without channels), else any DM. */
export function conversationToOpen({ conversations, selectedWorkspaceId: ws }: Pick<State, 'conversations' | 'selectedWorkspaceId'>): ConversationWithMembers | undefined {
  const visible = visibleConversations(conversations, ws);
  let last: string | null = null;
  try { last = localStorage.getItem(LAST_KEY); } catch { /* not remembered */ }
  return visible.find((c) => c.id === last)
    ?? ['starred', 'task', 'own'].flatMap((section) => sidebarColumnOf(visible, `${ws}:${section}`))[0]
    ?? adminDm(visible) ?? visible[0];
}

/** The selected workspace's archived channels, newest archive first (the Archived list). */
export function archivedChannels(conversations: ConversationWithMembers[], workspaceId: string | null): ConversationWithMembers[] {
  return conversations.filter((c) => c.kind === 'group' && c.workspaceId === workspaceId && c.archivedAt)
    .sort((a, b) => b.archivedAt!.localeCompare(a.archivedAt!));
}

/** The DM with the admin: pinned first in the sidebar, where the app is set up and the cleanup reminder lands. */
export const adminDm = (conversations: ConversationWithMembers[]) => conversations.find((c) => c.kind === 'direct' && c.members[0]?.admin);

/** True while agents run or wait in the queue in a conversation: clearing its history would be refused. */
export function isWorking(s: { liveTurns: Record<string, LiveTurn>; queues: Record<string, string[][]> }, conversationId: string): boolean {
  return liveTurnsFor(s.liveTurns, conversationId).length > 0 || (s.queues[conversationId]?.length ?? 0) > 0;
}

/** The turns currently running in a conversation, in start order. */
export function liveTurnsFor(turns: Record<string, LiveTurn>, conversationId: string): LiveTurn[] {
  return Object.values(turns).filter((t) => t.conversationId === conversationId);
}

export function connectWebSocket(): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let opened = false;
  const open = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => {
      const s = useStore.getState();
      // After a reconnect, anything may have changed while we were away (the first open races load(), which covers it).
      if (opened) { void s.refresh().catch(() => {}); void s.loadWorkspaces().catch(() => {}); }
      opened = true;
      void s.loadQueues();
      s.resetLive();
      if (s.activeId) void s.select(s.activeId);
      void s.loadUnread();
      void useActivity.getState().load();
      const t = useTasks.getState();
      if (t.workspaceId) void t.load(t.workspaceId);
      if (s.view === 'home') void useHome.getState().load();
    };
    ws.onmessage = (ev) => {
      const e = JSON.parse(ev.data) as ServerEvent;
      useStore.getState().handle(e);
      useTasks.getState().handle(e);
      useActivity.getState().handle(e);
      for (const fn of serverEventListeners) {
        try { fn(e); } catch (err) { console.error('server event listener failed:', err); }
      }
    };
    ws.onclose = () => { if (!closed) setTimeout(open, 1000); };
  };
  open();
  return () => { closed = true; ws?.close(); };
}
