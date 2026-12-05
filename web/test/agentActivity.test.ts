import { describe, expect, it } from 'vitest';
import { reduceLiveTurns, type LiveTurn, type Message, type ServerEvent } from 'shared';
import { hasWorkTrace, liveAgentStatus, traceForReply, traceForTurn, updateActivityTrace } from '../src/agentActivity.ts';

const startedAt = '2026-12-05T02:00:00.000Z';
const endedAt = '2026-12-05T02:01:00.000Z';
const turn: LiveTurn = { turnId: 'turn', conversationId: 'c', agentId: 'a', blocks: [], liveText: '', startedAt };

describe('agent activity', () => {
  it('keeps a quick answer out of the work status and names the current tool once work starts', () => {
    expect(hasWorkTrace([{ type: 'text', text: 'An ordinary answer.' }])).toBe(false);
    const blocks = [{ type: 'tool_use', id: 'edit', name: 'Edit', input: { file_path: 'src/login.tsx' } }] as LiveTurn['blocks'];
    expect(hasWorkTrace(blocks)).toBe(true);
    expect(liveAgentStatus({ ...turn, blocks }, [], undefined, false)).toEqual({ waiting: false, label: 'Editing login.tsx' });
    expect(liveAgentStatus({ ...turn, blocks }, [], 'plan', false)).toEqual({ waiting: true, label: 'Waiting for plan approval' });
  });

  it('reads a resumed trace once and retains the finished work if the provider stops after saving a partial reply', () => {
    const task = 'Implement keyboard login';
    const block = { type: 'update', kind: 'plan', text: 'I’ll start with the form.' } as const;
    const snapshot: ServerEvent = { type: 'turn.snapshot', turns: [{ ...turn, task, blocks: [block] }] };
    const resumed = updateActivityTrace(traceForTurn(turn), snapshot, reduceLiveTurns({}, snapshot), endedAt);
    expect(resumed).toMatchObject({ phase: 'live', task, blocks: [block] });
    const message: Message = {
      id: 'reply', conversationId: 'c', agentId: 'a', sender: 'agent', kind: 'chat', text: block.text,
      blocks: [{ type: 'assignment', task }, block], createdAt: startedAt, costUsd: null,
    };
    const finished = updateActivityTrace(resumed, { type: 'turn.done', turnId: 'turn', message }, {}, endedAt);
    expect(finished).toMatchObject({ phase: 'done', task, blocks: message.blocks });
    expect(traceForReply(message, undefined)).toMatchObject({ task });
    expect(updateActivityTrace(finished, { type: 'turn.error', turnId: 'turn', conversationId: 'c', error: 'stopped' }, {}, endedAt))
      .toMatchObject({ phase: 'stopped', task, blocks: message.blocks });
  });
});
