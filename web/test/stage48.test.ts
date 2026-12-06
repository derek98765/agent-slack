// @vitest-environment happy-dom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act } from 'react';
import { MotionGlobalConfig } from 'motion/react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Agent, ConversationWithMembers, WorkspaceInfo } from 'shared';
import { useStore } from '../src/store.ts';
import { channelMenu } from '../src/menus.ts';
import { cleanItems } from '../src/menu.tsx';
import { createRows } from '../src/components/CreateMenu.tsx';
import NewChannelModal from '../src/components/NewChannelModal.tsx';
import Sidebar from '../src/components/Sidebar.tsx';

const agent = (id: string, admin = false) => ({ id, name: id, avatar: '', engine: 'claude', persona: '', ...(admin ? { admin } : {}) }) as Agent;
const ws = (id: string, position: number) =>
  ({ id, name: `Project ${id}`, color: '#000', logo: '', path: `/${id}`, position, createdAt: '', isGit: true, branch: 'main', missing: false }) as WorkspaceInfo;
const conv = (id: string, over: Partial<ConversationWithMembers> = {}): ConversationWithMembers => ({
  id, kind: 'group', title: id, maxAgentTurns: 4, maxCostUsd: null, orchestratorId: null, workspaceId: 'A', branch: null,
  mode: 'work', discussRounds: 2, starred: false, position: 1, archivedAt: null, createdAt: '2026-01-01', members: [], taskId: 't', lastMessageAt: null, ...over,
});
/** Server rendering reads a store's initial state, so a render test sets both. */
function ssrSet(patch: Partial<ReturnType<typeof useStore.getState>>) {
  Object.assign(useStore.getInitialState(), patch);
  useStore.setState(patch);
}
const labels = (c: ConversationWithMembers) => cleanItems(channelMenu(c)).flatMap((i) => (i === 'sep' ? [] : [i.label]));

afterEach(() => {
  localStorage.clear();
  useStore.setState({ loaded: false, conversations: [], workspaces: [], closedProjects: [], activeId: null, liveTurns: {}, unread: {}, panel: null });
});

describe('stage 48: create a channel with no project', () => {
  it('Create channel is always on in the Create menu', () => {
    const rows = createRows();
    expect(rows.map((r) => r.label)).toEqual(['Create agent', 'Create channel', 'Create project']);
    expect(rows.some((r) => r.off)).toBe(false);
  });

  it('the Project select offers every project and No project; it starts on No project unless a project opened it', () => {
    ssrSet({ workspaces: [ws('A', 1), ws('B', 2)], panel: { kind: 'newChannel' } });
    localStorage.setItem('agent-chat.lastChannelProject', 'B'); // the Create menu no longer starts on the last project
    const fromMenu = renderToStaticMarkup(createElement(NewChannelModal));
    expect(fromMenu).toMatch(/aria-label="Project"[^>]*><span class="truncate">No project</);
    expect(fromMenu).toContain('no folder, branch or task card');
    ssrSet({ panel: { kind: 'newChannel', workspaceId: 'B' } });
    const fromProject = renderToStaticMarkup(createElement(NewChannelModal));
    expect(fromProject).toMatch(/aria-label="Project"[^>]*><span class="truncate">Project B</);
    expect(fromProject).toContain('/B');
  });
});

