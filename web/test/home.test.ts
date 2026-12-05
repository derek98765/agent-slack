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
    '/api/workspaces': { workspaces: [ws('A'), ws('B')], selectedId: 'A', legacyWorktrees: [] },
    '/api/conversations': CONVERSATIONS, '/api/profile': { displayName: 'Sam', avatar: 'tpl:initials' }, '/api/unread': {},
    '/api/settings': { tipsSeen: [] }, '/api/agents-last-used': {}, '/api/activity': [], '/api/tasks': [],
    '/api/overview?period=week': stats('week'), '/api/overview?period=month': stats('month'), '/api/overview?period=all': stats('all'),
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/settings' && init?.method === 'PUT') return Response.json({ selectedWorkspaceId: (JSON.parse(String(init.body)) as { selectedWorkspaceId: string }).selectedWorkspaceId });
    const a = answers[url];
    return Response.json((typeof a === 'function' ? await (a as () => unknown)() : a) ?? []);
  }));
  useStore.setState({ loaded: false, view: 'chat', activeId: null, agentPage: null, conversations: [], workspaces: [], selectedWorkspaceId: 'A', panel: null, liveTurns: {}, messages: {}, loadedMsgs: {}, highlightId: null });
  useOnboarding.setState({ tipsSeen: null, tipOpen: {} });
  useActivity.setState({ items: [], loaded: false, filter: 'all' });
  useHome.setState({ period: 'week', stats: null, tasks: null, statsFailed: false, tasksFailed: false });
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
    expect(open(gone.map((c) => (c.id === 'b1' ? { ...c, starred: true } : c)))).toBe('b1');
    expect(open([])).toBeUndefined();
    useStore.setState({ activeId: null, view: 'home' });
    s().setView('chat');
    expect(s().activeId).toBe('a2');
  });

  it('a deleted conversation changes what is open behind Home, not the view; another selected project changes neither', async () => {
    await s().load();
    await s().select('a1');
    s().setView('home');
    s().handle({ type: 'conversation.deleted', conversationId: 'a1' });
    await settle();
    expect(s()).toMatchObject({ view: 'home', activeId: 'dm-admin' });
    await s().select('a2');
    await s().applyWorkspace('B');
    expect(s()).toMatchObject({ view: 'home', activeId: 'a2', selectedWorkspaceId: 'B' });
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
    const now = () => [s().view, s().activeId, s().selectedWorkspaceId];
    const { back, forward } = useNav.getState();
    expect(now()).toEqual(['chat', 'dm-bea', 'A']);
    back(); back(); await settle();
    expect(now()).toEqual(['home', 'a2', 'A']);
    back(); await settle();
    expect(now()).toEqual(['chat', 'b1', 'A']);
    forward(); forward(); await settle();
    expect(now()).toEqual(['chat', 'a2', 'A']);
    // A link back into a closed group opens it.
    s().toggleProject('B');
    back(); back(); back(); forward(); await settle();
    expect(now()).toEqual(['chat', 'b1', 'A']);
    expect(s().closedProjects).toEqual([]);
    await s().openConversation('dm-bea');
    expect(now()).toEqual(['chat', 'dm-bea', 'A']);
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
    expect(s()).toMatchObject({ view: 'task', selectedWorkspaceId: 'A' });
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

  beforeEach(async () => {
    document.body.innerHTML = '<div id="host"></div>';
    root = createRoot(document.getElementById('host')!);
    answers['/api/overview?period=week'] = stats('week', {
      usd: 3, replies: 4, finishedTasks: 2, direct: { usd: 1, replies: 1 },
      channels: [{ conversationId: 'b1', title: 'b1', workspaceId: 'B', usd: 2, replies: 2, archived: true }, { conversationId: 'a1', title: 'a1', workspaceId: 'A', usd: 0, replies: 1, archived: false }],
    });
    answers['/api/tasks'] = [...Array.from({ length: 5 }, (_, i) => task(`low${i}`, 'A', { priority: 'low' })), task('look', 'B', { status: 'review', priority: 'low' })];
    answers['/api/activity'] = [{ id: 'i1', kind: 'mention', conversationId: 'b1', messageId: 'm', agentId: 'Bea', text: 'See this', read: false, createdAt: '2026-01-01T00:00:00.000Z' }];
    await s().load();
    await settle();
    useStore.setState({ view: 'home', liveTurns: { t: { turnId: 't', conversationId: 'b1', agentId: 'Bea', blocks: [], liveText: 'Reading the code', startedAt: new Date().toISOString() } } });
    await show();
  });
  afterEach(async () => { await act(() => root.unmount()); });

  it('says which workspace each item, channel, task and job belongs to, and the same whichever workspace is selected', async () => {
    expect(text()).toContain('Everything across your 2 projects');
    expect(section('needs-you').textContent).toContain('Bea mentioned you in #b1');
    expect(section('needs-you').textContent).toContain('Workspace B');
    // The W is the logo: a workspace without one shows its initial.
    const rows = [...section('stats').querySelectorAll('.cost-row')].map((r) => r.textContent);
    expect(rows).toEqual(['#b1 · archivedWWorkspace B$2.002 replies', 'Direct messages$1.001 reply', '#a1WWorkspace A$0.001 reply']);
    expect(section('tasks').querySelector('li')!.textContent).toBe('lookWWorkspace BLow');
    expect(section('team').textContent).toContain('1 working · 1 idle');
    expect(section('team').querySelector('li')!.textContent).toContain('WWorkspace B#b1Reading the code');
    const before = text();
    await act(async () => { await s().applyWorkspace('B'); });
    expect(text()).toBe(before);
  });

  it('the period switch works with the arrow keys and says what it covers; tasks and team stay as they are', async () => {
    expect(section('stats').querySelector('[role="status"]')!.textContent).toBe('Last 7 days');
    const radios = () => [...document.querySelectorAll<HTMLElement>('[role="radio"]')];
    const press = (key: string) => act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); await settle(); });
    expect(radios().map((r) => r.tabIndex)).toEqual([0, -1, -1]);
    const rest = section('tasks').textContent! + section('team').textContent!;
    await act(() => radios()[0].focus());
    await press('ArrowRight');
    expect(document.activeElement).toBe(radios()[1]);
    expect(radios().map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
    expect(section('stats').textContent).toContain('Last 30 days');
    expect(section('stats').textContent).toContain('No replies in the last 30 days.');
    await press('End');
    expect(section('stats').textContent).toContain('No replies yet.');
    await press('ArrowRight');
    expect(document.activeElement).toBe(radios()[0]);
    expect(section('tasks').textContent! + section('team').textContent!).toBe(rest);
  });

  it('Show all shows all of them here, and each board link opens the board filtered to that project', async () => {
    expect(section('tasks').querySelectorAll('li')).toHaveLength(5);
    await act(() => button('Show all 6').click());
    expect(section('tasks').querySelectorAll('li')).toHaveLength(6);
    const boards = [...section('tasks').querySelectorAll<HTMLElement>('.home-boards button')];
    expect(boards.map((b) => b.getAttribute('aria-label'))).toEqual(["Workspace A's board, 5 open", "Workspace B's board, 1 open"]);
    await act(async () => { boards[1].click(); await settle(); });
    expect(s()).toMatchObject({ view: 'task', selectedWorkspaceId: 'A' });
    expect(useTasks.getState().filter).toBe('B');
    useTasks.getState().setFilter(null);
  });

  it('says when something could not load, and tries again', async () => {
    const good = answers['/api/overview?period=week'];
    answers['/api/overview?period=week'] = () => { throw new Error('down'); };
    await act(async () => { useHome.setState({ stats: null }); await useHome.getState().loadStats(); });
    expect(section('stats').textContent).toContain("Couldn't load the stats.");
    answers['/api/overview?period=week'] = good;
    await act(async () => { button('Try again').click(); await settle(); });
    expect(section('stats').textContent).toContain('$3.00');
  });

  it('keeps the overview on Home without a setup checklist', () => {
    expect(text()).not.toContain('Getting started');
    expect(document.getElementById('stats')).not.toBeNull();
  });
});
