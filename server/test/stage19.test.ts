import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Agent } from 'shared';
import { openTestDb } from '../src/db.ts';
import { runTurn, type QueryFn } from '../src/runner.ts';
import { cacheReadShare } from '../src/usage.ts';

const agent: Agent = {
  id: 'a1', name: 'Bot', slug: 'bot', avatar: '', description: '', persona: '', language: null, replyLength: 'medium', tone: null, engine: 'claude', model: null, sandbox: 'workspace-write', networkAccess: false, mindId: null,
  disallowedTools: [], askPatterns: [], alwaysAllow: [], maxBudgetUsd: null, createdAt: '', updatedAt: '',
};

const fakeQuery = (messages: unknown[]) => (() => (async function* () { for (const m of messages) yield m; })()) as unknown as QueryFn;
const ev = (event: object) => ({ type: 'stream_event', parent_tool_use_id: null, session_id: 's1', event });

describe('token usage', () => {
  it('reads the turn usage from the result and the context size from the last model call', async () => {
    const query = fakeQuery([
      ev({ type: 'message_start', message: { usage: { input_tokens: 10, cache_read_input_tokens: 5000, cache_creation_input_tokens: 200, output_tokens: 1 } } }),
      ev({ type: 'message_delta', usage: { output_tokens: 40 } }),
      ev({ type: 'message_start', message: { usage: { input_tokens: 3, cache_read_input_tokens: 5250, cache_creation_input_tokens: 0, output_tokens: 1 } } }),
      ev({ type: 'message_delta', usage: { output_tokens: 90 } }),
      { type: 'assistant', parent_tool_use_id: null, session_id: 's1', message: { content: [{ type: 'text', text: 'hi' }] } },
      { type: 'result', subtype: 'success', session_id: 's1', total_cost_usd: 0.01,
        usage: { input_tokens: 13, cache_read_input_tokens: 10250, cache_creation_input_tokens: 200, output_tokens: 130 } },
    ]);
    const r = await runTurn({ agent, cwd: tmpdir(), prompt: 'x', sessionId: null, userName: 'D', memoryDir: mkdtempSync(join(tmpdir(), 'm-')), onEvent: () => {} }, { query });
    expect(r.usage).toEqual({ inputTokens: 13, cacheReadTokens: 10250, cacheWriteTokens: 200, outputTokens: 130, contextTokens: 3 + 5250 + 90 });
  });

  it('sums per conversation and per agent, and the cache-read share', async () => {
    const db = (await openTestDb());
    const u = (n: number) => ({ inputTokens: n, cacheReadTokens: 3 * n, cacheWriteTokens: 0, outputTokens: 1, contextTokens: 100 * n });
    (await db.usage.record({ conversationId: 'c', agentId: 'a', usage: u(10), costUsd: 0.5 }));
    (await db.usage.record({ conversationId: 'c', agentId: 'a', usage: u(20), costUsd: 0.25 }));
    (await db.usage.record({ conversationId: 'c', agentId: 'b', usage: u(1), costUsd: null }));
    (await db.usage.record({ conversationId: 'c', agentId: 'a', kind: 'summary', usage: u(5), costUsd: 0.01 }));
    const t = (await db.usage.conversationTotals('c'));
    expect(t).toMatchObject({ inputTokens: 36, cacheReadTokens: 108, outputTokens: 4, turns: 4 });
    expect(t.costUsd).toBeCloseTo(0.76);
    const a = (await db.usage.conversationByAgent('c')).find((x) => x.agentId === 'a')!;
    expect(a.lastContextTokens).toBe(2000); // the summary row does not count as the agent's context
    expect(cacheReadShare(t)).toBeCloseTo(0.75);
    expect((await db.usage.agentTotals('b')).turns).toBe(1);
  });
});