describe('stage 48: the sidebar is for chats', () => {
  it('Channels lists no-project channels, a starred one moves to Starred, and no project shows', () => {
    const admin = agent('pm', true);
    ssrSet({
      loaded: true, workspaces: [ws('A', 1)],
      conversations: [
        conv('ideas', { workspaceId: null, taskId: null, mode: 'discuss' }),
        conv('Council', { workspaceId: null, taskId: null, mode: 'discuss', starred: true }),
        conv('launch', { starred: true }), // a star left on a project thread doesn't count
        conv('dm', { kind: 'direct', workspaceId: null, title: 'PM', members: [admin], taskId: null }),
      ],
    });
    const html = renderToStaticMarkup(createElement(Sidebar));
    const at = (s: string) => html.indexOf(s);
    expect(at('>Channels<')).toBeLessThan(at('>ideas<'));
    expect(at('>ideas<')).toBeLessThan(at('>Starred<'));
    expect(at('>Starred<')).toBeLessThan(at('>Council<'));
    expect(at('>Council<')).toBeLessThan(at('>Direct messages<'));
    expect(html).not.toContain('>launch<');
    expect(html).not.toContain('>Projects<');
  });

  it('shows Channels with a hint to create one while there is none, and no Starred', () => {
    ssrSet({ loaded: true, workspaces: [ws('A', 1)], conversations: [conv('launch')] });
    const html = renderToStaticMarkup(createElement(Sidebar));
    expect(html).toContain('>Channels<');
    expect(html).toContain('Channels are chats with no project');
    expect(html).not.toContain('>Starred<');
  });

  it("a no-project channel's menu has star, rename and archive, but no Make this a task; a project's thread can't be starred", () => {
    const loose = labels(conv('ideas', { workspaceId: null, taskId: null, mode: 'discuss' }));
    expect(loose).toEqual(expect.arrayContaining(['Star this channel', 'Rename', 'Archive', 'Delete channel']));
    expect(loose).not.toContain('Make this a task');
    expect(loose).not.toContain('Open task');
    const inProject = labels(conv('talk', { taskId: null, mode: 'discuss' }));
    expect(inProject).toContain('Make this a task');
    expect(inProject).not.toContain('Star this channel');
    expect(labels(conv('old', { starred: true }))).not.toContain('Unstar this channel');
  });

  it('opening a thread from a link leaves the groups alone in the store (the Projects page opens it when it shows)', () => {
    useStore.setState({ conversations: [conv('a1')], closedProjects: ['A'] });
    expect('revealConversation' in useStore.getState()).toBe(false);
    expect(useStore.getState().closedProjects).toEqual(['A']);
  });

  it('only a channel with no project is in Starred', async () => {
    const { sidebarColumn } = await import('shared');
    expect(sidebarColumn(conv('a', { workspaceId: null, starred: true }))).toBe('starred');
    expect(sidebarColumn(conv('b', { starred: true }))).toBeNull();
  });
});

describe('stage 48: the Projects page', () => {
  it('draws every project as a group with its threads, # or branch, and marks the open one', async () => {
    const { default: ProjectsPage } = await import('../src/components/ProjectsPage.tsx');
    ssrSet({
      loaded: true, workspaces: [ws('A', 1), ws('B', 2)], closedProjects: ['B'], activeId: 'fix',
      conversations: [
        conv('general', { isMain: true, taskId: null }), conv('fix'), conv('talk', { taskId: null }),
        conv('b-work', { workspaceId: 'B' }), conv('ideas', { workspaceId: null, taskId: null }),
        conv('dm', { kind: 'direct', workspaceId: 'A', title: 'PM', members: [agent('pm', true)], taskId: null }),
      ],
      unread: { 'b-work': 2 },
    });
    const html = renderToStaticMarkup(createElement(ProjectsPage));
    expect(html.indexOf('>Project A<')).toBeLessThan(html.indexOf('>Project B<'));
    expect(html).toContain('>general<');
    expect(html).toContain('data-row-id="fix"><button aria-current="true" class="proj-row active');
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html).not.toContain('>ideas<'); // a no-project channel stays in the sidebar
    expect(html).not.toContain('>PM<'); // so do DMs
    expect(html).not.toContain('>b-work<'); // B is closed
    expect(html).toContain('aria-label="2 unread"'); // its unread add up on its head
    expect(html).toContain('Create channel in Project A');
  });

  it('has a Projects rail item after Chat', async () => {
    const { default: Rail } = await import('../src/components/Rail.tsx');
    const html = renderToStaticMarkup(createElement(Rail));
    expect(html.indexOf('>Chat<')).toBeLessThan(html.indexOf('>Projects<'));
    expect(html.indexOf('>Projects<')).toBeLessThan(html.indexOf('>Agents<'));
  });
});

