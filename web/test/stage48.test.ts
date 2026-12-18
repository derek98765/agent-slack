// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Agent, ConversationWithMembers, WorkspaceInfo } from 'shared';
import { api } from '../src/api.ts';
import { useStore } from '../src/store.ts';
import { channelMenu } from '../src/menus.ts';
import { cleanItems } from '../src/menu.tsx';
import NewChannelModal from '../src/components/NewChannelModal.tsx';
import Sidebar, { oldElsewhere } from '../src/components/Sidebar.tsx';
import HqChannelsModal from '../src/components/HqChannelsModal.tsx';
import { useDialogs } from '../src/dialog.tsx';

MotionGlobalConfig.skipAnimations = true; // happy-dom rejects a cancelled one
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

describe('stage 56: a channel is created in a project', () => {
  const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === label)!;
  const type = (label: string, value: string) => act(async () => {
    const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

  it('starts in the project that opened it, else the last one used, and never offers No project', () => {
    ssrSet({ workspaces: [ws('A', 1), ws('B', 2)], panel: { kind: 'newChannel' } });
    localStorage.setItem('agent-chat.lastChannelProject', 'B');
    const html = renderToStaticMarkup(createElement(NewChannelModal));
    expect(html).toMatch(/aria-label="Project"[^>]*><span class="truncate">Project B</);
    expect(html).toContain('/B');
    expect(html).not.toContain('No project');
    expect(html).not.toContain('aria-label="Project name"');
    ssrSet({ panel: { kind: 'newChannel', workspaceId: 'A' } });
    expect(renderToStaticMarkup(createElement(NewChannelModal))).toMatch(/aria-label="Project"[^>]*><span class="truncate">Project A</);
  });

  it('with no project yet, makes one from just a name, then the channel in it; a retry reuses that project', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(api, 'agents').mockResolvedValue([agent('pm', true)]);
    vi.spyOn(api, 'projectLocation').mockResolvedValue({ path: '/Users/me/Projects', defaultPath: '/Users/me/Projects' });
    const addWorkspace = vi.fn(async () => {
      useStore.setState({ workspaces: [ws('N', 1)] });
      return ws('N', 1);
    });
    const createChannel = vi.fn().mockRejectedValueOnce(new Error('try again')).mockResolvedValue(undefined);
    useStore.setState({ workspaces: [], panel: { kind: 'newChannel' }, addWorkspace, createChannel });
    const box = document.body.appendChild(document.createElement('div'));
    const root = createRoot(box);
    await act(async () => { root.render(createElement(NewChannelModal)); });
    expect(document.body.textContent).toContain('Its folder is created in /Users/me/Projects.');
    expect(document.body.textContent).toContain('Name the project');
    await type('Project name', 'a/b');
    expect(document.body.textContent).toContain('can be used for a folder');
    await type('Project name', 'Spring campaign');
    await type('Channel name', '#General');
    expect(button('Create channel').disabled).toBe(true); // no project is made for a name that is taken
    await type('Channel name', 'ideas');
    await act(async () => { button('Create channel').click(); });
    expect(addWorkspace).toHaveBeenCalledWith({ name: 'Spring campaign', newFolder: true });
    expect(createChannel).toHaveBeenLastCalledWith('N', 'ideas', [], null, 'discuss');
    expect(document.body.textContent).toContain('try again');
    await act(async () => { button('Create channel').click(); });
    expect(addWorkspace).toHaveBeenCalledTimes(1);
    expect(createChannel).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem('agent-chat.lastChannelProject')).toBe('N');
    expect(useStore.getState().panel).toBeNull();
    await act(async () => root.unmount());
    box.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useStore.setState({ addWorkspace: useStore.getInitialState().addWorkspace, createChannel: useStore.getInitialState().createChannel });
  });
});