import { existsSync, mkdtempSync as mkd, readFileSync, writeFileSync } from 'node:fs';
import { agentMemory, buildIndex, deleteTopic, INDEX_MAX_CHARS, listTopics, memoryStatus, readIndex, readTopic, splitNotes, upgradeMemory, writeTopic } from '../src/memoryIndex.ts';

describe('memory index', () => {
  it('splits notes at headings, drops a lone title, keeps text before the first heading', async () => {
    const t = splitNotes('# Notes\n\nintro line\n\n## Deploy\n- Tuesdays\n\n## Deploy\n- twice\n\n## Empty\n\n### Code style\n- tabs');
    expect(t.map((x) => [x.title, x.file])).toEqual([['General', 'general.md'], ['Deploy', 'deploy.md'], ['Deploy', 'deploy-2.md'], ['Code style', 'code-style.md']]);
    expect(splitNotes('- a\n- b').map((x) => [x.title, x.file, x.body])).toEqual([['Notes', 'notes.md', '- a\n- b']]);
    expect(buildIndex(t.slice(1, 2), 'memory', 'Memory index')).toBe('# Memory index\n\n- [Deploy](memory/deploy.md) — Tuesdays\n');
  });

  it('upgrades a big flat MEMORY.md once, keeps a backup, and leaves a small one alone', async () => {
    const small = agentMemory(mkd(join(tmpdir(), 'mem-')));
    writeFileSync(join(small.dir, 'MEMORY.md'), '- one note');
    expect(upgradeMemory(small)).toBe(false);
    expect(readIndex(small)).toBe('- one note');

    const big = agentMemory(mkd(join(tmpdir(), 'mem-')));
    const flat = `## A\n${'- a note that is long enough\n'.repeat(160)}\n## B\n- the b fact\n`;
    writeFileSync(join(big.dir, 'MEMORY.md'), flat);
    expect(flat.length).toBeGreaterThan(INDEX_MAX_CHARS);
    expect(upgradeMemory(big)).toBe(true);
    expect(readFileSync(join(big.dir, 'MEMORY.backup.md'), 'utf8')).toBe(flat);
    expect(readIndex(big)).toContain('- [B](memory/b.md) — the b fact');
    expect(readTopic(big, 'b.md')).toBe('# B\n\n- the b fact\n');
    expect(upgradeMemory(big)).toBe(false); // once
  });

  it('reports sizes and what is over the caps; topic names are checked', async () => {
    const p = agentMemory(mkd(join(tmpdir(), 'mem-')));
    writeTopic(p, 'a.md', 'x'.repeat(41_000));
    expect(() => writeTopic(p, '../evil.md', 'x')).toThrow();
    expect(() => writeTopic(p, 'noext', 'x')).toThrow();
    const st = memoryStatus(p);
    expect(st.topics).toEqual([{ name: 'a.md', chars: 41_000 }]);
    expect(st.problems.join()).toMatch(/41k characters/);
    expect(deleteTopic(p, 'a.md')).toBe(true);
    expect(listTopics(p)).toEqual([]);
    expect(existsSync(join(p.dir, 'memory'))).toBe(true);
  });
});

import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { TurnCoordinator } from '../src/turns.ts';
import type { RunTurnInput, RunTurnResult } from '../src/runner.ts';
import { buildFirstTurnPrompt, buildPersonaAppend } from '../src/prompt.ts';
import { mkdirSync } from 'node:fs';
import { SUMMARY_THRESHOLD } from '../src/usage.ts';

