// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import type { Message, WorkspaceInfo } from 'shared';
import { api } from '../src/api.ts';
import { composerExtensions, toMarkdown } from '../src/editor.ts';
import { projectMenu, replyProjects } from '../src/dmProject.ts';
import { useStore } from '../src/store.ts';

const editors: Editor[] = [];
afterEach(() => { editors.splice(0).forEach((e) => e.destroy()); });

const msg = (id: string, sender: Message['sender'], moved?: string | null): Message => ({
  id, conversationId: 'd1', sender, agentId: sender === 'agent' ? 'bot' : null, kind: 'chat', text: id, createdAt: '', costUsd: null, reaction: null,
  blocks: moved === undefined ? [{ type: 'text', text: id }] : [{ type: 'text', text: id }, { type: 'moved', workspaceId: moved }],
});

describe('stage 47: a DM\'s project in the chat', () => {
  it.each([
    { path: null, missing: false, current: true, chosen: '/new/project' },
    { path: '/old/project', missing: true, current: true, chosen: '/new/project' },
    { path: null, missing: false, current: false, chosen: '/new/project' },
    { path: null, missing: false, current: false, chosen: null },
  ])('selecting a project with path $path, current=$current, picking $chosen', async ({ path, missing, current, chosen }) => {
    const ws: WorkspaceInfo = { id: 'w1', name: 'Project', path, missing, color: '', logo: '', position: 0, createdAt: '', isGit: false, branch: null };
    const saved = { ...ws, path: chosen, missing: false };
    const previous = useStore.getState();
    const moveDm = vi.fn().mockResolvedValue(undefined);
    const loadTarget = vi.fn().mockResolvedValue(undefined);
    const pickFolder = vi.spyOn(api, 'pickFolder').mockResolvedValue({ path: chosen, info: null });
    const setWorkspacePath = vi.spyOn(api, 'setWorkspacePath').mockResolvedValue(saved);
    vi.spyOn(api, 'workspaces').mockResolvedValue({ workspaces: [saved], legacyWorktrees: [] });
    useStore.setState({ workspaces: [ws], moveDm, loadTarget });

    try {
      const item = projectMenu({ id: 'd1', workspaceId: current ? ws.id : null })[0];
      if (!item || typeof item !== 'object') throw new Error('Expected a project menu item');
      expect(item).toMatchObject({ label: ws.name, checked: current, hint: 'Missing folder', warningHint: true, actionLabel: 'Update' });
      await item.onSelect?.();

      expect(pickFolder).toHaveBeenCalledWith('Where is Project on this laptop?');
      if (chosen) {
        expect(setWorkspacePath).toHaveBeenCalledWith(ws.id, chosen);
        expect(useStore.getState().workspaces).toEqual([saved]);
      } else {
        expect(setWorkspacePath).not.toHaveBeenCalled();
      }
      expect(moveDm.mock.calls).toEqual(chosen && !current ? [['d1', ws.id]] : []);
      expect(loadTarget.mock.calls).toEqual(chosen && current ? [['d1']] : []);
    } finally {
      useStore.setState(previous);
      vi.restoreAllMocks();
    }
  });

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

  it('older replies without a record take the last move note before them, none before the first', () => {
    const list = [msg('u1', 'user'), msg('a1', 'agent'), msg('n1', 'system', 'w1'), msg('a2', 'agent'), msg('n2', 'system', null), msg('a3', 'agent'), msg('s', 'system')];
    expect([...replyProjects(list)]).toEqual([['a2', 'w1'], ['a3', null]]);
  });

  it('a reply shows the project its turn ran in, even when the DM moved during the turn; nothing until the DM first moves', () => {
    const ran = (id: string, ws: string | null): Message => ({ ...msg(id, 'agent'), blocks: [{ type: 'text', text: id }, { type: 'ran_in', workspaceId: ws }] });
    expect([...replyProjects([msg('u1', 'user'), ran('a1', null)])]).toEqual([]);
    // Sent with #beta, then moved to alpha on the chip while the reply ran: the note comes first, the reply after it.
    const list = [msg('u1', 'user'), ran('a1', null), msg('n1', 'system', 'beta'), msg('u2', 'user'), msg('n2', 'system', 'alpha'), ran('a2', 'beta')];
    expect([...replyProjects(list)]).toEqual([['a1', null], ['a2', 'beta']]);
  });
});
