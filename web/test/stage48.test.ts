// @vitest-environment happy-dom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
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
    expect(html).not.toContain('>Home<'); // the Projects list shows only on Projects (stage 50)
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

  it('only a channel with no project is in Starred', async () => {
    const { sidebarColumn } = await import('shared');
    expect(sidebarColumn(conv('a', { workspaceId: null, starred: true }))).toBe('starred');
    expect(sidebarColumn(conv('b', { starred: true }))).toBeNull();
  });
});

describe('stage 50: Home, project cards', () => {
  const at = (h: number) => `2026-12-07T${String(h).padStart(2, '0')}:00:00.000Z`;

  it('draws a card per project in the saved order with its 3 most recent channels, its folder and Go to project', async () => {
    const { default: ProjectsPage } = await import('../src/components/ProjectsPage.tsx');
    ssrSet({
      loaded: true, workspaces: [ws('A', 1), { ...ws('B', 2), path: '/Users/me/Projects/b' }], closedProjects: ['B'], activeId: 'fix',
      conversations: [
        conv('general', { isMain: true, taskId: null, lastMessageAt: at(1) }), conv('fix', { lastMessageAt: at(5) }),
        conv('talk', { taskId: null, lastMessageAt: at(4) }), conv('docs', { lastMessageAt: at(3) }),
        conv('b-work', { workspaceId: 'B' }), conv('ideas', { workspaceId: null, taskId: null }),
        conv('dm', { kind: 'direct', workspaceId: 'A', title: 'PM', members: [agent('pm', true)], taskId: null }),
      ],
      unread: { 'b-work': 2 },
    });
    const html = renderToStaticMarkup(createElement(ProjectsPage));
    const card = (name: string) => html.slice(html.indexOf(`aria-label="${name}"`), html.indexOf('</section>', html.indexOf(`aria-label="${name}"`)));
    expect(html.indexOf('>Project A<')).toBeLessThan(html.indexOf('>Project B<'));
    // The 3 newest, newest first; #general has no fixed place.
    const a = card('Project A');
    expect(a.indexOf('>fix<')).toBeLessThan(a.indexOf('>talk<'));
    expect(a.indexOf('>talk<')).toBeLessThan(a.indexOf('>docs<'));
    expect(a).not.toContain('>general<');
    const rows = a.slice(a.indexOf('class="proj-rows"'));
    expect(rows).not.toContain(' ago'); // no date per channel
    expect(rows).not.toContain('proj-row-when');
    expect(a.slice(0, a.indexOf('class="proj-rows"'))).toContain('>Active '); // the head has the last activity
    expect(a).toContain('>/A</span>');
    expect(a).toContain('Go to project');
    expect(html).not.toContain('aria-current'); // Home marks no thread: the sidebar does
    expect(html).not.toContain('>ideas<'); // a no-project channel stays in the sidebar
    expect(html).not.toContain('>PM<'); // so do DMs
    // A closed group in the sidebar is still a card here, with the home folder as ~.
    const b = card('Project B');
    expect(b).toContain('>b-work<');
    expect(b).toContain('>~/Projects/b</span>');
    expect(b).toContain('aria-label="2 unread"');
    expect(b).not.toContain('Active '); // only after a message
    expect(html).not.toContain('avatar-stack'); // nobody is working
  });

  it('works out the recent channels, where Go to project goes, the last activity and who is working', async () => {
    const { homeCard, workingLabel } = await import('../src/components/ProjectsPage.tsx');
    const ada = agent('Ada'), lin = agent('Lin');
    const general = conv('general', { isMain: true, taskId: null, members: [ada, lin] });
    const fix = conv('fix', { lastMessageAt: at(2), members: [ada] });
    const docs = conv('docs', { lastMessageAt: at(6), members: [lin] });
    const turn = (conversationId: string, agentId: string, h: number) => ({ turnId: `${conversationId}-${agentId}`, conversationId, agentId, blocks: [], liveText: '', startedAt: at(h) });
    const card = homeCard([general, fix, docs], { t1: turn('docs', 'Lin', 3), t2: turn('fix', 'Ada', 1), t3: turn('general', 'Ada', 4), t4: turn('elsewhere', 'Bo', 0) });
    expect(card.recent.map((c) => c.id)).toEqual(['docs', 'fix', 'general']);
    expect(card.target?.id).toBe('docs');
    expect(card.lastActive).toBe(at(6));
    expect(card.working.map((a) => a.id)).toEqual(['Ada', 'Lin']); // each once, first started first; not other projects'
    // Nothing has a message yet: Go to project opens #general.
    expect(homeCard([conv('fix'), general], {}).target?.id).toBe('general');
    expect(homeCard([], {}).target).toBeNull();
    expect(workingLabel([ada])).toBe('Ada is working');
    expect(workingLabel([ada, lin, agent('Bo')])).toBe('Ada, Lin and Bo are working');
  });

  it('shows one stack of the agents working in the project, with a +N past 3', async () => {
    const { default: ProjectsPage } = await import('../src/components/ProjectsPage.tsx');
    const crew = ['Ada', 'Bo', 'Cy', 'Di'].map((id) => agent(id));
    const turn = (conversationId: string, agentId: string) => ({ turnId: agentId, conversationId, agentId, blocks: [], liveText: '' });
    ssrSet({
      loaded: true, workspaces: [ws('A', 1)],
      conversations: [conv('fix', { members: crew, lastMessageAt: at(2) }), conv('docs', { members: crew, lastMessageAt: at(1) })],
      liveTurns: { a: turn('fix', 'Ada'), b: turn('fix', 'Bo'), c: turn('docs', 'Cy'), d: turn('docs', 'Di') },
    });
    const html = renderToStaticMarkup(createElement(ProjectsPage));
    expect(html.match(/class="avatar-stack proj-working"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Ada, Bo, Cy and Di are working"');
    expect(html).toContain('>+1</span>');
    expect(html).toContain('aria-label="An agent is working"'); // the rows keep the working dot
    ssrSet({ liveTurns: {} });
  });

  it("the empty state's Create project keeps its + beside the text", async () => {
    const { default: ProjectsPage } = await import('../src/components/ProjectsPage.tsx');
    ssrSet({ loaded: true, workspaces: [], conversations: [] });
    const html = renderToStaticMarkup(createElement(ProjectsPage));
    expect(html).toContain('No projects yet');
    expect(html).toMatch(/class="btn mt-3 inline-flex items-center[^"]*"><svg/);
  });

  it('is Home now: the rail has no Projects item (stage 50)', async () => {
    const { default: Rail } = await import('../src/components/Rail.tsx');
    const html = renderToStaticMarkup(createElement(Rail));
    expect(html).not.toContain('>Projects<');
    expect([...html.matchAll(/class="rail-item/g)]).toHaveLength(4);
    expect(html.indexOf('>Chat<')).toBeLessThan(html.indexOf('>Agents<'));
    const { default: ProjectsPage } = await import('../src/components/ProjectsPage.tsx');
    expect(renderToStaticMarkup(createElement(ProjectsPage))).toContain('>Home</h1>');
  });
});

describe("stage 48: what needs you in a project's threads", () => {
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

  it("draws the red badge, else the working dot, on the Projects switch; the rail's Chat adds it up (stage 50)", async () => {
    const { default: Rail, chatMark } = await import('../src/components/Rail.tsx');
    expect(chatMark({ chat: 2, projects: 3, projectsLive: true })).toEqual({ n: 5, dot: false });
    expect(chatMark({ chat: 0, projects: 0, projectsLive: true })).toEqual({ n: 0, dot: true });
    expect(chatMark({ chat: 0, projects: 0, projectsLive: false })).toEqual({ n: 0, dot: false });
    ssrSet({ loaded: true, chatMode: 'general', conversations: [conv('fix')], liveTurns: { t: { turnId: 't', conversationId: 'fix', agentId: 'x' } as never }, unread: {} });
    let rail = renderToStaticMarkup(createElement(Rail));
    let side = renderToStaticMarkup(createElement(Sidebar));
    expect(rail).toContain('aria-label="Chat, an agent is working"');
    expect(rail).toContain('rail-dot');
    expect(side).toContain('aria-label="Projects, an agent is working"');
    expect(side).toContain('sb-live');
    const { useActivity } = await import('../src/activity.ts');
    const item = { id: 'i', kind: 'ask', conversationId: 'fix', read: false } as never;
    Object.assign(useActivity.getInitialState(), { items: [item] });
    rail = renderToStaticMarkup(createElement(Rail));
    side = renderToStaticMarkup(createElement(Sidebar));
    Object.assign(useActivity.getInitialState(), { items: [] });
    expect(rail).toContain('aria-label="Chat, 1 unread or need you"');
    expect(rail).not.toContain('rail-dot');
    expect(side).toContain('aria-label="Projects, 1 need you"');
    ssrSet({ liveTurns: {} });
  });
});

describe('stage 50: the Projects list in the sidebar', () => {
  it('opens the closed group holding a thread, and only that one', async () => {
    const { groupToOpen, modeOf } = await import('../src/store.ts');
    const list = [conv('pm-test'), conv('b-work', { workspaceId: 'B' }), conv('ideas', { workspaceId: null, taskId: null }), conv('old', { archivedAt: 'x' }),
      conv('dm', { kind: 'direct', workspaceId: 'A', members: [agent('pm')] })];
    expect(groupToOpen(list, ['A', 'B'], 'pm-test')).toBe('A');
    expect(groupToOpen(list, ['B'], 'pm-test')).toBeNull(); // already open
    expect(groupToOpen(list, ['A'], 'ideas')).toBeNull(); // in HQ
    expect(['pm-test', 'ideas', 'dm', 'old', 'gone'].map((id) => modeOf(list, id))).toEqual(['projects', 'general', 'general', null, null]);
  });

  it('shows Home first, then each project with its threads, lane tag and marks; the open thread is marked', () => {
    ssrSet({
      loaded: true, chatMode: 'projects', home: false, workspaces: [ws('A', 1), { ...ws('B', 2), missing: true }], closedProjects: ['B'], activeId: 'fix',
      conversations: [
        conv('general', { isMain: true, taskId: null }), conv('fix', { lane: { n: 2, of: 3, status: 'running' } as never, lastMessageAt: '2026-01-02' }),
        conv('b-work', { workspaceId: 'B' }), conv('ideas', { workspaceId: null, taskId: null }),
      ],
      unread: { 'b-work': 2 },
    });
    const html = renderToStaticMarkup(createElement(Sidebar));
    const at = (s: string) => html.indexOf(s);
    expect(at('>Home<')).toBeGreaterThan(at('>Projects<')); // the switch, then Home
    expect(at('>Home<')).toBeLessThan(at('>Project A<'));
    expect(at('>Project A<')).toBeLessThan(at('>general<'));
    expect(at('>general<')).toBeLessThan(at('>fix<'));
    expect(html).toContain('>Lane 2 of 3<');
    expect(html).toContain('sb-when'); // the time, shown on hover
    expect(html).toMatch(/data-row-id="fix"[^>]*><button aria-current="true" class="sb-item sb-thread active/);
    // Stage 36: the projects and their threads fade in and out as they come and go, but nothing does on first load.
    expect(html.match(/data-list-item="true"/g)).toHaveLength(4);
    expect(html).not.toContain('opacity:0');
    expect(html).not.toContain('>b-work<'); // B is closed
    expect(html).toContain('aria-label="2 unread"'); // its unread add up on its head
    expect(html).not.toContain('>ideas<'); // a no-project channel is in HQ
    expect(html).toContain('aria-label="Create channel in Project A"');
    expect(html).toContain('aria-label="Create project"');
    expect(html).toContain('aria-label="Project B&#x27;s folder is missing: fix it"');
    // Home open: its row is marked instead of the thread.
    ssrSet({ home: true, view: 'chat' });
    const atHome = renderToStaticMarkup(createElement(Sidebar));
    expect(atHome).toContain('aria-current="page" class="sb-item active"');
    expect(atHome).not.toContain('sb-thread active');
    ssrSet({ home: false, chatMode: 'general' });
  });

  it('explains projects in the list while there is none', () => {
    ssrSet({ loaded: true, chatMode: 'projects', workspaces: [], conversations: [] });
    const html = renderToStaticMarkup(createElement(Sidebar));
    expect(html).toContain('No projects yet. A project is a folder on this laptop');
    expect(html).toContain('>Create project<');
    ssrSet({ chatMode: 'general' });
  });
});