/** A DM and a channel with fake turns. `context` sets the context size the next replies report. */
async function flow() {
  const db = (await openTestDb());
  const bus = new EventBus();
  const dataDir = mkd(join(tmpdir(), 'data-'));
  mkdirSync(join(dataDir, 'workspace'));
  const ws = (await db.createWorkspace({ name: 'Proj', path: join(dataDir, 'workspace') }));
  (await db.setSetting('selected_workspace_id', ws.id));
  const calls: RunTurnInput[] = [];
  const state = { context: 1000, n: 0, write: null as null | ((i: RunTurnInput) => void | Promise<void>), toolUse: false };
  const run = async (i: RunTurnInput): Promise<RunTurnResult> => {
    calls.push(i);
    state.n += 1;
    await state.write?.(i);
    const summary = i.prompt.includes('Write that summary now');
    const text = summary ? '## Goal\n- ship the launch page' : `reply ${state.n}`;
    return {
      text, blocks: [...(state.toolUse && i.team ? [{ type: 'tool_use' as const, id: 't', name: 'Write', input: { file_path: join(i.team.dir, 'topics', 'build.md') } }] : []), { type: 'text' as const, text }], sessionId: i.sessionId ?? `${i.agent.engine === 'codex' ? 'codex:' : ''}s-${state.n}`, costUsd: 0.01 * state.n, error: null,
      usage: { inputTokens: 5, cacheReadTokens: 100, cacheWriteTokens: 0, outputTokens: 10, contextTokens: summary ? 500 : state.context },
    };
  };
  const turns = new TurnCoordinator({ db, bus, run, dataDir, userName: () => 'Derek' });
  const orchestrator = new Orchestrator({ db, bus, turns, userName: 'Derek' });
  const bot = db.createAgent({ name: 'Bot' });
  const dm = (await db.createConversation({ kind: 'direct', title: 'Bot', workspaceId: ws.id }));
  (await db.addMember(dm.id, bot.id));
  const say = async (convId: string, text: string) => {
    const message = (await db.insertMessage({ conversationId: convId, sender: 'user', text }));
    orchestrator.handleUserMessage((await db.getConversation(convId))!, message);
    await orchestrator.whenIdle(convId);
  };
  return { db, bus, dataDir, ws, calls, state, turns, orchestrator, bot, dm, say };
}

