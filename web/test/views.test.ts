// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivityItem, Agent, ConversationWithMembers, Message, Task, UsageOverview, UsagePeriod, WorkspaceInfo } from 'shared';
import { conversationToOpen, useStore } from '../src/store.ts';
import { useActivity } from '../src/activity.ts';
import { trackNav, useNav } from '../src/nav.ts';
import { openActivityItem } from '../src/notify.ts';
import { useOnboarding } from '../src/onboarding.ts';
import { useTasks } from '../src/tasks.ts';
import UsageStats from '../src/components/UsageStats.tsx';
import MessagePane from '../src/components/MessagePane.tsx';
import { useUsage } from '../src/usage.ts';

MotionGlobalConfig.skipAnimations = true; // happy-dom rejects a cancelled one

const agent = (id: string, over: Partial<Agent> = {}) => ({ id, name: id, slug: id, avatar: '', description: '', persona: '', engine: 'claude', createdAt: '', updatedAt: '', ...over }) as Agent;
const admin = agent('Admin', { admin: true }), bea = agent('Bea');
const ws = (id: string) => ({ id, name: `Workspace ${id}`, color: '', logo: '', path: `/${id}`, createdAt: '', isGit: true, branch: 'main' }) as unknown as WorkspaceInfo;
const conv = (id: string, workspaceId: string | null, over: Partial<ConversationWithMembers> = {}) => ({
  id, kind: workspaceId ? 'group' : 'direct', title: id, workspaceId, branch: null, createdAt: '', position: 1, starred: false, archivedAt: null,
  members: workspaceId ? [admin, bea] : [bea], taskId: workspaceId ? `t-${id}` : null, mode: 'work', ...over,
}) as unknown as ConversationWithMembers;
const task = (id: string, workspaceId: string, over: Partial<Task> = {}): Task => ({
  id, workspaceId, title: id, description: '', status: 'in_progress', assignee: null, priority: 'medium', branch: null, conversationId: null, position: 1,
  prUrl: null, lastReport: null, startError: null, archivedAt: null, channel: null, createdAt: '', updatedAt: '', ...over,
});
const stats = (period: UsagePeriod, over: Partial<UsageOverview> = {}): UsageOverview => ({ period, usd: 0, replies: 0, finishedTasks: 0, channels: [], direct: { usd: 0, replies: 0 }, ...over });

const CONVERSATIONS = [conv('dm-admin', null, { members: [admin] }), conv('dm-bea', null), conv('a1', 'A'), conv('a2', 'A', { position: 2 }), conv('b1', 'B')];

/** The server: what each URL answers. A function can wait, or throw. */
let answers: Record<string, unknown>;
const later = () => { let go!: () => void; const p = new Promise<void>((r) => { go = r; }); return { p, go }; };
const settle = () => new Promise((r) => setTimeout(r, 5));
const s = () => useStore.getState();

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  answers = {
    '/api/workspaces': { workspaces: [ws('A'), ws('B')], legacyWorktrees: [] },
    '/api/conversations': CONVERSATIONS, '/api/profile': { displayName: 'Sam', avatar: 'tpl:initials' }, '/api/unread': {},
    '/api/settings': { tipsSeen: [] }, '/api/agents-last-used': {}, '/api/activity': [], '/api/tasks': [],
    '/api/overview?period=week': stats('week'), '/api/overview?period=month': stats('month'), '/api/overview?period=all': stats('all'),
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const a = answers[url] ?? answers[url.split('?')[0]];
    return Response.json((typeof a === 'function' ? await (a as () => unknown)() : a) ?? []);
  }));
  useStore.setState({ loaded: false, view: 'chat', activeId: null, agentPage: null, conversations: [], workspaces: [], panel: null, liveTurns: {}, messages: {}, loadedMsgs: {}, highlightId: null, chatMode: 'general', closedProjects: [] });
  useOnboarding.setState({ tipsSeen: null, tipOpen: {} });
  useActivity.setState({ items: [], loaded: false, filter: 'all' });
  useUsage.setState({ period: 'week', scope: null, stats: null, statsFailed: false });
  useStore.setState({ account: null });
  useNav.setState({ places: [], index: -1 });
});
// What a test set off without waiting for it still asks the server: let it finish first.
afterEach(async () => { await settle(); vi.unstubAllGlobals(); });

