// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivityItem, Agent, ConversationWithMembers, HomePeriod, HomeStats, Task, WorkspaceInfo } from 'shared';
import { conversationToOpen, useStore } from '../src/store.ts';
import { useActivity } from '../src/activity.ts';
import { useHome, watchHome } from '../src/home.ts';
import { trackNav, useNav } from '../src/nav.ts';
import { openActivityItem } from '../src/notify.ts';
import { useOnboarding } from '../src/onboarding.ts';
import { useTasks } from '../src/tasks.ts';
import HomePage from '../src/components/HomePage.tsx';
import UsageStats from '../src/components/UsageStats.tsx';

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
const stats = (period: HomePeriod, over: Partial<HomeStats> = {}): HomeStats => ({ period, usd: 0, replies: 0, finishedTasks: 0, channels: [], direct: { usd: 0, replies: 0 }, ...over });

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
  useStore.setState({ loaded: false, view: 'chat', activeId: null, agentPage: null, conversations: [], workspaces: [], panel: null, liveTurns: {}, messages: {}, loadedMsgs: {}, highlightId: null });
  useOnboarding.setState({ tipsSeen: null, tipOpen: {} });
  useActivity.setState({ items: [], loaded: false, filter: 'all' });
  useHome.setState({ period: 'week', scope: null, stats: null, tasks: null, lines: {}, statsFailed: false, tasksFailed: false });
  useStore.setState({ account: null });
  useNav.setState({ places: [], index: -1 });
});
// What a test set off without waiting for it still asks the server: let it finish first.
afterEach(async () => { await settle(); vi.unstubAllGlobals(); });

describe('where the app opens', () => {
  it('delayed tip settings do not block the app or change the user’s view', async () => {
    const settings = later();
    answers['/api/settings'] = async () => { await settings.p; return { tipsSeen: ['dm'] }; };
    const loading = s().load();
    s().setView('home');
    await loading;
    expect(s()).toMatchObject({ loaded: true, view: 'home', activeId: 'dm-admin' });
    expect(useOnboarding.getState().tipsSeen).toBeNull();
    settings.go();
    await settle();
    expect(useOnboarding.getState().tipsSeen).toEqual(['dm']);
    expect(s().view).toBe('home');
  });

  it('a failed tip settings request leaves Chat available', async () => {
    answers['/api/settings'] = () => { throw new Error('down'); };
    await s().load();
    expect(s()).toMatchObject({ loaded: true, view: 'chat', activeId: 'dm-admin' });
  });

  it('Chat reopens the last conversation, else the first starred channel, else the admin', async () => {
    await s().load();
    await s().select('a2');
    useStore.setState({ activeId: null, loaded: false });
    await s().load();
    expect(s().activeId).toBe('a2');
    const open = (conversations: ConversationWithMembers[]) => conversationToOpen({ conversations })?.id;
    const gone = CONVERSATIONS.map((c) => (c.id === 'a2' ? { ...c, archivedAt: 'x' } : c));
    expect(open(CONVERSATIONS)).toBe('a2'); // whichever project it is in
    expect(open(gone)).toBe('dm-admin');
    // Only a channel with no project can be starred (stage 48): an old star on a project thread doesn't count.
    expect(open(gone.map((c) => (c.id === 'b1' ? { ...c, starred: true } : c)))).toBe('dm-admin');
    expect(open(gone.map((c) => (c.id === 'b1' ? { ...c, starred: true, workspaceId: null } : c)))).toBe('b1');
    expect(open([])).toBeUndefined();
    useStore.setState({ activeId: null, view: 'home' });
    s().setView('chat');
    expect(s().activeId).toBe('a2');
  });

  it('a deleted conversation changes what is open behind Home, not the view', async () => {
    await s().load();
    await s().select('a1');
    s().setView('home');
    s().handle({ type: 'conversation.deleted', conversationId: 'a1' });
    await settle();
    expect(s()).toMatchObject({ view: 'home', activeId: 'dm-admin' });
  });
});

