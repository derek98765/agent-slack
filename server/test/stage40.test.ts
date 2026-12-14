import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planOf, type Message, type ServerEvent } from 'shared';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { TurnCoordinator } from '../src/turns.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker, decide, HAND_OFF_TEXT, PLANS_DIR } from '../src/permissions.ts';
import { createApp } from '../src/app.ts';
import { ProfileStore } from '../src/profile.ts';
import { parsePlanBlock, QuestionBroker } from '../src/questions.ts';
import { planModeNote } from '../src/prompt.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { TaskStore } from '../src/tasks.ts';
import { makeAdmin } from './helpers.ts';

const flush = () => new Promise((r) => setTimeout(r, 15));
const PLAN = '1. Add `hello.txt`\n2. Check it';

type ToolAnswer = { behavior: string; message?: string; updatedPermissions?: unknown[] } | null;

/** An app with a Claude agent ("Planner", which asks before every Edit), a Codex agent and the admin ("PM"). In Plan
 *  mode Planner calls ExitPlanMode until the plan is approved (or the turn stops), then edits a file. */
async function setup(opts: { replies?: Record<string, string> } = {}) {
  const db = await openTestDb();
  const bus = new EventBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
  mkdirSync(join(dataDir, 'workspace'));
  const ws = await db.createWorkspace({ name: 'Default', path: join(dataDir, 'workspace') });
  await db.setSetting('selected_workspace_id', ws.id);
  const planner = db.createAgent({ name: 'Planner', askPatterns: ['Edit'] });
  const codex = db.createAgent({ name: 'Codex', engine: 'codex' });
  const pm = db.createAgent({ name: 'PM', model: 'sonnet', disallowedTools: ['Edit', 'Write', 'Bash'] });
  const dms: Record<string, string> = {};
  for (const a of [planner, codex, pm]) {
    const c = await db.createConversation({ kind: 'direct', title: a.name });
    await db.addMember(c.id, a.id);
    dms[a.name] = c.id;
  }
  // A work channel: it has a task card.
  const channel = await db.createConversation({ kind: 'group', title: 'build', workspaceId: ws.id });
  for (const a of [planner, pm]) await db.addMember(channel.id, a.id);
  await new TaskStore(db.sql).create(ws.id, { title: 'build', description: '', status: 'in_progress', assignee: null, priority: 'medium', branch: null, conversationId: channel.id });
  await makeAdmin(db, pm.id);

  const inputs: RunTurnInput[] = [];
  const answers: ToolAnswer[] = [];
  const run = async (i: RunTurnInput): Promise<RunTurnResult> => {
    inputs.push(i);
    const done = (text: string): RunTurnResult => ({ text, blocks: [{ type: 'text', text }], sessionId: `${i.agent.engine === 'codex' ? 'codex:' : ''}s-${i.agent.id}`, costUsd: 0, error: null });
    if (i.plan && i.canUseTool && i.agent.engine === 'claude') {
      for (let n = 0; n < 3; n++) {
        const r = await i.canUseTool('ExitPlanMode', { plan: PLAN, planFilePath: join(PLANS_DIR, 'x.md') }, { signal: i.signal!, suggestions: [], toolUseID: `p${n}` } as never) as ToolAnswer;
        answers.push(r);
        if (r?.behavior === 'allow') {
          // Carries on in the same turn: an Edit, which Planner's ask pattern would normally send for approval.
          const edit = await i.canUseTool('Edit', { file_path: join(i.cwd, 'hello.txt') }, { signal: i.signal!, suggestions: [], toolUseID: 'e1' } as never) as ToolAnswer;
          answers.push(edit);
          return done('Done: hello.txt');
        }
        if (r?.message === HAND_OFF_TEXT) return done('Plan approved.');
        if (!r || (r as { interrupt?: boolean }).interrupt) return done('stopped');
      }
      return done('gave up');
    }
    return done(opts.replies?.[i.agent.name] ?? `${i.agent.name} done`);
  };
  const approvals = new ApprovalBroker({ db, bus });
  const questions = new QuestionBroker({ db, bus });
  const profile = await new ProfileStore(db, dataDir, () => 'derek').load();
  const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals, questions, userName: () => profile.get().displayName, lateMinds: async () => null, mindsRecheckMs: [] });
  const orchestrator = new Orchestrator({ db, bus, turns });
  const app = createApp({ db, bus, turns, orchestrator, approvals, questions, dataDir, importDir: join(dataDir, 'none'), profile });
  const call = (method: string, url: string, body?: unknown) =>
    app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const send = (convId: string, text: string) => call('POST', `/api/conversations/${convId}/messages`, { text });
  const setMode = (convId: string, mode: string) => call('PUT', `/api/conversations/${convId}`, { mode });
  /** Waits until the conversation has a plan in this status, and returns its message. */
  const planIn = async (convId: string, status = 'waiting'): Promise<Message> => {
    for (let n = 0; n < 100; n++) {
      const m = (await db.listMessages(convId)).filter((x) => planOf(x)?.status === status).at(-1);
      if (m) return m;
      await flush();
    }
    throw new Error(`no ${status} plan`);
  };
  return { db, events, call, send, setMode, turns, orchestrator, planner, codex, pm, dms, channel, inputs, answers, planIn };
}