describe('where the app opens', () => {
  it('opens on Chat: Home is gone (stage 48)', async () => {
    expect(useStore.getInitialState().view).toBe('chat');
    await s().load();
    expect(s()).toMatchObject({ view: 'chat', activeId: 'dm-admin' });
  });

  it('delayed tip settings do not block the app or change the user’s view', async () => {
    const settings = later();
    answers['/api/settings'] = async () => { await settings.p; return { tipsSeen: ['dm'] }; };
    const loading = s().load();
    s().setView('task');
    await loading;
    expect(s()).toMatchObject({ loaded: true, view: 'task', activeId: 'dm-admin' });
    expect(useOnboarding.getState().tipsSeen).toBeNull();
    settings.go();
    await settle();
    expect(useOnboarding.getState().tipsSeen).toEqual(['dm']);
    expect(s().view).toBe('task');
  });

  it('a failed tip settings request leaves Chat available', async () => {
    answers['/api/settings'] = () => { throw new Error('down'); };
    await s().load();
    expect(s()).toMatchObject({ loaded: true, view: 'chat', activeId: 'dm-admin' });
  });

  it('Chat reopens the last conversation, else the admin (a star no longer picks one)', async () => {
    await s().load();
    await s().select('a2');
    useStore.setState({ activeId: null, loaded: false });
    await s().load();
    expect(s().activeId).toBe('a2');
    const open = (conversations: ConversationWithMembers[]) => conversationToOpen({ conversations })?.id;
    const gone = CONVERSATIONS.map((c) => (c.id === 'a2' ? { ...c, archivedAt: 'x' } : c));
    expect(open(CONVERSATIONS)).toBe('a2'); // whichever project it is in
    expect(open(gone)).toBe('dm-admin');
    // Starred is gone from the sidebar: a star left on a channel doesn't choose what opens.
    expect(open(gone.map((c) => (c.id === 'b1' ? { ...c, starred: true } : c)))).toBe('dm-admin');
    expect(open(gone.map((c) => (c.id === 'b1' ? { ...c, starred: true, workspaceId: null } : c)))).toBe('dm-admin');
    expect(open([])).toBeUndefined();
    useStore.setState({ activeId: null, view: 'task' });
    s().setView('chat');
    expect(s().activeId).toBe('a2');
  });

  it('a deleted conversation changes what is open behind another view, not the view', async () => {
    await s().load();
    await s().select('a1');
    s().setView('task');
    s().handle({ type: 'conversation.deleted', conversationId: 'a1' });
    await settle();
    expect(s()).toMatchObject({ view: 'task', activeId: 'dm-admin' });
  });

  it('opens on the last list and conversation; the first time ever on Chat, on the Manager (stages 50 and 56)', async () => {
    await s().load();
    expect(s()).toMatchObject({ chatMode: 'general', activeId: 'dm-admin' });
    expect(localStorage.getItem('agent-chat.chatMode')).toBe('general');
    // A list saved last time is kept, even beside a conversation from the other list.
    s().setChatMode('projects');
    useStore.setState({ activeId: null, loaded: false });
    await s().load();
    expect(s()).toMatchObject({ activeId: 'dm-admin', chatMode: 'projects' });
    // Nothing saved yet (a laptop used before stage 50): the list follows the conversation that opens.
    localStorage.clear();
    localStorage.setItem('agent-chat.lastConversation', 'a2');
    useStore.setState({ activeId: null, loaded: false, chatMode: 'general' });
    await s().load();
    expect(s()).toMatchObject({ activeId: 'a2', chatMode: 'projects' });
  });
});

