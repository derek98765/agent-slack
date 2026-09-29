import { beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { attachmentLine, type Agent, type EnginesInfo, type MindDetails } from 'shared';
import { parseAgentFile, serializeAgent } from '../src/agents.ts';
import { createApp } from '../src/app.ts';
import { openTestDb } from '../src/db.ts';
import { EventBus } from '../src/events.ts';
import { mindsHtmlToMarkdown, type MindsCli, type MindsOutput } from '../src/minds.ts';
import { forgetMindsCache, lateMindReplies, MAX_ATTACHMENT_BYTES, newMindsAlias, parseMindsSession, runMindsTurn } from '../src/mindsRunner.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import { ProfileStore } from '../src/profile.ts';
import { describeMember } from '../src/routing.ts';
import type { RunnerEvent, RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { PM_ID } from '../src/seed.ts';
import { ensureAdmin } from '../src/admin.ts';
import { TurnCoordinator, type RunFn } from '../src/turns.ts';

const MIND = { mindId: 'm-1', name: 'mind99', model: 'glm', isEnabled: true };
const agent: Agent = {
  id: 'a1', name: 'Sage', slug: 'sage', avatar: '', description: 'Strategy and research', persona: 'ignored for Minds', language: null,
  replyLength: 'medium', tone: null, engine: 'minds', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: 'm-1',
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: '', updatedAt: '',
};

const ok = (json: Record<string, unknown>): MindsOutput => ({ exitCode: 0, json: { ok: true, ...json }, stderr: '' });
const row = (fingerprint: string, senderType: number, messageText: string, attachments: unknown[] = []) => ({ fingerprint, senderType, messageText, attachments });

/** A fake minds CLI: answers by command, records every call (args and stdin). */
function fakeCli(answers: { history?: Array<ReturnType<typeof row>[]>; send?: MindsOutput; list?: MindsOutput; balance?: number } = {}) {
  const calls: { args: string[]; stdin?: string }[] = [];
  const histories = [...(answers.history ?? [])];
  const cli: MindsCli = async (args, opts) => {
    calls.push({ args, stdin: opts?.stdin });
    const [cmd, sub] = args;
    if (cmd === 'list') return answers.list ?? ok({ items: [MIND] });
    if (cmd === 'chat' && sub === 'create') return ok({ conversation: {} });
    if (cmd === 'history') return ok({ items: histories.length > 1 ? histories.shift()! : histories[0] ?? [] });
    if (cmd === 'send') return answers.send ?? ok({ reply: {} });
    if (cmd === 'cognition') return ok({ balance: { cognition: answers.balance ?? 5 } });
    if (cmd === 'mind') return ok({ items: [{ name: sub === 'skills' ? 'Research' : 'Notion' }] });
    return { exitCode: 2, json: { ok: false, error: 'unknown', message: 'unknown command' }, stderr: '' };
  };
  return { cli, calls };
}

function input(extra: Partial<RunTurnInput> = {}): RunTurnInput & { events: RunnerEvent[] } {
  const events: RunnerEvent[] = [];
  const dir = mkdtempSync(join(tmpdir(), 'minds-'));
  return {
    agent, conversationId: 'conv-1234-5678', cwd: dir, prompt: 'Hello there', sessionId: null, userName: 'Derek', memoryDir: dir,
    uploadsDir: join(dir, 'uploads'), onEvent: (e) => events.push(e), events, ...extra,
  };
}

beforeEach(async () => forgetMindsCache());

describe('stage 25: Minds agents', () => {
  it('keeps engine and mindId in AGENT.md, writing mindId only for Minds agents', async () => {
    const text = serializeAgent(agent);
    expect(text).toContain('mindId: m-1');
    expect(parseAgentFile('a1', text)).toMatchObject({ engine: 'minds', mindId: 'm-1' });
    expect(serializeAgent({ ...agent, engine: 'claude' })).not.toContain('mindId');
    expect(parseAgentFile('x', '---\nname: X\n---\n').mindId).toBeNull();
  });

  it('shapes aliases to the API rules and stores the last-seen message with the session', async () => {
    const alias = newMindsAlias('Café Bot!!', '8F3A-11c2-xx', 'abc123');
    expect(alias).toMatch(/^[a-z0-9_-]{1,64}$/);
    expect(alias).toBe('as-caf-bot-8f3a11c2-abc123');
    expect(newMindsAlias('x'.repeat(100), 'y'.repeat(100)).length).toBeLessThanOrEqual(64);
    expect(parseMindsSession('minds:as-a|0001_x')).toEqual({ alias: 'as-a', after: '0001_x' });
    expect(parseMindsSession('minds:as-a|')).toEqual({ alias: 'as-a', after: null });
    expect(parseMindsSession('codex:t1')).toBeNull();
  });

  it('turns a Mind\'s HTML into markdown', () => {
    expect(mindsHtmlToMarkdown('<b>Two things:</b><br><br>1) <i>Window</i> &amp; <a href="https://x.io">docs</a>')).toBe('**Two things:**\n\n1) *Window* & [docs](https://x.io)');
    expect(mindsHtmlToMarkdown('<ul><li>one</li><li>two</li></ul>')).toBe('- one\n- two');
    expect(mindsHtmlToMarkdown('plain & simple')).toBe('plain & simple');
  });

  it('first turn: makes a conversation, sends the intro with the prompt, and takes the reply', async () => {
    const { cli, calls } = fakeCli({ history: [[row('0002', 0, '<b>Hi</b> Derek'), row('0001', 1, 'Hello there')]] });
    const i = input();
    const r = await runMindsTurn(i, { cli, waitMs: 1000 });
    expect(r.error).toBeNull();
    expect(r.text).toBe('**Hi** Derek');
    expect(r.costUsd).toBeNull();
    const create = calls.find((c) => c.args[0] === 'chat')!;
    const alias = create.args[create.args.indexOf('--alias') + 1];
    expect(create.args).toContain('m-1');
    const send = calls.find((c) => c.args[0] === 'send')!;
    expect(send.args.slice(0, 4)).toEqual(['send', alias, '-', '--wait']);
    expect(send.stdin).toContain('you are joining a local team chat app as "Sage"');
    expect(send.stdin).toContain('Your role here: Strategy and research');
    expect(send.stdin).not.toContain('ignored for Minds');
    expect(send.stdin?.endsWith('Hello there')).toBe(true);
    expect(r.sessionId).toBe(`minds:${alias}|0002`);
    expect(i.events).toEqual([{ type: 'block', block: { type: 'text', text: '**Hi** Derek' } }]);
  });

  it('later turn: sends only the prompt, and joins every reply that came after it', async () => {
    const { cli, calls } = fakeCli({ history: [[row('0005', 1, 'old')], [row('0008', 0, 'second'), row('0007', 0, 'first'), row('0006', 1, 'Hello there'), row('0005', 1, 'old')]] });
    const r = await runMindsTurn(input({ sessionId: 'minds:as-sage-x|0004' }), { cli, waitMs: 1000 });
    expect(calls.some((c) => c.args[0] === 'chat')).toBe(false);
    expect(calls.find((c) => c.args[0] === 'send')!.stdin).toBe('Hello there');
    expect(r.text).toBe('first\n\nsecond');
    expect(r.sessionId).toBe('minds:as-sage-x|0008');
  });

  it('sends pasted images inline and saves files the Mind sends back', async () => {
    const i = input();
    const img = join(i.memoryDir, 'shot.png');
    writeFileSync(img, Buffer.from([1, 2, 3]));
    const big = join(i.memoryDir, 'huge.png');
    writeFileSync(big, Buffer.alloc(MAX_ATTACHMENT_BYTES + 1));
    let attached: unknown = null;
    const base = fakeCli({ history: [[row('0002', 0, 'Here is the PDF', [{ artifact: Buffer.from('%PDF').toString('base64'), mimeType: 'application/pdf', extension: 'pdf', slug: 'report' }])]] });
    const cli: MindsCli = async (args, opts) => {
      if (args[0] === 'send') attached = JSON.parse(readFileSync(args[args.indexOf('--attachments') + 1], 'utf8'));
      return base.cli(args, opts);
    };
    const r = await runMindsTurn({ ...i, prompt: `look\n${attachmentLine(img)}\n${attachmentLine(big)}` }, { cli, waitMs: 1000 });
    expect(attached).toEqual([{ fileName: 'shot.png', mimeType: 'image/png', extension: 'png', content: Buffer.from([1, 2, 3]).toString('base64') }]);
    const saved = r.text.split('\n').find((l) => l.endsWith('.pdf'))!;
    expect(saved.startsWith(join(i.uploadsDir!, 'minds', 'report-'))).toBe(true);
    expect(readFileSync(saved, 'utf8')).toBe('%PDF');
    expect(r.text).toContain('huge.png was not sent to mind99: over 10 MB');
  });

  it('explains failures in plain words', async () => {
    const off = fakeCli({ list: ok({ items: [{ ...MIND, isEnabled: false }] }) });
    expect((await runMindsTurn(input(), { cli: off.cli })).error).toMatch(/mind99 is turned off/);
    expect(off.calls.some((c) => c.args[0] === 'send')).toBe(false);

    forgetMindsCache();
    const gone = fakeCli({ list: ok({ items: [] }) });
    expect((await runMindsTurn(input(), { cli: gone.cli })).error).toMatch(/no longer on your HelloMinds account/);

    forgetMindsCache();
    const limited = fakeCli({ send: { exitCode: 5, json: { ok: false, error: 'RATE_LIMITED', message: 'slow down', status: 429, retryAfterSeconds: 30 }, stderr: '' } });
    expect((await runMindsTurn(input(), { cli: limited.cli })).error).toBe('HelloMinds is rate-limiting requests. Try again in about 30s.');

    forgetMindsCache();
    const auth = fakeCli({ send: { exitCode: 4, json: { ok: false, error: 'auth_error', message: 'bad key' }, stderr: '' } });
    expect((await runMindsTurn(input(), { cli: auth.cli })).error).toMatch(/API key is missing or no longer works/);

    expect((await runMindsTurn(input({ agent: { ...agent, mindId: null } }), { cli: auth.cli })).error).toMatch(/isn't linked to a Mind/);
  });

  it('a timeout keeps the conversation, and says when the Mind is out of cognition', async () => {
    const timeout: MindsOutput = { exitCode: 3, json: { ok: false, error: 'timeout', message: 'Mind did not reply in time.' }, stderr: '' };
    const slow = fakeCli({ send: timeout, history: [[row('0001', 1, 'Hello there')]] });
    const r = await runMindsTurn(input(), { cli: slow.cli, waitMs: 180_000 });
    expect(r.error).toBe("mind99 didn't reply within 3 minutes. If it answers later, the reply will show up here.");
    expect(r.sessionId).toMatch(/^minds:as-sage-/);

    forgetMindsCache();
    const broke = fakeCli({ send: timeout, history: [[]], balance: -2.7 });
    expect((await runMindsTurn(input(), { cli: broke.cli })).error).toMatch(/out of cognition/);
  });

  it('a missing conversation asks for a fresh start; Stop kills the send', async () => {
    const missing: MindsCli = async (args, opts) => (args[0] === 'history'
      ? { exitCode: 2, json: { ok: false, error: 'BAD_INPUT', message: 'Conversation not found', status: 404 }, stderr: '' }
      : fakeCli().cli(args, opts));
    expect((await runMindsTurn(input({ sessionId: 'minds:as-old|0001' }), { cli: missing })).sessionNotFound).toBe(true);

    const ac = new AbortController();
    const hang: MindsCli = async (args, opts) => {
      if (args[0] !== 'send') return fakeCli().cli(args, opts);
      ac.abort();
      return { exitCode: 143, json: null, stderr: '' };
    };
    const r = await runMindsTurn(input({ signal: ac.signal }), { cli: hang });
    expect(r.error).toBe('stopped');
  });

  it('late replies are read once, after the last message the app took', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'late-'));
    const { cli } = fakeCli({ history: [[row('0009', 0, 'also this'), row('0008', 0, '<b>sorry, slow</b>'), row('0007', 1, 'q'), row('0006', 0, 'old')]] });
    expect(await lateMindReplies('minds:as-a|0007', dir, cli)).toEqual({ texts: ['**sorry, slow**', 'also this'], sessionId: 'minds:as-a|0009' });
    expect(await lateMindReplies('minds:as-a|0009', dir, cli)).toBeNull();
    expect(await lateMindReplies('codex:t', dir, cli)).toBeNull();
  });

  it('tells the PM a Mind is a talking member, not a coder', async () => {
    expect(describeMember(agent)).toMatch(/^Strategy and research \[A Mind on HelloMinds: .*don't give it coding tasks/);
    expect(describeMember({ ...agent, engine: 'claude' })).toBe('Strategy and research');
  });
});

describe('stage 25: Minds agents in the app', () => {
  const engines = (available = true): EnginesInfo => ({
    codex: { available: false, version: null, authMode: null, models: [], reason: 'not installed' },
    minds: { available, version: '0.1.4', minds: available ? [MIND, { ...MIND, mindId: 'm-2', name: 'other' }] : [], reason: available ? null : 'no key' },
  });

  async function setup(run: RunFn, opts: { minds?: boolean; late?: typeof lateMindReplies } = {}) {
    const db = (await openTestDb());
    const bus = new EventBus();
    (await ensureAdmin(db));
    const dataDir = mkdtempSync(join(tmpdir(), 'data-'));
    mkdirSync(join(dataDir, 'workspace'));
    const ws = (await db.createWorkspace({ name: 'Default', path: join(dataDir, 'workspace') }));
    const approvals = new ApprovalBroker({ db, bus });
    const turns = new TurnCoordinator({ db, bus, run, dataDir, approvals, lateMinds: opts.late, mindsRecheckMs: [] });
    const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
    const details: MindDetails = { mind: MIND, cognition: 4.2, skills: ['Research'], apps: [], error: null };
    const app = createApp({
      db, bus, turns, orchestrator, approvals, dataDir, importDir: join(dataDir, 'none'), profile: new ProfileStore(db, dataDir, () => 'derek'),
      engines: () => engines(opts.minds ?? true), mindDetails: async () => details,
    });
    const call = (method: string, url: string, body?: unknown) =>
      app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { db, ws, dataDir, call, turns };
  }
  const flush = () => new Promise((r) => setTimeout(r, 30));
  const reply = (sessionId: string): RunTurnResult => ({ text: 'hello from the Mind', blocks: [{ type: 'text', text: 'hello from the Mind' }], sessionId, costUsd: null, error: null });

  it('creates a Minds agent only with a Mind from the account, and resets sessions when the Mind changes', async () => {
    const { db, call, turns } = (await setup(async () => reply('minds:x|')));
    expect((await call('POST', '/api/agents', { name: 'Sage', engine: 'minds' })).status).toBe(400);
    expect((await call('POST', '/api/agents', { name: 'Sage', engine: 'minds', mindId: 'nope' })).status).toBe(400);
    const res = await call('POST', '/api/agents', { name: 'Sage', engine: 'minds', mindId: 'm-1' });
    expect(res.status).toBe(201);
    const { agent: made, conversation } = (await res.json()) as { agent: Agent; conversation: { id: string } };
    expect(made).toMatchObject({ engine: 'minds', mindId: 'm-1' });
    const scope = (await turns.workspaces.scopeFor((await db.getConversation(conversation.id))!));
    (await db.upsertSession({ conversationId: conversation.id, agentId: made.id, workspaceId: scope, claudeSessionId: 'minds:as-a|1', costUsd: 0 }));
    expect((await call('PUT', `/api/agents/${made.id}`, { mindId: 'm-2' })).status).toBe(200);
    expect((await db.getSession(conversation.id, made.id, scope))?.claudeSessionId ?? null).toBeNull();
    expect((await (await call('GET', `/api/agents/${made.id}/mind`)).json())).toMatchObject({ cognition: 4.2, skills: ['Research'] });
  });

  it('refuses Minds when it is not available, and keeps the PM on Claude', async () => {
    const off = (await setup(async () => reply('minds:x|'), { minds: false }));
    expect((await off.call('POST', '/api/agents', { name: 'Sage', engine: 'minds', mindId: 'm-1' })).status).toBe(400);
    const { call } = (await setup(async () => reply('minds:x|')));
    const res = await call('PUT', `/api/agents/${PM_ID}`, { engine: 'minds', mindId: 'm-1' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/admin runs on Claude/);
  });

  it('a DM turn runs without a worktree or approvals, stores no cost, and posts late replies first', async () => {
    const seen: RunTurnInput[] = [];
    const late: typeof lateMindReplies = async (id) => (id === 'minds:as-a|0001' ? { texts: ['a late answer'], sessionId: 'minds:as-a|0002' } : null);
    const { db, call, dataDir, turns } = (await setup(async (i) => { seen.push(i); return reply('minds:as-a|0003'); }, { late }));
    const res = await call('POST', '/api/agents', { name: 'Sage', engine: 'minds', mindId: 'm-1' });
    const { agent: made, conversation } = (await res.json()) as { agent: Agent; conversation: { id: string } };
    await call('POST', `/api/conversations/${conversation.id}/messages`, { text: 'first' });
    await flush();
    expect(seen[0].sessionId).toBeNull();
    expect(seen[0].cwd).toBe(join(dataDir, 'agents', made.id)); // its own folder: no worktree
    expect(seen[0].canUseTool).toBeUndefined();
    expect(seen[0].conversationId).toBe(conversation.id);
    expect(existsSync(join(dataDir, 'worktrees'))).toBe(false);

    // The Mind answered something after the app last looked: that goes in before the next reply.
    expect((await db.listMessages(conversation.id)).find((m) => m.sender === 'agent')?.costUsd).toBeNull();
    const scope = (await turns.workspaces.scopeFor((await db.getConversation(conversation.id))!));
    (await db.upsertSession({ conversationId: conversation.id, agentId: made.id, workspaceId: scope, claudeSessionId: 'minds:as-a|0001', costUsd: 0 }));
    await call('POST', `/api/conversations/${conversation.id}/messages`, { text: 'second' });
    await flush();
    expect(seen[1].sessionId).toBe('minds:as-a|0002');
    const agentTexts = (await db.listMessages(conversation.id)).filter((m) => m.sender === 'agent').map((m) => m.text);
    expect(agentTexts).toEqual(['hello from the Mind', 'a late answer', 'hello from the Mind']);
  });
});