describe('stage 40: the PLAN block and the policy', () => {
  it('parses a PLAN line to the end of the reply, keeping the prose; no PLAN line or an empty plan stays plain', () => {
    expect(parsePlanBlock(`I looked at the code.\n\nPLAN:\n${PLAN}`)).toEqual({ prose: 'I looked at the code.', plan: PLAN });
    expect(parsePlanBlock('**PLAN:** do it in one step')).toEqual({ prose: '', plan: 'do it in one step' });
    expect(parsePlanBlock('## Plan:\n- a\n- b')?.plan).toBe('- a\n- b');
    expect(parsePlanBlock('Just a reply about the plan.')).toBeNull();
    expect(parsePlanBlock('PLAN:\n\n')).toBeNull();
  });

  it('a planning turn may write its plan file only; after approval edits skip ask patterns or always ask', async () => {
    const db = await openTestDb();
    const a = db.createAgent({ name: 'A', askPatterns: ['Edit'], disallowedTools: ['Write'] });
    const planFile = { file_path: join(PLANS_DIR, 'p.md') };
    const other = { file_path: '/repo/src/x.ts' };
    expect(decide(a, 'Write', planFile)).toBe('deny');
    expect(decide(a, 'Write', planFile, { edits: null, planning: true, plansOnly: true })).toBe('allow');
    expect(decide(a, 'Edit', other, { edits: null, planning: true, plansOnly: true })).toBe('deny');
    expect(decide(a, 'Read', other, { edits: null, planning: true, plansOnly: true })).toBe('allow');
    expect(decide(a, 'Edit', other)).toBe('ask');
    expect(decide(a, 'Edit', other, { edits: 'auto' })).toBe('allow');
    expect(decide(a, 'Edit', { file_path: '/x/AGENT.md' }, { edits: 'auto' })).toBe('ask');
    const b = db.createAgent({ name: 'B' });
    expect(decide(b, 'Edit', other, { edits: 'ask' })).toBe('ask');
    expect(decide(b, 'Write', planFile, { edits: 'auto' })).toBe('allow');
  });

  it('tells a planning agent how to present the plan for its engine', () => {
    expect(planModeNote('tool', false)).toMatch(/ExitPlanMode/);
    expect(planModeNote('block', false)).toMatch(/"PLAN:"/);
    expect(planModeNote('tool', true)).toMatch(/for the team/);
  });
});

describe('stage 40: modes', () => {
  it('a DM is Build or Plan; a discussion channel stays in Discuss; switching posts a note', async () => {
    const s = await setup();
    expect((await s.setMode(s.dms.Planner, 'discuss')).status).toBe(400);
    expect((await s.setMode(s.dms.Planner, 'plan')).status).toBe(200);
    expect((await s.db.getConversation(s.dms.Planner))!.mode).toBe('plan');
    expect((await s.db.listMessages(s.dms.Planner)).at(-1)?.text).toBe('Switched to Plan mode.');
    const talk = await s.db.createConversation({ kind: 'group', title: 'talk', mode: 'discuss' });
    expect((await s.setMode(talk.id, 'plan')).status).toBe(400);
    expect((await s.setMode(s.channel.id, 'plan')).status).toBe(200);
  });
});

