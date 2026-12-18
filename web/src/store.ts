import { useMemo } from 'react';
import { create } from 'zustand';
import { positionAt, reduceLiveTurns, sidebarColumn, sidebarColumnOf, type Agent, type AgentTemplate, type Approval, type ConversationWithMembers, type LiveTurn, type Message, type PlanReply, type QuestionReply, type Reaction, type RunTarget, type SearchHit, type ServerEvent, type SyncStatus, type TeamRound, type UnreadCounts, type UserProfile, type WorkspaceInfo } from 'shared';
import { useActivity } from './activity.ts';
import { api, type ArchiveResult, type ChannelKind, type Decision, type DirListing, type LimitsBody } from './api.ts';
import { useSetup } from './setup.ts';
import { useTasks } from './tasks.ts';
import { useOnboarding } from './onboarding.ts';
import { useMenu } from './menu.tsx';

export type { LiveTurn } from 'shared';

export type Panel =
  | { kind: 'new'; tab?: NewAgentTab; template?: AgentTemplate; channelId?: string } | { kind: 'newChannel'; workspaceId?: string } | { kind: 'edit'; agentId: string }
  | { kind: 'addWorkspace'; /** A DM to move into the project. */ moveDm?: string; projectMode?: 'new' | 'existing'; selectedFolder?: { path: string; info: DirListing | null } } | { kind: 'workspaceSettings'; workspaceId: string; section?: ProjectSection }
  | { kind: 'cleanup'; messageId: string } | { kind: 'admin'; agentId: string } | { kind: 'hqChannels' } | null;

/** Project settings' sections, in their order. */
export type ProjectSection = 'general' | 'folder' | 'worktrees' | 'memory' | 'usage';

/** Account settings' sections, in their order. */
export type AccountSection = 'profile' | 'appearance' | 'notifications' | 'projects' | 'usage' | 'tips';

/** The create agent modal's side tabs: an empty (or template-filled) form, the template list, or import. */
export type NewAgentTab = 'custom' | 'templates' | 'import';
export type MembersScreen = 'members' | 'add';

/** The left rail: 'chat' is the messaging UI (where the app opens), shown by the rail's DMs and Projects (one per list,
 *  `chatMode`), Task
 *  the board, Activity what needs the user, Agents your agents and the templates. Only the user moves between them:
 *  loading, another tab or a deletion may change the open conversation under a view, never the view. */
export type View = 'chat' | 'task' | 'activity' | 'agents';

/** Which list the sidebar shows, picked on the rail: DMs ('general') or Projects ('projects': every project's
 *  channels). The ids stay as they were before the renames, so the list saved in a browser still works. */
export type ChatMode = 'general' | 'projects';

/** Details tabs: About and Memory for a DM's agent; About and Changes for a channel on a git branch. */
export type DetailsTab = 'about' | 'memory' | 'changes' | 'summary';

