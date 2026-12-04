import { describe, expect, it } from 'vitest';
import { sidebarColumn, type Agent, type ConversationWithMembers } from 'shared';
import { applyConversationMove } from '../src/store.ts';
import { searchAgents } from '../src/members.ts';

const agent = (id: string, description = '', admin = false) => ({ id, name: id, description, ...(admin ? { admin } : {}) }) as Agent;
const conv = (id: string, over: Partial<ConversationWithMembers> = {}): ConversationWithMembers => ({
  id, kind: 'group', title: id, maxAgentTurns: 4, maxCostUsd: null, orchestratorId: null, workspaceId: 'w1', branch: null,
  cwdOverride: null, mode: 'work', discussRounds: 2, starred: false, position: 1, createdAt: '', members: [], taskId: null, ...over,
});
const order = (list: ConversationWithMembers[], key: string) =>
  list.filter((c) => sidebarColumn(c) === key).sort((a, b) => a.position - b.position).map((c) => c.id);

describe('stage 37: sidebar sections', () => {
  it('orders discussions, starred channels, work channels and DMs separately; the admin DM and archived channels are in none', () => {
    expect(sidebarColumn(conv('a'))).toBe('w1:own');
    expect(sidebarColumn(conv('a', { starred: true }))).toBe('w1:starred');
    expect(sidebarColumn(conv('a', { taskId: 't' }))).toBe('w1:task');
    expect(sidebarColumn(conv('a', { workspaceId: 'w2' }))).toBe('w2:own');
    expect(sidebarColumn(conv('d', { kind: 'direct', workspaceId: null, members: [agent('dev')] }))).toBe('dm');
    expect(sidebarColumn(conv('a', { taskId: 't', starred: true }))).toBe('w1:starred');
    expect(sidebarColumn(conv('a', { archivedAt: 'now' }))).toBeNull();
    expect(sidebarColumn(conv('general', { isMain: true }))).toBeNull();
    expect(sidebarColumn(conv('d', { kind: 'direct', workspaceId: null, members: [agent('pm', '', true)] }))).toBeNull();
  });

  it('moves a row right away, only within its section', () => {
    const list = [
      conv('a', { position: 1 }), conv('b', { position: 2 }), conv('c', { position: 3 }),
      conv('x', { position: 1.5, workspaceId: 'w2' }),
    ];
    const moved = applyConversationMove(list, 'c', 0);
    expect(order(moved, 'w1:own')).toEqual(['c', 'a', 'b']);
    expect(order(applyConversationMove(list, 'a', 1), 'w1:own')).toEqual(['b', 'a', 'c']);
    expect(order(applyConversationMove(list, 'a', 99), 'w1:own')).toEqual(['b', 'c', 'a']);
    expect(order(moved, 'w2:own')).toEqual(['x']);
  });

  it("leaves the admin's DM where it is", () => {
    const list = [conv('asst', { kind: 'direct', members: [agent('pm', '', true)], position: 5 })];
    expect(applyConversationMove(list, 'asst', 0)).toBe(list);
  });
});

describe('stage 37: searching agents in the Members modal', () => {
  const all = [agent('assistant'), agent('dev', 'Frontend developer'), agent('designer', 'UI'), agent('devops', 'Deploys')];
  const c = conv('c', { members: [agent('dev')] });

  it('matches name or description, in the channel or not (the Assistant too, since stage 39); not-yet-added first', () => {
    expect(searchAgents(all, c, 'DEV').map((m) => [m.agent.id, m.added])).toEqual([['devops', false], ['dev', true]]);
    expect(searchAgents(all, c, 'ui').map((m) => m.agent.id)).toEqual(['designer']);
    expect(searchAgents(all, c, 'assist').map((m) => m.agent.id)).toEqual(['assistant']);
  });

  it('shows nothing until something is typed', () => {
    expect(searchAgents(all, c, '  ')).toEqual([]);
  });
});