describe('stage 48: the sidebar is for chats', () => {
  it('a notice lists the channels with no project (a starred one is a plain row), there is no Starred group, and no project shows', () => {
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
    expect(at('2 channels have no project.')).toBeLessThan(at('>ideas<'));
    expect(at('>ideas<')).toBeLessThan(at('>Council<'));
    expect(html).not.toContain('>Starred<');
    expect(html).not.toContain('sb-dms divided');
    expect(at('>Council<')).toBeLessThan(at('>PM<'));
    expect(at('>PM<')).toBeLessThan(at('>Create agent<')); // no agents yet: the hint has the button
    expect(html).not.toContain('>launch<');
    expect(html).not.toContain('>Home<');
    expect(html).toContain('>DMs</h2>'); // the list's name, picked on the rail
  });

  it('names only the archived ones, which have no row in the notice; a star is not mentioned', () => {
    const none = { workspaceId: null, taskId: null };
    const ideas = conv('ideas', none), council = conv('council', { ...none, starred: true }), old = (id: string) => conv(id, { ...none, archivedAt: 'x' });
    expect(oldElsewhere([ideas])).toBeNull();
    expect(oldElsewhere([ideas, council])).toBeNull();
    expect(oldElsewhere([ideas, council, old('names')])).toBe('Also #names (archived).');
    expect(oldElsewhere([ideas, old('a'), old('b'), old('c')])).toBe('Also 3 archived.');
    expect(oldElsewhere([old('a')])).toBe('#a (archived).');
  });

  it('asks with the names, message counts and backup folder, and deletes only on the red button', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const channels = [{ id: 'i', title: 'ideas', messages: 3, starred: false, archived: false }, { id: 'o', title: 'names', messages: 1, starred: false, archived: true }];
    vi.spyOn(api, 'hqChannels').mockResolvedValue({ channels, backupDir: '/data/backups/hq-channels-2026-12-15' });
    const remove = vi.spyOn(api, 'deleteHqChannels').mockResolvedValue({ deleted: ['i', 'o'], backup: '/data/backups/hq-channels-2026-12-15' });
    const refresh = vi.fn(async () => {});
    useStore.setState({ panel: { kind: 'hqChannels' }, refresh });
    const box = document.body.appendChild(document.createElement('div'));
    const root = createRoot(box);
    await act(async () => { root.render(createElement(HqChannelsModal)); });
    const text = document.body.textContent!;
    for (const part of ['Delete 2 channels with no project?', '#ideas', '3 messages', '#names', 'Archived', '1 message', 'This can’t be undone.', '/data/backups/hq-channels-2026-12-15']) expect(text).toContain(part);
    expect(text).not.toContain('The backup stays on this laptop.'); // data sync is not set up
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect(remove).not.toHaveBeenCalled();
    await act(async () => { useStore.setState({ sync: { state: 'ok' } as never }); });
    expect(document.body.textContent).toContain('The backup stays on this laptop.');
    await act(async () => { useStore.setState({ sync: useStore.getInitialState().sync }); });
    await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent === 'Back up and delete')!.click(); });
    expect(remove).toHaveBeenCalledWith([{ id: 'i', messages: 3 }, { id: 'o', messages: 1 }]);
    expect(refresh).toHaveBeenCalled();
    expect(useStore.getState().panel).toBeNull();
    expect(useDialogs.getState().list[0].opts).toMatchObject({ title: '2 channels deleted', body: 'The backup is in /data/backups/hq-channels-2026-12-15.' });
    await act(async () => root.unmount());
    box.remove();
    useDialogs.setState({ list: [] });
    useStore.setState({ refresh: useStore.getInitialState().refresh });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows no notice, no way to create one and no Starred', () => {
    const dm = (id: string, admin = false) => conv(`dm-${id}`, { kind: 'direct', workspaceId: null, title: id, members: [agent(id, admin)], taskId: null });
    ssrSet({ loaded: true, workspaces: [ws('A', 1)], conversations: [conv('launch'), dm('PM', true), dm('Dana')] });
    const html = renderToStaticMarkup(createElement(Sidebar));
    // + Agent sits on the head's row, beside DMs, and no line is drawn over the messages.
    expect(html).toMatch(/<div class="sb-head"><h2[^>]*>DMs<\/h2><button[^>]+aria-label="Create agent"[^>]*>.*?>Agent<\/button><\/div>/);
    expect(html.match(/aria-label="Create agent"/g)).toHaveLength(1);
    expect(html).toContain('class="sb-dms"');
    expect(html).not.toContain('no project');
    expect(html).not.toContain('>Channels<');
    expect(html).not.toContain('Create channel');
    expect(html).not.toContain('>Starred<');
  });

  it("no channel's menu has Star or Unstar; a no-project channel's has rename and archive, but no Make this a task", () => {
    const loose = labels(conv('ideas', { workspaceId: null, taskId: null, mode: 'discuss' }));
    expect(loose).toEqual(expect.arrayContaining(['Rename', 'Archive', 'Delete channel']));
    expect(loose).not.toContain('Make this a task');
    expect(loose).not.toContain('Open task');
    const inProject = labels(conv('talk', { taskId: null, mode: 'discuss' }));
    expect(inProject).toContain('Make this a task');
    for (const c of [conv('ideas', { workspaceId: null, taskId: null }), conv('talk', { taskId: null }), conv('old', { workspaceId: null, starred: true })]) {
      expect(labels(c)).not.toContain('Star this channel');
      expect(labels(c)).not.toContain('Unstar this channel');
    }
  });

  it('only a channel with no project is in Starred', async () => {
    const { sidebarColumn } = await import('shared');
    expect(sidebarColumn(conv('a', { workspaceId: null, starred: true }))).toBe('starred');
    expect(sidebarColumn(conv('b', { starred: true }))).toBeNull();
  });
});