interface State {
  /** False until load() has the conversations: until then the sidebar and chat show skeletons, not empty states. */
  loaded: boolean;
  conversations: ConversationWithMembers[];
  activeId: string | null;
  messages: Record<string, Message[]>;
  typingReplies: Record<string, string>;
  /** Conversations whose history select() has fetched: until then the chat shows skeleton messages. */
  loadedMsgs: Record<string, true>;
  teamRounds: Record<string, TeamRound>;
  liveTurns: Record<string, LiveTurn>; // keyed by turnId; several agents can run in one channel at once
  error: string | null;
  load: () => Promise<void>;
  /** Opens a conversation. `reveal` (the user opened it: a click, a link, Activity, search, a task) also closes Home and
   *  puts the sidebar on the conversation's list, opening its project's group (stage 50), in the same step, so Back and
   *  Forward record one place. When the app picks a conversation for you (the open one was deleted or is gone, Chat had
   *  nothing open) it reveals too, unless Home is on screen: then Home and the list stay. */
  select: (id: string, reveal?: boolean) => Promise<void>;
  /** Which list the sidebar shows (the rail's DMs or Projects), remembered in this browser (stage 50). */
  chatMode: ChatMode;
  setChatMode: (mode: ChatMode) => void;
  /** The conversation last open in each list, so picking a list on the rail brings it back. */
  lastIn: Partial<Record<ChatMode, string>>;
  /** The rail's DMs or Projects: shows that list, and when the open conversation is in the other one, opens the one
   *  last open in this list (else its most recently active). With nothing in the list, the conversation stays. */
  showList: (mode: ChatMode) => Promise<void>;
  /** Opens the closed project group holding a conversation, if any. */
  openGroupOf: (conversationId: string) => void;
  /** Every agent, with or without a DM (`GET /api/agents`), loaded with the conversations. */
  agents: Agent[];
  /** The agent whose detail page fills the main area (chat view), instead of a conversation. */
  agentPage: string | null;
  /** The agent whose profile is open over the Agents page's grid (Agents view). */
  agentsProfile: string | null;
  /** Opens an agent's profile: over the grid when the Agents page is on screen, else in Chat. */
  openAgent: (agentId: string) => void;
  /** Posts a message with any pasted images (data: URLs). Resolves false if it failed (the error is in `error`). */
  send: (text: string, images?: string[], conversationId?: string) => Promise<boolean>;
  handle: (e: ServerEvent) => void;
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
  /** The channel and starting screen for the Members modal. */
  membersDialog: { channelId: string; screen: MembersScreen } | null;
  openMembers: (conversationId: string, screen?: MembersScreen) => void;
  closeMembers: () => void;
  searchQuery: string;
  searchHits: SearchHit[];
  /** A search is on its way (the dropdown shows skeleton rows). */
  searching: boolean;
  setSearchQuery: (q: string) => void;
  jumpTo: (hit: SearchHit) => Promise<void>;
  highlightId: string | null;
  /** Selects the conversation and flashes the message, if any. `reveal` (default) is the user opening it: the sidebar
   *  follows it and Home closes (see `select`); off, only the open conversation changes. */
  jumpToMessage: (conversationId: string, messageId: string | null, reveal?: boolean) => Promise<void>;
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
  createChannel: (workspaceId: string, title: string, memberIds: string[], branch: string | null, kind: ChannelKind) => Promise<void>;
  /** Archives a channel and its card after confirmation. 'stop' is set only when the user agreed to stop active turns. */
  archive: (target: { conversationId?: string; taskId?: string }, stop?: boolean) => Promise<ArchiveResult>;
  /** Brings an archived channel and its card back (the archive toast's Undo). */
  unarchive: (target: { conversationId?: string; taskId?: string }) => Promise<void>;
  /** The data sync between laptops (null until loaded). */
  sync: SyncStatus | null;
  // ---- workspaces
  workspaces: WorkspaceInfo[];
  /** Projects whose group is closed in the sidebar's Work list (stages 47, 48 and 50), remembered in this browser.
   *  Every other group is open. Opening a thread from elsewhere opens its group (stage 50). */
  closedProjects: string[];
  toggleProject: (id: string) => void;
  /** Moves a project to `index` of the Work list (counted without it), right away, then asks the server. */
  moveWorkspace: (id: string, index: number) => Promise<void>;
  legacyWorktrees: string[];
  /** Reloads the project list. */
  loadWorkspaces: () => Promise<void>;
  /** Missing-folder banners hidden until the app reloads or the folder is found again, as `<workspace id>:<saved path>`. */
  dismissedMissing: string[];
  dismissMissing: (ws: { id: string; path: string | null }) => void;
  addWorkspace: (b: { path?: string; name?: string; newFolder?: boolean }) => Promise<WorkspaceInfo>;
  /** Moves a DM to another project (null: No project); the server posts the note. */
  moveDm: (conversationId: string, workspaceId: string | null) => Promise<void>;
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
  answerProjectOffer: (messageId: string, accept: boolean) => Promise<boolean>;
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

let searchTimer: ReturnType<typeof setTimeout> | undefined;
/** Where the closed project groups are saved in this browser. Above `create`, which reads it while the module loads. */
const CLOSED_KEY = 'agent-chat.closedProjects';
/** Where the sidebar's list (DMs or Projects) is saved in this browser; above `create` too. */
const MODE_KEY = 'agent-chat.chatMode';

/** Code outside the store that reacts to server events (notifications). */
export const serverEventListeners = new Set<(e: ServerEvent) => void>();
let highlightTimer: ReturnType<typeof setTimeout> | undefined;

export const useStore = create<State>((set, get) => ({
  loaded: false,
  conversations: [],
  activeId: null,
  messages: {},
  typingReplies: {},
  loadedMsgs: {},
  liveTurns: {},
  teamRounds: {},
  error: null,

  load: async () => {
    void api.sync().then((sync) => set({ sync }), () => { /* an older server: no banner */ });
    await get().loadWorkspaces();
    // The tips only show in places, so the app never waits for them: late, they still show.
    void useOnboarding.getState().load().catch(() => { /* Tips may not be loaded yet. */ });
    const [conversations, profile, unread, agents] = await Promise.all([api.conversations(), api.profile(), api.unread(), api.agents().catch(() => [])]);
    set({ conversations, profile, unread, agents, loaded: true });
    void get().loadQueues();
    void useActivity.getState().load();
    // Every project's tasks are always at hand: task channels show their task in the header.
    void useTasks.getState().load();
    // Chat reopens the last conversation, whichever view is on screen.
    // The sidebar keeps the last list; the first time (nothing saved yet) it follows what opened.
    const open = conversationToOpen(get());
    if (!get().activeId && open) await get().select(open.id, readChatMode() === null);
  },

  agents: [],
  agentPage: null,
  agentsProfile: null,
  // From the Agents page the profile opens in place: the rail stays on Agents, and Back returns to the grid.
  openAgent: (agentId) => set((s) => (s.view === 'agents' && !s.panel
    ? { agentsProfile: agentId, ...withoutEditor(s) }
    : { agentPage: agentId, agentsProfile: null, view: 'chat', ...withoutEditor(s) })),
  select: async (id, reveal = false) => {
    set((s) => {
      const list = modeOf(s.conversations, id);
      return { activeId: id, agentPage: null, holdUnread: s.holdUnread === id ? id : null, ...(list ? { lastIn: { ...s.lastIn, [list]: id } } : {}), ...(reveal ? revealIn(s, id) : {}) };
    });
    if (reveal) saveSidebar(get());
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
    // Any unread item here counts, news included: the user is looking at it. (The badges count fewer kinds.)
    const id = s.activeId;
    if ((s.unread[id] ?? 0) > 0 || useActivity.getState().items.some((i) => !i.read && i.conversationId === id)) s.markRead(id);
  },

  sync: null,
  workspaces: [],
  closedProjects: readClosedProjects(),
  toggleProject: (id) => {
    set((s) => ({ closedProjects: s.closedProjects.includes(id) ? s.closedProjects.filter((x) => x !== id) : [...s.closedProjects, id] }));
    saveClosedProjects(get().closedProjects);
  },
  openGroupOf: (conversationId) => {
    const ws = groupToOpen(get().conversations, get().closedProjects, conversationId);
    if (ws) get().toggleProject(ws);
  },
  chatMode: readChatMode() ?? 'general',
  setChatMode: (chatMode) => {
    set({ chatMode });
    saveSidebar(get());
  },
  lastIn: {},
  showList: async (mode) => {
    const s = get();
    s.setChatMode(mode);
    s.setView('chat');
    if (!s.activeId || modeOf(s.conversations, s.activeId) === mode) return;
    const inList = visibleConversations(s.conversations).filter((c) => sidebarMode(c) === mode);
    const last = inList.find((c) => c.id === s.lastIn[mode]);
    const recent = [...inList].sort((a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''))[0];
    const to = last ?? recent;
    if (to) await get().select(to.id, true);
  },
  moveWorkspace: async (id, index) => {
    set((s) => ({ workspaces: applyWorkspaceMove(s.workspaces, id, index) }));
    try {
      const { workspaces } = await api.moveWorkspace(id, index);
      set({ workspaces });
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
      void get().loadWorkspaces().catch(() => { /* kept until the next load */ });
    }
  },
  dismissedMissing: [],
  dismissMissing: (ws) => set((s) => ({ dismissedMissing: [...s.dismissedMissing, `${ws.id}:${ws.path}`] })),
  legacyWorktrees: [],
  loadWorkspaces: async () => {
    const { workspaces, legacyWorktrees } = await api.workspaces();
    // A folder that is found again forgets its dismissal, so it shows the banner if it goes missing again at the same path.
    const stillMissing = new Set(workspaces.filter((w) => w.missing || w.path === null).map((w) => w.id));
    set((st) => ({ workspaces, legacyWorktrees, dismissedMissing: st.dismissedMissing.filter((k) => stillMissing.has(k.slice(0, k.indexOf(':')))) }));
  },
  addWorkspace: async (b) => {
    const ws = await api.createWorkspace(b);
    await get().loadWorkspaces();
    return ws;
  },
  moveDm: async (id, workspaceId) => {
    const conv = await api.updateConversation(id, { workspaceId });
    set((s) => ({ conversations: s.conversations.map((c) => (c.id === id ? conv : c)) }));
    void get().loadTarget(id);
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
    const { conversations, activeId } = get();
    if (!activeId || !visibleConversations(conversations).some((c) => c.id === activeId)) {
      const first = conversationToOpen(get());
      if (first) await get().select(first.id, true); else set({ activeId: null });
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
    // A profile opened over the Agents grid closes when you go elsewhere; coming back shows the grid.
    set(view === 'agents' ? { view } : { view, agentsProfile: null });
    if (view !== 'task') get().onVisible();
    // Chat with nothing open opens something.
    const s = get();
    const open = view === 'chat' && s.loaded && !s.activeId && !s.agentPage ? conversationToOpen(s) : undefined;
    if (open) void s.select(open.id, true);
  },

  send: async (text, images = [], conversationId) => {
    const id = conversationId ?? get().activeId;
    if (!id) return false;
    try {
      await api.send(id, text, images);
      if (get().activeId === id) set({ error: null });
      return true;
    } catch (e) {
      if (get().activeId === id) set({ error: e instanceof Error ? e.message : String(e) });
      return false;
    }
  },

  handle: (e) => {
    const removed = e.type === 'conversation.deleted' ? get().conversations.find((c) => c.id === e.conversationId) : undefined;
    const firstBranch = e.type === 'message.created' && e.message.sender === 'system'
      && !get().messages[e.message.conversationId]?.some((message) => message.id === e.message.id)
      ? e.message.blocks.find((block) => block.type === 'work_link' && block.firstForRequest)
      : undefined;
    if (e.type === 'message.created' && e.typingMs) {
      const { id, conversationId } = e.message;
      setTimeout(() => {
        set((s) => {
          if (s.typingReplies[conversationId] !== id) return s;
          const { [conversationId]: _shown, ...typingReplies } = s.typingReplies;
          return { typingReplies };
        });
      }, e.typingMs);
    }
    // A DM moved to another project (its chip, or a `#project` in a message): where its agent runs moved too.
    const was = e.type === 'conversation.changed' && e.conversation.kind === 'direct' ? get().conversations.find((c) => c.id === e.conversation.id) : undefined;
    if (was && e.type === 'conversation.changed' && was.workspaceId !== e.conversation.workspaceId) void get().loadTarget(e.conversation.id);
    set((s) => {
      const liveTurns = reduceLiveTurns(s.liveTurns, e);
      switch (e.type) {
        case 'turn.snapshot':
          return { liveTurns, teamRounds: Object.fromEntries((e.teamRounds ?? []).map((round) => [round.conversationId, round])) };
        case 'team.round':
          return { teamRounds: { ...s.teamRounds, [e.round.conversationId]: e.round } };
        case 'message.created': {
          const { id, conversationId } = e.message;
          const list = s.messages[conversationId] ?? [];
          if (list.some((m) => m.id === id)) return s;
          return {
            messages: { ...s.messages, [conversationId]: [...list, e.message] },
            unread: bump(s.unread, e.message),
            conversations: touch(s.conversations, e.message),
            ...(e.typingMs && { typingReplies: { ...s.typingReplies, [conversationId]: id } }),
          };
        }
        case 'message.updated': {
          const list = s.messages[e.message.conversationId];
          if (!list?.some((m) => m.id === e.message.id)) return s;
          return { messages: { ...s.messages, [e.message.conversationId]: list.map((m) => (m.id === e.message.id ? e.message : m)) } };
        }
        case 'turn.done': {
          const list = s.messages[e.message.conversationId] ?? [];
          const seen = list.some((m) => m.id === e.message.id);
          const messages = seen ? list : [...list, e.message];
          return { messages: { ...s.messages, [e.message.conversationId]: messages }, liveTurns, unread: seen ? s.unread : bump(s.unread, e.message), conversations: touch(s.conversations, e.message) };
        }
        case 'conversation.cleared': {
          const { [e.conversationId]: _round, ...teamRounds } = s.teamRounds;
          const conversations = s.conversations.map((c) => (c.id === e.conversationId ? { ...c, lastMessageAt: null } : c));
          return { teamRounds, conversations, messages: { ...s.messages, [e.conversationId]: [] }, liveTurns, approvals: { ...s.approvals, [e.conversationId]: [] }, unread: { ...s.unread, [e.conversationId]: 0 } };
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
          // The newest message's time only moves forward (a message event may have got here first).
          const merge = (c: ConversationWithMembers): ConversationWithMembers => ({ ...e.conversation, lastMessageAt: newer(e.conversation.lastMessageAt, c.lastMessageAt) });
          return { conversations: has ? s.conversations.map((c) => (c.id === e.conversation.id ? merge(c) : c)) : [...s.conversations, e.conversation] };
        }
        case 'approval.resolved': {
          const cid = e.approval.conversationId;
          return { approvals: { ...s.approvals, [cid]: (s.approvals[cid] ?? []).filter((a) => a.id !== e.approval.id) } };
        }
        case 'conversation.deleted': {
          const { [e.conversationId]: _round, ...teamRounds } = s.teamRounds;
          return { conversations: s.conversations.filter((c) => c.id !== e.conversationId), liveTurns, teamRounds };
        }
        case 'queue.changed': {
          const { [e.conversationId]: _drop, ...rest } = s.queues;
          return { queues: e.waves.length ? { ...rest, [e.conversationId]: e.waves } : rest };
        }
        default:
          return liveTurns === s.liveTurns ? s : { liveTurns };
      }
    });
    // The conversation on screen is read as its replies arrive.
    if ((e.type === 'message.created' || e.type === 'turn.done') && e.message.sender !== 'user') {
      const s = get();
      if (e.message.conversationId === s.activeId && canMarkRead(s) && s.holdUnread !== s.activeId) s.markRead(s.activeId);
    }
    // The first branch is the handoff. Additional branch cards stay available in the originating conversation.
    if (e.type === 'message.created' && firstBranch?.type === 'work_link') {
      const s = get();
      if (s.view === 'chat' && s.activeId === e.message.conversationId && !s.agentPage && !agentEditor(s)
        && s.conversations.some((c) => c.id === firstBranch.conversationId && !c.archivedAt)) {
        void s.showInChat(firstBranch.conversationId, null).catch(() => { /* The card can reopen it. */ });
      }
    }
    // Another tab changed agents or workspaces, or deleted the open conversation: catch up.
    if (e.type === 'agents.changed') void get().refresh().catch(() => { /* the next event or reload fixes it */ });
    if (e.type === 'workspaces.changed') void get().loadWorkspaces().catch(() => { /* same */ });
    if (e.type === 'setup.changed') void useSetup.getState().load();
    // The other laptop's data replaced this one's: start over from it.
    if (e.type === 'data.reloaded') window.location.reload();
    if (e.type === 'conversation.deleted' && e.conversationId === get().activeId) {
      const next = conversationAfterRemoval(get(), removed?.workspaceId);
      if (next) void get().select(next.id, true); else set({ activeId: null });
      if (get().details.conversationId === e.conversationId) get().closeDetails();
    }
  },

  details: { open: false, tab: 'about', conversationId: null },
  openDetails: (tab = 'about', conversationId) => set({ details: { open: true, tab, conversationId: conversationId ?? get().activeId } }),
  closeDetails: () => set((s) => ({ details: { ...s.details, open: false } })),
  membersDialog: null,
  openMembers: (channelId, screen = 'members') => set((s) => ({ membersDialog: { channelId, screen }, details: { ...s.details, open: false } })),
  closeMembers: () => set({ membersDialog: null }),
  // The board covers every project (stage 47): nothing switches. A Project filter that would hide the task is cleared.
  openTask: async (taskId, workspaceId) => {
    set(withoutEditor);
    get().setView('task');
    const t = useTasks.getState();
    if (t.filter && !t.filter.includes(workspaceId)) t.setFilter(null);
    await t.load();
    useTasks.getState().setOpen({ mode: 'edit', id: taskId });
  },
  openConversation: async (conversationId) => {
    set(withoutEditor);
    await get().showInChat(conversationId, null);
  },
  showInChat: async (conversationId, messageId) => {
    const known = () => get().conversations.some((c) => c.id === conversationId);
    // A search result, a card or a task can outlive its conversation. One made just now may not have arrived yet.
    if (get().loaded && !known()) {
      await get().refresh();
      if (!known()) { useMenu.getState().showToast('That conversation no longer exists'); return; }
    }
    const from = get().view;
    // The conversation first, then the view, so Back goes straight to where the user was.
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
    if (id === get().activeId) {
      set((s) => ({ agentPage: null, ...revealIn(s, id) }));
      saveSidebar(get());
      get().onVisible(); // what arrived while it was covered is read
      return true;
    }
    await get().select(id, true);
    return true;
  },

  createChannel: async (workspaceId, title, memberIds, branch, kind) => {
    const conv = await api.createConversation({ title, memberIds, workspaceId, branch, kind });
    await get().refresh();
    await get().showInChat(conv.id, null);
  },
  archive: async ({ conversationId, taskId }, stop = false) => {
    const r = conversationId ? await api.archiveConversation(conversationId, stop) : await api.archiveTask(taskId!, stop);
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
  answerProjectOffer: async (messageId, accept) => {
    try { await api.answerProjectOffer(messageId, accept); set({ error: null }); return true; }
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
    if (patch.branch !== undefined || patch.workspaceId !== undefined) void get().loadTarget(id);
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
  jumpToMessage: async (conversationId, messageId, reveal = true) => {
    // Without `reveal` (Activity's own first pick) the sidebar's list and Home stay as they are.
    if (!reveal) { if (conversationId !== get().activeId) await get().select(conversationId); }
    else if (!(await get().trySelect(conversationId))) return;
    if (!messageId) return;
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
    const [conversations, agents] = await Promise.all([api.conversations(), api.agents().catch(() => get().agents)]);
    const { activeId, conversations: before } = get();
    set({ conversations, agents });
    if (!activeId || conversations.some((c) => c.id === activeId)) return;
    const next = conversationAfterRemoval(get(), before.find((c) => c.id === activeId)?.workspaceId);
    if (next) await get().select(next.id, true);
    else set({ activeId: null });
  },
}));

const newer = (a: string | null | undefined, b: string | null | undefined): string | null => ((a ?? '') > (b ?? '') ? a ?? null : b ?? null);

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

/** What the sidebar shows (stage 47): every project's channels that aren't archived, and every DM. */
export function visibleConversations(conversations: ConversationWithMembers[]): ConversationWithMembers[] {
  return conversations.filter((c) => c.kind === 'direct' || !c.archivedAt);
}

const LAST_KEY = 'agent-chat.lastConversation';

/** What Chat opens when no conversation is: the last one open in this browser, if the sidebar still shows it, else the
 *  Manager's DM, else anything the sidebar shows. */
export function conversationToOpen({ conversations }: Pick<State, 'conversations'>): ConversationWithMembers | undefined {
  const visible = visibleConversations(conversations);
  let last: string | null = null;
  try { last = localStorage.getItem(LAST_KEY); } catch { /* not remembered */ }
  return visible.find((c) => c.id === last) ?? adminDm(visible) ?? visible[0];
}

function conversationAfterRemoval({ conversations, chatMode }: Pick<State, 'conversations' | 'chatMode'>, workspaceId?: string | null) {
  const inTab = visibleConversations(conversations).filter((c) => sidebarMode(c) === chatMode);
  const sameProject = workspaceId ? inTab.filter((c) => c.workspaceId === workspaceId) : [];
  return sameProject.find((c) => c.isMain) ?? conversationToOpen({ conversations: sameProject.length ? sameProject : inTab });
}

/** The list Home's sidebar showed last in this browser, or null the first time. */
function readChatMode(): ChatMode | null {
  try { const v = localStorage.getItem(MODE_KEY); return v === 'general' || v === 'projects' ? v : null; } catch { return null; }
}

/** Saves the sidebar's list and its closed groups. */
function saveSidebar(s: Pick<State, 'chatMode' | 'closedProjects'>): void {
  try { localStorage.setItem(MODE_KEY, s.chatMode); } catch { /* Chat again next time */ }
  saveClosedProjects(s.closedProjects);
}

/** The list a conversation lives in (stage 50): a project's channel in Work, a DM or a channel with no project in
 *  Chat. Null when it has no row in either (an archived channel) or isn't known (still loading). */
export function modeOf(conversations: ConversationWithMembers[], id: string): ChatMode | null {
  const c = conversations.find((x) => x.id === id);
  if (!c || (c.kind === 'group' && c.archivedAt)) return null;
  return sidebarMode(c);
}

const sidebarMode = (c: ConversationWithMembers): ChatMode => c.kind === 'group' && c.workspaceId ? 'projects' : 'general';

/** The closed group holding a project's thread, which must open so the thread is marked; null when it has none or the
 *  group is open (a DM or a channel with no project has no group). */
export function groupToOpen(conversations: ConversationWithMembers[], closedProjects: string[], activeId: string | null): string | null {
  const c = conversations.find((x) => x.id === activeId);
  const ws = c?.kind === 'group' && !c.archivedAt ? c.workspaceId : null;
  return ws && closedProjects.includes(ws) ? ws : null;
}

/** What opening a conversation changes in the sidebar: its list, and its project's group opened. */
function revealIn(s: Pick<State, 'conversations' | 'closedProjects' | 'chatMode'>, id: string): Pick<State, 'chatMode' | 'closedProjects'> {
  const ws = groupToOpen(s.conversations, s.closedProjects, id);
  return { chatMode: modeOf(s.conversations, id) ?? s.chatMode, closedProjects: ws ? s.closedProjects.filter((x) => x !== ws) : s.closedProjects };
}

function readClosedProjects(): string[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; }
  catch { return []; }
}
function saveClosedProjects(ids: string[]): void {
  try { localStorage.setItem(CLOSED_KEY, JSON.stringify(ids)); } catch { /* open again next time */ }
}

/** The project list after moving one to `index` (counted without it), as the server does it. */
export function applyWorkspaceMove(workspaces: WorkspaceInfo[], id: string, index: number): WorkspaceInfo[] {
  const others = workspaces.filter((w) => w.id !== id);
  const moved = workspaces.find((w) => w.id === id);
  if (!moved) return workspaces;
  const position = positionAt(others, Math.max(0, Math.min(index, others.length)));
  return [...others, { ...moved, position }].sort((a, b) => a.position - b.position);
}

/** A new message is now its conversation's newest: a project's channels are ordered by it. */
function touch(conversations: ConversationWithMembers[], message: Message): ConversationWithMembers[] {
  if (!conversations.some((c) => c.id === message.conversationId && (c.lastMessageAt ?? '') < message.createdAt)) return conversations;
  return conversations.map((c) => (c.id === message.conversationId ? { ...c, lastMessageAt: message.createdAt } : c));
}

/** The DM with the admin: pinned first in the sidebar, where the app is set up and the cleanup reminder lands. */
export const adminDm = (conversations: ConversationWithMembers[]) => conversations.find((c) => c.kind === 'direct' && c.members[0]?.admin);

/** True while agents run or wait in the queue in a conversation: clearing its history would be refused. */
export function isWorking(s: { liveTurns: Record<string, LiveTurn>; queues: Record<string, string[][]> }, conversationId: string): boolean {
  return liveTurnsFor(s.liveTurns, conversationId).length > 0 || (s.queues[conversationId]?.length ?? 0) > 0;
}

/** The conversations with a turn running. Changes only when a turn starts or ends, not while its text streams in. */
export function useLiveConversationIds(): ReadonlySet<string> {
  const key = useStore((s) => [...new Set(Object.values(s.liveTurns).map((t) => t.conversationId))].sort().join('\n'));
  return useMemo(() => new Set(key ? key.split('\n') : []), [key]);
}

/** The turns currently running in a conversation, in start order. */
export function liveTurnsFor(turns: Record<string, LiveTurn>, conversationId: string): LiveTurn[] {
  return Object.values(turns).filter((t) => t.conversationId === conversationId);
}

/** Streamed text arrives in small pieces, dozens a second for each agent. They are held this long and passed on as one
 *  piece per turn: with a render for every piece, the chat froze while several agents wrote at once. */
const DELTA_FLUSH_MS = 50;

export function connectWebSocket(): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let opened = false;
  const deltas = new Map<string, string>();
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  const dispatch = (e: ServerEvent) => {
    useStore.getState().handle(e);
    useTasks.getState().handle(e);
    useActivity.getState().handle(e);
    for (const fn of serverEventListeners) {
      try { fn(e); } catch (err) { console.error('server event listener failed:', err); }
    }
  };
  const flush = () => {
    clearTimeout(flushTimer);
    flushTimer = undefined;
    const held = [...deltas];
    deltas.clear();
    if (closed) return;
    for (const [turnId, text] of held) dispatch({ type: 'turn.delta', turnId, text });
  };
  const open = () => {
    if (closed) return;
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => {
      if (closed) return;
      const s = useStore.getState();
      // After a reconnect, anything may have changed while we were away (the first open races load(), which covers it).
      if (opened) { void s.refresh().catch(() => {}); void s.loadWorkspaces().catch(() => {}); }
      opened = true;
      void s.loadQueues();
      if (s.activeId) void s.select(s.activeId);
      void s.loadUnread();
      void useActivity.getState().load();
      if (useTasks.getState().loaded) void useTasks.getState().load();
    };
    ws.onmessage = (ev) => {
      if (closed) return;
      const e = JSON.parse(ev.data) as ServerEvent;
      if (e.type === 'turn.delta') {
        deltas.set(e.turnId, (deltas.get(e.turnId) ?? '') + e.text);
        flushTimer ??= setTimeout(flush, DELTA_FLUSH_MS);
        return;
      }
      // Text held back comes first: a turn's next block or its end must not overtake it.
      if (deltas.size) flush();
      dispatch(e);
    };
    ws.onclose = () => { if (!closed) setTimeout(open, 1000); };
  };
  open();
  return () => { closed = true; clearTimeout(flushTimer); ws?.close(); };
}
