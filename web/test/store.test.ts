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

  it('replaces stale turns with the server trace and continues streaming it', () => {
    const s = useStore.getState();
    s.handle({ type: 'turn.started', turnId: 'finished-offline', conversationId: 'c2', agentId: 'a1' });
    const restored = {
      turnId: 't2', conversationId: 'c2', agentId: 'a2', startedAt: '2026-12-05T02:00:00.000Z',
      blocks: [{ type: 'tool_use', id: 'u1', name: 'Read', input: {} } as const],
      liveText: 'part',
    };
    s.handle({ type: 'turn.snapshot', turns: [restored] });
    expect(useStore.getState().liveTurns).toEqual({ t2: restored });
    const result = { type: 'tool_result', toolUseId: 'u1', content: 'read result', isError: false } as const;
    s.handle({ type: 'turn.block', turnId: 't2', block: result });
    s.handle({ type: 'turn.delta', turnId: 't2', text: 'ial' });
    expect(useStore.getState().liveTurns.t2.liveText).toBe('partial');
    const finalText = { type: 'text', text: 'partial' } as const;
    s.handle({ type: 'turn.block', turnId: 't2', block: finalText });
    expect(useStore.getState().liveTurns.t2).toEqual({
      ...restored, blocks: [...restored.blocks, result, finalText], liveText: '',
    });
    s.handle({ type: 'turn.snapshot', turns: [] });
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
    expect(useStore.getState().details).toEqual({ open: true, tab: 'memory', conversationId: useStore.getState().activeId });
    useStore.getState().openDetails('about', 'c7');
    expect(useStore.getState().details).toEqual({ open: true, tab: 'about', conversationId: 'c7' });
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

describe('workspaces', () => {
  const conv = (id: string, kind: 'group' | 'direct', workspaceId: string | null) =>
    ({ id, kind, title: id, maxAgentTurns: 4, maxCostUsd: null, orchestratorId: null, workspaceId, branch: null, createdAt: '', members: [] });

  it('the sidebar shows the selected workspace\'s channels and every DM', async () => {
    const { visibleConversations } = await import('../src/store.ts');
    const all = [conv('g1', 'group', 'w1'), conv('g2', 'group', 'w2'), conv('d1', 'direct', null)];
    expect(visibleConversations(all, 'w1').map((c) => c.id)).toEqual(['g1', 'd1']);
    expect(visibleConversations(all, 'w2').map((c) => c.id)).toEqual(['g2', 'd1']);
    expect(visibleConversations(all, null).map((c) => c.id)).toEqual(['d1']);
  });

  it('switching workspace persists the selection and leaves a hidden channel; a DM keeps its own project and target', async () => {
    const calls: { url: string; method: string }[] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), method: init?.method ?? 'GET' });
      const u = String(url);
      const body = u.endsWith('/api/settings') ? JSON.stringify({ selectedWorkspaceId: JSON.parse(String(init?.body)).selectedWorkspaceId })
        : u.endsWith('/target') ? '{"cwd":"/x","mode":"worktree","workspaceId":"w2","branch":"chat/bot","warning":null}'
        : '[]';
      return new Response(body, { headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    useStore.setState({ conversations: [conv('g1', 'group', 'w1'), conv('g2', 'group', 'w2'), conv('d1', 'direct', null)], selectedWorkspaceId: 'w1', activeId: 'g1', targets: {} });
    await useStore.getState().selectWorkspace('w2');
    expect(calls.some((c) => c.url.endsWith('/api/settings') && c.method === 'PUT')).toBe(true);
    expect(useStore.getState().selectedWorkspaceId).toBe('w2');
    expect(useStore.getState().activeId).toBe('g2'); // g1 is hidden now; the first visible conversation is g2
    calls.length = 0;
    useStore.setState({ activeId: 'd1', targets: { d1: { cwd: '/old', mode: 'worktree', workspaceId: 'w2', branch: 'chat/bot', warning: null } } });
    await useStore.getState().selectWorkspace('w1'); // a DM stays visible in every workspace and doesn't follow the selection (stage 47)
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.some((c) => c.url.endsWith('/api/conversations/d1/target'))).toBe(false);
    expect(useStore.getState().targets.d1?.cwd).toBe('/old');
  });

  it('a DM that moves to another project, from here or from a #mention elsewhere, refetches where its agent runs', async () => {
    const calls: string[] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${String(url)}`);
      const u = String(url);
      const body = u.endsWith('/target') ? '{"cwd":"/w2","mode":"worktree","workspaceId":"w2","branch":"chat/bot","warning":null}'
        : u.endsWith('/api/conversations/d1') ? JSON.stringify({ ...conv('d1', 'direct', 'w2') })
        : '[]';
      return new Response(body, { headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    useStore.setState({ conversations: [conv('d1', 'direct', null)], activeId: 'd1', targets: {} });
    await useStore.getState().moveDm('d1', 'w2');
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toContain('PUT /api/conversations/d1');
    expect(useStore.getState().conversations[0].workspaceId).toBe('w2');
    expect(useStore.getState().targets.d1?.cwd).toBe('/w2');
    calls.length = 0;
    useStore.getState().handle({ type: 'conversation.changed', conversation: conv('d1', 'direct', null) });
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toContain('GET /api/conversations/d1/target');
  });

  it('createChannel refuses without a selected workspace and passes it otherwise', async () => {
    useStore.setState({ selectedWorkspaceId: null });
    await expect(useStore.getState().createChannel('x', ['a', 'b'], null, 'work')).rejects.toThrow(/workspace/);
    const bodies: unknown[] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      if (init?.body) bodies.push(JSON.parse(String(init.body)));
      const body = String(url).endsWith('/api/conversations') && init?.method === 'POST' ? '{"id":"g9","kind":"group","title":"x","members":[],"workspaceId":"w1"}' : '[]';
      return new Response(body, { headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    useStore.setState({ selectedWorkspaceId: 'w1' });
    await useStore.getState().createChannel('x', ['a', 'b'], 'feature/x', 'work');
    expect(bodies[0]).toEqual({ title: 'x', memberIds: ['a', 'b'], workspaceId: 'w1', branch: 'feature/x', kind: 'work' });
  });

  it('the rail view and workspace panels open and close', () => {
    useStore.getState().setView('task');
    expect(useStore.getState().view).toBe('task');
    useStore.getState().setView('chat');
    useStore.getState().openPanel({ kind: 'addWorkspace' });
    expect(useStore.getState().panel).toEqual({ kind: 'addWorkspace' });
    useStore.getState().closePanel();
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

describe('unread', () => {
  it('counts replies in other conversations, reads the open one, and clears on conversation.read', async () => {
    const { badgeFor } = await import('../src/store.ts');
    const urls: string[] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') urls.push(String(url));
      return new Response('{}', { headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    useStore.setState({ activeId: 'c1', view: 'chat', unread: {}, messages: {}, liveTurns: {} });
    const s = useStore.getState();
    s.handle({ type: 'turn.done', turnId: 't1', message: msg('r1', 'c2') });
    s.handle({ type: 'message.created', message: { ...msg('n1', 'c2'), sender: 'system', agentId: null } });
    s.handle({ type: 'message.created', message: { ...msg('u1', 'c2'), sender: 'user', agentId: null } });
    s.handle({ type: 'turn.done', turnId: 't1', message: msg('r1', 'c2') }); // a duplicate does not count twice
    expect(useStore.getState().unread).toEqual({ c2: 2 });
    s.handle({ type: 'turn.done', turnId: 't2', message: msg('r2', 'c1') });
    expect(useStore.getState().unread.c1).toBe(0);
    expect(urls).toEqual(['/api/conversations/c1/read']);
    s.handle({ type: 'conversation.read', conversationId: 'c2', lastReadSeq: 9 });
    expect(useStore.getState().unread.c2).toBe(0);
    useStore.setState({ view: 'task' });
    useStore.getState().handle({ type: 'turn.done', turnId: 't3', message: msg('r3', 'c1') });
    expect(useStore.getState().unread.c1).toBe(1);
    expect(urls).toHaveLength(1);
    useStore.getState().setView('chat'); // coming back to the chat reads it
    expect(useStore.getState().unread.c1).toBe(0);
    expect(urls).toHaveLength(2);
    expect(badgeFor({ id: 'd', kind: 'direct' }, { d: 3 }, { d: 1 })).toBe(4);
    expect(badgeFor({ id: 'g', kind: 'group' }, { g: 3 }, { g: 1 })).toBe(1);
    expect(badgeFor({ id: 'g', kind: 'group' }, { g: 3 }, {})).toBe(0);
  });
});

describe('loading flags', () => {
  it('start false, so pages show skeletons instead of empty states until data arrives', async () => {
    const { useTasks } = await import('../src/tasks.ts');
    const { useActivity } = await import('../src/activity.ts');
    expect(useStore.getInitialState().loaded).toBe(false);
    expect(useStore.getInitialState().loadedMsgs).toEqual({});
    expect(useTasks.getInitialState().loaded).toBe(false);
    expect(useActivity.getInitialState().loaded).toBe(false);
  });
});

describe('switching to a workspace whose folder moved while the app was open', () => {
  const info = (missing: boolean) => ({ id: 'w9', name: 'Docs', path: '/gone', color: '#000', logo: '', createdAt: '', isGit: false, branch: null, missing });
  it('reloads the list before checking, and prompts only while that workspace is still selected', async () => {
    const { promptIfFolderMissing } = await import('../src/menus.ts');
    const { useDialogs } = await import('../src/dialog.tsx');
    useStore.setState({ workspaces: [info(false)], selectedWorkspaceId: 'w9' });
    globalThis.fetch = (async () => new Response(JSON.stringify({ workspaces: [info(true)], selectedId: 'w9', legacyWorktrees: [] }))) as typeof fetch;
    void promptIfFolderMissing('w9');
    await new Promise((r) => setTimeout(r, 20));
    expect(useDialogs.getState().list.map((d) => d.opts.title)).toEqual(["Docs's folder is missing"]);
    useDialogs.setState({ list: [] });
    // the user switched away meanwhile: the server now says another workspace is selected
    globalThis.fetch = (async () => new Response(JSON.stringify({ workspaces: [info(true)], selectedId: 'other', legacyWorktrees: [] }))) as typeof fetch;
    await promptIfFolderMissing('w9');
    expect(useDialogs.getState().list).toEqual([]);
  });

  it('a dismissed missing-folder banner is forgotten once the folder is found again', async () => {
    const ws = (missing: boolean) => ({ id: 'w1', name: 'W', path: '/p', missing, isGit: true, branch: null });
    let list = [ws(true)];
    globalThis.fetch = (async () => new Response(JSON.stringify({ workspaces: list, selectedId: 'w1', legacyWorktrees: [] }), { headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
    useStore.setState({ dismissedMissing: [] });
    useStore.getState().dismissMissing({ id: 'w1', path: '/p' });
    await useStore.getState().loadWorkspaces();
    expect(useStore.getState().dismissedMissing).toEqual(['w1:/p']); // still missing: stays hidden
    list = [ws(false)];
    await useStore.getState().loadWorkspaces();
    expect(useStore.getState().dismissedMissing).toEqual([]); // found: forgotten, so a later loss shows the banner again
  });
});