describe('going somewhere from Home', () => {
  it('Back from a conversation opened on Home returns to Home', async () => {
    await s().load();
    const stop = trackNav();
    s().setView('home');
    await s().openConversation('a2');
    expect(s()).toMatchObject({ view: 'chat', activeId: 'a2' });
    expect(useNav.getState().places.map((p) => [p.view, p.activeId])).toEqual([['chat', 'dm-admin'], ['home', null], ['chat', 'a2']]);
    useNav.getState().back();
    await settle();
    expect(s().view).toBe('home');
    useNav.getState().back();
    await settle();
    expect(s()).toMatchObject({ view: 'chat', activeId: 'dm-admin' });
    stop();
  });

  it('Back and Forward move between channels of any project without switching it, also when pressed fast (stage 47)', async () => {
    await s().load();
    const stop = trackNav();
    await s().openConversation('b1');
    s().setView('home');
    await s().openConversation('a2');
    await s().openConversation('dm-bea');
    const now = () => [s().view, s().activeId];
    const { back, forward } = useNav.getState();
    expect(now()).toEqual(['chat', 'dm-bea']);
    back(); back(); await settle();
    expect(now()).toEqual(['home', 'a2']);
    back(); await settle();
    expect(now()).toEqual(['chat', 'b1']);
    forward(); forward(); await settle();
    expect(now()).toEqual(['chat', 'a2']);
    // A link back into a closed group just opens the thread: its group on the Projects page stays closed (stage 48).
    s().toggleProject('B');
    back(); back(); back(); forward(); await settle();
    expect(now()).toEqual(['chat', 'b1']);
    expect(s().closedProjects).toEqual(['B']);
    await s().openConversation('dm-bea');
    expect(now()).toEqual(['chat', 'dm-bea']);
    expect(useNav.getState().places.map((p) => p.activeId)).toEqual(['dm-admin', 'b1', 'dm-bea']);
    stop();
  });

  it('a search hit, an activity item and a new channel all show in Chat', async () => {
    await s().load();
    const home = () => useStore.setState({ view: 'home', activeId: 'a1' });
    home();
    await s().jumpTo({ conversationTitle: 'a2', message: { id: 'm', conversationId: 'a2' } } as never);
    expect(s()).toMatchObject({ view: 'chat', activeId: 'a2', highlightId: 'm' });
    home();
    await openActivityItem({ id: 'i', kind: 'mention', conversationId: 'dm-bea', messageId: 'm2', read: true } as ActivityItem);
    expect(s()).toMatchObject({ view: 'chat', activeId: 'dm-bea', highlightId: 'm2' });
    home();
    answers['/api/conversations'] = CONVERSATIONS;
    vi.mocked(fetch).mockImplementationOnce(async () => Response.json(CONVERSATIONS[3]));
    await s().createChannel('A', 'a2', ['Bea'], null, 'work');
    expect(s()).toMatchObject({ view: 'chat', activeId: 'a2' });
  });

  it('a task of any project lands on that task on the one board, without switching project (stage 47)', async () => {
    await s().load();
    s().setView('home');
    answers['/api/tasks?all=1'] = [task('ta', 'A'), task('tb', 'B')];
    useTasks.getState().setFilter('A'); // a filter that would hide it is cleared
    await s().openTask('tb', 'B');
    expect(s().view).toBe('task');
    expect(useTasks.getState()).toMatchObject({ filter: null, open: { mode: 'edit', id: 'tb' } });
    expect(useTasks.getState().tasks.map((t) => t.id)).toEqual(['ta', 'tb']);
  });
});

