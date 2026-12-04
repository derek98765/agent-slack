import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PM_ID, type Agent, type ConversationWithMembers, type OnboardingState } from 'shared';
import { checklistSteps, onboardingOver, ownAgents, runAction, sidebarHints, tipFor, useOnboarding } from '../src/onboarding.ts';
import { permanent } from '../src/menus.ts';
import { useStore } from '../src/store.ts';
import { useTasks } from '../src/tasks.ts';
import { useActivity } from '../src/activity.ts';
import Sidebar from '../src/components/Sidebar.tsx';
import { createRows } from '../src/components/WorkspaceSwitcher.tsx';
import HomePage from '../src/components/HomePage.tsx';

const state = (steps: Partial<OnboardingState['steps']> = {}, dismissed = false): OnboardingState =>
  ({ steps: { workspace: false, agents: false, channel: false, request: false, ...steps }, dismissed });

const agent = (id: string, over: Partial<Agent> = {}): Agent => ({
  id, name: id, slug: id, avatar: '', description: '', persona: '', language: null, replyLength: 'medium', tone: null, engine: 'claude', model: null,
  sandbox: 'workspace-write', networkAccess: false, mindId: null, disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null,
  createdAt: '', updatedAt: '', ...over,
});
const conv = (id: string, kind: 'direct' | 'group', members: Agent[], over: Partial<ConversationWithMembers> = {}): ConversationWithMembers => ({
  id, kind, title: id, maxAgentTurns: 10, maxCostUsd: null, mode: 'work', discussRounds: 2, orchestratorId: null, workspaceId: kind === 'group' ? 'w1' : null,
  branch: null, cwdOverride: null, createdAt: '', members, taskId: null, ...over,
});

/** Server rendering reads a store's initial state, so a render test sets both. */
function ssrSet<T extends object>(store: { getInitialState: () => T; setState: (p: Partial<T>) => void }, patch: Partial<T>) {
  Object.assign(store.getInitialState(), patch);
  store.setState(patch);
}

afterEach(() => { vi.unstubAllGlobals(); useStore.setState({ panel: null, view: 'chat', activeId: null, conversations: [], workspaces: [], selectedWorkspaceId: null }); });

describe('stage 31: Getting started checklist', () => {
  it('ticks each step on its own, from the data', () => {
    for (const id of ['workspace', 'agents', 'channel', 'request'] as const) {
      const steps = checklistSteps(state({ [id]: true }), { hasWorkspace: true, firstChannelId: 'c1' });
      expect(steps.filter((s) => s.done).map((s) => s.id)).toEqual([id]);
    }
    expect(checklistSteps(state(), { hasWorkspace: false, firstChannelId: null }).map((s) => s.title))
      .toEqual(['Create a workspace', 'Meet your agents', 'Start a channel', 'Send your first request']);
  });

  it('each step button leads to the right place; a channel needs a workspace first', () => {
    const none = checklistSteps(state(), { hasWorkspace: false, firstChannelId: null });
    expect(none[0].action).toMatchObject({ label: 'Create workspace', panel: { kind: 'addWorkspace' } });
    expect(none[1].action).toMatchObject({ label: 'Open Agents', view: 'agents' });
    expect(none[2].action).toMatchObject({ label: 'Create workspace first', panel: { kind: 'addWorkspace' } });
    expect(none[3].action).toBeNull();
    const some = checklistSteps(state({ workspace: true }), { hasWorkspace: true, firstChannelId: 'c1' });
    expect(some[2].action).toMatchObject({ label: 'Create channel', panel: { kind: 'newChannel' } });
    expect(some[3].action).toMatchObject({ conversationId: 'c1' });
  });

  it('is over when every step is done (a synced install) or when dismissed', () => {
    expect(onboardingOver(state())).toBe(false);
    expect(onboardingOver(state({ workspace: true, agents: true, channel: true }))).toBe(false);
    expect(onboardingOver(state({ workspace: true, agents: true, channel: true, request: true }))).toBe(true);
    expect(onboardingOver(state({}, true))).toBe(true);
  });

  it('Dismiss sticks: Home becomes the overview', () => {
    useOnboarding.setState({ state: state({ workspace: true }) });
    const stub = vi.fn(async (_url: string, init?: RequestInit) => new Response(JSON.stringify({ ...state({ workspace: true }), dismissed: JSON.parse(String(init?.body)).dismissed })));
    vi.stubGlobal('fetch', stub);
    return useOnboarding.getState().setDismissed(true).then(() => {
      expect(stub).toHaveBeenCalledWith('/api/onboarding', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ dismissed: true }) }));
      expect(onboardingOver(useOnboarding.getState().state!)).toBe(true);
    });
  });

  it('renders the checklist for someone new, and the overview once it is over', () => {
    const admin = agent(PM_ID, { name: 'PM', admin: true });
    ssrSet(useStore, { loaded: true, conversations: [conv('dm-a', 'direct', [admin])], workspaces: [] });
    ssrSet(useOnboarding, { state: state({ agents: true }) });
    let html = renderToStaticMarkup(createElement(HomePage));
    expect(html).toContain('Getting started');
    expect(html).toContain('1 of 4 done');
    expect(html).toContain('Create workspace first');
    expect(html).toContain('tell the admin what you&#x27;re building');
    expect(html).toContain('Message PM');
    ssrSet(useOnboarding, { state: state({}, true) });
    ssrSet(useActivity, { loaded: true, items: [] });
    html = renderToStaticMarkup(createElement(HomePage));
    expect(html).not.toContain('Getting started</h2>');
    // Nothing waiting: the green banner, no Needs you title.
    expect(html).toContain('You&#x27;re all caught up.'); expect(html).not.toContain('Needs you</h2>');
    expect(html).toContain('Team</h2>');
    expect(html).not.toContain('Channels</h2>'); expect(html).not.toContain('Working now</h2>');
    expect(html).toContain('>Change</button>');
    expect(html).toContain('Show Getting started again');
  });
});