describe('rolling summary', () => {
  it('summarizes when the context passes the threshold, posts a divider with its cost, and starts fresh from the summary', async () => {
    const { db, calls, state, bot, dm, say } = (await flow());
    await say(dm.id, 'first');
    state.context = SUMMARY_THRESHOLD + 1;
    await say(dm.id, 'second');
    // The reply, then the summary turn in the same session with tools off.
    const summaryCall = calls.at(-1)!;
    expect(summaryCall.prompt).toMatch(/Write that summary now/);
    expect(summaryCall.sessionId).toBe('s-1');
    expect(await summaryCall.canUseTool!('Bash', {}, { signal: new AbortController().signal } as never)).toMatchObject({ behavior: 'deny' });
    const msgs = (await db.listMessages(dm.id));
    const divider = msgs.at(-1)!;
    expect(divider).toMatchObject({ sender: 'system', kind: 'summary' });
    expect(divider.costUsd).toBeGreaterThan(0);
    expect(msgs.filter((m) => m.sender === 'agent').map((m) => m.text)).toEqual(['reply 1', 'reply 2']); // the summary is not a message
    expect((await db.summaries.get(dm.id))).toMatchObject({ text: '## Goal\n- ship the launch page', agentId: bot.id });
    expect((await db.usage.conversationByAgent(dm.id))[0].turns).toBe(3);

    // Still over the threshold, but this turn started a fresh session: no second summary right away.
    await say(dm.id, 'third');
    const fresh = calls.at(-1)!;
    expect(fresh.sessionId).toBeNull();
    expect(fresh.prompt).toMatch(/A summary of the conversation so far/);
    expect(fresh.prompt).toContain('- ship the launch page');
    expect(fresh.prompt).toContain('[Derek]: second'); // the tail, word for word
    expect(fresh.prompt).toMatch(/\(Now:\)\nthird$/);
    expect((await db.usage.conversationTotals(dm.id)).turns).toBe(4);
  });

  it('answers a message sent while the agent replies or writes the summary, once, after the summary', async () => {
    for (const engine of ['claude', 'codex'] as const) for (const kind of ['group', 'direct'] as const) for (const moment of ['reply', 'summary'] as const) {
      const at = `${engine} ${kind} ${moment}`;
      const { db, ws, calls, state, orchestrator, say } = (await flow());
      const eve = db.createAgent({ name: 'Eve', engine });
      const c = (await db.createConversation({ kind, title: 'launch', workspaceId: ws.id }));
      (await db.addMember(c.id, eve.id));
      await say(c.id, '@Eve first');
      state.context = SUMMARY_THRESHOLD + 1;
      let sent = false;
      state.write = async (i) => {
        if (sent || i.prompt.includes('Write that summary now') !== (moment === 'summary')) return;
        sent = true;
        await new Promise((r) => setTimeout(r, 5)); // dated after the turn began
        const m = (await db.insertMessage({ conversationId: c.id, sender: 'user', text: '@Eve and the footer?' }));
        orchestrator.handleUserMessage((await db.getConversation(c.id))!, m);
      };
      await say(c.id, '@Eve second');
      const covered = (await db.summaries.get(c.id))!.upToMessageId;
      const turns = calls.filter((i) => !i.prompt.includes('Write that summary now'));
      expect(turns, at).toHaveLength(3);
      expect(turns.filter((i) => i.prompt.includes('and the footer?')), at).toHaveLength(1);
      expect(turns[2].sessionId, at).toBeNull();
      expect(turns[2].prompt, at).toContain('- ship the launch page');
      expect(turns[2].prompt.indexOf('ship the launch page'), at).toBeLessThan(turns[2].prompt.indexOf('and the footer?'));
      // Its own reply comes before the message it hadn't read, so that one doesn't look answered.
      expect(turns[2].prompt.indexOf('reply 2'), at).toBeGreaterThan(-1);
      expect(turns[2].prompt.indexOf('reply 2'), at).toBeLessThan(turns[2].prompt.indexOf('and the footer?'));
      // The summary covers the second message, and not the one that came in meanwhile.
      const texts = (await db.listMessages(c.id)).map((m) => [m.id, m.text]);
      const upTo = texts.findIndex(([id]) => id === covered);
      expect(upTo, at).toBeGreaterThanOrEqual(texts.findIndex(([, t]) => t === '@Eve second'));
      expect(upTo, at).toBeLessThan(texts.findIndex(([, t]) => t === '@Eve and the footer?'));
      // Nothing is left to answer.
      state.write = null;
      state.context = 1000;
      await say(c.id, '@Eve thanks');
      expect(calls.at(-1)!.prompt, at).not.toContain('and the footer?');
    }
  });

  it('a channel member catching up in a fresh session gets the summary and only what came after', async () => {
    const { db, ws, calls, bot, say } = (await flow());
    const helper = db.createAgent({ name: 'Helper' });
    const ch = (await db.createConversation({ kind: 'group', title: 'launch', workspaceId: ws.id }));
    (await db.addMember(ch.id, bot.id));
    await say(ch.id, '@Bot old stuff');
    const old = (await db.listMessages(ch.id)).at(-1)!;
    (await db.summaries.set(ch.id, 'SUMMARY TEXT', old.id, bot.id));
    (await db.addMember(ch.id, helper.id));
    await say(ch.id, '@Helper hi there');
    const p = calls.at(-1)!.prompt;
    expect(p).toContain('SUMMARY TEXT');
    expect(p).toContain('[Derek]: @Helper hi there');
    expect(p.indexOf('SUMMARY TEXT')).toBeLessThan(p.indexOf('New messages since you last looked'));
    expect(p.split('New messages since you last looked')[1]).not.toContain('old stuff');
  });

  it('summary routes: none yet, then editable', async () => {
    const { db, dm } = (await flow());
    const { createApp } = await import('../src/app.ts');
    const { ProfileStore } = await import('../src/profile.ts');
    const { ApprovalBroker } = await import('../src/permissions.ts');
    const bus = new EventBus();
    const dataDir = mkd(join(tmpdir(), 'data-'));
    const turns = new TurnCoordinator({ db, bus, dataDir });
    const app = createApp({ db, bus, turns, orchestrator: new Orchestrator({ db, bus, turns }), approvals: new ApprovalBroker({ db, bus }), dataDir, importDir: dataDir, profile: new ProfileStore(db, dataDir, () => 'D'), engines: () => ({ codex: { available: false, version: null, authMode: null, models: [], reason: '' } }) });
    const call = (method: string, url: string, body?: unknown) => app.request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    expect(await (await call('GET', `/api/conversations/${dm.id}/summary`)).json()).toEqual({ summary: null });
    expect((await call('PUT', `/api/conversations/${dm.id}/summary`, { text: 'x' })).status).toBe(404);
    (await db.summaries.set(dm.id, 'old', null, null));
    const put = await (await call('PUT', `/api/conversations/${dm.id}/summary`, { text: 'new text' })).json();
    expect(put.summary.text).toBe('new text');
    expect((await call('GET', `/api/conversations/${dm.id}/usage`)).status).toBe(200);
  });
});

