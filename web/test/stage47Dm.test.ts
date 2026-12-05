// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import type { Message } from 'shared';
import { composerExtensions, toMarkdown } from '../src/editor.ts';
import { replyProjects } from '../src/dmProject.ts';

const editors: Editor[] = [];
afterEach(() => { editors.splice(0).forEach((e) => e.destroy()); });

const msg = (id: string, sender: Message['sender'], moved?: string | null): Message => ({
  id, conversationId: 'd1', sender, agentId: sender === 'agent' ? 'bot' : null, kind: 'chat', text: id, createdAt: '', costUsd: null, reaction: null,
  blocks: moved === undefined ? [{ type: 'text', text: id }] : [{ type: 'text', text: id }, { type: 'moved', workspaceId: moved }],
});

describe('stage 47: a DM\'s project in the chat', () => {
  it('a #project chip is sent as #Name, an @agent chip as @Name', () => {
    const e = new Editor({
      element: document.createElement('div'),
      extensions: composerExtensions({}),
      content: { type: 'doc', content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'go to ' },
        { type: 'mention', attrs: { id: 'w1', label: 'Hello Minds', mentionSuggestionChar: '#' } },
        { type: 'text', text: ' with ' },
        { type: 'mention', attrs: { id: 'a1', label: 'Builder' } },
      ] }] },
    });
    editors.push(e);
    expect(toMarkdown(e)).toBe('go to #Hello Minds with @Builder');
  });

  it('each reply after the first move shows the project it ran in', () => {
    const list = [msg('u1', 'user'), msg('a1', 'agent'), msg('n1', 'system', 'w1'), msg('a2', 'agent'), msg('n2', 'system', null), msg('a3', 'agent'), msg('s', 'system')];
    expect([...replyProjects(list)]).toEqual([['a2', 'w1'], ['a3', null]]);
  });
});
