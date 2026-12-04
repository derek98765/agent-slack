import { mkdtempSync, existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { sessionReviewOf, type Message, type SessionReviewState } from 'shared';
import { ActivityStore } from '../src/activity.ts';
import { ensureAdmin } from '../src/admin.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { addSessionReviewRoutes, SessionReviewService } from '../src/sessionReview.ts';
import { dumpDb, loadDb, writeDump } from '../src/sync.ts';

const response = (targetId: string, evidenceId: string, text = 'Use an approved fixture before testing real data.') => ({
  area: 'qa', text, reason: 'Keeps repeat testing safe.', targetId, sourceMessageIds: [evidenceId],
});

async function setup(review: NonNullable<ConstructorParameters<typeof SessionReviewService>[0]['review']>, linked = false, trackActivity = false) {
  const dataDir = realpathSync(mkdtempSync(join(tmpdir(), 'session-review-')));
  const db = await openTestDb(join(dataDir, 'agents'));
  const chief = await ensureAdmin(db);
  const dm = (await db.conversationsForAgent(chief.id)).find((c) => c.kind === 'direct')!;
  const ws = await db.createWorkspace({ name: 'Test project', path: dataDir });
  const source = await db.createConversation({ kind: 'group', title: 'Review this work', workspaceId: ws.id });
  let sourceFile: string | undefined;
  if (linked) {
    const repo = join(dataDir, 'repo');
    mkdirSync(join(repo, 'agents'), { recursive: true });
    mkdirSync(join(repo, 'agent-memory'), { recursive: true });
    writeFileSync(join(repo, 'agent-memory', 'README.md'), '# Shared notes\n');
    sourceFile = join(repo, 'agents', 'builder.md');
    writeFileSync(sourceFile, '---\nname: Builder\n---\nKeep existing instructions.\n');
  }
  const agent = db.createAgent({ name: 'Builder', ...(sourceFile ? { source: sourceFile } : {}) });
  await db.addMember(source.id, agent.id);
  const bus = new EventBus();
  const activity = trackActivity ? new ActivityStore(db, bus, () => 'Tester') : null;
  const reviews = new SessionReviewService({ db, bus, dataDir, review });
  const app = new Hono();
  addSessionReviewRoutes(app, reviews);
  const call = (method: string, url: string, body?: unknown) => app.request(url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  const route = `/api/conversations/${source.id}/session-review`;
  const add = (sender: 'agent' | 'user', text: string) => db.insertMessage({ conversationId: source.id, sender, agentId: sender === 'agent' ? agent.id : null, text });
  const start = async () => {
    expect((await call('POST', route)).status).toBe(202);
    await reviews.whenIdle(source.id);
  };
  return { agent, dm, source, ws, dataDir, bus, activity, db, call, route, add, start, sourceFile };
}
const eventually = async (test: () => Promise<boolean>) => {
  for (let i = 0; i < 100; i++) {
    if (await test()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('Activity did not update.');
};

describe('session review', () => {
  it('includes both reactions with neighboring user messages, posts one card, and saves only selected lessons', async () => {
    let prompt = '';
    let proposed: unknown[] = [];
    const t = await setup(async (_chief, input) => { prompt = input; return JSON.stringify({ lessons: proposed }); }, false, true);
    try {
      await t.add('user', 'Use a scratch fixture to verify');
      const liked = await t.add('agent', 'Verified with a scratch fixture');
      await t.db.setReaction(liked.id, 'like');
      await t.add('user', 'This protected the real data');
      const disliked = await t.add('agent', 'Then I changed a live setting');
      await t.db.setReaction(disliked.id, 'dislike');
      await t.add('user', 'Never change live settings in QA');
      proposed = [response(`agent_notes:${t.agent.id}`, liked.id), response(`team_notes:${t.ws.id}`, disliked.id, 'Never change live settings in QA.')];

      await t.start();
      const state = await (await t.call('GET', t.route)).json() as SessionReviewState;
      expect(state).toMatchObject({ status: 'reviewed', conversationId: t.dm.id });
      const card = (await t.db.getMessage(state.messageId!))!;
      const block = sessionReviewOf(card)!;
      expect(block).toMatchObject({ status: 'pending', conversationId: t.source.id, appliedLessonIds: [] });
      expect(block.lessons).toHaveLength(2);
      expect(prompt).toContain(`"reaction":"like","reply":{"id":"${liked.id}"`);
      expect(prompt).toContain(`"reaction":"dislike","reply":{"id":"${disliked.id}"`);
      expect(prompt.split('\n').at(-1)).toContain('"userMessageAfter"');
      for (const lesson of block.lessons) expect(lesson.target.files.every((file) => !existsSync(file))).toBe(true);
      expect(await (await t.call('POST', t.route)).json()).toEqual(state);
      expect((await t.db.listMessages(t.dm.id)).filter(sessionReviewOf)).toHaveLength(1);
      await eventually(async () => (await t.activity!.list()).some((item) => item.messageId === card.id && item.kind === 'ask' && !item.read));

      const approve = `/api/session-reviews/${card.id}/approve`;
      expect((await t.call('POST', approve, { lessonIds: [randomUUID()] })).status).toBe(400);
      const lessonIds = [block.lessons[0].id];
      const selected = await (await t.call('POST', approve, { lessonIds })).json() as { message: Message };
      expect(sessionReviewOf(selected.message)).toMatchObject({ status: 'completed', appliedLessonIds: lessonIds });
      expect(readFileSync(block.lessons[0].target.files[0], 'utf8')).toContain(block.lessons[0].text);
      expect(readFileSync(block.lessons[0].target.files[1], 'utf8')).toContain('memory/session-lessons.md');
      expect(block.lessons[1].target.files.every((file) => !existsSync(file))).toBe(true);
      expect((await t.call('POST', approve, { lessonIds })).status).toBe(200);
      expect((await t.call('POST', approve, { lessonIds: [block.lessons[1].id] })).status).toBe(409);
      await eventually(async () => (await t.activity!.list()).some((item) => item.messageId === card.id && item.read));
    } finally { await t.db.close(); }
  });

  it('allows retry after a failed review and counts no durable lessons as reviewed', async () => {
    let attempts = 0;
    const t = await setup(async () => ++attempts === 1 ? 'not a proposal' : '{"lessons":[]}');
    try {
      expect(await (await t.call('GET', t.route)).json()).toEqual({ status: 'unavailable' });
      await t.add('agent', 'Routine response');
      await t.start();
      expect(await (await t.call('GET', t.route)).json()).toMatchObject({ status: 'failed', error: expect.any(String) });
      expect(await t.db.listMessages(t.dm.id)).toEqual([]);
      await t.start();
      const state = await (await t.call('GET', t.route)).json() as SessionReviewState;
      expect(state.status).toBe('reviewed');
      expect(sessionReviewOf((await t.db.getMessage(state.messageId!))!)).toMatchObject({ status: 'completed', lessons: [] });
    } finally { await t.db.close(); }
  });

  it('writes an explicitly approved linked agent lesson only to the shown source instructions', async () => {
    let proposed: unknown[] = [];
    const t = await setup(async () => JSON.stringify({ lessons: proposed }), true);
    try {
      const msg = await t.add('agent', 'Reviewed the fixture');
      const lesson = response(`agent_instructions:${t.agent.id}`, msg.id);
      proposed = [lesson];
      await t.start();
      const state = await (await t.call('GET', t.route)).json() as SessionReviewState;
      const block = sessionReviewOf((await t.db.getMessage(state.messageId!))!)!;
      expect(block.lessons[0].target.files).toEqual([t.sourceFile]);
      const before = readFileSync(t.sourceFile!, 'utf8');
      expect(before).not.toContain(lesson.text);
      expect((await t.call('POST', `/api/session-reviews/${state.messageId}/approve`, { lessonIds: [block.lessons[0].id] })).status).toBe(200);
      const after = readFileSync(t.sourceFile!, 'utf8');
      expect(after.startsWith(before)).toBe(true);
      expect(after).toContain(lesson.text);
      expect(readFileSync(t.db.agents.path(t.agent.id), 'utf8')).not.toContain(lesson.text);
    } finally { await t.db.close(); }
  });

  it('syncs review status and the card while keeping file approvals on the originating Mac', async () => {
    let proposed: unknown[] = [];
    const t = await setup(async () => JSON.stringify({ lessons: proposed }));
    const other = await openTestDb(join(t.dataDir, 'other-agents'), 'other-review-machine');
    try {
      const message = await t.add('agent', 'A durable observation');
      proposed = [response(`agent_notes:${t.agent.id}`, message.id)];
      await t.start();
      const state = await (await t.call('GET', t.route)).json() as SessionReviewState;
      const original = (await t.db.getMessage(state.messageId!))!;
      const dump = join(t.dataDir, 'dump');
      writeDump(dump, await dumpDb(t.db.sql));
      await loadDb(other.sql, dump);
      const mirrored = new SessionReviewService({ db: other, bus: new EventBus(), dataDir: t.dataDir });
      expect(await mirrored.state(t.source.id)).toEqual(state);
      expect(await other.getMessage(original.id)).toEqual(original);
      const lesson = sessionReviewOf(original)!.lessons[0];
      await expect(mirrored.approve(original.id, [lesson.id])).rejects.toThrow('Mac that reviewed');
      expect(lesson.target.files.every((file) => !existsSync(file))).toBe(true);
    } finally { await other.close(); await t.db.close(); }
  }, 20000);

  it('refuses a destination replaced by a symlink after proposal', async () => {
    let proposed: unknown[] = [];
    const t = await setup(async () => JSON.stringify({ lessons: proposed }));
    try {
      const evidence = await t.add('agent', 'A useful observation');
      proposed = [response(`agent_notes:${t.agent.id}`, evidence.id)];
      await t.start();
      const state = await (await t.call('GET', t.route)).json() as SessionReviewState;
      const block = sessionReviewOf((await t.db.getMessage(state.messageId!))!)!;
      const outside = join(t.dataDir, 'outside');
      mkdirSync(outside);
      symlinkSync(outside, join(t.db.agents.dir, t.agent.id, 'memory'));
      const route = `/api/session-reviews/${state.messageId}/approve`;
      expect((await t.call('POST', route, { lessonIds: [block.lessons[0].id] })).status).toBe(409);
      expect(existsSync(join(outside, 'session-lessons.md'))).toBe(false);
      expect((await t.call('POST', route, { lessonIds: [] })).status).toBe(200);
      expect(existsSync(join(outside, 'session-lessons.md'))).toBe(false);
    } finally { await t.db.close(); }
  });
});