describe("stage 48: the rail's Projects item shows what needs you", () => {
  it('counts only project threads; the working dot shows while nothing needs you; Chat counts the sidebar only', async () => {
    const { railMarks } = await import('../src/components/Rail.tsx');
    const list = [
      conv('fix'), conv('talk', { taskId: null }), conv('old', { archivedAt: '2026-01-02' }),
      conv('ideas', { workspaceId: null, taskId: null }),
      conv('dm', { kind: 'direct', workspaceId: 'A', title: 'PM', members: [agent('pm')], taskId: null }),
    ];
    const turn = (conversationId: string) => ({ t: { turnId: 't', conversationId, agentId: 'x' } as never });
    // Waiting items in a project thread, an archived one, a no-project channel and a DM; unread replies too.
    const waiting = { fix: 2, old: 5, ideas: 1, dm: 1 };
    const unread = { talk: 3, dm: 4 };
    expect(railMarks(list, unread, waiting, turn('talk'))).toEqual({ chat: 6, projects: 2, projectsLive: true });
    expect(railMarks(list, unread, {}, turn('ideas'))).toEqual({ chat: 4, projects: 0, projectsLive: false });
    expect(railMarks(list, {}, {}, turn('fix'))).toMatchObject({ projects: 0, projectsLive: true });
  });

  it('draws the red badge, else the working dot, on Projects', async () => {
    const { default: Rail } = await import('../src/components/Rail.tsx');
    ssrSet({ conversations: [conv('fix')], liveTurns: { t: { turnId: 't', conversationId: 'fix', agentId: 'x' } as never }, unread: {} });
    let html = renderToStaticMarkup(createElement(Rail));
    expect(html).toContain('aria-label="Projects, an agent is working"');
    expect(html).toContain('rail-dot');
    const { useActivity } = await import('../src/activity.ts');
    const item = { id: 'i', kind: 'ask', conversationId: 'fix', read: false } as never;
    Object.assign(useActivity.getInitialState(), { items: [item] });
    html = renderToStaticMarkup(createElement(Rail));
    Object.assign(useActivity.getInitialState(), { items: [] });
    expect(html).toContain('aria-label="Projects, 1 need you"');
    expect(html).not.toContain('rail-dot');
  });
});

describe('stage 48: the Projects page marks a thread opened from elsewhere', () => {
  it('opens the closed group holding the open thread on mount and when the thread changes, and nothing else', async () => {
    const { default: ProjectsPage, groupToOpen } = await import('../src/components/ProjectsPage.tsx');
    const list = [conv('pm-test'), conv('b-work', { workspaceId: 'B' }), conv('c-work', { workspaceId: 'C' }), conv('ideas', { workspaceId: null, taskId: null })];
    expect(groupToOpen(list, ['A', 'B'], 'pm-test')).toBe('A');
    expect(groupToOpen(list, ['B'], 'pm-test')).toBeNull(); // already open
    expect(groupToOpen(list, ['A'], 'ideas')).toBeNull(); // not on this page

    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    // The groups fold with motion, whose cancelled animations happy-dom rejects (as in views.test.ts): no animating here.
    MotionGlobalConfig.skipAnimations = true;
    document.body.innerHTML = '<div id="host"></div>';
    useStore.setState({ loaded: true, workspaces: [ws('A', 1), ws('B', 2), ws('C', 3)], conversations: list, closedProjects: ['A', 'B', 'C'], activeId: 'pm-test' });
    const root = createRoot(document.getElementById('host')!);
    try {
      await act(() => root.render(createElement(ProjectsPage)));
      expect(useStore.getState().closedProjects).toEqual(['B', 'C']); // A opened, the others kept
      expect(document.querySelector('[data-row-id="pm-test"] .proj-row.active')).toBeTruthy();

      // A click on the head closes it again, and it stays closed while the same thread is open.
      const head = [...document.querySelectorAll<HTMLButtonElement>('.proj-toggle')].find((b) => b.textContent?.includes('Project A'))!;
      await act(() => { head.click(); });
      expect(useStore.getState().closedProjects).toEqual(['B', 'C', 'A']);
      await act(() => useStore.setState({ unread: { 'b-work': 1 } })); // any re-render
      expect(useStore.getState().closedProjects).toEqual(['B', 'C', 'A']);

      // Another thread opened from elsewhere (Activity, a link) opens its own group only.
      await act(() => useStore.setState({ activeId: 'b-work' }));
      expect(useStore.getState().closedProjects).toEqual(['C', 'A']);
    } finally {
      await act(() => root.unmount());
      MotionGlobalConfig.skipAnimations = false;
      vi.unstubAllGlobals();
    }
  });
});