describe('stage 31: empty states', () => {
  it('the sidebar explains each empty section, with its button', () => {
    expect(sidebarHints({ hasWorkspace: false, channelCount: 0, ownAgentCount: 3 })).toEqual({
      channels: { text: 'Workspaces are project folders. Create one to start a channel.', action: { label: 'Create workspace', panel: { kind: 'addWorkspace' } } },
      agents: null,
    });
    expect(sidebarHints({ hasWorkspace: true, channelCount: 0, ownAgentCount: 1 }).channels)
      .toEqual({ text: 'Channels are where a team of agents works on this project.', action: { label: 'Create channel', panel: { kind: 'newChannel' } } });
    expect(sidebarHints({ hasWorkspace: true, channelCount: 2, ownAgentCount: 1 }).channels).toBeNull();
    expect(sidebarHints({ hasWorkspace: true, channelCount: 2, ownAgentCount: 0 }).agents)
      .toEqual({ text: 'Create agents from templates, or ask the admin.', action: { label: 'Browse templates', view: 'agents' } });
    expect(ownAgents([agent('assistant'), agent(PM_ID, { admin: true }), agent('x')]).map((a) => a.id)).toEqual(['assistant', 'x']);
  });

  it('each button opens the right modal or page', () => {
    const hints = sidebarHints({ hasWorkspace: false, channelCount: 0, ownAgentCount: 0 });
    runAction(hints.channels!.action);
    expect(useStore.getState().panel).toEqual({ kind: 'addWorkspace' });
    runAction(sidebarHints({ hasWorkspace: true, channelCount: 0, ownAgentCount: 0 }).channels!.action);
    expect(useStore.getState().panel).toEqual({ kind: 'newChannel' });
    runAction(hints.agents!.action);
    expect(useStore.getState().view).toBe('agents');
    runAction({ label: 'New task', newTask: true });
    expect(useStore.getState().view).toBe('task');
    expect(useTasks.getState().open).toEqual({ mode: 'new', status: 'backlog' });
  });

  it('renders the sidebar hints in place of greyed-out rows, and the admin first with its badge', () => {
    const other = agent('assistant', { name: 'Assistant', createdAt: '1' });
    const admin = agent(PM_ID, { name: 'PM', createdAt: '2', admin: true });
    ssrSet(useStore, { loaded: true, conversations: [conv('dm-a', 'direct', [other], { title: 'Assistant', position: 1 }), conv('dm-pm', 'direct', [admin], { title: 'PM' })], selectedWorkspaceId: null });
    const html = renderToStaticMarkup(createElement(Sidebar));
    expect(html).toContain('Workspaces are project folders. Create one to start a channel.');
    expect(html).not.toContain('Create a workspace first');
    expect(html.indexOf('>PM<')).toBeLessThan(html.indexOf('>Assistant<'));
    expect(html).toContain('app-badge');
  });

  it('the + next to the workspace name creates an agent, a channel or a workspace; a channel needs a workspace', () => {
    const rows = createRows({ hasWorkspaces: true, selected: true });
    expect(rows.map((r) => r.label)).toEqual(['Create agent', 'Create channel', 'Create workspace']);
    expect(rows.some((r) => r.off)).toBe(false);
    expect(createRows({ hasWorkspaces: false, selected: false }).map((r) => r.off)).toEqual([undefined, 'Create a workspace first', undefined]);
    expect(createRows({ hasWorkspaces: true, selected: false })[1].off).toBe('Choose a workspace first');
    const opened = rows.map((r) => { r.action(); return useStore.getState().panel?.kind; });
    expect(opened).toEqual(['new', 'newChannel', 'addWorkspace']);
    // An open agent page is asked first, so its unsaved edits aren't dropped.
    const guard = vi.fn();
    useStore.setState({ panel: null, editorGuard: guard });
    rows.forEach((r) => r.action());
    useStore.setState({ editorGuard: null });
    expect(guard).toHaveBeenCalledTimes(3);
    expect(useStore.getState().panel).toBeNull();
  });

  it('nothing opens by itself while things change around it (another tab, the admin)', async () => {
    const list = [conv('dm-a', 'direct', [agent(PM_ID, { admin: true })])];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(list))));
    useStore.setState({ activeId: null });
    await useStore.getState().refresh();
    expect(useStore.getState().activeId).toBeNull();
    expect(useStore.getState().conversations).toHaveLength(1);
  });

  it("the admin can't be deleted from menus; anyone else can", () => {
    expect(permanent(agent(PM_ID, { admin: true }))).toBe(true);
    expect(permanent(agent(PM_ID))).toBe(false);
    expect(permanent(agent('assistant'))).toBe(false);
  });
});

