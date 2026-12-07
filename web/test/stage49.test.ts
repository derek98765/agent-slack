// @vitest-environment happy-dom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import type { ConversationWithMembers, Task, WorkspaceInfo } from 'shared';
import { useStore } from '../src/store.ts';
import { useTasks } from '../src/tasks.ts';
import { LaneTag, laneLook } from '../src/components/GroupBits.tsx';

// Stage 49: a lane channel says which lane it is, and where it stands, on its thread row and its task card.

const ws = (id: string) => ({ id, name: `Project ${id}`, color: '#000', logo: '', path: `/${id}`, position: 1, createdAt: '', isGit: true, branch: 'main', missing: false }) as WorkspaceInfo;
const conv = (id: string, over: Partial<ConversationWithMembers> = {}): ConversationWithMembers => ({
  id, kind: 'group', title: id, maxAgentTurns: 4, maxCostUsd: null, orchestratorId: null, workspaceId: 'A', branch: id,
  mode: 'work', discussRounds: 2, starred: false, position: 1, archivedAt: null, createdAt: '2026-01-01', members: [], taskId: `t-${id}`, lastMessageAt: null, ...over,
});
const task = (id: string, conversationId: string): Task => ({
  id, workspaceId: 'A', title: `Task ${id}`, description: '', status: 'in_progress', assignee: null, priority: 'medium', branch: conversationId,
  conversationId, position: 1, prUrl: null, lastReport: null, startError: null, archivedAt: null, channel: { memberIds: [], costUsd: 0 }, createdAt: '', updatedAt: '',
});
function ssrSet(patch: Partial<ReturnType<typeof useStore.getState>>) {
  Object.assign(useStore.getInitialState(), patch);
  useStore.setState(patch);
}
const tag = (c: Pick<ConversationWithMembers, 'lane'>) => renderToStaticMarkup(createElement(LaneTag, { c }));

const run = [
  conv('todo', { lane: { n: 1, of: 3, status: 'finished' } }),
  conv('todo-2nd', { laneOf: 'todo', baseBranch: 'todo', lane: { n: 2, of: 3, status: 'merged' } }),
  conv('todo-3rd', { laneOf: 'todo', baseBranch: 'todo', lane: { n: 3, of: 3, status: 'waiting' } }),
  conv('plain'),
];

afterEach(() => {
  ssrSet({ loaded: false, conversations: [], workspaces: [], closedProjects: [], activeId: null, unread: {} });
  Object.assign(useTasks.getInitialState(), { tasks: [], loaded: false });
  useTasks.setState({ tasks: [], loaded: false });
});

describe('stage 49: the lane tag', () => {
  it('says "Lane N of M" with where the lane stands as an icon, a tone and a tooltip; nothing outside a run', () => {
    expect(laneLook({ n: 2, of: 3, status: 'running' })).toMatchObject({ text: 'Lane 2 of 3', icon: null, tone: '' });
    expect(laneLook({ n: 3, of: 3, status: 'waiting' })).toMatchObject({ text: 'Lane 3 of 3 · waits', tip: 'Lane 3 of 3: runs alone, once the other lanes have finished' });
    expect(laneLook({ n: 2, of: 3, status: 'finished' })).toMatchObject({ icon: 'check', tone: '', tip: 'Lane 2 of 3: finished, waiting for the merge' });
    expect(laneLook({ n: 1, of: 3, status: 'finished' }).tip).toContain('the other lanes merge into its branch');
    expect(laneLook({ n: 2, of: 3, status: 'merged' })).toMatchObject({ icon: 'merge', tone: 'success' });
    expect(laneLook({ n: 3, of: 3, status: 'skipped' })).toMatchObject({ icon: 'x', tone: '', tip: expect.stringContaining('the report in lane 1 says why') });
    const merged = tag({ lane: { n: 2, of: 3, status: 'merged' } });
    expect(merged.startsWith('<span class="pill square shrink-0 success" data-tip="Lane 2 of 3: merged into lane 1')).toBe(true);
    expect(merged).toContain('<svg');
    expect(merged.endsWith('<span class="truncate">Lane 2 of 3</span></span>')).toBe(true); // cut with an ellipsis in a narrow sidebar (stage 50)
    expect(tag({ lane: { n: 2, of: 3, status: 'running' } })).not.toContain('<svg');
    expect(tag({})).toBe('');
  });

  it("shows on a lane's thread row on Home's cards, the original's included, and not on other threads", async () => {
    const { default: ProjectsPage } = await import('../src/components/ProjectsPage.tsx');
    // Home's card lists the 3 newest: plain, todo and todo-2nd.
    const newest: Record<string, string> = { plain: '07', todo: '06', 'todo-2nd': '05', 'todo-3rd': '04' };
    ssrSet({ loaded: true, workspaces: [ws('A')], conversations: run.map((c) => ({ ...c, lastMessageAt: `2026-12-${newest[c.id]}T10:00:00.000Z` })) });
    const html = renderToStaticMarkup(createElement(ProjectsPage));
    const row = (id: string) => html.slice(html.indexOf(`data-row-id="${id}"`), html.indexOf('</button>', html.indexOf(`data-row-id="${id}"`)));
    expect(row('todo')).toContain('>Lane 1 of 3</span>');
    expect(row('todo-2nd')).toContain('class="pill square shrink-0 success"');
    expect(row('plain')).not.toContain('data-lane-tag');
    expect(html).not.toContain('>todo-3rd<'); // the 4th newest isn't on the card
    expect(html.match(/data-lane-tag/g)).toHaveLength(2);
    // After the name, before the time and marks.
    expect(row('todo-2nd').indexOf('>todo-2nd<')).toBeLessThan(row('todo-2nd').indexOf('data-lane-tag'));
    expect(row('todo-2nd').indexOf('data-lane-tag')).toBeLessThan(row('todo-2nd').indexOf('proj-row-end'));
  });

  it("shows on a lane's task card beside its channel link", async () => {
    const { default: TaskBoard } = await import('../src/components/TaskBoard.tsx');
    ssrSet({ loaded: true, workspaces: [ws('A')], conversations: run });
    const patch = { tasks: [task('t1', 'todo-3rd'), task('t2', 'plain')], loaded: true };
    Object.assign(useTasks.getInitialState(), patch);
    useTasks.setState(patch);
    const html = renderToStaticMarkup(createElement(TaskBoard));
    const card = (id: string) => html.slice(html.indexOf(`data-task-id="${id}"`), html.indexOf('</article>', html.indexOf(`data-task-id="${id}"`)));
    expect(card('t1')).toContain('>#todo-3rd</button>');
    expect(card('t1')).toContain('>Lane 3 of 3 · waits</span>');
    expect(card('t1').indexOf('#todo-3rd')).toBeLessThan(card('t1').indexOf('data-lane-tag'));
    expect(card('t2')).not.toContain('data-lane-tag');
  });
});