describe('the Home store', () => {
  it('drops an answer for a period the user has left, and keeps the old figures until the new ones are in', async () => {
    const week = later();
    await useHome.getState().loadStats();
    answers['/api/overview?period=month'] = async () => { await week.p; return stats('month', { replies: 30 }); };
    useHome.getState().setPeriod('month');
    expect(useHome.getState().stats?.period).toBe('week');
    useHome.getState().setPeriod('all');
    await settle();
    expect(useHome.getState().stats?.period).toBe('all');
    week.go();
    await settle();
    expect(useHome.getState().stats?.period).toBe('all');
    expect(localStorage.getItem('agent-chat.homePeriod')).toBe('all');
  });

  it('an error is an error, not zeros; a failed refresh keeps what is on show', async () => {
    const fail = () => { throw new Error('down'); };
    await useHome.getState().load();
    answers['/api/overview?period=week'] = fail; answers['/api/tasks'] = fail;
    await useHome.getState().load();
    expect(useHome.getState()).toMatchObject({ statsFailed: false, tasksFailed: false, tasks: [] });
    answers['/api/overview?period=month'] = fail;
    useHome.getState().setPeriod('month');
    await settle();
    expect(useHome.getState()).toMatchObject({ stats: null, statsFailed: true });
  });

  it('reloads once after a burst of changes, and not after it is left', async () => {
    vi.useFakeTimers();
    const listeners = new Set<(e: never) => void>();
    const load = vi.fn(async () => {});
    const real = useHome.getState().load;
    useHome.setState({ load });
    const stop = watchHome(listeners as never);
    const fire = (type: string) => listeners.forEach((fn) => fn({ type } as never));
    fire('turn.delta'); vi.advanceTimersByTime(1000);
    expect(load).toHaveBeenCalledTimes(1);
    fire('turn.done'); fire('task.changed'); vi.advanceTimersByTime(1000);
    expect(load).toHaveBeenCalledTimes(2);
    fire('task.deleted'); stop(); vi.advanceTimersByTime(1000);
    expect(load).toHaveBeenCalledTimes(2);
    expect(listeners.size).toBe(0);
    useHome.setState({ load: real });
    vi.useRealTimers();
  });
});

