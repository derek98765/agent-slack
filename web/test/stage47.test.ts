// @vitest-environment happy-dom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Agent, ConversationWithMembers, WorkspaceInfo } from 'shared';
import { applyWorkspaceMove, useStore } from '../src/store.ts';
import { orderProjectChannels, shownChannels } from '../src/sidebarOrder.ts';
import { projectMenu } from '../src/menus.ts';
import { cleanItems } from '../src/menu.tsx';
import Sidebar from '../src/components/Sidebar.tsx';

const agent = (id: string, admin = false) => ({ id, name: id, avatar: '', engine: 'claude', ...(admin ? { admin } : {}) }) as Agent;
const ws = (id: string, position: number, over: Partial<WorkspaceInfo> = {}) =>
  ({ id, name: `Project ${id}`, color: '#000', logo: '', path: `/${id}`, position, createdAt: '', isGit: true, branch: 'main', missing: false, ...over }) as WorkspaceInfo;
const conv = (id: string, over: Partial<ConversationWithMembers> = {}): ConversationWithMembers => ({
  id, kind: 'group', title: id, maxAgentTurns: 4, maxCostUsd: null, orchestratorId: null, workspaceId: 'A', branch: null,
  cwdOverride: null, mode: 'work', discussRounds: 2, starred: false, position: 1, createdAt: '2026-01-01', members: [], taskId: 't', lastMessageAt: null, ...over,
});

afterEach(() => {
  localStorage.clear();
  useStore.setState({ loaded: false, conversations: [], workspaces: [], closedProjects: [], activeId: null, liveTurns: {}, unread: {} });
});

describe('stage 47: a project\'s channels', () => {
  const at = (day: number) => `2026-01-${String(day).padStart(2, '0')}`;
  const list = [
    conv('old', { lastMessageAt: at(2) }), conv('general', { isMain: true, taskId: null, lastMessageAt: at(1) }), conv('new', { lastMessageAt: at(9) }),
    conv('busy', { lastMessageAt: at(3) }), conv('quiet', { lastMessageAt: null, createdAt: at(5) }),
  ];

  it('#general first, then the busy ones, then the rest, each by newest message (or creation)', () => {
    expect(orderProjectChannels(list, (c) => c.id === 'busy').map((c) => c.id)).toEqual(['general', 'busy', 'new', 'quiet', 'old']);
  });

  it('shows 5, and never hides a busy or open channel behind Show more', () => {
    const many = Array.from({ length: 8 }, (_, i) => conv(`c${i}`));
    expect(shownChannels(many, () => false, false)).toMatchObject({ hidden: 3 });
    const kept = shownChannels(many, (c) => c.id === 'c6' || c.id === 'c7', false);
    expect(kept.shown.map((c) => c.id)).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'c6', 'c7']);
    expect(kept.hidden).toBe(1);
    expect(shownChannels(many, () => false, true)).toMatchObject({ hidden: 0 });
  });

  it('a new message moves its channel up: the newest time only goes forward', () => {
    useStore.setState({ conversations: [conv('a', { lastMessageAt: at(5) })], messages: {} });
    const message = (createdAt: string) => ({ id: createdAt, conversationId: 'a', sender: 'agent', agentId: 'x', kind: 'text', text: '', blocks: [], costUsd: null, createdAt, reaction: null }) as never;
    useStore.getState().handle({ type: 'message.created', message: message(at(7)) });
    expect(useStore.getState().conversations[0].lastMessageAt).toBe(at(7));
    useStore.getState().handle({ type: 'conversation.changed', conversation: conv('a', { lastMessageAt: null, title: 'renamed' }) });
    expect(useStore.getState().conversations[0]).toMatchObject({ title: 'renamed', lastMessageAt: at(7) });
  });
});

