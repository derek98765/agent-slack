// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { Agent, ConversationWithMembers, TaskOfferBlock, WorkspaceInfo } from 'shared';
import { api } from '../src/api.ts';
import TaskOfferCard from '../src/components/TaskOfferCard.tsx';
import { useOnboarding } from '../src/onboarding.ts';
import { useStore } from '../src/store.ts';
import { workChoices } from '../src/taskChoices.ts';

const block = (more: Partial<TaskOfferBlock> = {}): TaskOfferBlock => ({ type: 'task_offer', title: 'Add dark mode', brief: 'Do it.', status: 'open', ...more });
const dm = (admin: boolean): Pick<ConversationWithMembers, 'kind' | 'members'> => ({ kind: 'direct', members: [{ id: admin ? 'manager' : 'ada', admin } as Agent] });

const CHANNEL = { kind: 'channel', label: 'Work in a channel', note: 'Runs on its own branch in a new channel. This chat stays free, and the result is posted back here.' };
const HERE = { kind: 'here', label: 'Do it here', note: "I do it in this chat, now. Quick to follow, but this chat is busy until I'm done." };

describe("the ways to work on a DM's suggested task", () => {
  it("lists the Manager's options, the first recommended", () => {
    const options = [{ label: 'Ada alone', agentIds: ['ada'], reason: 'Small job.' }, { label: 'Ada and Bo', agentIds: ['ada', 'bo'] }];
    expect(workChoices(block({ options }), dm(true))).toEqual([
      { kind: 'option', index: 0, label: 'Ada alone', reason: 'Small job.', agentIds: ['ada'], recommended: true },
      { kind: 'option', index: 1, label: 'Ada and Bo', reason: undefined, agentIds: ['ada', 'bo'], recommended: false },
    ]);
  });

  it("gives the Manager's card without options one Start as task, where the Manager picks the team", () => {
    const start = [{ kind: 'channel', label: 'Start as task', note: 'Opens a new channel. The Manager picks the team there.', recommended: true }];
    expect(workChoices(block(), dm(true))).toEqual(start);
    expect(workChoices(block({ options: [] }), dm(true))).toEqual(start);
  });

  it("puts the agent's pick first", () => {
    expect(workChoices(block({ pick: 'here' }), dm(false))).toEqual([{ ...HERE, recommended: true }, { ...CHANNEL, recommended: false }]);
    expect(workChoices(block({ pick: 'channel' }), dm(false))).toEqual([{ ...CHANNEL, recommended: true }, { ...HERE, recommended: false }]);
    expect(workChoices(block(), dm(false))).toEqual([{ ...CHANNEL, recommended: true }, { ...HERE, recommended: false }]);
  });

  it('keeps the old card in a channel', () => {
    expect(workChoices(block({ options: [{ label: 'Ada', agentIds: ['ada'] }] }), { kind: 'group', members: [] })).toBeNull();
  });

  it.each([true, false])('opens the chosen task channel when it is already in the channel list: %s', async (known) => {
    const ws: WorkspaceInfo = { id: 'w1', name: 'Project', path: '/project', missing: false, color: '', logo: '', position: 0, createdAt: '', isGit: false, branch: null };
    const source: ConversationWithMembers = {
      ...dm(true), id: 'dm', title: 'Manager', workspaceId: ws.id, mode: 'work', maxAgentTurns: 5, maxCostUsd: null,
      discussRounds: 1, orchestratorId: null, branch: null, starred: false, position: 0, archivedAt: null, createdAt: '', taskId: null, lastMessageAt: null,
    };
    const channel: ConversationWithMembers = { ...source, id: 'work', kind: 'group', title: 'add-dark-mode', taskId: 't1' };
    const offer = block({ options: [{ label: 'Ada', agentIds: ['ada'] }, { label: 'Ada and Bo', agentIds: ['ada', 'bo'] }] });
    const previous = useStore.getState();
    const tipsSeen = useOnboarding.getState().tipsSeen;
    const host = document.createElement('div');
    const card = createRoot(host);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const start = vi.spyOn(api, 'startSuggestedTask').mockResolvedValue({ conversation: channel });
    vi.spyOn(api, 'workspaces').mockResolvedValue({ workspaces: [ws], legacyWorktrees: [] });
    const messages = vi.spyOn(api, 'messages').mockResolvedValue([]);
    vi.spyOn(api, 'approvals').mockResolvedValue([]);
    useStore.setState({ activeId: source.id, loaded: true, view: 'chat', workspaces: [ws], conversations: known ? [source, channel] : [source], loadTarget: vi.fn(), markRead: vi.fn() });

    try {
      await act(() => card.render(createElement(TaskOfferCard, { messageId: 'offer', block: offer, conv: source })));
      await act(async () => { host.querySelectorAll<HTMLButtonElement>('[role="radio"]')[1].click(); });
      await act(async () => { host.querySelector<HTMLButtonElement>('.task-offer-start')!.click(); });
      expect(start).toHaveBeenCalledWith('offer', ws.id, 1);
      expect(useStore.getState().activeId).toBe(channel.id);
      expect(useStore.getState().conversations.filter((c) => c.id === channel.id)).toEqual([channel]);
      expect(messages).toHaveBeenCalledWith(channel.id);
    } finally {
      await act(() => card.unmount());
      useStore.setState(previous);
      useOnboarding.setState({ tipsSeen });
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });
});