describe('stage 50: the sidebar follows what opens', () => {
  it('a project channel opens on Work with its group open; a channel with no project or a DM on Chat', async () => {
    answers['/api/conversations'] = [...CONVERSATIONS, conv('ideas', null, { kind: 'group', taskId: null })];
    await s().load();
    s().toggleProject('A');
    s().setView('task');
    await s().openConversation('a2');
    expect(s()).toMatchObject({ view: 'chat', activeId: 'a2', chatMode: 'projects', closedProjects: [] });
    expect(localStorage.getItem('agent-chat.closedProjects')).toBe('[]');
    await s().openConversation('ideas');
    expect(s().chatMode).toBe('general');
    s().setChatMode('projects');
    await s().jumpTo({ conversationTitle: 'dm-bea', message: { id: 'm', conversationId: 'dm-bea' } } as never);
    expect(s().chatMode).toBe('general');
    // Switching by hand never opens anything, and coming back from another view keeps the list.
    s().setChatMode('projects');
    s().setView('activity');
    s().setView('chat');
    expect(s()).toMatchObject({ chatMode: 'projects', activeId: 'dm-bea' });
  });

  it('a link to a deleted conversation says so and leaves everything as it was; one made just now still opens (stage 56)', async () => {
    const { useMenu } = await import('../src/menu.tsx');
    await s().load();
    await s().openConversation('a1');
    await s().jumpTo({ conversationTitle: 'gone', message: { id: 'm', conversationId: 'gone' } } as never);
    expect(s()).toMatchObject({ activeId: 'a1', view: 'chat' });
    expect(useMenu.getState().toast).toBe('That conversation no longer exists');
    answers['/api/conversations'] = [...CONVERSATIONS, conv('fresh', 'A')];
    await s().openConversation('fresh');
    expect(s().activeId).toBe('fresh');
  });

  it("Activity's own first pick keeps Chat's list; an item you pick switches it", async () => {
    const { showActivityItem } = await import('../src/notify.ts');
    await s().load();
    s().setChatMode('projects');
    s().setView('activity');
    const item = (conversationId: string) => ({ id: `i-${conversationId}`, kind: 'mention', conversationId, messageId: 'm', read: true }) as ActivityItem;
    await showActivityItem(item('dm-bea'), false);
    expect(s()).toMatchObject({ activeId: 'dm-bea', chatMode: 'projects' });
    expect(localStorage.getItem('agent-chat.chatMode')).toBe('projects');
    await showActivityItem(item('dm-bea'));
    expect(s()).toMatchObject({ chatMode: 'general' });
  });

  it('stays in Projects and opens the same project after deleting its active channel', async () => {
    await s().load();
    await s().openConversation('a1');
    s().handle({ type: 'conversation.deleted', conversationId: 'a1' });
    await settle();
    expect(s()).toMatchObject({ activeId: 'a2', chatMode: 'projects' });
  });

  it('stays in Projects after deleting the active channel when the event did not arrive before refresh', async () => {
    await s().load();
    await s().openConversation('a1');
    answers['/api/conversations'] = [CONVERSATIONS[0], CONVERSATIONS[1], CONVERSATIONS[4]];
    await s().refresh();
    expect(s()).toMatchObject({ activeId: 'b1', chatMode: 'projects' });
  });

  it('opens only the first branch automatically and lets the user reopen either branch from the planning channel', async () => {
    const source = conv('planning', 'A', { mode: 'discuss', taskId: null });
    const first = conv('first', 'A', { branch: 'first' });
    const second = conv('second', 'A', { branch: 'second' });
    const note = (channel: ConversationWithMembers, firstForRequest: boolean): Message => ({
      id: `note-${channel.id}`, conversationId: source.id, sender: 'system', agentId: null, kind: 'chat',
      text: `Started [#${channel.title}](#/c/${channel.id}).`, costUsd: null, createdAt: '2026-01-01T10:00:00Z',
      blocks: [{ type: 'work_link', sourceMessageId: 'request', conversationId: channel.id, firstForRequest, title: channel.title }],
    });
    const firstNote = note(first, true);
    answers['/api/conversations'] = [source, first, second];
    await s().load();
    await s().openConversation(source.id);
    s().handle({ type: 'message.created', message: firstNote });
    await settle();
    expect(s()).toMatchObject({ activeId: first.id, chatMode: 'projects' });

    answers[`/api/conversations/${source.id}/messages`] = [firstNote];
    await s().openConversation(source.id);
    s().handle({ type: 'message.created', message: firstNote });
    s().handle({ type: 'message.created', message: note(second, false) });
    expect(s().activeId).toBe(source.id);
    const box = document.body.appendChild(document.createElement('div'));
    const root = createRoot(box);
    try {
      await act(async () => root.render(createElement(MessagePane)));
      const cards = [...box.querySelectorAll<HTMLButtonElement>('article[aria-label="Branch channel created"] button')];
      expect(cards.map((button) => button.textContent)).toEqual(['Open channel', 'Open channel']);
      await act(async () => cards[1].click());
      expect(s().activeId).toBe(second.id);
    } finally {
      await act(async () => root.unmount());
      box.remove();
    }
  });

  it('shows the real branch separately from the channel name and exposes its worktree path', async () => {
    const work = conv('work', 'A', { title: 'New login', branch: 'feature/auth-session' });
    const planning = conv('planning', 'A', { mode: 'discuss', title: 'Planning', taskId: null });
    answers['/api/conversations'] = [work, planning];
    const target = later();
    answers[`/api/conversations/${work.id}/target`] = async () => {
      await target.p;
      return { mode: 'worktree', branch: work.branch, cwd: '/worktrees/A/feature-auth-session', workspaceId: 'A', warning: null };
    };
    await s().load();
    await s().openConversation(work.id);
    const box = document.body.appendChild(document.createElement('div'));
    const root = createRoot(box);
    try {
      await act(async () => root.render(createElement(MessagePane)));
      const branch = () => box.querySelector<HTMLElement>('.composer-bar [aria-label="Current branch"]');
      expect(branch()?.textContent).toBe('Branchfeature/auth-session');
      expect(branch()?.previousElementSibling?.getAttribute('aria-label')).toBe('Mention an agent');
      expect(box.querySelector('header')?.textContent).toContain('New login');
      await act(async () => { target.go(); await settle(); });
      expect(branch()?.getAttribute('data-tip')).toBe('Branch: feature/auth-session\nWorktree: /worktrees/A/feature-auth-session');
      await act(async () => s().openConversation(planning.id));
      expect(branch()).toBeNull();
    } finally {
      target.go();
      await act(async () => root.unmount());
      box.remove();
    }
  });

  it('Back lands on the list of the conversation it shows, with its group opened (stage 50)', async () => {
    await s().load();
    const stop = trackNav();
    await s().openConversation('b1');
    s().setChatMode('general'); // picking the other list on the rail is no new place
    await s().openConversation('dm-bea');
    expect(useNav.getState().places.map((p) => p.activeId)).toEqual(['dm-admin', 'b1', 'dm-bea']);
    s().toggleProject('B');
    useNav.getState().back();
    await settle();
    expect(s()).toMatchObject({ activeId: 'b1', chatMode: 'projects', closedProjects: [] });
    useNav.getState().back();
    await settle();
    expect(s()).toMatchObject({ activeId: 'dm-admin', chatMode: 'general' });
    stop();
  });
});