describe('team memory', () => {
  it('puts the team index first in a fresh session and names the folder in the instructions', async () => {
    const { calls, dataDir, ws, dm, say } = (await flow());
    const teamDir = join(dataDir, 'team', ws.id);
    mkdirSync(teamDir, { recursive: true });
    writeFileSync(join(teamDir, 'TEAM.md'), '- [Build](topics/build.md) — npm test');
    await say(dm.id, 'hello');
    const i = calls[0];
    expect(i.team).toMatchObject({ workspaceName: 'Proj', dir: teamDir });
    expect(buildFirstTurnPrompt('- mine', 'hello', '- team')).toBe('<team-memory source="TEAM.md (index; topic files are in topics/)">\n- team\n</team-memory>\n\n<memory source="MEMORY.md (index; topic files are in memory/)">\n- mine\n</memory>\n\nhello');
    const append = buildPersonaAppend({ ...agent, name: 'Bot' }, '/m/MEMORY.md', 'Derek', i.team);
    expect(append).toContain(`# Team memory`);
    expect(append).toContain(`${teamDir}/TEAM.md`);
  });

  it('posts a note when a turn changes the team notes through its own tool calls', async () => {
    const { db, calls, state, dataDir, ws, dm, say } = (await flow());
    const teamDir = join(dataDir, 'team', ws.id);
    state.write = (i) => { if (i.team) writeFileSync(join(i.team.dir, 'topics', 'build.md'), '- npm test'); };
    await say(dm.id, 'remember how to build');
    // The fake run wrote the file but its reply named no tool call on the team folder: no note.
    expect((await db.listMessages(dm.id)).some((m) => /team memory/.test(m.text))).toBe(false);
    expect(calls.length).toBe(1);
    expect(readFileSync(join(teamDir, 'topics', 'build.md'), 'utf8')).toBe('- npm test');
    state.toolUse = true;
    state.write = (i) => { if (i.team) writeFileSync(join(i.team.dir, 'topics', 'build.md'), '- npm test\n- npm run build'); };
    await say(dm.id, 'and the build');
    expect((await db.listMessages(dm.id)).at(-1)).toMatchObject({ sender: 'system', text: 'Bot updated team memory: topics/build.md.' });
  });
});

describe('tidy memory', () => {
  it('runs a tidy turn in the DM, recorded as tidy usage', async () => {
    const { db, calls, orchestrator, bot, dm } = (await flow());
    (await orchestrator.tidyMemory(bot.id));
    await orchestrator.whenIdle(dm.id);
    expect(calls[0].prompt).toMatch(/please tidy your memory now/);
    expect((await db.listMessages(dm.id)).map((m) => m.sender)).toEqual(['system', 'agent']);
    expect((await db.sql.one<{ kind: string }>('SELECT kind FROM turn_usage'))!.kind).toBe('tidy');
  });
});
