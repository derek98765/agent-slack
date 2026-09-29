import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Agent, ConversationWithMembers } from 'shared';
import { adminChangeNote, channelMenu } from '../src/menus.ts';
import { archivedChannels, useStore, visibleConversations } from '../src/store.ts';
import CleanupCard from '../src/components/CleanupCard.tsx';

// Stage 39: the admin badge, archived channels and the cleanup reminder, as the web shows them.
const agent = (id: string, over: Partial<Agent> = {}): Agent => ({
  id, name: id, slug: id, avatar: '', description: '', persona: '', language: null, replyLength: 'medium', tone: null, engine: 'claude', model: null,
  sandbox: 'workspace-write', networkAccess: false, mindId: null, disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null,
  createdAt: '', updatedAt: '', ...over,
});
const conv = (id: string, over: Partial<ConversationWithMembers> = {}): ConversationWithMembers => ({
  id, kind: 'group', title: id, maxAgentTurns: 4, maxCostUsd: null, orchestratorId: null, workspaceId: 'w1', branch: null, cwdOverride: null,
  mode: 'work', discussRounds: 2, starred: false, position: 1, archivedAt: null, createdAt: '', members: [], taskId: null, ...over,
});
const labels = (spec: ReturnType<typeof channelMenu>) => spec.flatMap((x) => (x && typeof x === 'object' ? [x.label] : []));

describe('stage 39: archived channels', () => {
  it('leave the sidebar and show in the Archived list, newest first', () => {
    const list = [conv('live'), conv('old', { archivedAt: '2026-09-01' }), conv('older', { archivedAt: '2026-08-01' }), conv('dm', { kind: 'direct', workspaceId: null })];
    expect(visibleConversations(list, 'w1').map((c) => c.id)).toEqual(['live', 'dm']);
    expect(archivedChannels(list, 'w1').map((c) => c.id)).toEqual(['old', 'older']);
  });

  it("an archived channel's menu offers Unarchive; a live one Archive, and a discussion Make this a task", () => {
    expect(labels(channelMenu(conv('a', { archivedAt: 'x' })))).toEqual(['Open', 'Unarchive', 'Delete channel']);
    const work = labels(channelMenu(conv('w', { taskId: 't' })));
    expect(work).toContain('Archive');
    expect(work).not.toContain('Make this a task');
    expect(labels(channelMenu(conv('d')))).toContain('Make this a task');
  });
});

describe('stage 39: Set as admin', () => {
  it('warns before giving the badge to an agent that can write; not to a read-only one', () => {
    const current = agent('pm', { name: 'PM', admin: true });
    const note = adminChangeNote(agent('dev', { name: 'Dev' }), current).join(' ');
    expect(note).toMatch(/only reads and hands out work in channels/);
    expect(note).toMatch(/PM will leave every channel, and Dev will join all of them/);
    const reader = agent('r', { name: 'Reader', disallowedTools: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash'] });
    expect(adminChangeNote(reader, current).join(' ')).not.toMatch(/only reads/);
  });
});

describe('stage 39: the cleanup reminder card', () => {
  it('waiting: Clean up all and Take a look; cleaned up: Undo; nothing when nothing is left', () => {
    useStore.setState({ panel: null });
    const render = (block: Parameters<typeof CleanupCard>[0]['block']) => renderToStaticMarkup(createElement(CleanupCard, { messageId: 'm', block }));
    const waiting = render({ type: 'cleanup', channelIds: ['a', 'b'] });
    expect(waiting).toContain('Clean up all');
    expect(waiting).toContain('Take a look');
    expect(waiting).not.toContain('Undo');
    expect(render({ type: 'cleanup', channelIds: ['a'], cleaned: ['a'], kept: [] })).toContain('Undo');
    expect(render({ type: 'cleanup', channelIds: [] })).toBe('');
  });
});
