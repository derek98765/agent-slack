import { describe, expect, it } from 'vitest';
import type { Agent, ConversationWithMembers, LiveTurn } from 'shared';
import { ago, agentStatuses, since, statusText } from '../src/agentStatus.ts';

const agent = (id: string, extra: Partial<Agent> = {}) => ({ id, name: id, ...extra }) as Agent;
const dm = (a: Agent) => ({ id: `dm-${a.id}`, kind: 'direct', members: [a] }) as unknown as ConversationWithMembers;
const channel = (id: string, members: Agent[], archivedAt: string | null = null) =>
  ({ id, kind: 'group', title: id, members, archivedAt }) as unknown as ConversationWithMembers;
const turn = (turnId: string, agentId: string, conversationId: string, startedAt: string) =>
  ({ turnId, agentId, conversationId, startedAt }) as unknown as LiveTurn;

const NOW = new Date('2026-12-06T12:00:00Z').getTime();

describe('agent status: one helper for Home and the Agents page', () => {
  const builder = agent('builder');
  const writer = agent('writer');
  const away = agent('away', { status: 'vacation' } as Partial<Agent>);
  const convs = [dm(builder), dm(writer), dm(away), channel('launch', [builder, writer]), channel('docs', [builder]), channel('old', [writer], '2026-01-01')];

  it('works out working, idle and vacation, and counts open channels', () => {
    const s = agentStatuses(convs, { t1: turn('t1', 'builder', 'launch', '2026-12-06T11:56:00Z') });
    expect(s.get('builder')).toMatchObject({ state: 'working', channels: 2 });
    expect(s.get('builder')!.jobs.map((j) => j.conv.id)).toEqual(['launch']);
    expect(s.get('writer')).toMatchObject({ state: 'idle', channels: 1 });
    expect(s.get('away')).toMatchObject({ state: 'vacation', channels: 0 });
  });

  it('lists one job per place, oldest turn first, and ignores turns it cannot place', () => {
    const s = agentStatuses(convs, {
      t2: turn('t2', 'builder', 'docs', '2026-12-06T11:50:00Z'),
      t1: turn('t1', 'builder', 'launch', '2026-12-06T11:40:00Z'),
      t3: turn('t3', 'builder', 'launch', '2026-12-06T11:55:00Z'),
      t4: turn('t4', 'ghost', 'launch', '2026-12-06T11:55:00Z'),
    });
    expect(s.get('builder')!.jobs.map((j) => j.turn.turnId)).toEqual(['t1', 't2']);
    expect(s.has('ghost')).toBe(false);
  });

  it('says working before vacation', () => {
    const s = agentStatuses(convs, { t1: turn('t1', 'away', 'dm-away', '2026-12-06T11:59:00Z') });
    expect(s.get('away')!.state).toBe('working');
  });

  it('writes one short status word', () => {
    expect(statusText({ state: 'working' })).toBe('Working');
    expect(statusText({ state: 'idle' })).toBe('Available');
    expect(statusText({ state: 'vacation' })).toBe('Not available');
  });

  it('counts time the short way', () => {
    expect(since(undefined, NOW)).toBe('just now');
    expect(since('2026-12-06T11:59:40Z', NOW)).toBe('just now');
    expect(since('2026-12-06T10:55:00Z', NOW)).toBe('1h 5m');
    expect(ago('2026-12-06T11:55:00Z', NOW)).toBe('5m ago');
    expect(ago('2026-12-03T12:00:00Z', NOW)).toBe('3d ago');
    expect(ago('2026-09-28T12:00:00Z', NOW)).toMatch(/Sep 28/);
  });
});

describe('what a card says about its task', () => {
  const task = (id: string, status: string, updatedAt: string, members: string[]) => ({ id, title: `T-${id}`, status, updatedAt, channel: { memberIds: members, costUsd: 0 } }) as never;
  it('prefers the running task, then the last finished one, then nothing', async () => {
    const { taskLine } = await import('../src/agentsPage.ts');
    const tasks = [task('a', 'done', '2026-12-01T00:00:00Z', ['x']), task('b', 'done', '2026-12-03T00:00:00Z', ['x']), task('c', 'in_progress', '2026-12-04T00:00:00Z', ['x'])];
    expect(taskLine('x', [{ conv: { taskId: 'c' } }], tasks)).toEqual({ kind: 'working', title: 'T-c', more: 0 });
    expect(taskLine('x', [], tasks)).toEqual({ kind: 'last', title: 'T-b', more: 0 });
    expect(taskLine('y', [], tasks)).toBeNull();
  });
});
