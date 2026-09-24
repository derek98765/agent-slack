import { describe, expect, it } from 'vitest';
import { useStore } from '../src/store.ts';
import type { Message } from 'shared';

const msg = (id: string, conversationId = 'c1'): Message => ({
  id, conversationId, sender: 'agent', agentId: 'a1', text: id, blocks: [{ type: 'text', text: id }], costUsd: null, createdAt: '',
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
    expect(useStore.getState().liveTurns.c2).toBeTruthy();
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
    await useStore.getState().jumpTo({ conversationTitle: 'Bot', message: { id: 'm9', conversationId: 'c9', sender: 'user', agentId: null, text: 'x', blocks: [], costUsd: null, createdAt: '' } });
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