describe('stage 31: tips', () => {
  const fe = agent('fe', { name: 'Frontend Engineer' });
  const channel = conv('c1', 'group', [agent(PM_ID, { admin: true }), fe]);
  const dm = conv('d1', 'direct', [fe]);

  it('shows each kind once, at its moment', () => {
    expect(tipFor({ conv: channel, hasApproval: false, seen: [], open: {} })).toBe('channel');
    expect(tipFor({ conv: dm, hasApproval: false, seen: [], open: {} })).toBe('dm');
    expect(tipFor({ conv: dm, hasApproval: true, seen: [], open: {} })).toBe('approval');
    expect(tipFor({ conv: channel, hasApproval: false, seen: ['channel'], open: {} })).toBeNull();
    expect(tipFor({ conv: dm, hasApproval: true, seen: ['approval'], open: {} })).toBe('dm');
    // Not in the admin's DM, nor a Codex agent's (it never asks), nor before the list has loaded.
    expect(tipFor({ conv: conv('d2', 'direct', [agent(PM_ID, { admin: true })]), hasApproval: false, seen: [], open: {} })).toBeNull();
    expect(tipFor({ conv: conv('d3', 'direct', [agent('cx', { engine: 'codex' })]), hasApproval: false, seen: [], open: {} })).toBeNull();
    expect(tipFor({ conv: channel, hasApproval: false, seen: null, open: {} })).toBeNull();
  });

  it('a tip stays where it showed until closed, and never shows again after', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ selectedWorkspaceId: null, tipsSeen: ['channel'] }))));
    useOnboarding.setState({ tipsSeen: [], tipOpen: {} });
    const s = () => useOnboarding.getState();
    s().showTip('channel', 'c1');
    expect(s().tipsSeen).toEqual(['channel']);
    expect(tipFor({ conv: channel, hasApproval: false, seen: s().tipsSeen, open: s().tipOpen })).toBe('channel');
    // Another channel: already seen.
    expect(tipFor({ conv: conv('c2', 'group', [fe]), hasApproval: false, seen: s().tipsSeen, open: s().tipOpen })).toBeNull();
    s().closeTip('channel');
    expect(tipFor({ conv: channel, hasApproval: false, seen: s().tipsSeen, open: s().tipOpen })).toBeNull();
  });

  it('"Show tips again" brings them all back', async () => {
    const stub = vi.fn(async () => new Response(JSON.stringify({ selectedWorkspaceId: null, tipsSeen: [] })));
    vi.stubGlobal('fetch', stub);
    useOnboarding.setState({ tipsSeen: ['channel', 'dm', 'approval'], tipOpen: { dm: 'd1' } });
    await useOnboarding.getState().showTipsAgain();
    expect(stub).toHaveBeenCalledWith('/api/settings', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ tipsSeen: [] }) }));
    expect(useOnboarding.getState().tipsSeen).toEqual([]);
    expect(tipFor({ conv: channel, hasApproval: false, seen: useOnboarding.getState().tipsSeen, open: {} })).toBe('channel');
  });
});