describe('stage 50: the rail', () => {
  it('starts with DMs and Projects, the two lists, and marks the one shown', async () => {
    const { default: Rail } = await import('../src/components/Rail.tsx');
    ssrSet({ view: 'chat', chatMode: 'projects' });
    const html = renderToStaticMarkup(createElement(Rail));
    expect([...html.matchAll(/class="rail-item/g)]).toHaveLength(5);
    expect([...html.matchAll(/font-bold">([^<]+)</g)].map((m) => m[1])).toEqual(['DMs', 'Projects', 'Agents', 'Task', 'Activity']);
    expect(html).not.toContain('>Home<');
    expect(html).toMatch(/aria-label="Projects" aria-current="page"/);
    expect(html).not.toMatch(/aria-label="DMs" aria-current/);
    ssrSet({ chatMode: 'general' });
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

  it("draws Projects' red badge, else its working dot, and DMs' own badge on the rail (stages 50 and 56)", async () => {
    const { default: Rail } = await import('../src/components/Rail.tsx');
    ssrSet({ loaded: true, chatMode: 'general', conversations: [conv('fix')], liveTurns: { t: { turnId: 't', conversationId: 'fix', agentId: 'x' } as never }, unread: {} });
    let rail = renderToStaticMarkup(createElement(Rail));
    expect(rail).toContain('aria-label="Projects, an agent is working"');
    expect(rail).toContain('rail-dot');
    expect(rail).toContain('aria-label="DMs"');
    const { useActivity } = await import('../src/activity.ts');
    const item = { id: 'i', kind: 'ask', conversationId: 'fix', read: false } as never;
    Object.assign(useActivity.getInitialState(), { items: [item] });
    rail = renderToStaticMarkup(createElement(Rail));
    Object.assign(useActivity.getInitialState(), { items: [] });
    expect(rail).toContain('aria-label="Projects, 1 unread or need you"');
    expect(rail).not.toContain('rail-dot');
    expect(rail).toContain('aria-label="DMs"');
    ssrSet({ liveTurns: {} });
  });
});

describe('stage 50: the Work list in the sidebar', () => {
  it('opens the closed group holding a thread, and only that one', async () => {
    const { groupToOpen, modeOf } = await import('../src/store.ts');
    const list = [conv('pm-test'), conv('b-work', { workspaceId: 'B' }), conv('ideas', { workspaceId: null, taskId: null }), conv('old', { archivedAt: 'x' }),
      conv('dm', { kind: 'direct', workspaceId: 'A', members: [agent('pm')] })];
    expect(groupToOpen(list, ['A', 'B'], 'pm-test')).toBe('A');
    expect(groupToOpen(list, ['B'], 'pm-test')).toBeNull(); // already open
    expect(groupToOpen(list, ['A'], 'ideas')).toBeNull(); // in Chat
    expect(['pm-test', 'ideas', 'dm', 'old', 'gone'].map((id) => modeOf(list, id))).toEqual(['projects', 'general', 'general', null, null]);
  });

  it('shows each project with its threads, lane tag and marks; the open thread is marked', () => {
    ssrSet({
      loaded: true, chatMode: 'projects', workspaces: [ws('A', 1), { ...ws('B', 2), missing: true }], closedProjects: ['B'], activeId: 'fix',
      conversations: [
        conv('general', { isMain: true, taskId: null }), conv('fix', { lane: { n: 2, of: 3, status: 'running' } as never, lastMessageAt: '2026-01-02' }),
        conv('b-work', { workspaceId: 'B' }), conv('ideas', { workspaceId: null, taskId: null }),
      ],
      unread: { 'b-work': 2 },
    });
    const html = renderToStaticMarkup(createElement(Sidebar));
    const at = (s: string) => html.indexOf(s);
    expect(html).not.toContain('>Home<');
    expect(html).toMatch(/<div class="sb-head"><h2[^>]*>Projects<\/h2><button[^>]+aria-label="Create project" class="sb-hint-btn [^>]+>.*?>Project<\/button><\/div>/);
    expect(at('aria-label="Create project"')).toBeLessThan(at('<nav'));
    expect(html).not.toContain('>Work<');
    expect(html).toContain('>Projects</h2>'); // the list's name, picked on the rail
    expect(at('>Project A<')).toBeLessThan(at('>general<'));
    expect(at('>general<')).toBeLessThan(at('>fix<'));
    expect(html).toContain('>Lane 2 of 3<');
    expect(html).not.toContain('sb-when'); // no time on the row any more
    expect(html).toContain('aria-label="Archive #fix"'); // hover shows Archive and ⋯
    expect(html).not.toContain('aria-label="Archive #general"'); // #general can't be archived
    expect(html).toContain('aria-label="#general: more actions"');
    expect(html).toMatch(/data-row-id="fix"[^>]*><button aria-current="true" class="sb-item sb-thread active/);
    // Stage 36: the projects and their threads fade in and out as they come and go, but nothing does on first load.
    expect(html.match(/data-list-item="true"/g)).toHaveLength(4);
    expect(html).not.toContain('opacity:0');
    expect(html).not.toContain('>b-work<'); // B is closed
    expect(html).toContain('aria-label="2 unread"'); // its unread add up on its head
    expect(html).not.toContain('>ideas<'); // a no-project channel is in Chat
    expect(html).toContain('aria-label="Create channel in Project A"');
    expect(html).toContain('aria-label="Project B&#x27;s folder is missing: fix it"');
    ssrSet({ chatMode: 'general' });
  });

  it('explains projects in the list while there is none', () => {
    ssrSet({ loaded: true, chatMode: 'projects', workspaces: [], conversations: [] });
    const html = renderToStaticMarkup(createElement(Sidebar));
    expect(html).toContain('No projects yet. A project is a folder on this laptop');
    expect(html.match(/aria-label="Create project"/g)).toHaveLength(1);
    expect(html).toContain('>Create channel<'); // its form makes the project from a name (stage 56)
    ssrSet({ chatMode: 'general' });
  });
});