describe('stage 40: a Claude agent plans in a DM', () => {
  it('runs in plan mode, shows the plan, keeps planning on a note, then carries on with edits auto-accepted', async () => {
    const s = await setup();
    await s.setMode(s.dms.Planner, 'plan');
    await s.send(s.dms.Planner, 'add a hello file');
    const first = await s.planIn(s.dms.Planner);
    expect(first.kind).toBe('ask');
    expect(planOf(first)?.plan).toBe(PLAN);
    expect(s.inputs[0].plan).toBe(true);
    expect(s.inputs[0].prompt).toMatch(/^\(Plan mode:/);
    expect(s.turns.isBusy(s.dms.Planner)).toBe(true);
    await flush();
    const items = await (await s.call('GET', '/api/activity')).json();
    expect(items.find((i: { messageId: string }) => i.messageId === first.id)?.kind).toBe('plan');

    expect((await s.call('POST', `/api/plans/${first.id}`, { approve: false, feedback: ' ' })).status).toBe(400);
    expect((await s.call('POST', `/api/plans/${first.id}`, { approve: false, feedback: 'Put it in docs/' })).status).toBe(200);
    const second = await s.planIn(s.dms.Planner);
    expect(second.id).not.toBe(first.id);
    expect(s.answers[0]).toMatchObject({ behavior: 'deny' });
    expect(s.answers[0]!.message).toMatch(/Put it in docs\/[\s\S]*Keep planning/);
    expect((await s.db.getConversation(s.dms.Planner))!.mode).toBe('plan'); // sent back: still planning

    expect((await s.call('POST', `/api/plans/${second.id}`, { approve: true, edits: 'auto' })).status).toBe(200);
    await s.orchestrator.whenIdle(s.dms.Planner);
    await flush();
    expect(s.answers[1]).toMatchObject({ behavior: 'allow', updatedPermissions: [{ type: 'setMode', mode: 'acceptEdits' }] });
    expect(s.answers[2]).toMatchObject({ behavior: 'allow' }); // the Edit didn't ask
    expect((await s.db.listApprovals('pending')).length).toBe(0);
    expect((await s.db.getConversation(s.dms.Planner))!.mode).toBe('work');
    const texts = (await s.db.listMessages(s.dms.Planner)).map((m) => m.text);
    expect(texts).toContain('Plan approved. Switched to Build mode.');
    expect(texts).toContain('Done: hello.txt');
    expect(planOf((await s.db.getMessage(second.id))!)?.reply).toEqual({ approve: true, edits: 'auto' });
    expect(s.inputs).toHaveLength(1); // one turn: no message was posted for a live answer
  });

  it('"ask before edits" sends each edit for approval', async () => {
    const s = await setup();
    const b = s.db.createAgent({ name: 'Free' }); // no ask patterns at all
    const dm = await s.db.createConversation({ kind: 'direct', title: 'Free', mode: 'plan' });
    await s.db.addMember(dm.id, b.id);
    await s.send(dm.id, 'plan it');
    const plan = await s.planIn(dm.id);
    await s.call('POST', `/api/plans/${plan.id}`, { approve: true, edits: 'ask' });
    for (let n = 0; n < 100 && !(await s.db.listApprovals('pending')).length; n++) await flush();
    const [pending] = await s.db.listApprovals('pending');
    expect(pending).toMatchObject({ toolName: 'Edit', agentId: b.id });
    expect(s.answers.at(-1)).toMatchObject({ behavior: 'allow', updatedPermissions: [{ type: 'setMode', mode: 'default' }] });
    await s.call('POST', `/api/approvals/${pending.id}`, { decision: 'deny' });
    await s.orchestrator.whenIdle(dm.id);
  });

  it('Stop cancels the plan with the turn', async () => {
    const s = await setup();
    await s.setMode(s.dms.Planner, 'plan');
    await s.send(s.dms.Planner, 'plan it');
    const plan = await s.planIn(s.dms.Planner);
    s.turns.stop(s.dms.Planner);
    await s.orchestrator.whenIdle(s.dms.Planner);
    await flush();
    expect(planOf((await s.db.getMessage(plan.id))!)?.status).toBe('cancelled');
    expect((await s.call('POST', `/api/plans/${plan.id}`, { approve: true, edits: 'auto' })).status).toBe(409);
  });
});

describe('stage 40: the admin plans in a channel', () => {
  it('plans alone on Opus, hands off on approval, then routes the work in Build mode with the edits choice', async () => {
    const s = await setup({ replies: { PM: '@Planner: do step 1' } });
    await s.setMode(s.channel.id, 'plan');
    await s.send(s.channel.id, '@Planner add a hello file');
    const plan = await s.planIn(s.channel.id);
    const planTurn = s.inputs[0];
    expect(planTurn.agent.id).toBe(s.pm.id);
    expect(planTurn).toMatchObject({ plan: true, agent: { model: 'opus', inChannel: true } });
    expect(planTurn.agent.disallowedTools).not.toContain('Write'); // for its plan file (the policy refuses the rest)
    expect(planTurn.agent.disallowedTools).toContain('Bash');
    expect(planTurn.policy).toMatchObject({ planning: true, plansOnly: true, readOnly: true });
    expect(s.inputs.filter((i) => i.agent.id === s.planner.id)).toHaveLength(0); // the mention didn't start Planner

    expect((await s.call('POST', `/api/plans/${plan.id}`, { approve: true, edits: 'ask' })).status).toBe(200);
    await s.orchestrator.whenIdle(s.channel.id);
    await flush();
    expect(s.answers[0]).toMatchObject({ behavior: 'deny', message: HAND_OFF_TEXT });
    expect((await s.db.getConversation(s.channel.id))!.mode).toBe('work');
    const route = s.inputs[1];
    expect(route.agent.id).toBe(s.pm.id);
    expect(route.plan).toBe(false);
    expect(route.agent.model).toBe('sonnet'); // its own model again
    expect(route.prompt).toContain('Plan approved. Carry it out.');
    const work = s.inputs.find((i) => i.agent.id === s.planner.id)!;
    expect(work.plan).toBe(false);
    expect(work.policy?.edits).toBe('ask');
  });
});

describe('stage 40: other engines write a PLAN block', () => {
  it('a Codex plan is an open card, planned read-only; approving switches to Build and posts the go-ahead', async () => {
    const s = await setup({ replies: { Codex: 'Looked around.\n\nPLAN:\n- change a\n- change b' } });
    await s.setMode(s.dms.Codex, 'plan');
    await s.send(s.dms.Codex, 'plan it');
    await s.orchestrator.whenIdle(s.dms.Codex);
    const plan = await s.planIn(s.dms.Codex, 'open');
    expect(planOf(plan)?.plan).toBe('- change a\n- change b');
    expect(plan.blocks.find((b) => b.type === 'text')).toMatchObject({ text: 'Looked around.' });
    expect(s.inputs[0]).toMatchObject({ plan: true, agent: { sandbox: 'read-only' } });
    expect(s.inputs[0].prompt).toMatch(/"PLAN:"/);

    expect((await s.call('POST', `/api/plans/${plan.id}`, { approve: true, edits: 'auto' })).status).toBe(200);
    await s.orchestrator.whenIdle(s.dms.Codex);
    const texts = (await s.db.listMessages(s.dms.Codex)).map((m) => m.text);
    expect(texts).toContain('Plan approved. Carry it out.');
    expect((await s.db.getConversation(s.dms.Codex))!.mode).toBe('work');
    expect(s.inputs[1]).toMatchObject({ plan: false, prompt: 'Plan approved. Carry it out.' });
    expect(s.inputs[1].agent.sandbox).not.toBe('read-only');
  });

  it('sending a Codex plan back stays in Plan mode and posts the note', async () => {
    const s = await setup({ replies: { Codex: 'PLAN:\n- one step' } });
    await s.setMode(s.dms.Codex, 'plan');
    await s.send(s.dms.Codex, 'plan it');
    await s.orchestrator.whenIdle(s.dms.Codex);
    const plan = await s.planIn(s.dms.Codex, 'open');
    await s.call('POST', `/api/plans/${plan.id}`, { approve: false, feedback: 'Two steps please' });
    await s.orchestrator.whenIdle(s.dms.Codex);
    expect(s.inputs[1]).toMatchObject({ plan: true });
    expect(s.inputs[1].prompt).toContain('Keep planning. What I want changed:\nTwo steps please');
    expect((await s.db.getConversation(s.dms.Codex))!.mode).toBe('plan');
  });
});
