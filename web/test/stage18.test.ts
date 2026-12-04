import { describe, expect, it } from 'vitest';
import type { Message } from 'shared';
import { cleanItems } from '../src/menu.tsx';
import { quoteText } from '../src/composer.ts';
import { linkTo, parseLink } from '../src/nav.ts';
import { imageName, messageText, toolMenu } from '../src/menus.ts';
import { useStore } from '../src/store.ts';

const msg = (id: string, conversationId = 'c1'): Message => ({
  id, conversationId, sender: 'agent', agentId: 'a1', kind: 'chat', text: id, blocks: [{ type: 'text', text: id }], costUsd: null, createdAt: '',
});

describe('menu items', () => {
  it('drops falsy entries and stray separators', () => {
    const a = { label: 'A' };
    const b = { label: 'B' };
    expect(cleanItems(['sep', a, false, 'sep', 'sep', null, '', b, 'sep'])).toEqual([a, 'sep', b]);
    expect(cleanItems([false, 'sep'])).toEqual([]);
  });

  it('tool calls copy the command, or the input when there is none, and the output once there is one', () => {
    expect(toolMenu({ command: 'ls' }, 'a\nb').map((i) => i && i !== 'sep' ? i.label : i)).toEqual(['Copy command', 'Copy output']);
    expect(toolMenu({ file_path: '/x' }, undefined).map((i) => i && i !== 'sep' ? i.label : i)).toEqual(['Copy input', false]);
  });
});

describe('reply with quote', () => {
  it('quotes every line and leaves room for the reply', () => {
    expect(quoteText('one\n\ntwo\n')).toBe('> one\n>\n> two\n');
  });
});

describe('links', () => {
  it('round-trips a conversation link, and still reads an old message link', () => {
    expect(linkTo('c 1')).toMatch(/#\/c\/c%201$/);
    expect(parseLink('#/c/c1/m/m%202')).toEqual({ conversationId: 'c1', messageId: 'm 2' });
    expect(parseLink('#/c/c1')).toEqual({ conversationId: 'c1', messageId: null });
    expect(parseLink('#/tasks')).toBeNull();
    expect(parseLink('')).toBeNull();
  });
});

describe('images and text', () => {
  it('names a saved image after the file', () => {
    expect(imageName('/api/uploads/abc.png')).toBe('abc.png');
    expect(imageName('/api/local-image?conv=c&path=%2Ftmp%2Fshot.jpg')).toBe('shot.jpg');
    expect(imageName('data:image/png;base64,AA==')).toBe('image.png');
  });
  it('message text falls back to the text blocks', () => {
    expect(messageText({ text: '', blocks: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] })).toBe('a\n\nb');
  });
});

describe('mark unread', () => {
  it('keeps the open conversation unread until the user leaves it and comes back', async () => {
    const posts: string[] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') posts.push(String(url));
      const body = String(url).endsWith('/unread') ? { unread: 2 } : String(url).includes('/messages') || String(url).includes('/approvals') ? [] : {};
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    useStore.setState({ activeId: 'c1', view: 'chat', unread: {}, messages: {}, liveTurns: {}, holdUnread: null });
    await useStore.getState().markUnread('c1');
    expect(useStore.getState().unread.c1).toBe(2);
    expect(useStore.getState().holdUnread).toBe('c1');
    // A reply arriving while it is still open doesn't read it.
    useStore.getState().handle({ type: 'turn.done', turnId: 't', message: msg('r1') });
    expect(useStore.getState().unread.c1).toBe(3);
    await useStore.getState().select('c1'); // a reconnect re-selects it: still held
    expect(posts).toEqual(['/api/conversations/c1/unread']);
    await useStore.getState().select('c2');
    expect(useStore.getState().holdUnread).toBeNull();
    await useStore.getState().select('c1');
    expect(posts.at(-1)).toBe('/api/conversations/c1/read');
    expect(useStore.getState().unread.c1).toBe(0);
  });

  it('applies a mark-unread from another tab', () => {
    useStore.setState({ unread: {} });
    useStore.getState().handle({ type: 'conversation.unread', conversationId: 'c9', lastReadSeq: 3, unread: 4 });
    expect(useStore.getState().unread.c9).toBe(4);
  });
});