describe("the rail's DMs and Projects", () => {
  it('bring back the conversation last open in that list, and keep one that is already in it', async () => {
    await s().load();
    await s().openConversation('b1');
    await s().openConversation('dm-bea');
    await s().showList('projects');
    expect(s()).toMatchObject({ view: 'chat', chatMode: 'projects', activeId: 'b1' });
    await s().showList('general');
    expect(s()).toMatchObject({ chatMode: 'general', activeId: 'dm-bea' });
    await s().showList('general');
    expect(s()).toMatchObject({ chatMode: 'general', activeId: 'dm-bea' });
  });
});

describe('going somewhere from another view', () => {
  it('Back from a conversation opened on the Tasks page returns there', async () => {
    await s().load();
    const stop = trackNav();
    s().setView('task');
    await s().openConversation('a2');
    expect(s()).toMatchObject({ view: 'chat', activeId: 'a2' });
    expect(useNav.getState().places.map((p) => [p.view, p.activeId])).toEqual([['chat', 'dm-admin'], ['task', null], ['chat', 'a2']]);
    useNav.getState().back();
    await settle();
    expect(s().view).toBe('task');
    useNav.getState().back();
    await settle();
    expect(s()).toMatchObject({ view: 'chat', activeId: 'dm-admin' });
    stop();
  });

  it('Back and Forward move between channels of any project without switching it, also when pressed fast (stage 47)', async () => {
    await s().load();
    const stop = trackNav();
    await s().openConversation('b1');
    s().setView('task');
    await s().openConversation('a2');
    await s().openConversation('dm-bea');
    const now = () => [s().view, s().activeId];
    const { back, forward } = useNav.getState();
    expect(now()).toEqual(['chat', 'dm-bea']);
    back(); back(); await settle();
    expect(now()).toEqual(['task', 'a2']);
    back(); await settle();
    expect(now()).toEqual(['chat', 'b1']);
    forward(); forward(); await settle();
    expect(now()).toEqual(['chat', 'a2']);
    // Back into a closed group opens it, so the thread's row is marked (stage 50).
    s().toggleProject('B');
    back(); back(); back(); forward(); await settle();
    expect(now()).toEqual(['chat', 'b1']);
    expect(s().closedProjects).toEqual([]);
    await s().openConversation('dm-bea');
    expect(now()).toEqual(['chat', 'dm-bea']);
    expect(useNav.getState().places.map((p) => p.activeId)).toEqual(['dm-admin', 'b1', 'dm-bea']);
    stop();
  });

  it('a search hit, an activity item and a new channel all show in Chat', async () => {
    await s().load();
    const away = () => useStore.setState({ view: 'task', activeId: 'a1' });
    away();
    await s().jumpTo({ conversationTitle: 'a2', message: { id: 'm', conversationId: 'a2' } } as never);
    expect(s()).toMatchObject({ view: 'chat', activeId: 'a2', highlightId: 'm' });
    away();
    await openActivityItem({ id: 'i', kind: 'mention', conversationId: 'dm-bea', messageId: 'm2', read: true } as ActivityItem);
    expect(s()).toMatchObject({ view: 'chat', activeId: 'dm-bea', highlightId: 'm2' });
    away();
    answers['/api/conversations'] = CONVERSATIONS;
    vi.mocked(fetch).mockImplementationOnce(async () => Response.json(CONVERSATIONS[3]));
    await s().createChannel('A', 'a2', ['Bea'], null, 'work');
    expect(s()).toMatchObject({ view: 'chat', activeId: 'a2' });
  });

  it('a task of any project lands on that task on the one board, without switching project (stage 47)', async () => {
    await s().load();
    s().setView('activity');
    answers['/api/tasks'] = [task('ta', 'A'), task('tb', 'B')];
    useTasks.getState().setFilter(['A']); // a filter that would hide it is cleared
    await s().openTask('tb', 'B');
    expect(s().view).toBe('task');
    expect(useTasks.getState()).toMatchObject({ filter: null, open: { mode: 'edit', id: 'tb' } });
    expect(useTasks.getState().tasks.map((t) => t.id)).toEqual(['ta', 'tb']);
  });
});

