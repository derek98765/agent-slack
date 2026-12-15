// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { act, createElement, Fragment, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { sidebarColumn, type Agent, type ConversationWithMembers } from 'shared';
import { applyConversationMove, useStore } from '../src/store.ts';
import { searchAgents } from '../src/members.ts';
import MembersModal from '../src/components/MembersModal.tsx';
import NewAgentPage from '../src/components/NewAgentPage.tsx';
import { useDialogs } from '../src/dialog.tsx';
import { ContextMenu, useMenu } from '../src/menu.tsx';

vi.mock('../src/motion.ts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/motion.ts')>(),
  variants: () => ({}),
}));

const agent = (id: string, description = '', admin = false) => ({ id, name: id, description, ...(admin ? { admin } : {}) }) as Agent;
const conv = (id: string, over: Partial<ConversationWithMembers> = {}): ConversationWithMembers => ({
  id, kind: 'group', title: id, maxAgentTurns: 4, maxCostUsd: null, orchestratorId: null, workspaceId: 'w1', branch: null,
  mode: 'work', discussRounds: 2, starred: false, position: 1, createdAt: '', members: [], taskId: null, lastMessageAt: null, ...over,
});

describe('creating an agent from Members', () => {
  it.each(['back', 'added', 'failed'] as const)('returns to the originating channel on %s', async (outcome) => {
    const added = outcome === 'added';
    const teammate = { ...agent('teammate'), avatar: 'tpl:initials', engine: 'claude' as const, persona: '' };
    const created = { ...teammate, id: 'new', name: 'Test reviewer' };
    const channel = conv('origin', { members: [teammate] });
    const updated = { ...channel, members: [teammate, created] };
    const other = conv('other');
    const dm = conv('dm-new', { kind: 'direct', members: [created] });
    const fetcher = vi.fn(async (url: string, options?: RequestInit) => {
      switch (url) {
        case '/api/agents': return options?.method === 'POST'
          ? Response.json({ agent: created, conversation: dm }, { status: 201 })
          : Response.json([teammate, created]);
        case '/api/conversations/origin/members': return added
          ? Response.json(updated)
          : Response.json({ error: 'The channel is archived.' }, { status: 409 });
        case '/api/conversations': return Response.json([added ? updated : channel, other, dm]);
        case '/api/templates': return Response.json({ templates: [] });
        default: return Response.json({});
      }
    });
    vi.stubGlobal('fetch', fetcher);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const previous = useStore.getState();
    useStore.setState({ panel: { kind: 'new', channelId: channel.id }, membersDialog: null, conversations: [channel, other], activeId: other.id, agents: [teammate] });
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const Harness = () => {
      const panel = useStore((s) => s.panel);
      const dialog = useStore((s) => s.membersDialog);
      const members = useStore((s) => s.conversations.find((c) => c.id === dialog?.channelId));
      if (panel?.kind === 'new') return createElement(NewAgentPage);
      return dialog && members ? createElement(MembersModal, { conv: members, initialScreen: dialog.screen, onClose: useStore.getState().closeMembers }) : null;
    };
    const type = (input: HTMLInputElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    try {
      await act(() => root.render(createElement(Fragment, null, createElement(Harness), createElement(ContextMenu))));
      if (outcome === 'back') {
        await act(() => host.querySelector<HTMLButtonElement>('.agent-editor-back')!.click());
        expect(host.querySelector('[role="dialog"] h2')?.textContent).toBe('Add agents');
        expect(useStore.getState()).toMatchObject({ panel: null, membersDialog: { channelId: channel.id, screen: 'add' } });
        expect(fetcher).not.toHaveBeenCalledWith('/api/agents', expect.objectContaining({ method: 'POST' }));
        return;
      }
      await act(() => {
        type(host.querySelector<HTMLInputElement>('label input')!, created.name);
        type(host.querySelector<HTMLInputElement>('input[placeholder="e.g. QA reviewer"]')!, 'Reviewer');
      });
      const submit = [...host.querySelectorAll('button')].find((el) => el.textContent === 'Create')!;
      expect(submit.disabled).toBe(false);
      await act(() => submit.click());

      expect(fetcher).toHaveBeenCalledWith('/api/conversations/origin/members', expect.objectContaining({ method: 'POST', body: '{"agentId":"new"}' }));
      expect(useStore.getState()).toMatchObject({ panel: null, membersDialog: { channelId: channel.id, screen: 'members' }, activeId: other.id });
      expect(host.querySelector('h2')?.textContent).toBe(added ? 'Members · 2' : 'Members · 1');
      expect(!!host.querySelector('[aria-label="Test reviewer: more actions"]')).toBe(added);
      expect(host.querySelector('.ctx-toast[role="status"]')?.textContent).toBe(added ? 'Test reviewer added to the channel.' : undefined);
      expect(useDialogs.getState().list.map((dialog) => dialog.opts.body)).toEqual(added ? [] : ['Test reviewer: The channel is archived.']);
    } finally {
      await act(() => root.unmount());
      host.remove();
      useStore.setState(previous);
      useDialogs.setState({ list: [] });
      useMenu.setState({ toast: null });
      vi.unstubAllGlobals();
    }
  });
});
const order = (list: ConversationWithMembers[], key: string) =>
  list.filter((c) => sidebarColumn(c) === key).sort((a, b) => a.position - b.position).map((c) => c.id);

describe('stages 37, 47 and 48: what drags in the sidebar', () => {
  it('starred channels with no project share one list, DMs another; project channels (starred or not), the admin DM and archived channels drag in none', () => {
    expect(sidebarColumn(conv('a', { starred: true, workspaceId: null }))).toBe('starred');
    expect(sidebarColumn(conv('a', { starred: true, workspaceId: 'w2', taskId: 't' }))).toBeNull(); // stage 48: a project's thread isn't starred
    expect(sidebarColumn(conv('d', { kind: 'direct', workspaceId: null, members: [agent('dev')] }))).toBe('dm');
    expect(sidebarColumn(conv('a'))).toBeNull();
    expect(sidebarColumn(conv('a', { taskId: 't' }))).toBeNull();
    expect(sidebarColumn(conv('a', { starred: true, workspaceId: null, archivedAt: 'now' }))).toBeNull();
    expect(sidebarColumn(conv('general', { isMain: true }))).toBeNull();
    expect(sidebarColumn(conv('d', { kind: 'direct', workspaceId: null, members: [agent('pm', '', true)] }))).toBeNull();
  });

  it('moves a starred row right away, among the starred channels', () => {
    const list = [
      conv('a', { position: 1, starred: true, workspaceId: null }), conv('b', { position: 2, starred: true, workspaceId: null }), conv('c', { position: 3, starred: true, workspaceId: null }),
      conv('x', { position: 1.5 }), conv('y', { position: 2.5, starred: true }),
    ];
    expect(order(applyConversationMove(list, 'c', 0), 'starred')).toEqual(['c', 'a', 'b']);
    expect(order(applyConversationMove(list, 'a', 1), 'starred')).toEqual(['b', 'a', 'c']);
    expect(order(applyConversationMove(list, 'a', 99), 'starred')).toEqual(['b', 'c', 'a']);
    expect(applyConversationMove(list, 'x', 0)).toBe(list); // a project's channel doesn't drag
    expect(applyConversationMove(list, 'y', 0)).toBe(list); // nor does one with an old star
  });

  it("leaves the admin's DM where it is", () => {
    const list = [conv('asst', { kind: 'direct', members: [agent('pm', '', true)], position: 5 })];
    expect(applyConversationMove(list, 'asst', 0)).toBe(list);
  });
});

describe('agents available in the Members picker', () => {
  const all = [agent('assistant'), agent('dev', 'Frontend developer'), agent('designer', 'UI'), agent('devops', 'Deploys'), agent('manager', '', true)];
  const c = conv('c', { members: [agent('dev')] });

  it('lists available agents before any search and excludes the Manager and current members', () => {
    expect(searchAgents(all, c, '').map((a) => a.id)).toEqual(['assistant', 'designer', 'devops']);
    expect(searchAgents(all, c, '  ').map((a) => a.id)).toEqual(['assistant', 'designer', 'devops']);
  });

  it('filters available agents by name or description and removes agents as they join', () => {
    expect(searchAgents(all, c, ' DEV ').map((a) => a.id)).toEqual(['devops']);
    expect(searchAgents(all, c, 'ui').map((a) => a.id)).toEqual(['designer']);
    expect(searchAgents(all, { ...c, members: [...c.members, agent('designer')] }, 'ui')).toEqual([]);
  });

  it('adds an agent directly from the unfiltered picker and shows them in Members', async () => {
    const candidates = all.map((a) => ({ ...a, avatar: 'tpl:initials', engine: 'claude' as const, persona: '' }));
    const current = conv('c', { members: candidates.filter((a) => a.admin || a.id === 'dev') });
    const designer = candidates.find((a) => a.id === 'designer')!;
    const updated = { ...current, members: [...current.members, designer] };
    const fetcher = vi.fn(async () => Response.json(updated));
    vi.stubGlobal('fetch', fetcher);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const { agents, conversations, panel } = useStore.getState();
    useStore.setState({ agents: candidates, conversations: [current] });
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const Harness = () => {
      const [open, setOpen] = useState(true);
      const current = useStore((s) => s.conversations[0]!);
      return open ? createElement(MembersModal, { conv: current, onClose: () => setOpen(false) }) : null;
    };
    const button = (text: string) => [...host.querySelectorAll('button')]
      .find((el) => el.getAttribute('aria-label') === text || el.textContent === text);

    try {
      await act(() => root.render(createElement(Harness)));
      expect(host.querySelector('.orchestrator')?.textContent).toBe('Manager');
      await act(() => button('dev: more actions')!.click());
      expect(useMenu.getState().menu?.items).toContainEqual(expect.objectContaining({ label: 'Remove from channel', disabled: false }));
      await act(() => useMenu.getState().close());
      await act(() => button('Add agents')!.click());
      expect(button('Add manager')).toBeUndefined();
      expect(button('Add dev')).toBeUndefined();
      expect(button('Add designer')).toBeDefined();

      await act(() => button('Add designer')!.click());
      expect(fetcher).toHaveBeenCalledWith('/api/conversations/c/members', expect.objectContaining({ method: 'POST', body: '{"agentId":"designer"}' }));
      expect(button('Add designer')).toBeUndefined();
      expect(button('Add devops')).toBeDefined();

      await act(() => button('Back')!.click());
      expect(host.querySelector('h2')?.textContent).toBe('Members · 3');
      expect(button('designer: more actions')).toBeDefined();

      await act(() => button('Add agents')!.click());
      await act(() => button('Done')!.click());
      expect(host.querySelector('[role="dialog"]')).toBeNull();

      await act(() => root.render(createElement(Harness, { key: 'create' })));
      await act(() => button('Add agents')!.click());
      await act(() => button('Create New')!.click());
      expect(host.querySelector('[role="dialog"]')).toBeNull();
      expect(useStore.getState().panel).toEqual({ kind: 'new', tab: 'custom', channelId: 'c' });
    } finally {
      await act(() => root.unmount());
      host.remove();
      useStore.setState({ agents, conversations, panel });
      vi.unstubAllGlobals();
    }
  });
});
