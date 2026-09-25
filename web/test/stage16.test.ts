import { describe, expect, it } from 'vitest';
import type { ActivityItem, Agent, ConversationWithMembers } from 'shared';
import { headline } from '../src/activity.ts';
import { splitPatch } from '../src/components/ChangesPanel.tsx';
import { splitChannels, useStore, workingAgentIds, type LiveTurn } from '../src/store.ts';

const conv = (id: string, taskId: string | null): ConversationWithMembers => ({
  id, kind: 'group', title: id, maxAgentTurns: 4, maxCostUsd: null, orchestratorId: null, workspaceId: 'w', branch: null,
  cwdOverride: null, createdAt: '', members: [] as Agent[], taskId,
});
const turn = (turnId: string, conversationId: string, agentId: string): LiveTurn => ({ turnId, conversationId, agentId, blocks: [], liveText: '' });

describe('stage 16 helpers', () => {
  it('splits task channels into their own sidebar section, keeping order', () => {
    const { own, tasks } = splitChannels([conv('a', null), conv('t1', 'x'), conv('b', null), conv('t2', 'y')]);
    expect(own.map((c) => c.id)).toEqual(['a', 'b']);
    expect(tasks.map((c) => c.id)).toEqual(['t1', 't2']);
  });

  it('lists the agents working in a conversation once each, in start order', () => {
    const turns = { t1: turn('t1', 'c', 'pm'), t2: turn('t2', 'other', 'x'), t3: turn('t3', 'c', 'builder') };
    expect(workingAgentIds(turns, 'c')).toEqual(['pm', 'builder']);
    expect(workingAgentIds(turns, 'none')).toEqual([]);
  });

  it('cuts a patch into one piece per file', () => {
    const patch = 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -0,0 +1 @@\n+one\ndiff --git a/dir/b c.txt b/dir/b c.txt\n@@ -1 +1 @@\n-x\n+y\n';
    const pieces = splitPatch(patch);
    expect([...pieces.keys()]).toEqual(['a.txt', 'dir/b c.txt']);
    expect(pieces.get('a.txt')).toContain('+one');
    expect(pieces.get('dir/b c.txt')).toContain('+y');
  });

  it('names the ready-for-review activity item', () => {
    const item = { kind: 'task_ready' } as ActivityItem;
    expect(headline(item, 'x', null)).toBe('A task is ready for review');
  });

  it('adds a task channel the server made, and replaces it when its members change', () => {
    const s = useStore.getState();
    s.handle({ type: 'conversation.created', conversation: conv('tc', 't') });
    s.handle({ type: 'conversation.created', conversation: conv('tc', 't') });
    expect(useStore.getState().conversations.filter((c) => c.id === 'tc')).toHaveLength(1);
    s.handle({ type: 'conversation.changed', conversation: { ...conv('tc', 't'), title: 'renamed' } });
    expect(useStore.getState().conversations.find((c) => c.id === 'tc')?.title).toBe('renamed');
  });
});
