import { afterEach, describe, expect, it } from 'vitest';
import type { ConversationWithMembers } from 'shared';
import { agentEditor, useStore } from '../src/store.ts';

const conv = (id: string, kind: 'direct' | 'group', members: unknown[]) => ({ id, kind, title: id, members }) as unknown as ConversationWithMembers;
const conversations = [conv('dm', 'direct', [{ id: 'a1', name: 'A' }]), conv('ch', 'group', [{ id: 'a1', name: 'A' }]), conv('gone', 'direct', [])];
const closed = { open: false, tab: 'about' as const, conversationId: null };

afterEach(() => useStore.setState({ panel: null, details: closed, editorGuard: null }));

describe('create and edit agent are pages', () => {
  it('creating an agent is the create page', () => {
    expect(agentEditor({ panel: { kind: 'new' }, details: closed, conversations })).toBe('new');
  });

  it("a DM's settings are the edit page; a channel's (or a DM whose agent is gone) stay a modal", () => {
    const open = (id: string) => ({ open: true, tab: 'about' as const, conversationId: id });
    expect(agentEditor({ panel: null, details: open('dm'), conversations })).toBe('edit');
    expect(agentEditor({ panel: null, details: open('ch'), conversations })).toBeNull();
    expect(agentEditor({ panel: null, details: open('gone'), conversations })).toBeNull();
    expect(agentEditor({ panel: null, details: closed, conversations })).toBeNull();
  });

  it('leaveEditor runs the action straight away without a page, and through the page guard with one', () => {
    let ran = 0;
    useStore.getState().leaveEditor(() => { ran++; });
    expect(ran).toBe(1);
    const held: (() => void)[] = [];
    useStore.setState({ editorGuard: (action) => { held.push(action); } });
    useStore.getState().leaveEditor(() => { ran++; });
    expect(ran).toBe(1);
    held[0]();
    expect(ran).toBe(2);
  });

  it('opening a conversation from elsewhere closes the create page', async () => {
    useStore.setState({ panel: { kind: 'new' }, conversations: [], activeId: null });
    await useStore.getState().openConversation('missing').catch(() => {});
    expect(useStore.getState().panel).toBeNull();
  });
});
