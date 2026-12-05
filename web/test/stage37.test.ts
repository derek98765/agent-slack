import { describe, expect, it } from 'vitest';
import { sidebarColumn, type Agent, type ConversationWithMembers } from 'shared';
import { applyConversationMove } from '../src/store.ts';
import { searchAgents } from '../src/members.ts';

const agent = (id: string, description = '', admin = false) => ({ id, name: id, description, ...(admin ? { admin } : {}) }) as Agent;
const conv = (id: string, over: Partial<ConversationWithMembers> = {}): ConversationWithMembers => ({
  id, kind: 'group', title: id, maxAgentTurns: 4, maxCostUsd: null, orchestratorId: null, workspaceId: 'w1', branch: null,
  cwdOverride: null, mode: 'work', discussRounds: 2, starred: false, position: 1, createdAt: '', members: [], taskId: null, lastMessageAt: null, ...over,
});
const order = (list: ConversationWithMembers[], key: string) =>
  list.filter((c) => sidebarColumn(c) === key).sort((a, b) => a.position - b.position).map((c) => c.id);

describe('stages 37 and 47: what drags in the sidebar', () => {
  it('starred channels share one list across projects, DMs another; project channels, the admin DM and archived channels drag in none', () => {
    expect(sidebarColumn(conv('a', { starred: true }))).toBe('starred');
    expect(sidebarColumn(conv('a', { starred: true, workspaceId: 'w2', taskId: 't' }))).toBe('starred');
    expect(sidebarColumn(conv('d', { kind: 'direct', workspaceId: null, members: [agent('dev')] }))).toBe('dm');
    expect(sidebarColumn(conv('a'))).toBeNull();
    expect(sidebarColumn(conv('a', { taskId: 't' }))).toBeNull();
    expect(sidebarColumn(conv('a', { starred: true, archivedAt: 'now' }))).toBeNull();
    expect(sidebarColumn(conv('general', { isMain: true }))).toBeNull();
    expect(sidebarColumn(conv('d', { kind: 'direct', workspaceId: null, members: [agent('pm', '', true)] }))).toBeNull();
  });

  it('moves a starred row right away, among every project\'s starred channels', () => {
    const list = [
      conv('a', { position: 1, starred: true }), conv('b', { position: 2, starred: true, workspaceId: 'w2' }), conv('c', { position: 3, starred: true }),
      conv('x', { position: 1.5 }),
    ];
    expect(order(applyConversationMove(list, 'c', 0), 'starred')).toEqual(['c', 'a', 'b']);
    expect(order(applyConversationMove(list, 'a', 1), 'starred')).toEqual(['b', 'a', 'c']);
    expect(order(applyConversationMove(list, 'a', 99), 'starred')).toEqual(['b', 'c', 'a']);
    expect(applyConversationMove(list, 'x', 0)).toBe(list); // a project's channel doesn't drag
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
