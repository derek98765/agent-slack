import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Agent, ConversationWithMembers } from 'shared';
import { adminChangeNote, channelMenu } from '../src/menus.ts';
import { archivedChannels, useStore, visibleConversations } from '../src/store.ts';
import CleanupCard from '../src/components/CleanupCard.tsx';
import SessionReviewCard from '../src/components/SessionReviewCard.tsx';
import { ask, askWithCheckbox, useDialogs } from '../src/dialog.tsx';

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
    expect(labels(channelMenu(conv('a', { archivedAt: 'x' })))).toEqual(['Open', 'Unarchive', 'Learn from this session', 'Delete channel']);
    const work = labels(channelMenu(conv('w', { taskId: 't' })));
    expect(work).toContain('Archive');
    expect(work).not.toContain('Make this a task');
    expect(labels(channelMenu(conv('d')))).toContain('Make this a task');
    const general = labels(channelMenu(conv('general', { isMain: true })));
    expect(general).toContain('Details');
    expect(general).toContain('Copy link');
    expect(general).toContain('Clear history');
    for (const action of ['Rename', 'Archive', 'Delete channel', 'Make this a task', 'Star this channel']) {
      expect(general).not.toContain(action);
    }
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


describe('session review controls', () => {
  it('distinguishes confirming an unchecked option from cancelling', async () => {
    const optedOut = askWithCheckbox({ title: 'Archive?', checkbox: { label: 'Learn from this session', checked: true } });
    const confirm = useDialogs.getState().list.at(-1);
    if (confirm?.kind !== 'ask') throw new Error('Expected confirmation');
    expect(confirm.opts.checkbox?.checked).toBe(true);
    confirm.done({ checked: false });
    await expect(optedOut).resolves.toEqual({ checked: false });
    const cancelled = ask({ title: 'Archive?' });
    const cancel = useDialogs.getState().list.at(-1);
    if (cancel?.kind !== 'ask') throw new Error('Expected confirmation');
    cancel.done(null);
    await expect(cancelled).resolves.toBe(false);
  });

  it('shows the destination and source while the lesson is still waiting for approval', () => {
    const markup = renderToStaticMarkup(createElement(SessionReviewCard, { messageId: 'review', review: {
      type: 'session_review', conversationId: 'channel-1', conversationTitle: '#launch', status: 'pending', appliedLessonIds: [],
      lessons: [{ id: 'lesson', area: 'qa', text: 'Check keyboard focus after deleting a row.', reason: 'The same focus issue recurred.',
        target: { kind: 'team_notes', label: 'Launch team notes', files: ['TEAM.md'] }, sourceMessageIds: ['message-1'] }],
    } }));
    expect(markup).toContain('Launch team notes');
    expect(markup).toContain('TEAM.md');
    expect(markup).toContain('Source message');
    expect(markup).toContain('#/c/channel-1/m/message-1');
    expect(markup).toContain('Keep none');
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>Keep selected<\/button>/);
    expect(markup).not.toMatch(/<input[^>]*checked/);
  });
});
