// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Agent, ConversationWithMembers } from 'shared';
import { useStore } from '../src/store.ts';
import { closeAgentsProfile, trackNav, useNav } from '../src/nav.ts';
import { useOnboarding } from '../src/onboarding.ts';

const agent = (id: string, over: Partial<Agent> = {}) => ({ id, name: id, slug: id, avatar: '', description: '', persona: '', engine: 'claude', createdAt: '', updatedAt: '', ...over }) as Agent;
const admin = agent('Admin', { admin: true }), bea = agent('Bea'), loner = agent('Loner');
const dm = (a: Agent) => ({ id: `dm-${a.id}`, kind: 'direct', title: a.name, workspaceId: null, members: [a], archivedAt: null, starred: false, position: 1 }) as unknown as ConversationWithMembers;

let answers: Record<string, unknown>;
const settle = () => new Promise((r) => setTimeout(r, 5));
const s = () => useStore.getState();
const where = () => [s().view, s().agentsProfile, s().agentPage];

beforeEach(() => {
  localStorage.clear();
  answers = {
    '/api/workspaces': { workspaces: [], legacyWorktrees: [] }, '/api/conversations': [dm(admin), dm(bea)],
    '/api/agents': [admin, bea, loner], '/api/profile': { displayName: 'Sam', avatar: '' }, '/api/unread': {}, '/api/settings': { tipsSeen: [] },
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(answers[url] ?? [])));
  useStore.setState({ loaded: false, view: 'chat', activeId: null, agentPage: null, agentsProfile: null, agents: [], conversations: [], panel: null, liveTurns: {}, messages: {}, loadedMsgs: {} });
  useOnboarding.setState({ tipsSeen: null, tipOpen: {} });
  useNav.setState({ places: [], index: -1 });
});
afterEach(async () => { await settle(); vi.unstubAllGlobals(); });

describe('Agents page: a profile opened from the grid', () => {
  it('loads every agent, also one with no DM', async () => {
    await s().load();
    expect(s().agents.map((a) => a.id)).toEqual(['Admin', 'Bea', 'Loner']);
  });

  it('stays on the Agents page, and Back and the back arrow both return to the grid', async () => {
    await s().load();
    const stop = trackNav();
    s().setView('agents');
    s().openAgent('Bea');
    expect(where()).toEqual(['agents', 'Bea', null]);
    // The top bar's back arrow.
    useNav.getState().back();
    await settle();
    expect(where()).toEqual(['agents', null, null]);
    useNav.getState().forward();
    await settle();
    expect(where()).toEqual(['agents', 'Bea', null]);
    // The profile's Back is the same step: the arrow then goes on to where you were before the grid.
    closeAgentsProfile();
    await settle();
    expect(where()).toEqual(['agents', null, null]);
    expect(useNav.getState().places[useNav.getState().index]).toMatchObject({ view: 'agents', agentPage: null });
    useNav.getState().back();
    await settle();
    expect(s().view).toBe('chat');
    stop();
  });

  it('Back goes straight to the grid when the grid was not the place before', async () => {
    await s().load();
    useStore.setState({ view: 'agents', agentsProfile: 'Loner' });
    closeAgentsProfile();
    expect(where()).toEqual(['agents', null, null]);
  });

  it('closes when you go elsewhere, so the Agents page opens on its grid', async () => {
    await s().load();
    s().setView('agents');
    s().openAgent('Bea');
    s().setView('projects');
    expect(s().agentsProfile).toBeNull();
    s().setView('agents');
    expect(where()).toEqual(['agents', null, null]);
  });

  it('from anywhere else a profile still opens in Chat', async () => {
    await s().load();
    s().setView('projects');
    s().openAgent('Bea');
    expect(where()).toEqual(['chat', null, 'Bea']);
  });
});