describe('stage 47: project groups', () => {
  it('a reload keeps the groups that were closed', async () => {
    localStorage.setItem('agent-chat.closedProjects', JSON.stringify(['A', 'B']));
    vi.resetModules();
    const fresh = await import('../src/store.ts');
    expect(fresh.useStore.getState().closedProjects).toEqual(['A', 'B']);
    vi.resetModules();
  });

  it('remembers closed groups in this browser, and a link into a closed group opens it', () => {
    useStore.setState({ conversations: [conv('a1'), conv('b1', { workspaceId: 'B' }), conv('dm', { kind: 'direct', workspaceId: null })] });
    useStore.getState().toggleProject('A');
    useStore.getState().toggleProject('B');
    expect(JSON.parse(localStorage.getItem('agent-chat.closedProjects')!)).toEqual(['A', 'B']);
    useStore.getState().revealConversation('dm');
    useStore.getState().revealConversation('b1');
    expect(useStore.getState().closedProjects).toEqual(['A']); // other groups stay as they were
    expect(JSON.parse(localStorage.getItem('agent-chat.closedProjects')!)).toEqual(['A']);
  });

  it('moves a project among the others, as the server does', () => {
    const list = [ws('A', 1), ws('B', 2), ws('C', 3)];
    expect(applyWorkspaceMove(list, 'C', 0).map((w) => w.id)).toEqual(['C', 'A', 'B']);
    expect(applyWorkspaceMove(list, 'A', 9).map((w) => w.id)).toEqual(['B', 'C', 'A']);
    expect(applyWorkspaceMove(list, 'nope', 0)).toBe(list);
  });

  it("a project's ⋯ opens its own settings, Team memory, board and Create channel", () => {
    const labels = cleanItems(projectMenu(ws('A', 1))).map((i) => i.label);
    expect(labels.slice(0, 4)).toEqual(['Project settings', 'Team memory', 'Open board', 'Create channel']);
    const items = cleanItems(projectMenu(ws('A', 1)));
    items[1].onSelect?.();
    expect(useStore.getState().panel).toEqual({ kind: 'workspaceSettings', workspaceId: 'A', section: 'memory' });
    items[3].onSelect?.();
    expect(useStore.getState().panel).toEqual({ kind: 'newChannel', workspaceId: 'A' });
    useStore.setState({ panel: null });
  });

  it('draws Starred across projects, Direct messages, then every project as a group; a closed one adds up its badges', () => {
    // Server rendering reads the store's initial state, so this sets both (last in the file).
    const patch: Partial<ReturnType<typeof useStore.getState>> = {
      loaded: true, workspaces: [ws('A', 1), ws('B', 2, { missing: true })], closedProjects: ['B'],
      conversations: [
        conv('dm-pm', { kind: 'direct', workspaceId: null, title: 'PM', members: [agent('pm', true)] }),
        conv('general', { isMain: true, taskId: null }), conv('fix', { starred: true }),
        conv('b-work', { workspaceId: 'B' }), conv('b-two', { workspaceId: 'B' }),
      ],
      unread: { 'b-work': 2, 'b-two': 1 },
      liveTurns: { t: { turnId: 't', conversationId: 'b-two', agentId: 'x' } as never },
    };
    Object.assign(useStore.getInitialState(), patch);
    const html = renderToStaticMarkup(createElement(Sidebar));
    const order = ['>Chats<', '>Starred<', '>Direct messages<', '>Projects<', '>Project A<', '>Project B<'].map((s) => html.lastIndexOf(s));
    expect(order.every((n, i) => n >= 0 && (i === 0 || n > order[i - 1]))).toBe(true);
    expect(html).toContain('sb-project-tag">Project A<'); // a starred channel names its project
    expect(html).not.toContain('>b-work<'); // B is closed
    expect(html).toContain('aria-label="3 unread"'); // its unread add up
    expect(html).toContain('aria-label="An agent is working"');
    expect(html).toContain("Project B&#x27;s folder is missing: fix it");
    expect(html).not.toContain('ws-stack');
  });
});

describe('stage 47: Create channel asks for the project', () => {
  it('starts in the project whose + opened it, else the last one used, else the first', async () => {
    const { projectToStart, rememberProject } = await import('../src/lastProject.ts');
    const list = [ws('A', 1), ws('B', 2), ws('C', 3)];
    expect(projectToStart(list)).toBe('A');
    rememberProject('C');
    expect(projectToStart(list)).toBe('C');
    expect(projectToStart(list, 'B')).toBe('B');
    expect(projectToStart([ws('A', 1)])).toBe('A'); // the last one is gone
    expect(projectToStart([ws('A', 1)], 'gone')).toBe('A');
    expect(projectToStart([])).toBeNull();
  });
});

describe('stage 47: Tasks covers every project', () => {
  const task = (id: string, workspaceId: string, position: number, status = 'backlog') => ({ id, workspaceId, status, position, title: id }) as never;

  it('the filter narrows the one board to a project', async () => {
    const { visibleTasks } = await import('../src/tasks.ts');
    const all = [task('a1', 'A', 1), task('b1', 'B', 2)];
    expect(visibleTasks(all, null)).toEqual(all);
    expect(visibleTasks(all, 'B').map((t: { id: string }) => t.id)).toEqual(['b1']);
  });

  it('a drop tells the server where it goes among every project\'s cards in the column, hidden ones too', async () => {
    const { boardIndex } = await import('../src/tasks.ts');
    const col = [task('a1', 'A', 1), task('b1', 'B', 2), task('a2', 'A', 3), task('b2', 'B', 4), task('a3', 'A', 5)];
    expect(boardIndex(col, 'a3', 'backlog', 2.5)).toBe(2); // after a1 and b1
    expect(boardIndex(col, 'a1', 'backlog', 99)).toBe(4);
    expect(boardIndex(col, 'b1', 'backlog', 0.5)).toBe(0);
  });

  it('remembers the Project filter in this browser', async () => {
    const { useTasks } = await import('../src/tasks.ts');
    useTasks.getState().setFilter('B');
    expect(localStorage.getItem('agent-chat.taskProject')).toBe('B');
    useTasks.getState().setFilter(null);
    expect(localStorage.getItem('agent-chat.taskProject')).toBeNull();
  });

  it('a new task starts in the filter\'s project, else the last one used for a task', async () => {
    const { projectToStart, rememberProject } = await import('../src/lastProject.ts');
    const list = [ws('A', 1), ws('B', 2)];
    rememberProject('B', 'task');
    expect(projectToStart(list, null, 'task')).toBe('B');
    expect(projectToStart(list, 'A', 'task')).toBe('A');
    expect(projectToStart(list, null)).toBe('A'); // channels remember their own
  });
});
