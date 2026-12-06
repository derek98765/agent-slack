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

  it('writes one short status line', () => {
    const job = { conv: convs[3], turn: turn('t1', 'builder', 'launch', '2026-12-06T11:56:00Z') };
    expect(statusText({ state: 'working', jobs: [job] }, undefined, NOW)).toBe('Working 4m');
    expect(statusText({ state: 'working', jobs: [job, job] }, undefined, NOW)).toBe('Working on 2 tasks');
    expect(statusText({ state: 'idle', jobs: [] }, '2026-12-06T10:00:00Z', NOW)).toBe('Idle · 2h ago');
    expect(statusText({ state: 'idle', jobs: [] }, undefined, NOW)).toBe('Idle · no replies yet');
    expect(statusText({ state: 'vacation', jobs: [] }, '2026-12-06T10:00:00Z', NOW)).toBe('On vacation');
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