describe('the Usage store', () => {
  it('drops an answer for a period the user has left, and keeps the old figures until the new ones are in', async () => {
    const week = later();
    await useUsage.getState().loadStats();
    answers['/api/overview?period=month'] = async () => { await week.p; return stats('month', { replies: 30 }); };
    useUsage.getState().setPeriod('month');
    expect(useUsage.getState().stats?.period).toBe('week');
    useUsage.getState().setPeriod('all');
    await settle();
    expect(useUsage.getState().stats?.period).toBe('all');
    week.go();
    await settle();
    expect(useUsage.getState().stats?.period).toBe('all');
    expect(localStorage.getItem('agent-chat.homePeriod')).toBe('all');
  });

  it('an error is an error, not zeros; a failed refresh keeps what is on show', async () => {
    const fail = () => { throw new Error('down'); };
    await useUsage.getState().loadStats();
    answers['/api/overview?period=week'] = fail;
    await useUsage.getState().loadStats();
    expect(useUsage.getState()).toMatchObject({ statsFailed: false, stats: { period: 'week' } });
    answers['/api/overview?period=month'] = fail;
    useUsage.getState().setPeriod('month');
    await settle();
    expect(useUsage.getState()).toMatchObject({ stats: null, statsFailed: true });
  });

});

describe('the Usage section', () => {
  let root: Root;
  const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === label)!;
  const text = () => document.body.textContent ?? '';
  const show = async (workspaceId: string | null) => { await act(async () => { root.render(createElement(UsageStats, { workspaceId })); await settle(); }); };

  beforeEach(async () => {
    document.body.innerHTML = '<div id="host"></div>';
    root = createRoot(document.getElementById('host')!);
    answers['/api/overview?period=week'] = stats('week', {
      usd: 3, replies: 4, finishedTasks: 2, direct: { usd: 1, replies: 1 },
      channels: [{ conversationId: 'b1', title: 'b1', workspaceId: 'B', usd: 2, replies: 2, archived: true }, { conversationId: 'a1', title: 'a1', workspaceId: 'A', usd: 0, replies: 1, archived: false }],
    });
    answers['/api/overview?period=week&workspace=A'] = stats('week', { usd: 0.5, replies: 1, channels: [{ conversationId: 'a1', title: 'a1', workspaceId: 'A', usd: 0.5, replies: 1, archived: false }] });
    await s().load();
  });
  afterEach(async () => { await act(() => root.unmount()); });

  it('every project: the figures, then cost by channel with each channel\'s project and the DMs as one row', async () => {
    await show(null);
    expect(text()).toContain('$3.00');
    expect(text()).toContain('$0.75 per reply');
    const rows = [...document.querySelectorAll('.cost-row')].map((r) => r.textContent);
    expect(rows).toEqual(['#b1 · archivedWWorkspace B$2.002 replies', 'Direct messages$1.001 reply', '#a1WWorkspace A$0.001 reply']);
  });

  it("one project's own figures, never another scope's, even for a moment", async () => {
    await show(null);
    expect(text()).toContain('$3.00');
    await show('A');
    expect(text()).toContain('$0.50');
    expect(text()).not.toContain('$3.00');
    expect([...document.querySelectorAll('.cost-row')].map((r) => r.textContent)).toEqual(['#a1$0.501 reply']);
  });

  it('the period switch works with the arrow keys and says what it covers', async () => {
    await show(null);
    expect(document.querySelector('.usage-period [role="status"]')!.textContent).toBe('Last 7 days');
    const radios = () => [...document.querySelectorAll<HTMLElement>('[role="radio"]')];
    const press = (key: string) => act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); await settle(); });
    expect(radios().map((r) => r.tabIndex)).toEqual([0, -1, -1]);
    await act(() => radios()[0].focus());
    await press('ArrowRight');
    expect(document.activeElement).toBe(radios()[1]);
    expect(radios().map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
    expect(text()).toContain('Last 30 days');
    expect(text()).toContain('No replies in the last 30 days.');
    await press('End');
    expect(text()).toContain('No replies yet.');
    await press('ArrowRight');
    expect(document.activeElement).toBe(radios()[0]);
  });

  it('says when it could not load, and tries again', async () => {
    const good = answers['/api/overview?period=week'];
    answers['/api/overview?period=week'] = () => { throw new Error('down'); };
    await show(null);
    expect(text()).toContain("Couldn't load the usage.");
    answers['/api/overview?period=week'] = good;
    await act(async () => { button('Try again').click(); await settle(); });
    expect(text()).toContain('$3.00');
  });
});
