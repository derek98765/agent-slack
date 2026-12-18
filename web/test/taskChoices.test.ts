import { describe, expect, it } from 'vitest';
import type { Agent, ConversationWithMembers, TaskOfferBlock } from 'shared';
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
});
