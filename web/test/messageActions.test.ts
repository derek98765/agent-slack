// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationWithMembers, Message, Reaction } from 'shared';
import MessageRow from '../src/components/MessageRow.tsx';
import { composer } from '../src/composer.ts';
import { groupMessages } from '../src/format.ts';
import { cleanItems } from '../src/menu.tsx';
import { messageMenu } from '../src/menus.ts';
import { useStore } from '../src/store.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const msg = (over: Partial<Message> = {}): Message => {
  const text = over.text ?? 'One.\n\nTwo.';
  return { id: 'm1', conversationId: 'c1', sender: 'agent', agentId: 'a1', kind: 'chat', text, blocks: [{ type: 'text', text }], costUsd: null, createdAt: '2026-01-01T10:00:00.000Z', ...over };
};
const conv = (over: Partial<ConversationWithMembers> = {}) => ({ id: 'c1', kind: 'direct', title: 'Bot', members: [], archivedAt: null, ...over }) as unknown as ConversationWithMembers;

let root: Root;
let box: HTMLElement;
let requests: { url: string; body: { reaction: Reaction | null } }[];
let refuse = false;

beforeEach(() => {
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  requests = [];
  refuse = false;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method !== 'PUT') return new Response('[]', { headers: { 'content-type': 'application/json' } });
    requests.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(refuse ? { error: 'no' } : {}), { status: refuse ? 500 : 200, headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => { act(() => root.unmount()); box.remove(); vi.unstubAllGlobals(); composer.quote = null; });

/** The conversation as MessagePane draws it: every piece of every message. */
function Chat() {
  const list = useStore((s) => s.messages.c1);
  return createElement('div', null, groupMessages(list).flatMap((group) => group.items.map((item, i) =>
    createElement(MessageRow, { key: item.id, group, item, first: i === 0, highlighted: false }))));
}
const show = (messages: Message[], c = conv()) => {
  act(() => {
    useStore.setState({ activeId: 'c1', conversations: [c], messages: { c1: messages } });
    root.render(createElement(Chat));
  });
};
const labels = () => [...box.querySelectorAll('.msg-actions button')].map((b) => b.getAttribute('aria-label'));
const button = (label: string) => box.querySelector<HTMLButtonElement>(`.msg-actions [aria-label="${label}"]`)!;
const click = (el: HTMLElement) => act(async () => { el.click(); await new Promise((r) => setTimeout(r)); });
const pills = () => [...box.querySelectorAll('.pill.reaction')].map((p) => p.textContent);

describe("a message's hover bar", () => {
  it('has the four actions once, however many paragraphs the message has', () => {
    show([msg()]);
    expect(box.querySelectorAll('.msg-row')).toHaveLength(2);
    expect(labels()).toEqual(['Like', 'Dislike', 'Copy text', 'Reply with quote']);
    expect(box.querySelector('.more-btn')).toBeNull();
  });

  it('is one Tab stop, with the arrow keys inside it', () => {
    show([msg()]);
    const stops = () => [...box.querySelectorAll<HTMLElement>('.msg-actions button')].filter((b) => b.tabIndex === 0).map((b) => b.getAttribute('aria-label'));
    const press = (key: string) => act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); });
    expect(stops()).toEqual(['Like']);
    act(() => button('Like').focus());
    press('ArrowRight');
    expect(document.activeElement).toBe(button('Dislike'));
    expect(stops()).toEqual(['Dislike']);
    press('End'); press('ArrowRight');
    expect(document.activeElement).toBe(button('Like'));
    press('ArrowLeft');
    expect(document.activeElement).toBe(button('Reply with quote'));
  });

  it('likes, switches to a dislike, and takes it off from the bar or the pill', async () => {
    show([msg()]);
    await click(button('Like'));
    expect(pills()).toEqual(['👍']);
    expect(button('Like').getAttribute('aria-pressed')).toBe('true');
    await click(button('Dislike'));
    expect(pills()).toEqual(['💩']);
    await click(button('Dislike'));
    expect(pills()).toEqual([]);
    await click(button('Like'));
    await click(box.querySelector<HTMLElement>('.pill.reaction')!);
    expect(pills()).toEqual([]);
    expect(requests.map((r) => r.body.reaction)).toEqual(['like', 'dislike', null, 'like', null]);
    expect(requests[0].url).toBe('/api/messages/m1/reaction');
  });

  it('puts the old one back when it could not be saved', async () => {
    show([msg({ reaction: 'like' })]);
    refuse = true;
    await click(button('Dislike'));
    expect(pills()).toEqual(['👍']);
  });

  it('a reply split around your message: a bar on each piece, the pill at its end', async () => {
    const at = (s: number) => new Date(Date.UTC(2026, 0, 1, 10, 0, s)).toISOString();
    show([
      msg({ text: 'Start.\n\nEnd.', blocks: [{ type: 'text', text: 'Start.', at: at(1) }, { type: 'text', text: 'End.', at: at(20) }], createdAt: at(0) }),
      msg({ id: 'm2', sender: 'user', agentId: null, text: 'Wait', createdAt: at(10) }),
    ]);
    expect(box.querySelectorAll('.msg-actions')).toHaveLength(3);
    await click(button('Like')); // on the first piece
    expect(pills()).toEqual(['👍']);
    expect(box.querySelector('[id="msg-m1#1"] .pill.reaction')).not.toBeNull();
    expect(requests[0].url).toBe('/api/messages/m1/reaction');
  });

  it('replies with the whole message, or only what is selected in it', async () => {
    const quoted: string[] = [];
    composer.quote = (t) => { quoted.push(t); };
    show([msg()]);
    await click(button('Reply with quote'));
    const p = box.querySelector('.msg-body p')!;
    window.getSelection()!.selectAllChildren(p);
    await click(button('Reply with quote'));
    expect(quoted).toEqual(['One.\n\nTwo.', 'One.']);
  });

  it('copying and replying need text; an archived channel can only be copied from', () => {
    show([msg({ sender: 'user', agentId: null, text: '[Attached image: /data/uploads/a.png]' })]);
    expect(labels()).toEqual(['Like', 'Dislike']);
    show([msg({ reaction: 'dislike' })], conv({ kind: 'group', archivedAt: '2026-01-02' }));
    expect(labels()).toEqual(['Copy text']);
    expect(box.querySelector('.pill.reaction')!.tagName).toBe('SPAN');
  });
});

describe("a message's right-click menu", () => {
  const items = (text: string, selection: string) => cleanItems(messageMenu(text, selection)).map((i) => (i === 'sep' ? i : i.label));
  it('copies and replies, nothing else', () => {
    composer.quote = () => {};
    expect(items('hi', '')).toEqual(['Copy text', 'Reply with quote']);
    expect(items('hi', 'h')).toEqual(['Copy selection', 'sep', 'Copy text', 'Reply with quote']);
    expect(items('', '')).toEqual([]);
  });
});
