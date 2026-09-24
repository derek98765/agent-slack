import { describe, expect, it } from 'vitest';
import { useStore } from '../src/store.ts';
import type { Message } from 'shared';

const msg = (id: string, conversationId = 'c1'): Message => ({
  id, conversationId, sender: 'agent', agentId: 'a1', kind: 'chat', text: id, blocks: [{ type: 'text', text: id }], costUsd: null, createdAt: '',
});

describe('store events', () => {
  it('appends turn.done for a conversation it never saw start, without duplicates', () => {
    const s = useStore.getState();
    s.handle({ type: 'turn.done', turnId: 't1', message: msg('m1') });
    s.handle({ type: 'turn.done', turnId: 't1', message: msg('m1') });
    expect(useStore.getState().messages.c1.map((m) => m.id)).toEqual(['m1']);
  });

  it('resetLive clears every live turn so the composer is usable after a reconnect', () => {
    const s = useStore.getState();
    s.handle({ type: 'turn.started', turnId: 't2', conversationId: 'c2', agentId: 'a1' });
    expect(useStore.getState().liveTurns.t2).toBeTruthy();
    useStore.getState().resetLive();
    expect(useStore.getState().liveTurns).toEqual({});
  });

  it('panel state opens and closes', () => {
    useStore.getState().openPanel({ kind: 'edit', agentId: 'a1' });
    expect(useStore.getState().panel).toEqual({ kind: 'edit', agentId: 'a1' });
    useStore.getState().closePanel();
    expect(useStore.getState().panel).toBeNull();
  });

  it('details panel opens on a tab and closes', () => {
    useStore.getState().openDetails('memory');
    expect(useStore.getState().details).toEqual({ open: true, tab: 'memory' });
    useStore.getState().closeDetails();
    expect(useStore.getState().details.open).toBe(false);
  });

  it('jumpTo selects the conversation and highlights the message', async () => {
    const calls: string[] = [];
    globalThis.fetch = (async (url: string) => {
      calls.push(String(url));
      return new Response('[]', { headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    useStore.setState({ searchQuery: 'x', searchHits: [] });
    await useStore.getState().jumpTo({ conversationTitle: 'Bot', message: { id: 'm9', conversationId: 'c9', sender: 'user', agentId: null, kind: 'chat', text: 'x', blocks: [], costUsd: null, createdAt: '' } });
    expect(useStore.getState().activeId).toBe('c9');
    expect(useStore.getState().highlightId).toBe('m9');
    expect(useStore.getState().searchQuery).toBe('');
    expect(calls.some((u) => u.includes('/api/conversations/c9/messages'))).toBe(true);
  });

  it('conversation.cleared empties that conversation and drops its live turn', () => {
    useStore.setState({ messages: { c1: [msg('m1')] }, liveTurns: { c1: { turnId: 't', conversationId: 'c1', agentId: 'a', blocks: [], liveText: '' } } });
    useStore.getState().handle({ type: 'conversation.cleared', conversationId: 'c1' });
    expect(useStore.getState().messages.c1).toEqual([]);
    expect(useStore.getState().liveTurns.c1).toBeUndefined();
  });

  it('trySelect refuses to switch while memory edits are unsaved and the user declines', async () => {
    useStore.setState({ activeId: 'c1', memoryDirty: true });
    globalThis.confirm = () => false;
    await useStore.getState().trySelect('c2');
    expect(useStore.getState().activeId).toBe('c1');
    globalThis.confirm = () => true;
    globalThis.fetch = (async () => new Response('[]', { headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
    await useStore.getState().trySelect('c2');
    expect(useStore.getState().activeId).toBe('c2');
    expect(useStore.getState().memoryDirty).toBe(false);
  });
});

describe('approvals', () => {
  it('approval events add and remove pending cards without duplicates; clearing drops them', () => {
    const s = useStore.getState();
    const approval = { id: 'ap1', conversationId: 'c1', agentId: 'a1', toolName: 'Bash', input: { command: 'rm x' }, status: 'pending' as const, createdAt: '', resolvedAt: null };
    s.handle({ type: 'approval.requested', approval });
    s.handle({ type: 'approval.requested', approval });
    expect(useStore.getState().approvals.c1.map((a) => a.id)).toEqual(['ap1']);
    s.handle({ type: 'approval.resolved', approval: { ...approval, status: 'allowed' } });
    expect(useStore.getState().approvals.c1).toEqual([]);
    s.handle({ type: 'approval.requested', approval });
    s.handle({ type: 'conversation.cleared', conversationId: 'c1' });
    expect(useStore.getState().approvals.c1).toEqual([]);
  });

  it('select loads pending approvals alongside messages', async () => {
    const urls: string[] = [];
    globalThis.fetch = (async (url: string) => {
      urls.push(String(url));
      const body = String(url).includes('/approvals') ? '[{"id":"ap9","conversationId":"c5","agentId":"a","toolName":"Bash","input":{},"status":"pending","createdAt":"","resolvedAt":null}]' : '[]';
      return new Response(body, { headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    await useStore.getState().select('c5');
    expect(urls.some((u) => u.endsWith('/api/conversations/c5/approvals'))).toBe(true);
    expect(useStore.getState().approvals.c5.map((a) => a.id)).toEqual(['ap9']);
  });
});

describe('import panel', () => {
  it('opens and closes like the other panels', () => {
    useStore.getState().openPanel({ kind: 'import' });
    expect(useStore.getState().panel).toEqual({ kind: 'import' });
    useStore.getState().closePanel();
    expect(useStore.getState().panel).toBeNull();
  });
});

describe('unanswered hint', () => {
  it('appears for a mention-less message in a channel without an orchestrator, and only then', async () => {
    const { unansweredHint } = await import('../src/store.ts');
    const member = { id: 'a', name: 'QA', slug: 'qa' } as never;
    const base = { id: 'c', kind: 'group' as const, title: 't', maxAgentTurns: 4, maxCostUsd: null, orchestratorId: null, createdAt: '', members: [member] };
    expect(unansweredHint(base, 'hello all')).toMatch(/no orchestrator/);
    expect(unansweredHint(base, 'hey @QA look')).toBeNull();
    expect(unansweredHint(base, 'hey @qa look')).toBeNull();
    expect(unansweredHint({ ...base, orchestratorId: 'pm' }, 'hello all')).toBeNull();
    expect(unansweredHint({ ...base, kind: 'direct' }, 'hello')).toBeNull();
    expect(unansweredHint(undefined, 'hello')).toBeNull();
  });
});

describe('parallel live turns', () => {
  it('keeps one live entry per turn; each done/error removes only its own; clearing drops the conversation\'s', () => {
    useStore.setState({ liveTurns: {}, messages: {} });
    const s = useStore.getState();
    s.handle({ type: 'turn.started', turnId: 't1', conversationId: 'c1', agentId: 'a' });
    s.handle({ type: 'turn.started', turnId: 't2', conversationId: 'c1', agentId: 'b' });
    s.handle({ type: 'turn.started', turnId: 't3', conversationId: 'c2', agentId: 'a' });
    s.handle({ type: 'turn.delta', turnId: 't2', text: 'hi' });
    const { liveTurnsFor } = { liveTurnsFor: (t: Record<string, { conversationId: string }>, c: string) => Object.values(t).filter((x) => x.conversationId === c) };
    expect(liveTurnsFor(useStore.getState().liveTurns, 'c1')).toHaveLength(2);
    expect(useStore.getState().liveTurns.t2.liveText).toBe('hi');
    s.handle({ type: 'turn.done', turnId: 't1', message: { ...msg('m1'), agentId: 'a' } });
    expect(Object.keys(useStore.getState().liveTurns).sort()).toEqual(['t2', 't3']);
    s.handle({ type: 'turn.silent', turnId: 't2', conversationId: 'c1' });
    expect(Object.keys(useStore.getState().liveTurns)).toEqual(['t3']);
    s.handle({ type: 'conversation.cleared', conversationId: 'c2' });
    expect(useStore.getState().liveTurns).toEqual({});
  });
});

describe('profile', () => {
  it('profile.changed replaces the profile', () => {
    useStore.getState().handle({ type: 'profile.changed', profile: { displayName: 'Derek', avatar: 'tpl:fox' } });
    expect(useStore.getState().profile).toEqual({ displayName: 'Derek', avatar: 'tpl:fox' });
  });

  it('saveProfile sends the name/template first, then the image, and keeps the last answer', async () => {
    const calls: [string, string, unknown][] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push([String(url), init?.method ?? 'GET', body]);
      const avatar = String(url).endsWith('/avatar') ? 'img:1' : 'tpl:initials';
      return new Response(JSON.stringify({ displayName: 'D', avatar }), { headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    await useStore.getState().saveProfile({ displayName: 'D' }, 'data:image/png;base64,AA==');
    expect(calls.map(([u, m]) => `${m} ${u}`)).toEqual(['PUT /api/profile', 'PUT /api/profile/avatar']);
    expect(useStore.getState().profile).toEqual({ displayName: 'D', avatar: 'img:1' });
  });
});