describe('the Home page', () => {
  let root: Root;
  const text = () => document.body.textContent ?? '';
  const section = (id: string) => document.getElementById(id)!.closest('section')!;
  const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === label)!;
  const show = async () => { await act(async () => { root.render(createElement(HomePage)); await settle(); }); };

  // Newest first: b1 (in B), the DM with Bea (in no project), a2, then a1 and dm-admin. A seventh one is archived.
  const at = (day: number) => `2026-01-0${day}T00:00:00.000Z`;
  const RECENT = [
    conv('dm-admin', null, { members: [admin], lastMessageAt: at(1) }), conv('dm-bea', null, { lastMessageAt: at(5) }),
    conv('a1', 'A', { lastMessageAt: at(2) }), conv('a2', 'A', { position: 2, lastMessageAt: at(3) }), conv('b1', 'B', { lastMessageAt: at(6) }),
    conv('old', 'B', { lastMessageAt: at(9), archivedAt: at(9) }), conv('a3', 'A', { lastMessageAt: null }),
  ];

  beforeEach(async () => {
    document.body.innerHTML = '<div id="host"></div>';
    root = createRoot(document.getElementById('host')!);
    answers['/api/conversations'] = RECENT;
    answers['/api/tasks'] = [task('ta1', 'A'), task('ta2', 'A', { status: 'review' }), task('tb', 'B')];
    answers['/api/last-lines'] = { b1: { sender: 'agent', agentId: 'Bea', text: 'The **build** is green', createdAt: at(6) }, 'dm-bea': { sender: 'user', agentId: null, text: 'Thanks!', createdAt: at(5) } };
    answers['/api/activity'] = [
      { id: 'i1', kind: 'ask', conversationId: 'b1', messageId: 'm', agentId: 'Bea', text: 'See this', read: false, createdAt: at(6) },
      { id: 'i4', kind: 'mention', conversationId: 'b1', messageId: 'm', agentId: 'Bea', text: 'Hi', read: false, createdAt: at(7) }, // in Messages, not counted on Home
      { id: 'i2', kind: 'approval', conversationId: 'a2', messageId: null, agentId: 'Bea', text: 'Run it?', read: false, createdAt: at(3) },
      { id: 'i3', kind: 'reply', conversationId: 'dm-bea', messageId: null, agentId: 'Bea', text: 'Done', read: true, createdAt: at(5) },
    ];
    await s().load();
    await useActivity.getState().load();
    await settle();
    useStore.setState({ view: 'home', liveTurns: { t: { turnId: 't', conversationId: 'a2', agentId: 'Bea', blocks: [], liveText: 'Reading the code', startedAt: new Date().toISOString() } } });
    await show();
  });
  afterEach(async () => { await act(() => root.unmount()); });

  const rows = () => [...section('continue').querySelectorAll('li')].map((r) => r.textContent);
  const project = (name: string) => [...document.querySelectorAll<HTMLElement>('.home-project')].find((p) => p.textContent!.includes(name))!;

  it('Needs you is one line that opens Activity on its Needs you tab, or a quiet "All caught up"', async () => {
    useActivity.getState().setFilter('messages'); // a tab picked there earlier
    expect(button('2 things need you')).toBeTruthy();
    await act(async () => { button('2 things need you').click(); await settle(); });
    expect(s().view).toBe('activity');
    expect(useActivity.getState().filter).toBe('needs');
    await act(async () => { useStore.setState({ view: 'home' }); useActivity.setState({ items: useActivity.getState().items.map((i) => ({ ...i, read: true })) }); await settle(); });
    expect(text()).toContain('All caught up');
    expect(text()).not.toContain('need you');
  });

  it('Continue shows the latest 5 conversations, channels and DMs mixed, each with its project, last line and status', async () => {
    // The W is the logo and the B Bea's face: a workspace or agent without a picture shows its initial.
    expect(rows().map((r) => r!.slice(0, 22))).toEqual(['#b1WWorkspace BBea: Th', 'BBeaNo projectYou: Tha', '#a2WWorkspace ABea: Re', '#a1WWorkspace AJan 2', 'AAdminNo projectJan 1']);
    expect(rows()[0]).toContain('Bea: The build is green'); // markdown marks dropped
    expect(rows()[0]).toContain('Waiting on you');
    expect(rows()[2]).toContain('Bea: Reading the code'); // while it works, its newest words
    expect(rows()[2]).toContain('Waiting on you'); // what needs you wins over working
    expect(text()).not.toContain('#old');
    await act(async () => { useStore.setState({ liveTurns: { t: { turnId: 't', conversationId: 'a1', agentId: 'Bea', blocks: [], startedAt: new Date().toISOString() } } }); await settle(); });
    expect(rows()[3]).toContain('Bea working');
    await act(async () => { section('continue').querySelectorAll('button')[1].click(); await settle(); });
    expect(s()).toMatchObject({ view: 'chat', activeId: 'dm-bea' });
  });

  it("each project says what's happening, continues in its latest channel, and opens Create channel and its usage", async () => {
    expect(project('Workspace A').textContent).toContain('1 waiting on you');
    expect(project('Workspace A').textContent).toContain('1 agent working');
    expect(project('Workspace A').textContent).toContain('2 open tasks');
    expect(project('Workspace B').textContent).toContain('1 open task');
    expect(project('Workspace B').textContent).not.toContain('working');
    expect(project('Workspace B').textContent).toContain('Active');
    const inA = (label: string) => [...project('Workspace A').querySelectorAll('button')].find((b) => b.textContent === label || b.getAttribute('aria-label') === label)!;
    await act(async () => { inA('Create channel in Workspace A').click(); await settle(); });
    expect(s().panel).toEqual({ kind: 'newChannel', workspaceId: 'A' });
    await act(async () => { inA('Workspace A usage').click(); await settle(); });
    expect(s().panel).toEqual({ kind: 'workspaceSettings', workspaceId: 'A', section: 'usage' });
    useStore.setState({ panel: null });
    await act(async () => { inA('2 open tasks, open Workspace A\'s board').click(); await settle(); });
    expect(s().view).toBe('task');
    expect(useTasks.getState().filter).toBe('A');
    useTasks.getState().setFilter(null);
    useStore.setState({ view: 'home' });
    await act(async () => { await settle(); });
    await act(async () => { inA('Continue in #a2').click(); await settle(); });
    expect(s()).toMatchObject({ view: 'chat', activeId: 'a2' });
  });

  it('with nothing yet, says so and offers a way to start', async () => {
    await act(async () => { useStore.setState({ workspaces: [], conversations: RECENT.map((c) => ({ ...c, lastMessageAt: null })) }); await settle(); });
    expect(text()).toContain('Nothing to continue yet');
    expect(text()).toContain('No projects yet');
    await act(async () => { button('Create project').click(); await settle(); });
    expect(s().panel).toEqual({ kind: 'addWorkspace' });
  });

  it('stats, tasks, the team and the Manager card have left Home; Usage opens Account settings', async () => {
    for (const gone of ['Stats', 'Open tasks', 'Team', 'Change', 'By channel']) expect(text()).not.toContain(gone);
    await act(async () => { button('Usage').click(); await settle(); });
    expect(s().account).toBe('usage');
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
